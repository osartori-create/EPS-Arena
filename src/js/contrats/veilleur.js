// src/js/contrats/veilleur.js
// Téléphone « veilleur » du module Contrats escalade.
//
// Pendant que les kiosks tournent au mur, ce téléphone (branché, écran allumé)
// scanne les QR codes qu'ils affichent quand Firebase ne répond plus. Chaque
// contrat scanné est stocké dans IndexedDB — il survit à un rafraîchissement,
// à une coupure de batterie ou à une perte de réseau — puis rejoué vers
// Firebase dès que la connexion revient.
//
// ⚠️ Idempotence : une évaluation porte un `id` généré par le kiosk. Firebase
// la range sous ce même id, donc un QR scanné deux fois (ou déjà reçu en ligne)
// ne crée jamais de doublon.
//
// ⚠️ HTTPS : `getUserMedia` (caméra) et le service worker exigent un contexte
// sécurisé. GitLab Pages est en HTTPS ; une IP de LAN en http:// ne donnera
// PAS accès à la caméra.

import { db, ref, onValue } from '../core/firebase-service.js';
import { preparerSessionGroupe } from '../core/groupe-session.js';
import { addContratsEvaluation } from '../modules/escalade/escalade-contrats-firebase.js';
import { decoderEvaluation, estPayloadEvaluation, resumerEvaluation } from '../services/qr-evaluation.js';
import {
    ajouterEvaluationCollectee,
    compterEvaluationsCollectees,
    listerEvaluationsCollectees,
    marquerEvaluationEnvoyee,
    viderFileAttente,
    STATUT_ENVOYEE
} from '../services/file-attente-veilleur.js';

const DELAI_ANTI_REBOND_MS = 4000;

let fluxCamera = null;
let verrouEcran = null;
let enLecture = false;
let detecteurNatif = null;
let canvasScan = null;
let audioCtx = null;

let enLigne = (typeof navigator === 'undefined' || navigator.onLine !== false);
let dernierTexte = '';
let dernierTexteLe = 0;
let resyncEnCours = false;

// ============================================================
// POINT D'ENTRÉE
// ============================================================
export function initVeilleurPage() {
    brancherBoutons();
    ecouterConnexion();
    rafraichir();
    preparerSessionGroupe();

    // Le verrou d'écran est relâché dès que l'onglet passe en arrière-plan :
    // il faut le redemander au retour, sinon le téléphone se remet en veille.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && enLecture && !verrouEcran) {
            demanderVerrouEcran();
        }
    });
}

function brancherBoutons() {
    brancher('btnCamera', basculerCamera);
    brancher('btnResync', () => renvoyerEnAttente());
    brancher('btnExport', exporterJSON);
    brancher('btnManuel', ajouterSaisieManuelle);
    brancher('btnVider', viderLaFile);
}

function brancher(id, action) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', action);
}

// ============================================================
// CONNEXION (même source de vérité que le kiosk)
// ============================================================
function ecouterConnexion() {
    try {
        onValue(ref(db, '.info/connected'), (snap) => {
            enLigne = snap.val() === true;
            majIndicateurConnexion();
            if (enLigne) renvoyerEnAttente({ silencieux: true });
        });
    } catch (e) {
        console.warn('[Veilleur] Suivi de connexion indisponible', e);
    }

    window.addEventListener('online', () => { enLigne = true; majIndicateurConnexion(); });
    window.addEventListener('offline', () => { enLigne = false; majIndicateurConnexion(); });
}

function majIndicateurConnexion() {
    const dot = document.getElementById('connDot');
    const label = document.getElementById('connLabel');
    if (dot) dot.className = enLigne ? 'w-3 h-3 rounded-full bg-emerald-500' : 'w-3 h-3 rounded-full bg-amber-500';
    if (label) label.textContent = enLigne ? 'En ligne' : 'Hors ligne';
}

// ============================================================
// COMPTEURS ET FILE D'ATTENTE
// ============================================================
async function rafraichir() {
    let compteurs = { total: 0, enAttente: 0, envoyees: 0 };
    let entrees = [];
    try {
        compteurs = await compterEvaluationsCollectees();
        entrees = await listerEvaluationsCollectees();
    } catch (e) {
        console.warn('[Veilleur] Lecture de la file impossible', e);
    }

    setTexte('compteurTotal', compteurs.total);
    setTexte('compteurAttente', compteurs.enAttente);
    setTexte('compteurEnvoyees', compteurs.envoyees);

    afficherListe(entrees.filter(e => e.statut !== STATUT_ENVOYEE));
}

