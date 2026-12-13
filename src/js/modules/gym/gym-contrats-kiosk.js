// src/js/modules/gym/gym-contrats-kiosk.js
// Kiosk élève du module « Gym – Contrats ».
// Flux : numéro personnel → figure → niveau réussi → confirmation → relais.
// 100 % anonyme côté Firebase (code uniquement). Aucune donnée nominative.
//
// Contrairement à l'escalade, il n'y a NI note NI « x/3 » : on enregistre le
// MEILLEUR niveau réalisé (1 réussite suffit). Les six figures sont accessibles
// librement (réglable par le professeur via `deblocage`).

import { listenContratsConfig, listenContratsEvaluations, addContratsEvaluation } from './gym-contrats-firebase.js';
import { db, ref, onValue } from '../../core/firebase-service.js';
import { creerIdEvaluation, encoderEvaluation } from '../../services/qr-evaluation.js';
import { niveauAtteint, figureDebloquee, RANG_MAX, evaluationGymnaste } from './gym-contrats-core.js';
import { NIVEAUX_GYM, construireConfigContratsDefaut } from './gym-contrats-config.js';
import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';

let currentClasse = '';
let currentCode = '';
let currentConfig = null;
let currentFigure = null;
let configListener = null;
let evaluationsListener = null;
let mesEvaluations = {};
let ecranCourant = 'numero';
let dernierEnvoi = null;
let resultatSecours = null;

// ============================================================
// TRANSPORT « DEUX VITESSES » — ÉTAT DU RÉSEAU
// ============================================================
let enLigne = (typeof navigator === 'undefined' || navigator.onLine !== false);
let ecouteConnexionDemarree = false;

function demarrerEcouteConnexion() {
    if (ecouteConnexionDemarree) return;
    ecouteConnexionDemarree = true;

    try {
        onValue(ref(db, '.info/connected'), (snap) => {
            enLigne = snap.val() === true;
            majBandeauReseau();
        });
    } catch (e) {
        console.warn('[Gym] Suivi de connexion indisponible', e);
    }

    window.addEventListener('online', () => { enLigne = true; majBandeauReseau(); });
    window.addEventListener('offline', () => { enLigne = false; majBandeauReseau(); });
}

function majBandeauReseau() {
    const el = document.getElementById('gym-reseau');
    if (!el) return;
    el.textContent = enLigne ? '🟢 En ligne' : '🟠 Hors ligne — le niveau passera par le QR code';
    el.className = enLigne
        ? 'text-[11px] font-black uppercase text-emerald-600 text-center'
        : 'text-[11px] font-black uppercase text-amber-600 text-center';
}

// ============================================================
// INITIALISATION
// ============================================================
export function initContratsKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentFigure = null;
    dernierEnvoi = null;
    resultatSecours = null;
    mesEvaluations = {};

    currentConfig = construireConfigContratsDefaut();
    afficherSaisieNumero();

    demarrerEcouteConnexion();
    majBandeauReseau();

    if (configListener) configListener();
    configListener = listenContratsConfig(classe, (data) => {
        const roles = (data && Array.isArray(data.roles)) ? data.roles : [];
        currentConfig = roles.length > 0 ? data : construireConfigContratsDefaut();
        if (ecranCourant === 'figures') afficherFigures();
        else if (ecranCourant === 'niveaux' && currentFigure) afficherNiveaux();
    });

    if (evaluationsListener) evaluationsListener();
    evaluationsListener = listenContratsEvaluations(classe, (data) => {
        mesEvaluations = data || {};
        if (ecranCourant === 'figures') afficherFigures();
        else if (ecranCourant === 'niveaux' && currentFigure) afficherNiveaux();
    });
}

export function cleanupContratsKiosk() {
    if (configListener) { configListener(); configListener = null; }
    if (evaluationsListener) { evaluationsListener(); evaluationsListener = null; }
    currentClasse = '';
    currentCode = '';
    currentFigure = null;
    mesEvaluations = {};
    dernierEnvoi = null;
    resultatSecours = null;
    ecranCourant = 'numero';
}

// ============================================================
// HELPERS DOM
// ============================================================
function getContainer() {
    let el = document.getElementById('gym-contrats-module');
    if (!el) {
        el = document.createElement('div');
        el.id = 'gym-contrats-module';
        el.className = 'space-y-4';
        const screen = document.getElementById('activity-screen');
        if (screen) screen.appendChild(el);
    }
    return el;
}

function viderContainer() {
    const el = getContainer();
    el.innerHTML = '';
    return el;
}

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function texteLisible(couleur) {
    const hex = String(couleur || '').replace('#', '');
    if (hex.length < 6) return '#ffffff';
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#ffffff' : '#0f172a';
}

