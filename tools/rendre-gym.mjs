// Rendu d'une SPA externe (page « Gym EPS ») via Chrome headless + CDP brut.
// Aucune dépendance : Node 22+ (fetch + WebSocket natifs), même approche que
// le harnais E2E de contrats-eleve.html — mais ici on ne teste rien, on archive
// ce que le navigateur voit réellement (le HTML servi n'est qu'une coquille).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CDP_PORT = 9333;
// URL cible : premier argument de la ligne de commande, sinon la page d'origine.
const BASE = process.argv[2] ?? 'https://osartori-create.github.io/EPS-Arena/maitre.html';
try {
    new URL(BASE);
} catch {
    console.error(`URL invalide : ${BASE}`);
    console.error('Usage : node rendre-gym.mjs <url>');
    process.exit(2);
}
const SORTIE = path.join(os.tmpdir(), 'eps-gym');
const PROFIL = path.join(os.tmpdir(), 'eps-gym-profil');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Budget maximal d'une phase d'attente (chargement, hydratation...).
const DELAI_MAX = 30000;

async function attendre(check, { timeout = 25000, intervalle = 150, nom = 'condition' } = {}) {
    const fin = Date.now() + timeout;
    let derniereErreur = null;
    while (Date.now() < fin) {
        try {
            const valeur = await check();
            if (valeur) return valeur;
        } catch (e) {
            derniereErreur = e;
        }
        await pause(intervalle);
    }
    throw new Error(`Timeout en attendant : ${nom}${derniereErreur ? ' (' + derniereErreur.message + ')' : ''}`);
}

// ------------------------------------------------------------
// Client CDP minimal (identique à celui du harnais E2E)
// ------------------------------------------------------------
class Cdp {
    constructor(ws) {
        this.ws = ws;
        this.id = 0;
        this.enAttente = new Map();
        ws.addEventListener('message', (evt) => {
            const msg = JSON.parse(evt.data);
            if (msg.id && this.enAttente.has(msg.id)) {
                const { resolve, reject } = this.enAttente.get(msg.id);
                this.enAttente.delete(msg.id);
                if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
                else resolve(msg.result);
            }
        });
    }

    envoyer(method, params = {}, sessionId) {
        const id = ++this.id;
        const payload = { id, method, params };
        if (sessionId) payload.sessionId = sessionId;
        return new Promise((resolve, reject) => {
            this.enAttente.set(id, { resolve, reject });
            this.ws.send(JSON.stringify(payload));
            setTimeout(() => {
                if (this.enAttente.has(id)) {
                    this.enAttente.delete(id);
                    reject(new Error(`Timeout CDP ${method}`));
                }
            }, 30000);
        });
    }
}

function lancerChrome() {
    fs.rmSync(PROFIL, { recursive: true, force: true });
    fs.mkdirSync(SORTIE, { recursive: true });
    const proc = spawn(CHROME, [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${PROFIL}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--hide-scrollbars',
        '--window-size=1280,900',
        '--lang=fr-FR',
        'about:blank'
    ], { stdio: 'ignore' });
    return proc;
}

async function infoCdp() {
    return attendre(async () => {
        try {
            const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
            return await r.json();
        } catch (e) {
            return null;
        }
    }, { nom: 'endpoint CDP' });
}

function ecrire(nom, contenu) {
    const fichier = path.join(SORTIE, nom);
    fs.writeFileSync(fichier, contenu);
    const taille = fs.statSync(fichier).size;
    console.log(`  → ${nom} (${(taille / 1024).toFixed(1)} Ko)`);
    return fichier;
}