function afficherListe(entrees) {
    const liste = document.getElementById('listeAttente');
    const vide = document.getElementById('listeVide');
    if (!liste) return;

    const recentes = [...entrees].reverse().slice(0, 30);

    liste.innerHTML = recentes.map(e => `
        <li class="flex items-center justify-between gap-2 bg-slate-900 rounded-lg px-2 py-1.5">
            <span class="text-[11px] font-bold text-slate-700 truncate">${echapper(resumerEvaluation(e.evaluation))}</span>
            <span class="text-[10px] font-black uppercase text-amber-600 shrink-0">${echapper(e.evaluation?.classe || '?')}</span>
        </li>
    `).join('');

    if (vide) vide.classList.toggle('hidden', recentes.length > 0);
}

function setTexte(id, valeur) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(valeur);
}

function notifier(message, ton = 'info') {
    const el = document.getElementById('veilleurStatut');
    if (!el) return;
    el.textContent = message;
    const couleurs = { ok: 'text-emerald-600', erreur: 'text-red-600', info: 'text-slate-400' };
    el.className = `text-xs text-center mt-3 mb-3 ${couleurs[ton] || couleurs.info}`;
}

function afficherDernierScan(evaluation) {
    const bloc = document.getElementById('dernierScan');
    const texte = document.getElementById('dernierScanTexte');
    if (texte) texte.textContent = resumerEvaluation(evaluation);
    if (bloc) bloc.classList.remove('hidden');
}

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ============================================================
// CAMÉRA
// ============================================================
async function basculerCamera() {
    if (fluxCamera) {
        arreterCamera();
        return;
    }
    await demarrerCamera();
}

async function demarrerCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        notifier('❌ Ce navigateur ne donne pas accès à la caméra (HTTPS obligatoire).', 'erreur');
        return;
    }

    try {
        fluxCamera = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
            audio: false
        });
    } catch (e) {
        console.error('[Veilleur] Caméra refusée', e);
        notifier('❌ Caméra refusée. Autorise l’accès puis réessaie (page en HTTPS).', 'erreur');
        fluxCamera = null;
        return;
    }

    const video = document.getElementById('veilleur-video');
    if (video) {
        video.srcObject = fluxCamera;
        try { await video.play(); } catch (e) { /* autoplay muet : OK */ }
    }

    const cadre = document.getElementById('veilleur-cadre');
    if (cadre) { cadre.classList.remove('hidden'); cadre.classList.add('flex'); }

    const btn = document.getElementById('btnCamera');
    if (btn) {
        btn.textContent = '⏹ Arrêter la caméra';
        btn.className = 'w-full bg-amber-600 py-4 rounded-2xl text-lg font-black uppercase text-white active:scale-95';
    }

    detecteurNatif = await initialiserDetecteurNatif();
    enLecture = true;
    await demanderVerrouEcran();

    notifier(detecteurNatif ? '🔎 Scan en cours (décodage natif).' : '🔎 Scan en cours (jsQR).');
    bouclerScan();
}

function arreterCamera() {
    enLecture = false;

    if (fluxCamera) {
        fluxCamera.getTracks().forEach(piste => { try { piste.stop(); } catch (e) { /* noop */ } });
        fluxCamera = null;
    }

    const video = document.getElementById('veilleur-video');
    if (video) video.srcObject = null;

    const cadre = document.getElementById('veilleur-cadre');
    if (cadre) { cadre.classList.add('hidden'); cadre.classList.remove('flex'); }

    const btn = document.getElementById('btnCamera');
    if (btn) {
        btn.textContent = '📷 Activer la caméra';
        btn.className = 'w-full bg-emerald-600 py-4 rounded-2xl text-lg font-black uppercase text-white active:scale-95';
    }

    libererVerrouEcran();
    notifier('Caméra éteinte.');
}

// Écran maintenu allumé : sans ça, Android coupe l'écran (et parfois le Wi-Fi)
// au bout de 30 s — le téléphone veilleur devenait inutile au bout d'une minute.
async function demanderVerrouEcran() {
    if (!('wakeLock' in navigator)) return;
    try {
        verrouEcran = await navigator.wakeLock.request('screen');
        verrouEcran.addEventListener('release', () => { verrouEcran = null; });
    } catch (e) {
        console.warn('[Veilleur] Verrou d’écran refusé', e);
    }
}