// Le rôle « gymnaste » (actif) de la config, ou sa version par défaut.
function gymnaste() {
    const roles = (currentConfig?.roles || []).filter(r => r && r.actif);
    return roles.find(r => r.id === 'gymnaste') || construireConfigContratsDefaut().roles[0];
}

function figures() {
    return gymnaste().contrats || [];
}

// Évaluations du numéro courant uniquement (objet { id: ev }).
function evaluationsDuCode() {
    const out = {};
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (ev && ev.code === currentCode) out[ev.id] = ev;
    });
    return out;
}

function niveauLabel(rang) {
    const n = NIVEAUX_GYM.find(x => x.rang === rang);
    return n ? n.label : `Niveau ${rang}`;
}

function niveauCouleur(rang) {
    const n = NIVEAUX_GYM.find(x => x.rang === rang);
    return n ? n.couleur : '#64748b';
}

// ============================================================
// ÉCRAN 1 — SAISIE DU NUMÉRO PERSONNEL
// ============================================================
function afficherSaisieNumero() {
    ecranCourant = 'numero';
    currentFigure = null;
    const container = viderContainer();
    afficherPaveCode(container, {
        titre: 'Entre ton numéro personnel',
        sousTitre: 'Le même numéro qu’au mur, pour retrouver ta progression.',
        emoji: '🤸',
        maxLength: 4,
        prefixe: 'gym',
        onValider: (code) => {
            currentCode = String(code || '');
            afficherFigures();
        },
        onQuitter: (typeof window.resetToLogin === 'function') ? window.resetToLogin : null,
        labelQuitter: '← Quitter'
    });
}

// ============================================================
// ÉCRAN 2 — LES SIX FIGURES
// ============================================================
function afficherFigures() {
    ecranCourant = 'figures';
    currentFigure = null;
    const container = viderContainer();
    const evs = evaluationsDuCode();
    const liste = figures();
    const deblocage = currentConfig?.deblocage || 'libre';

    const cartes = liste.map((f, i) => {
        const atteint = niveauAtteint(evs, f.id);
        const ouvert = figureDebloquee(evs, liste, i, deblocage);

        if (!ouvert) {
            return `
                <div class="bg-slate-100 p-4 rounded-2xl border border-slate-200 opacity-70">
                    <div class="flex items-center gap-3">
                        <div class="text-4xl w-12 text-center">🔒</div>
                        <div class="flex-1">
                            <p class="text-lg font-black text-slate-400">${echapper(f.titre)}</p>
                            <p class="text-[11px] font-bold text-slate-400">Termine le niveau demandé sur la figure précédente.</p>
                        </div>
                    </div>
                </div>`;
        }

        const visuel = atteint > 0
            ? `<div class="shrink-0 w-14 h-14 rounded-2xl flex items-center justify-center text-white text-xs font-black leading-tight text-center" style="background:${niveauCouleur(atteint)}">${niveauLabel(atteint)}</div>`
            : `<div class="shrink-0 w-14 h-14 rounded-2xl bg-slate-200 flex items-center justify-center text-2xl">${f.emoji || '🤸'}</div>`;

        const progression = atteint > 0
            ? `<span class="text-[11px] font-bold" style="color:${niveauCouleur(atteint)}">${niveauLabel(atteint)} · ${atteint}/${RANG_MAX}</span>`
            : `<span class="text-[11px] font-bold text-slate-400">À découvrir</span>`;

        return `
            <button onclick="window.gymFigure('${f.id}')"
                    class="w-full bg-white p-4 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                <div class="flex items-center gap-3">
                    ${visuel}
                    <div class="flex-1 min-w-0">
                        <p class="text-lg font-black text-blue-600 leading-tight">${echapper(f.titre)}</p>
                        ${f.famille ? `<p class="text-[11px] font-bold uppercase text-slate-400">${echapper(f.famille)}</p>` : ''}
                        <div class="mt-1">${progression}</div>
                    </div>
                    <div class="text-slate-400">➡️</div>
                </div>
            </button>`;
    }).join('');

    container.innerHTML = `
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-2">Numéro <span class="text-blue-600">${echapper(currentCode)}</span></p>
            <h2 class="text-xl font-black text-blue-600">Choisis ta figure 🤸</h2>
            <p class="text-xs text-slate-500 mb-1">Montre ton meilleur élément : un niveau réussi compte aussitôt.</p>
        </div>
        <div class="space-y-2">${cartes}</div>
        <button onclick="window.gymEleveSuivant()" class="w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">🔄 Élève suivant</button>
        <button onclick="window.gymQuitter()" class="w-full bg-slate-200 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">← Quitter</button>
    `;
}