// ------------------------------------------------------------
// SCÉNARIO : charger, laisser la SPA se peindre, tout archiver
// ------------------------------------------------------------
async function principal() {
    const chrome = lancerChrome();
    let ws = null;
    try {
        const version = await infoCdp();
        console.log('Chrome', version.Browser);

        ws = new WebSocket(version.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true });
            ws.addEventListener('error', rej, { once: true });
        });

        const cdp = new Cdp(ws);
        const { targetId } = await cdp.envoyer('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await cdp.envoyer('Target.attachToTarget', { targetId, flatten: true });
        const env = (method, params) => cdp.envoyer(method, params, sessionId);

        await env('Page.enable');
        await env('Runtime.enable');
        await env('Network.enable');
        await env('Log.enable').catch(() => {});

        // Journaux : console, exceptions, requêtes en échec.
        const journal = [];
        const reseau = new Map();
        const echecs = [];

        ws.addEventListener('message', (evt) => {
            let msg;
            try { msg = JSON.parse(evt.data); } catch (e) { return; }
            if (msg.sessionId !== sessionId) return;
            const p = msg.params;
            switch (msg.method) {
                case 'Runtime.consoleAPICalled':
                    journal.push(`[console.${p.type}] ` +
                        (p.args || []).map((a) => a.value ?? a.description ?? a.type).join(' '));
                    break;
                case 'Runtime.exceptionThrown':
                    journal.push(`[exception] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`);
                    break;
                case 'Log.entryAdded':
                    journal.push(`[log.${p.entry.level}] ${p.entry.text}${p.entry.url ? ' — ' + p.entry.url : ''}`);
                    break;
                case 'Network.requestWillBeSent':
                    reseau.set(p.requestId, { url: p.request.url, type: p.type, statut: null, mime: null, ko: null });
                    break;
                case 'Network.responseReceived': {
                    const r = reseau.get(p.requestId);
                    if (r) { r.statut = p.response.status; r.mime = p.response.mimeType; }
                    break;
                }
                case 'Network.loadingFinished': {
                    const r = reseau.get(p.requestId);
                    if (r) r.ko = Math.round(p.encodedDataLength / 1024);
                    break;
                }
                case 'Network.loadingFailed': {
                    const r = reseau.get(p.requestId);
                    echecs.push({ url: r?.url || '(inconnue)', erreur: p.errorText, annule: !!p.canceled });
                    break;
                }
            }
        });

        async function evaluer(expression) {
            const r = await env('Runtime.evaluate', {
                expression,
                awaitPromise: true,
                returnByValue: true,
                userGesture: true
            });
            if (r.exceptionDetails) {
                const d = r.exceptionDetails;
                throw new Error('Erreur page : ' + (d.exception?.description || d.text));
            }
            return r.result.value;
        }

        // --- Navigation ---------------------------------------------------
        console.log('  · navigation vers ' + BASE);
        const nav = await env('Page.navigate', { url: BASE });
        if (nav.errorText) throw new Error('Navigation impossible : ' + nav.errorText);
        if (nav.loaderId) console.log('  · loaderId ' + nav.loaderId);

        // Attente du chargement complet, puis du rendu applicatif.
        const echeance = () => Date.now() + DELAI_MAX;
        let limite = echeance();
        let pret = false;
        while (Date.now() < limite) {
            const etat = await evaluer('document.readyState');
            if (etat === 'complete') { pret = true; break; }
            await pause(200);
        }
        if (!pret) throw new Error('document.readyState bloqué à ' + await evaluer('document.readyState'));

        // Le squelette HTML arrive avant l'hydratation : on attend du texte.
        let longueur = 0;
        limite = echeance();
        while (Date.now() < limite) {
            longueur = await evaluer('document.body ? document.body.innerText.trim().length : 0');
            if (longueur > 40) break;
            await pause(250);
        }
        console.log(`  · innerText : ${longueur} caractères`);
        if (longueur <= 40) throw new Error('Aucun contenu textuel rendu (innerText vide)');

        await pause(3500); // stabilisation : polices, images, animations, fetch tardifs

        // --- Métadonnées -------------------------------------------------
        const infos = await evaluer(`(() => {
            const texte = (document.body.innerText || '')
                .split('\\n')
                .map((l) => l.trim())
                .filter((l) => l.length > 1);
            const vus = new Set();
            const extraits = [];
            for (const l of texte) {
                const cle = l.toLowerCase();
                if (vus.has(cle)) continue;
                vus.add(cle);
                extraits.push(l);
                if (extraits.length >= 80) break;
            }
            const racine = document.scrollingElement || document.documentElement;
            const cliquables = document.querySelectorAll(
                'a[href], button, input, select, textarea, [role="button"], [onclick]'
            ).length;
            return {
                urlFinale: location.href,
                titre: document.title,
                langue: document.documentElement.lang || null,
                largeur: racine.scrollWidth,
                hauteur: racine.scrollHeight,
                largeurVue: innerWidth,
                hauteurVue: innerHeight,
                noeuds: document.querySelectorAll('*').length,
                cliquables,
                paragraphesVisibles: texte.length,
                extraits
            };
        })()`);

        console.log(`  · titre : ${JSON.stringify(infos.titre)}`);
        console.log(`  · url finale : ${infos.urlFinale}`);
        console.log(`  · page : ${infos.largeur}x${infos.hauteur} (vue ${infos.largeurVue}x${infos.hauteurVue})`);
        console.log(`  · noeuds : ${infos.noeuds} — éléments cliquables : ${infos.cliquables}`);

        // --- Écriture des artefacts ---------------------------------------
        console.log('  · écriture des artefacts dans ' + SORTIE);

        // 1. HTML du DOM vivant (et non la coquille servie par le réseau).
        const html = await evaluer(`'<!DOCTYPE html>\\n' + document.documentElement.outerHTML`);
        ecrire('page.html', html);

        // 2. Texte visible, tel que le lit l'utilisateur (ou un lecteur d'écran).
        const texte = await evaluer('document.body ? document.body.innerText : ""');
        ecrire('page.txt', texte);

        // 3. Journal console : console.*, exceptions et entrées Log.
        ecrire('console.txt', [
            `# Journal console — ${infos.urlFinale}`,
            `# ${new Date().toISOString()}`,
            `# ${journal.length} entrée(s)`,
            '',
            ...journal
        ].join('\n'));

        // 4. Journal réseau : chaque requête avec statut / type / poids.
        const docPrincipal = [...reseau.values()].find((r) => r.type === 'Document');
        const statutHttp = docPrincipal ? docPrincipal.statut : null;
        ecrire('reseau.txt', [
            `# Réseau — ${infos.urlFinale}`,
            `# ${reseau.size} requête(s) — ${echecs.length} échec(s)`,
            '',
            'statut\ttype\tpoids\turl',
            ...[...reseau.values()].map(
                (r) => `${r.statut ?? '-'}\t${r.type ?? '-'}\t${r.ko ?? '-'} Ko\t${r.url}`
            ),
            '',
            '## Échecs de chargement',
            ...(echecs.length
                ? echecs.map((e) => `${e.annule ? 'annulé' : 'échec'}\t${e.erreur}\t${e.url}`)
                : ['(aucun)'])
        ].join('\n'));

        // 5. Métadonnées machine : URL, horodatage, viewport, statut HTTP, extraits.
        ecrire('metadata.json', JSON.stringify({
            url: BASE,
            urlFinale: infos.urlFinale,
            horodatage: new Date().toISOString(),
            statutHttp,
            titre: infos.titre,
            langue: infos.langue,
            vue: { largeur: infos.largeurVue, hauteur: infos.hauteurVue },
            page: { largeur: infos.largeur, hauteur: infos.hauteur },
            noeuds: infos.noeuds,
            cliquables: infos.cliquables,
            paragraphesVisibles: infos.paragraphesVisibles,
            requetes: reseau.size,
            echecs,
            chrome: version.Browser,
            extraits: infos.extraits
        }, null, 2));

        // 6. Capture pleine page : on élargit la vue aux dimensions du document,
        //    puis on demande une capture au-delà du viewport.
        const { contentSize } = await env('Page.getLayoutMetrics');
        await env('Emulation.setDeviceMetricsOverride', {
            width: Math.max(1, Math.ceil(contentSize.width)),
            height: Math.max(1, Math.ceil(contentSize.height)),
            deviceScaleFactor: 1,
            mobile: false
        });
        const capture = await env('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
            captureBeyondViewport: true
        });
        await env('Emulation.clearDeviceMetricsOverride');
        ecrire('page.png', Buffer.from(capture.data, 'base64'));

        console.log(`  · artefacts : 6 fichiers — ${journal.length} entrées console, ${reseau.size} requêtes, ${echecs.length} échecs`);
    } catch (e) {
        console.error('Échec du rendu :', e.message);
        throw e;
    } finally {
        // Nettoyage systématique : ni WebSocket ni Chrome orphelin.
        try { if (ws) ws.close(); } catch (e) { /* ignoré */ }
        try { chrome.kill(); } catch (e) { /* ignoré */ }
    }
}

// ------------------------------------------------------------
// Entrée du script : une exécution, code de sortie non nul si échec.
// ------------------------------------------------------------
principal().catch((e) => {
    console.error(e.stack || e.message);
    process.exitCode = 1;
});