function libererVerrouEcran() {
    try { if (verrouEcran) verrouEcran.release(); } catch (e) { /* noop */ }
    verrouEcran = null;
}

// ============================================================
// DÉCODAGE
// ============================================================
async function initialiserDetecteurNatif() {
    if (!('BarcodeDetector' in window)) return null;
    try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (!formats.includes('qr_code')) return null;
        return new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch (e) {
        return null;
    }
}

async function bouclerScan() {
    if (!enLecture) return;

    const video = document.getElementById('veilleur-video');
    let texte = null;

    try {
        texte = await lireTexteQR(video);
    } catch (e) {
        // Une image ratée (changement de luminosité, flux en cours d'init)
        // n'a rien d'anormal : on retente au tour suivant.
    }

    if (texte) traiterTexte(texte);

    // 180 ms : réactif pour l'élève au mur, assez économe pour une séance.
    setTimeout(bouclerScan, 180);
}

async function lireTexteQR(video) {
    if (!video || video.readyState < 2 || !video.videoWidth) return null;

    if (detecteurNatif) {
        const codes = await detecteurNatif.detect(video);
        const qr = codes.find(c => c.rawValue);
        return qr ? qr.rawValue : null;
    }

    return lireTexteAvecJsQR(video);
}

function lireTexteAvecJsQR(video) {
    if (typeof window.jsQR !== 'function') return null;

    // Résolution réduite : jsQR scanne plus vite, et un QR de kiosk reste
    // parfaitement lisible à 720 px de large.
    const largeur = Math.min(video.videoWidth, 720);
    const hauteur = Math.round(largeur * (video.videoHeight / video.videoWidth));

    if (!canvasScan) canvasScan = document.createElement('canvas');
    if (canvasScan.width !== largeur || canvasScan.height !== hauteur) {
        canvasScan.width = largeur;
        canvasScan.height = hauteur;
    }

    const ctx = canvasScan.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, largeur, hauteur);
    const image = ctx.getImageData(0, 0, largeur, hauteur);
    const resultat = window.jsQR(image.data, largeur, hauteur, { inversionAttempts: 'attemptBoth' });

    return resultat ? resultat.data : null;
}

// ============================================================
// TRAITEMENT D'UN SCAN
// ============================================================
function traiterTexte(texte) {
    const brut = String(texte || '').trim();
    if (!brut) return;

    // Un QR de la liste des classes, une URL de kiosk… : on l'ignore en
    // silence, l'élève a le droit de présenter le mauvais QR.
    if (!estPayloadEvaluation(brut)) return;

    const maintenant = Date.now();
    if (brut === dernierTexte && maintenant - dernierTexteLe < DELAI_ANTI_REBOND_MS) return;

    dernierTexte = brut;
    dernierTexteLe = maintenant;

    const decode = decoderEvaluation(brut);
    if (!decode.ok) {
        notifier(`⚠️ ${decode.raison}`, 'erreur');
        return;
    }

    enregistrerEvaluation(decode.evaluation);
}

async function enregistrerEvaluation(evaluation) {
    try {
        const { ajoutee } = await ajouterEvaluationCollectee(evaluation);
        if (!ajoutee) {
            notifier(`↩️ Déjà collecté : ${resumerEvaluation(evaluation)}`);
            return;
        }

        afficherDernierScan(evaluation);
        notifier(`✅ ${resumerEvaluation(evaluation)}`, 'ok');
        bip();
        vibrer();
        await rafraichir();
    } catch (e) {
        console.error('[Veilleur] Stockage local impossible', e);
        notifier('❌ Stockage local impossible sur ce téléphone.', 'erreur');
    }
}

async function ajouterSaisieManuelle() {
    const zone = document.getElementById('veilleurManuel');
    const texte = zone ? zone.value.trim() : '';
    if (!texte) return;

    // La saisie manuelle ne doit pas être bloquée par l'anti-rebond du scan :
    // le professeur veut parfois rejouer exactement le même contrat.
    dernierTexte = '';
    traiterTexte(texte);

    if (zone) zone.value = '';
}