// ============================================================
// ÉCRAN 3 — LES QUATRE NIVEAUX D'UNE FIGURE
// ============================================================
function afficherNiveaux() {
    ecranCourant = 'niveaux';
    const container = viderContainer();
    const f = currentFigure;
    if (!f) { afficherFigures(); return; }

    const evs = evaluationsDuCode();
    const atteint = niveauAtteint(evs, f.id);

    const lignes = (f.niveaux || [])
        .slice()
        .sort((a, b) => (a.rang || 0) - (b.rang || 0))
        .map(n => {
            const rang = parseInt(n.rang, 10) || 0;
            const fait = rang > 0 && rang <= atteint;
            const couleur = n.couleur || niveauCouleur(rang);
            const visuel = n.image
                ? `<img src="${echapper(n.image)}" alt="${echapper(n.label)}" class="w-full rounded-xl border border-slate-200 mt-2">`
                : '';

            return `
                <button onclick="window.gymValider(${rang})"
                        class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                    <div class="flex items-center gap-2">
                        <span class="text-[11px] font-black px-2 py-0.5 rounded-full text-white" style="background:${couleur}">${n.label || niveauLabel(rang)}</span>
                        <span class="text-xs font-black text-slate-700 flex-1">${echapper(n.detail || '')}</span>
                        <span class="text-sm font-black ${fait ? 'text-emerald-600' : 'text-blue-600'}">${fait ? '✅ Atteint' : '🎯 Valider'}</span>
                    </div>
                    ${visuel}
                </button>`;
        }).join('');

    container.innerHTML = `
        <button onclick="window.gymRetourFigures()" class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 shadow-sm">
            <span class="text-slate-500 font-black text-sm">← Toutes les figures</span>
        </button>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <div class="flex items-center gap-3 mb-2">
                <div class="text-4xl w-12 text-center">${f.emoji || '🤸'}</div>
                <div>
                    <h2 class="text-xl font-black text-blue-600 leading-tight">${echapper(f.titre)}</h2>
                    <p class="text-[11px] font-black uppercase text-slate-400">Ton meilleur : <span style="color:${atteint > 0 ? '#059669' : '#64748b'}">${atteint > 0 ? niveauLabel(atteint) + ' (' + atteint + '/' + RANG_MAX + ')' : 'pas encore'}</span></p>
                </div>
            </div>
            ${f.consigne ? `<p class="text-xs text-slate-600 leading-snug">${echapper(f.consigne)}</p>` : ''}
        </div>
        <p class="text-[11px] font-black uppercase text-slate-500 px-1">Touche le niveau que tu viens de réussir :</p>
        <div class="space-y-2">${lignes}</div>
    `;
}

// ============================================================
// VALIDATION D'UN NIVEAU
// ============================================================
function figureSuivante(f) {
    const liste = figures();
    const idx = liste.findIndex(c => c.id === f.id);
    if (idx < 0 || idx + 1 >= liste.length) return null;
    return liste[idx + 1];
}

function validerNiveau(rang) {
    const f = currentFigure;
    if (!f) return;
    const rangNum = Math.min(RANG_MAX, Math.max(1, parseInt(rang, 10) || 1));

    const data = {
        id: creerIdEvaluation(),
        ...evaluationGymnaste({
            code: currentCode,
            figure: f.id,
            rang: rangNum,
            seance: currentConfig?.seance || 1
        })
    };

    // L'identifiant part AUSSI dans le QR : rejouer la même évaluation réécrit
    // le même nœud (aucun doublon dans la progression).
    const envoi = addContratsEvaluation(currentClasse, data);
    dernierEnvoi = { figure: f, rang: rangNum };

    if (!enLigne) {
        envoi.catch((err) => console.warn('[Gym] Envoi différé (hors ligne)', err));
        afficherSecoursQR(data);
        return;
    }

    envoi
        .then(() => afficherConfirmation())
        .catch(err => {
            console.error('[Gym] Envoi Firebase refusé', err);
            afficherSecoursQR(data);
        });
}

// ============================================================
// ÉCRAN 4 — CONFIRMATION
// ============================================================
function afficherConfirmation() {
    ecranCourant = 'confirmation';
    const container = viderContainer();
    const f = currentFigure;
    const envoi = dernierEnvoi;
    if (!f || !envoi) { afficherFigures(); return; }

    const evs = evaluationsDuCode();
    const meilleur = niveauAtteint(evs, f.id);
    const labelAtteint = niveauLabel(envoi.rang);
    const suivant = figureSuivante(f);

    const boutonSuivant = suivant
        ? `<button onclick="window.gymFigure('${suivant.id}')" class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">➡️ Figure suivante : ${echapper(suivant.titre)}</button>`
        : `<p class="text-emerald-600 text-sm font-black mb-3">🏆 Tu as parcouru les six figures, bravo !</p>`;

    container.innerHTML = `
        <div class="bg-white p-5 rounded-2xl border-2 border-emerald-500 text-center">
            <div class="text-6xl mb-3">🎉</div>
            <h2 class="text-2xl font-black text-blue-600 mb-2">Niveau ${echapper(labelAtteint)} atteint !</h2>
            <p class="text-slate-600 text-sm mb-3">
                Bravo, sur « <b>${echapper(f.titre)}</b> » tu viens de valider le niveau
                <b style="color:${niveauCouleur(envoi.rang)}">${echapper(labelAtteint)}</b>.
            </p>
            <p class="text-slate-500 text-xs mb-4">
                Ton meilleur niveau sur cette figure : <b>${echapper(niveauLabel(meilleur))}</b> (${meilleur}/${RANG_MAX}).
            </p>
            ${boutonSuivant}
            <button onclick="window.gymFigure('${f.id}')" class="mt-3 w-full bg-amber-500 py-3 rounded-2xl font-black text-white text-sm active:scale-95">🔁 Autre niveau de cette figure</button>
            <button onclick="window.gymRetourFigures()" class="mt-3 w-full bg-white border border-slate-300 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">🤸 Toutes les figures</button>
            <button onclick="window.gymEleveSuivant()" class="mt-3 w-full bg-blue-600 py-3 rounded-2xl font-black text-white text-sm active:scale-95">🔄 Élève suivant</button>
            <button onclick="window.gymQuitter()" class="mt-3 w-full bg-slate-200 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">← Quitter</button>
        </div>
    `;
}

// ============================================================
// SECOURS — QR CODE LU PAR LE TÉLÉPHONE « VEILLEUR »
// ============================================================
function dessinerQRCode(conteneur, texte) {
    if (!conteneur) return false;
    conteneur.innerHTML = '';
    if (typeof window.QRCode === 'undefined') return false;
    try {
        new QRCode(conteneur, {
            text: texte,
            width: 264,
            height: 264,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
        return true;
    } catch (e) {
        console.error('[Gym] Rendu du QR impossible', e);
        return false;
    }
}

function afficherSecoursQR(data) {
    ecranCourant = 'secours';
    const container = viderContainer();

    const payload = encoderEvaluation({
        ...data,
        classe: currentClasse,
        profCode: localStorage.getItem('eps_arena_profCode') || ''
    });

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border-2 border-amber-500 text-center">
            <p class="text-[11px] font-black uppercase text-amber-600 mb-1">Pas de réseau — passage par QR</p>
            <h2 class="text-xl font-black text-white mb-1">📤 Fais scanner ce code</h2>
            <p class="text-xs text-slate-400 mb-3">Le professeur le scanne avec son téléphone : ton niveau sera enregistré dès que le réseau revient.</p>
            <div id="qr-secours" class="bg-white p-3 rounded-2xl inline-block mx-auto"></div>
            <p class="text-[11px] text-slate-400 mt-3">Numéro <span class="text-yellow-400 font-black">${echapper(currentCode)}</span> · ✅ niveau enregistré</p>
            <details class="mt-3 text-left">
                <summary class="text-[11px] font-black uppercase text-slate-500 cursor-pointer">Le scanner ne marche pas ?</summary>
                <textarea readonly rows="4" class="mt-2 w-full bg-slate-900 border border-slate-600 rounded-lg p-2 text-[10px] font-mono text-slate-300">${echapper(payload)}</textarea>
            </details>
            <button onclick="window.gymSecoursContinue()" class="mt-4 w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">✅ C'est scanné — continuer</button>
            <button onclick="window.gymRetourFigures()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de figure</button>
        </div>
    `;

    const zoneQR = document.getElementById('qr-secours');
    if (dessinerQRCode(zoneQR, payload)) return;

    // Librairie absente (première visite hors ligne) : on tente de la charger.
    if (typeof window.QRCode === 'undefined') {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js';
        script.async = true;
        script.onload = () => {
            if (ecranCourant === 'secours') {
                const cible = document.getElementById('qr-secours');
                if (cible) dessinerQRCode(cible, payload);
            }
        };
        document.head.appendChild(script);
    }
}

// ============================================================
// PONT VERS LES BOUTONS (onclick inline)
// ============================================================
window.gymFigure = (id) => {
    currentFigure = figures().find(f => f.id === id) || null;
    if (currentFigure) afficherNiveaux();
    else afficherFigures();
};
window.gymRetourFigures = () => afficherFigures();
window.gymValider = (rang) => validerNiveau(rang);
window.gymEleveSuivant = () => { currentCode = ''; afficherSaisieNumero(); };
window.gymQuitter = () => { if (typeof window.resetToLogin === 'function') window.resetToLogin(); };
window.gymSecoursContinue = () => afficherConfirmation();