// ============================================================
// RENVOI VERS FIREBASE
// ============================================================
async function renvoyerEnAttente(options = {}) {
    const silencieux = options.silencieux === true;

    // Deux renvois simultanés écriraient deux fois la même chose : inutile.
    if (resyncEnCours) return;

    if (!enLigne) {
        if (!silencieux) notifier('🟠 Hors ligne : le renvoi attendra le réseau.', 'erreur');
        return;
    }

    resyncEnCours = true;
    try {
        const toutes = await listerEvaluationsCollectees();
        const attente = toutes.filter(e => e.statut !== STATUT_ENVOYEE);

        if (attente.length === 0) {
            if (!silencieux) notifier('Rien à renvoyer : la file est vide.');
            return;
        }

        let envoyees = 0;
        for (const enregistrement of attente) {
            if (!enLigne) break;

            try {
                await rejouerEvaluation(enregistrement.evaluation);
                // `set()` résout dès l'écriture locale, pas après l'accusé de
                // réception de Firebase : si le canal est retombé entre-temps,
                // on laisse l'évaluation en attente plutôt que de mentir.
                if (!enLigne) break;
                await marquerEvaluationEnvoyee(enregistrement.id);
                envoyees += 1;
                notifier(`📡 ${envoyees}/${attente.length} renvoyé(s)…`);
            } catch (e) {
                console.warn('[Veilleur] Renvoi impossible', enregistrement.id, e);
                break;
            }
        }

        await rafraichir();

        if (envoyees === attente.length) {
            notifier(`✅ ${envoyees} contrat(s) transmis à Firebase.`, 'ok');
        } else {
            notifier(`⚠️ ${envoyees}/${attente.length} transmis — le reste attend le réseau.`, 'erreur');
        }
    } finally {
        resyncEnCours = false;
    }
}

async function rejouerEvaluation(evaluation) {
    const classe = evaluation?.classe || classeParDefaut();
    if (!classe) throw new Error('Classe inconnue : renseigne la classe par défaut.');

    // Le chemin Firebase est construit à partir de `eps_arena_profCode` lu dans
    // localStorage au moment de l'écriture : on positionne celui du QR, puis on
    // restaure la valeur du téléphone (le veilleur n'est pas un kiosk).
    const profActuel = localStorage.getItem('eps_arena_profCode');
    try {
        if (evaluation.profCode) {
            // Pas de majuscules : un uid Firebase y est sensible.
            localStorage.setItem('eps_arena_profCode', String(evaluation.profCode).trim());
        }
        await addContratsEvaluation(classe, evaluation);
    } finally {
        if (profActuel === null) localStorage.removeItem('eps_arena_profCode');
        else localStorage.setItem('eps_arena_profCode', profActuel);
    }
}

function classeParDefaut() {
    const el = document.getElementById('veilleurClasse');
    return el ? el.value.trim() : '';
}

// ============================================================
// OUTILS — VIDAGE, EXPORT, RETOURS SENSORIELS
// ============================================================
async function viderLaFile() {
    if (!window.confirm('Vider la file ? Les contrats non renvoyés seront PERDUS.')) return;

    try {
        await viderFileAttente();
        document.getElementById('dernierScan')?.classList.add('hidden');
        await rafraichir();
        notifier('File vidée.');
    } catch (e) {
        console.error('[Veilleur] Vidage impossible', e);
        notifier('❌ Vidage impossible.', 'erreur');
    }
}

// Filet de sécurité : si Firebase reste injoignable en fin de séance, le
// professeur peut sortir les contrats du téléphone et les traiter à la main.
async function exporterJSON() {
    let tout = [];
    try {
        tout = await listerEvaluationsCollectees();
    } catch (e) {
        notifier('❌ Lecture de la file impossible.', 'erreur');
        return;
    }

    if (tout.length === 0) {
        notifier('Rien à exporter : la file est vide.');
        return;
    }

    const contenu = JSON.stringify(tout.map(e => ({
        ...e.evaluation,
        statut: e.statut,
        collecteLe: e.collecteLe,
        envoyeLe: e.envoyeeLe || null
    })), null, 2);

    const blob = new Blob([contenu], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `contrats-veilleur-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    notifier(`⤓ ${tout.length} évaluation(s) exportée(s).`, 'ok');
}

// Bip court : le professeur n'a pas les yeux sur l'écran quand il scanne.
function bip() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        audioCtx = audioCtx || new AudioCtx();
        if (audioCtx.state === 'suspended') audioCtx.resume();

        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const t = audioCtx.currentTime;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        gain.gain.setValueAtTime(0.07, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.17);
    } catch (e) {
        // Pas de son (politique d'autoplay) : la vibration et l'écran suffisent.
    }
}

function vibrer() {
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { /* noop */ }
}
