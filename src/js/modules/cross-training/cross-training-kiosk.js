// src/js/modules/cross-training/cross-training-kiosk.js
// Kiosk élève du module « Cross Training ».
// Flux : numéro → FICHE NUMÉRIQUE de l'activité en cours (une ligne par
// exercice de la leçon : niveau + REP + NO REP, et le temps du WOD) →
// confirmation → relais Firebase (ou QR de secours hors ligne). « ← Mes rôles »
// ouvre les rôles : athlète (mouvement → niveau atteint) / juge, préparateur
// (palier atteint) / évaluation WOD → note /20.
// Le numéro et les niveaux réussis peuvent aussi venir de la FICHE PAPIER
// À CASES lue par la caméra (cross-training-scan.js) : une bande « athlète »
// porte une ligne par exercice de la leçon (niveau + REP + NO REP) et le temps
// du WOD, donc plusieurs validations d'un seul scan (mêmes écritures que la
// fiche numérique, qui reste disponible sans papier).
// 100 % anonyme côté Firebase (code uniquement).

import { listenContratsConfig, listenContratsEvaluations, addContratsEvaluation } from './cross-training-firebase.js';
import { db, ref, onValue } from '../../core/firebase-service.js';
import { creerIdEvaluation, encoderEvaluation } from '../../services/qr-evaluation.js';
import { niveauAtteint, scoreChaine, RANG_MAX, evaluationNiveau, evaluationWod } from './cross-training-core.js';
import { NIVEAUX_CROSS, FAMILLES, PALIERS_JUGE, PALIERS_PREPA, construireConfigContratsDefaut } from './cross-training-config.js';
import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';
import { ouvrirScanFiche, fermerScanFiche } from './cross-training-scan.js';
import { formaterTemps, NUMERO_MAX } from './cross-training-fiche.js';
import {
    creerFicheVerification, resultatVierge, rafraichirSaisie,
    controleSaisie, validationsChoisies
} from './cross-training-verif.js';

let currentClasse = '';
let currentCode = '';
let currentConfig = null;
let currentRole = '';
let currentMouvement = null;
let currentContrat = null;
let configListener = null;
let evaluationsListener = null;
let mesEvaluations = {};
let ecranCourant = 'numero';
let dernierEnvoi = null;
// Fiche NUMÉRIQUE (kiosk sans fiche papier) : résultat vierge de la forme de
// lireFiche(), tenu à jour par l'écran « activité en cours », et le rendu de
// creerFicheVerification (mode 'saisie') qui l'affiche.
let resultatSaisie = null;
let ficheSaisie = null;
// Secours QR d'une fiche scannée : plusieurs évaluations présentées à la suite.
let secoursListe = [];
let secoursIndex = 0;

// État du réseau (transport « deux vitesses »).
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
        console.warn('[Cross-training] Suivi de connexion indisponible', e);
    }
    window.addEventListener('online', () => { enLigne = true; majBandeauReseau(); });
    window.addEventListener('offline', () => { enLigne = false; majBandeauReseau(); });
}

function majBandeauReseau() {
    const el = document.getElementById('ct-reseau');
    if (!el) return;
    el.textContent = enLigne ? '🟢 En ligne' : '🟠 Hors ligne — le résultat passera par le QR code';
    el.className = enLigne
        ? 'text-[11px] font-black uppercase text-emerald-600 text-center'
        : 'text-[11px] font-black uppercase text-amber-600 text-center';
}

export function initContratsKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentRole = '';
    currentMouvement = null;
    currentContrat = null;
    dernierEnvoi = null;
    mesEvaluations = {};
    resultatSaisie = null;
    ficheSaisie = null;

    currentConfig = construireConfigContratsDefaut();
    secoursListe = [];
    secoursIndex = 0;
    afficherSaisieNumero();

    demarrerEcouteConnexion();
    majBandeauReseau();

    if (configListener) configListener();
    configListener = listenContratsConfig(classe, (data) => {
        const roles = (data && Array.isArray(data.roles)) ? data.roles : [];
        currentConfig = roles.length > 0 ? data : construireConfigContratsDefaut();
        if (ecranCourant === 'roles') afficherRoles();
        else if (ecranCourant === 'fiche') rafraichirFicheSaisie();
        else if (ecranCourant === 'mouvements') afficherMouvements();
        else if (ecranCourant === 'niveaux' && currentMouvement) afficherNiveaux();
    });

    if (evaluationsListener) evaluationsListener();
    evaluationsListener = listenContratsEvaluations(classe, (data) => {
        mesEvaluations = data || {};
        if (ecranCourant === 'roles') afficherRoles();
        else if (ecranCourant === 'mouvements') afficherMouvements();
        else if (ecranCourant === 'niveaux' && currentMouvement) afficherNiveaux();
    });
}

export function cleanupContratsKiosk() {
    fermerScanFiche();
    if (configListener) { configListener(); configListener = null; }
    if (evaluationsListener) { evaluationsListener(); evaluationsListener = null; }
    currentClasse = '';
    currentCode = '';
    currentRole = '';
    currentMouvement = null;
    currentContrat = null;
    mesEvaluations = {};
    dernierEnvoi = null;
    resultatSaisie = null;
    ficheSaisie = null;
    secoursListe = [];
    secoursIndex = 0;
    ecranCourant = 'numero';
}

// ============================================================
// HELPERS
// ============================================================
function getContainer() {
    let el = document.getElementById('cross-training-module');
    if (!el) {
        el = document.createElement('div');
        el.id = 'cross-training-module';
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
        .replace(/\"/g, '&quot;');
}

// Vignette d'un mouvement : découpe du poster « Guide visuel des 9 mouvements »
// (assets/cross-training/vignettes/<id>.jpg). Plus d'émoticône de repli : si le
// chemin est vide ou l'image introuvable, le cadre garde sa taille et reste vide.
function vignetteHtml(f, taille) {
    const src = String((f && f.vignette) || '').trim();
    const cadre = `shrink-0 ${taille} rounded-2xl bg-white border border-slate-200 overflow-hidden p-1`;
    if (!src) return `<div class="${cadre}"></div>`;
    return `<div class="${cadre}">
        <img src="${echapper(src)}" alt="${echapper((f && f.label) || '')}" loading="lazy" decoding="async"
             class="w-full h-full object-contain"
             onerror="this.style.display='none'">
    </div>`;
}

function rolesActifs() {
    return (currentConfig?.roles || []).filter(r => r && r.actif);
}

function roleParId(id) {
    return rolesActifs().find(r => r.id === id) || construireConfigContratsDefaut().roles.find(r => r.id === id);
}

function mouvements() {
    return (roleParId('athlete').contrats || []);
}

function contratNiveau(roleId) {
    const role = roleParId(roleId);
    return (role.contrats || [])[0] || null;
}

function evaluationsDuCode() {
    const out = {};
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (ev && ev.code === currentCode) out[ev.id] = ev;
    });
    return out;
}

function niveauLabel(rang) {
    const n = NIVEAUX_CROSS.find(x => x.rang === rang);
    return n ? n.label : `Niveau ${rang}`;
}

function niveauCouleur(rang) {
    const n = NIVEAUX_CROSS.find(x => x.rang === rang);
    return n ? n.couleur : '#64748b';
}

function familleLabel(id) {
    const f = FAMILLES.find(x => x.id === id);
    return f ? f.label : (id || '');
}

function mouvementsParFamille(familleId) {
    return mouvements().filter(m => m.famille === familleId);
}

// ============================================================
// ÉCRAN 1 — SAISIE DU NUMÉRO PERSONNEL
// ============================================================
function afficherSaisieNumero() {
    ecranCourant = 'numero';
    currentRole = '';
    currentMouvement = null;
    currentContrat = null;
    resultatSaisie = null;
    ficheSaisie = null;
    const container = viderContainer();

    // Numéro sur deux chiffres (NUMERO_MAX = 99) : un numéro hors de 1..99 est
    // refusé ici, avant d'ouvrir la fiche.
    const renderPave = (erreur = '') => {
        afficherPaveCode(container, {
            titre: 'Entre ton numéro personnel',
            sousTitre: 'Le même numéro qu’au mur, pour retrouver ta progression.',
            emoji: '🏋️',
            maxLength: 2,
            prefixe: 'ct',
            erreur,
            onValider: (saisi) => {
                const code = parseInt(saisi, 10) || 0;
                if (code < 1 || code > NUMERO_MAX) {
                    renderPave(`Numéro ${echapper(saisi)} impossible : de 1 à ${NUMERO_MAX}.`);
                    return;
                }
                currentCode = String(code);
                afficherFicheSaisie();
            },
            onQuitter: (typeof window.resetToLogin === 'function') ? window.resetToLogin : null,
            labelQuitter: '← Quitter'
        });

        // Sans fiche papier, le pavé ouvre la fiche NUMÉRIQUE de l'activité en
        // cours (ci-dessous) ; l'autre voie reste le scan de la fiche papier à
        // cases (cross-training-scan.js).
        const zoneScan = document.createElement('div');
        zoneScan.className = 'mt-3 space-y-1';
        zoneScan.innerHTML = `
            <button onclick="window.ctScanFiche()"
                    class="w-full bg-indigo-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">
                📷 Scanner ma fiche papier
            </button>
            <p class="text-[11px] font-bold text-slate-500 text-center">Fiche à cases remplie au feutre : la caméra lit ton numéro, le temps et chaque exercice (niveau, répétitions écrites au feutre noir ou cochées, NO REP).</p>`;
        container.appendChild(zoneScan);
    };
    renderPave();
}

// ============================================================
// ÉCRAN 1 BIS — LA FICHE DE L'ACTIVITÉ EN COURS (sans fiche papier)
// ============================================================
// Symétrique du scan : le numéro est déjà saisi, la fiche numérique s'ouvre
// sur l'activité en cours. Même fiche clonée que l'écran de vérification
// (creerFicheVerification, mode 'saisie' : pastilles de niveau que l'on
// retouche pour effacer, tambours REP / NO REP / temps). « ✅ Enregistrer ma
// fiche » contrôle puis envoie les seules lignes qui portent un niveau ;
// « ← Mes rôles » garde l'accès aux rôles, à l'évaluation /20 et aux
// 9 mouvements de l'athlète.
function afficherFicheSaisie() {
    ecranCourant = 'fiche';
    currentRole = '';
    currentMouvement = null;
    currentContrat = null;
    resultatSaisie = resultatVierge(currentCode, currentConfig);
    const container = viderContainer();

    container.innerHTML = `
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-2">Numéro <span class="text-blue-600">${echapper(currentCode)}</span> · Athlète</p>
            <h2 class="text-xl font-black text-blue-600">Activité en cours 🏋️</h2>
            <p class="text-xs text-slate-500 mb-1">Remplis la fiche de ta séance : rien n’est envoyé avant « Enregistrer ma fiche ».</p>
        </div>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <div id="ct-fiche-saisie"></div>
        </div>
        <p id="ct-fiche-message" class="hidden text-sm font-bold text-red-600 text-center"></p>
        <button onclick="window.ctEnregistrerFiche()" class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">✅ Enregistrer ma fiche</button>
        <button onclick="window.ctRetourRoles()" class="w-full bg-white py-3 rounded-2xl border border-slate-300 font-black text-sm text-slate-600 active:scale-95">← Mes rôles</button>
    `;

    ficheSaisie = creerFicheVerification({
        zone: document.getElementById('ct-fiche-saisie'),
        resultat: resultatSaisie,
        config: currentConfig,
        mode: 'saisie',
        onChangement: () => messageFiche('')
    });
}

// Bandeau d'alerte de la fiche numérique (numéro refusé, ligne sans niveau…),
// éteint dès que l'élève retouche la fiche.
function messageFiche(texte) {
    const el = document.getElementById('ct-fiche-message');
    if (!el) return;
    el.textContent = texte || '';
    el.className = texte
        ? 'text-sm font-bold text-red-600 text-center'
        : 'hidden text-sm font-bold text-red-600 text-center';
}

// Le professeur change la sélection des exercices de la leçon pendant la
// saisie : la fiche se réaligne, les mouvements conservés gardent leur saisie.
function rafraichirFicheSaisie() {
    if (!resultatSaisie) return;
    rafraichirSaisie(resultatSaisie, currentConfig);
    if (ficheSaisie) ficheSaisie.rendre();
}

// ============================================================
// ÉCRAN 2 — TES RÔLES (+ accès à l'évaluation /20)
// ============================================================
function afficherRoles() {
    ecranCourant = 'roles';
    currentRole = '';
    currentMouvement = null;
    currentContrat = null;
    const container = viderContainer();
    const evs = evaluationsDuCode();

    const cartes = rolesActifs().map(r => {
        let progression = '';
        if (r.id === 'athlete') {
            const total = scoreChaine(evs, r.contrats || []);
            progression = `<span class="text-[11px] font-bold text-slate-500">${(r.contrats || []).length} mouvements · score total ${total}</span>`;
        } else {
            const c = (r.contrats || [])[0];
            const atteint = c ? niveauAtteint(evs, c.id) : 0;
            progression = `<span class="text-[11px] font-bold" style="color:${atteint > 0 ? niveauCouleur(atteint) : '#64748b'}">${atteint > 0 ? niveauLabel(atteint) + ' atteint' : 'À découvrir'}</span>`;
        }
        return `
            <button onclick="window.ctRole('${r.id}')"
                    class="w-full bg-white p-4 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                <div class="flex items-center gap-3">
                    <div class="flex-1 min-w-0">
                        <p class="text-lg font-black text-blue-600 leading-tight">${echapper(r.label || r.id)}</p>
                        <div class="mt-1">${progression}</div>
                    </div>
                    <div class="text-slate-400">➡️</div>
                </div>
            </button>`;
    }).join('');

    container.innerHTML = `
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-2">Numéro <span class="text-blue-600">${echapper(currentCode)}</span></p>
            <h2 class="text-xl font-black text-blue-600">Tes rôles 🏋️</h2>
            <p class="text-xs text-slate-500 mb-1">Choisis le rôle que tu viens de travailler.</p>
        </div>
        <div class="space-y-2">${cartes}</div>
        <button onclick="window.ctEvaluation()" class="w-full bg-amber-500 py-4 rounded-2xl font-black text-white text-lg active:scale-95">📝 Évaluation /20</button>
        <button onclick="window.ctEleveSuivant()" class="w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">🔄 Élève suivant</button>
        <button onclick="window.ctQuitter()" class="w-full bg-slate-200 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">← Quitter</button>
    `;
}

// ============================================================
// ÉCRAN 3 — LES MOUVEMENTS DE L'ATHLÈTE
// ============================================================
function afficherMouvements() {
    ecranCourant = 'mouvements';
    currentMouvement = null;
    const container = viderContainer();
    const evs = evaluationsDuCode();
    const liste = mouvements();

    const cartes = liste.map(f => {
        const atteint = niveauAtteint(evs, f.id);
        const visuel = atteint > 0
            ? `<div class="shrink-0 w-20 h-16 rounded-2xl flex items-center justify-center text-white text-xs font-black" style="background:${niveauCouleur(atteint)}">${niveauLabel(atteint)}</div>`
            : vignetteHtml(f, 'w-20 h-16');

        return `
            <button onclick="window.ctMouvement('${f.id}')"
                    class="w-full bg-white p-4 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                <div class="flex items-center gap-3">
                    ${visuel}
                    <div class="flex-1 min-w-0">
                        <p class="text-lg font-black text-blue-600 leading-tight">${echapper(f.label)}</p>
                        <p class="text-[11px] font-bold uppercase text-slate-400">${echapper(familleLabel(f.famille))}</p>
                        <div class="mt-1">${atteint > 0 ? `<span class="text-[11px] font-bold" style="color:${niveauCouleur(atteint)}">${niveauLabel(atteint)} · ${atteint}/${RANG_MAX}</span>` : '<span class="text-[11px] font-bold text-slate-400">À découvrir</span>'}</div>
                    </div>
                    <div class="text-slate-400">➡️</div>
                </div>
            </button>`;
    }).join('');

    container.innerHTML = `
        <button onclick="window.ctRetourRoles()" class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 shadow-sm">
            <span class="text-slate-500 font-black text-sm">← Mes rôles</span>
        </button>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-2">Numéro <span class="text-blue-600">${echapper(currentCode)}</span> · Athlète</p>
            <h2 class="text-xl font-black text-blue-600">Choisis ton mouvement 🏋️</h2>
            <p class="text-xs text-slate-500 mb-1">Touche le niveau que tu viens de réussir.</p>
        </div>
        <div class="space-y-2">${cartes}</div>
    `;
}

// ============================================================
// ÉCRAN 4 — LES NIVEAUX D'UN MOUVEMENT (cocher le niveau atteint)
// ============================================================
function afficherNiveaux() {
    ecranCourant = 'niveaux';
    const container = viderContainer();
    const f = currentMouvement;
    if (!f) { afficherMouvements(); return; }

    const evs = evaluationsDuCode();
    const atteint = niveauAtteint(evs, f.id);

    const lignes = (f.niveaux || [])
        .slice()
        .sort((a, b) => (a.rang || 0) - (b.rang || 0))
        .map(n => {
            const rang = parseInt(n.rang, 10) || 0;
            const fait = rang > 0 && rang <= atteint;
            const couleur = n.couleur || niveauCouleur(rang);
            const videos = (n.videos || []).map(v => `<a href="${echapper(v)}" target="_blank" rel="noopener" class="inline-block mt-1 mr-1 px-2 py-0.5 rounded bg-slate-100 text-[10px] font-black text-blue-600">▶️ Vidéo</a>`).join('');
            const prerequis = n.prerequis ? `<span class="text-[10px] font-black uppercase text-amber-600">PRÉ REQUIS</span>` : '';
            return `
                <button onclick="window.ctValiderNiveau(${rang})"
                        class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                    <div class="flex items-center gap-2">
                        <span class="text-[11px] font-black px-2 py-0.5 rounded-full text-white" style="background:${couleur}">${n.label || niveauLabel(rang)}</span>
                        <span class="text-xs font-black text-slate-700 flex-1">${echapper(n.titre || '')} ${prerequis}</span>
                        <span class="text-sm font-black ${fait ? 'text-emerald-600' : 'text-blue-600'}">${fait ? '✅ Atteint' : '🎯 Cocher'}</span>
                    </div>
                    ${videos}
                </button>`;
        }).join('');

    const noRep = (f.noRep || []).map(c => `<li class="text-xs text-slate-500">• ${echapper(c)}</li>`).join('');

    container.innerHTML = `
        <button onclick="window.ctRetourMouvements()" class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 shadow-sm">
            <span class="text-slate-500 font-black text-sm">← Tous les mouvements</span>
        </button>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <div class="flex items-center gap-3 mb-2">
                ${vignetteHtml(f, 'w-24 h-20')}
                <div>
                    <h2 class="text-xl font-black text-blue-600 leading-tight">${echapper(f.label)}</h2>
                    <p class="text-[11px] font-black uppercase text-slate-400">Ton meilleur : <span style="color:${atteint > 0 ? '#059669' : '#64748b'}">${atteint > 0 ? niveauLabel(atteint) + ' (' + atteint + '/' + RANG_MAX + ')' : 'pas encore'}</span></p>
                </div>
            </div>
            ${f.consigne ? `<p class="text-xs text-slate-600 leading-snug">${echapper(f.consigne)}</p>` : ''}
            ${noRep ? `<div class="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200"><p class="text-[10px] font-black uppercase text-amber-700 mb-1">NO REP — à éviter</p><ul>${noRep}</ul></div>` : ''}
        </div>
        <p class="text-[11px] font-black uppercase text-slate-500 px-1">Touche le niveau que tu viens de réussir :</p>
        <div class="space-y-2">${lignes}</div>
    `;
}

// ============================================================
// ÉCRAN 5 — LES PALIERS D'UN RÔLE (juge, préparateur)
// ============================================================
function afficherPaliers() {
    ecranCourant = 'paliers';
    const container = viderContainer();
    const c = currentContrat;
    if (!c) { afficherRoles(); return; }

    const evs = evaluationsDuCode();
    const atteint = niveauAtteint(evs, c.id);

    const lignes = (c.niveaux || [])
        .slice()
        .sort((a, b) => (a.rang || 0) - (b.rang || 0))
        .map(n => {
            const rang = parseInt(n.rang, 10) || 0;
            const fait = rang > 0 && rang <= atteint;
            const couleur = n.couleur || niveauCouleur(rang);
            return `
                <button onclick="window.ctValiderPalier(${rang})"
                        class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 transition-transform shadow-sm">
                    <div class="flex items-center gap-2">
                        <span class="text-[11px] font-black px-2 py-0.5 rounded-full text-white" style="background:${couleur}">${n.label || niveauLabel(rang)}</span>
                        <span class="text-xs font-black text-slate-700 flex-1">${echapper(n.detail || '')}</span>
                        <span class="text-sm font-black ${fait ? 'text-emerald-600' : 'text-blue-600'}">${fait ? '✅ Atteint' : '🎯 Valider'}</span>
                    </div>
                </button>`;
        }).join('');

    container.innerHTML = `
        <button onclick="window.ctRetourRoles()" class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 shadow-sm">
            <span class="text-slate-500 font-black text-sm">← Mes rôles</span>
        </button>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-2">Numéro <span class="text-blue-600">${echapper(currentCode)}</span> · ${echapper(c.label || '')}</p>
            <h2 class="text-xl font-black text-blue-600 leading-tight">${echapper(c.label || '')}</h2>
            ${c.consigne ? `<p class="text-xs text-slate-600 leading-snug mt-1">${echapper(c.consigne)}</p>` : ''}
        </div>
        <p class="text-[11px] font-black uppercase text-slate-500 px-1">Touche le palier que tu viens d'atteindre :</p>
        <div class="space-y-2">${lignes}</div>
    `;
}

// ============================================================
// ÉCRAN 6 — ÉVALUATION /20 (fiche WOD)
// ============================================================
function afficherEvaluation() {
    ecranCourant = 'evaluation';
    const container = viderContainer();

    const famillesWod = FAMILLES.map(f => {
        const mvtOptions = mouvementsParFamille(f.id).map(m => `<option value="${m.id}">${echapper(m.label)}</option>`).join('');
        const nivOptions = NIVEAUX_CROSS.map(n => `<option value="${n.rang}">${n.label}</option>`).join('');
        return `
            <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <p class="text-[10px] font-black uppercase text-slate-500 mb-1">${f.label}</p>
                <div class="flex gap-2">
                    <select id="ct-eval-mvt-${f.id}" class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm text-white">
                        <option value="">— exercice —</option>
                        ${mvtOptions}
                    </select>
                    <select id="ct-eval-niv-${f.id}" class="w-20 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm text-white">
                        ${nivOptions}
                    </select>
                </div>
            </div>`;
    }).join('');

    const optionsJuge = PALIERS_JUGE.map(p => `<option value="${p.note}">${p.note} — ${p.niveau}</option>`).join('');
    const optionsPrepa = PALIERS_PREPA.map(p => `<option value="${p.note}">${p.note} — ${p.niveau}</option>`).join('');

    container.innerHTML = `
        <button onclick="window.ctRetourRoles()" class="w-full bg-white p-3 rounded-2xl border border-slate-300 text-left active:scale-95 shadow-sm">
            <span class="text-slate-500 font-black text-sm">← Mes rôles</span>
        </button>
        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <p class="text-[11px] font-black uppercase text-slate-500 mb-1">Numéro <span class="text-blue-600">${echapper(currentCode)}</span></p>
            <h2 class="text-xl font-black text-blue-600">📝 Évaluation /20</h2>
            <p class="text-xs text-slate-500 mb-1">WOD 1 (E2MOM 14') + WOD 3 (Team WOD 200 rep) + rôles.</p>
        </div>

        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <h3 class="text-sm font-black text-blue-600 mb-2">WOD 1 — E2MOM 14' (4 mouvements)</h3>
            <div class="space-y-2">${famillesWod}</div>
            <div class="grid grid-cols-2 gap-2 mt-3">
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">REP totales (max 420)</span>
                    <input id="ct-eval-reps" type="number" min="0" max="420" inputmode="numeric" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </label>
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">NO REP WOD 1</span>
                    <input id="ct-eval-norep1" type="number" min="0" value="0" inputmode="numeric" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </label>
            </div>
        </div>

        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <h3 class="text-sm font-black text-blue-600 mb-2">WOD 3 — Team WOD 200 rep (For Time)</h3>
            <div class="grid grid-cols-2 gap-2">
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">Temps (315 → 3'15'')</span>
                    <input id="ct-eval-temps" type="number" min="0" inputmode="numeric" placeholder="315" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </label>
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">NO REP WOD 3</span>
                    <input id="ct-eval-norep3" type="number" min="0" value="0" inputmode="numeric" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </label>
            </div>
        </div>

        <div class="bg-white p-4 rounded-2xl border border-slate-300">
            <h3 class="text-sm font-black text-blue-600 mb-2">Rôles (/8)</h3>
            <div class="grid grid-cols-2 gap-2">
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">Juge & Coach (/4)</span>
                    <select id="ct-eval-juge" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm text-white">${optionsJuge}</select>
                </label>
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-500">Prépa Warm-Up (/4)</span>
                    <select id="ct-eval-prepa" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm text-white">${optionsPrepa}</select>
                </label>
            </div>
        </div>

        <button onclick="window.ctValiderEvaluation()" class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">✅ Enregistrer l'évaluation</button>
    `;
}

// ============================================================
// VALIDATION ET ENVOI
// ============================================================
function envoyer(data) {
    const envoi = addContratsEvaluation(currentClasse, data);

    if (!enLigne) {
        envoi.catch((err) => console.warn('[Cross-training] Envoi différé (hors ligne)', err));
        afficherSecoursQR(data);
        return;
    }

    envoi
        .then(() => afficherConfirmation())
        .catch(err => {
            console.error('[Cross-training] Envoi Firebase refusé', err);
            afficherSecoursQR(data);
        });
}

function validerNiveau(rang) {
    const f = currentMouvement;
    if (!f) return;
    const rangNum = Math.min(RANG_MAX, Math.max(1, parseInt(rang, 10) || 1));
    const data = {
        id: creerIdEvaluation(),
        ...evaluationNiveau({
            code: currentCode,
            role: 'athlete',
            contrat: f.id,
            rang: rangNum,
            seance: currentConfig?.seance || 1
        })
    };
    dernierEnvoi = { type: 'niveau', mouvement: f, rang: rangNum, data };
    envoyer(data);
}

function validerPalier(rang) {
    const c = currentContrat;
    if (!c) return;
    const rangNum = Math.min(RANG_MAX, Math.max(1, parseInt(rang, 10) || 1));
    const data = {
        id: creerIdEvaluation(),
        ...evaluationNiveau({
            code: currentCode,
            role: currentRole,
            contrat: c.id,
            rang: rangNum,
            seance: currentConfig?.seance || 1
        })
    };
    dernierEnvoi = { type: 'palier', contrat: c, rang: rangNum, data };
    envoyer(data);
}

// Fiche NUMÉRIQUE du kiosk sans fiche papier (afficherFicheSaisie) : même
// contrôle que la lecture d'une fiche papier (controleSaisie), puis les seules
// lignes qui portent un niveau partent par le même chemin qu'une fiche scannée
// (enregistrerFiche). Un refus laisse la fiche à l'écran, tambours pour
// corriger.
function enregistrerFicheSaisie() {
    if (!resultatSaisie) return;
    const controle = controleSaisie(resultatSaisie);
    if (!controle.ok) {
        if (controle.motif === 'numero') {
            messageFiche(controle.code > NUMERO_MAX
                ? `Numéro ${controle.code} impossible : un numéro sur deux chiffres, de 1 à ${NUMERO_MAX}. Corrige-le avec le tambour du numéro.`
                : 'Numéro 00 impossible : corrige-le avec le tambour du numéro avant d’enregistrer.');
        } else if (controle.motif === 'niveau') {
            messageFiche(`EX ${controle.exercice} : des REP ou des NO REP sont saisis sans niveau — choisis un niveau (N1 à N4) ou remets ces chiffres à 0.`);
        } else {
            messageFiche('Aucun exercice rempli : choisis au moins un niveau avant d’enregistrer.');
        }
        return;
    }
    enregistrerFiche({
        ...resultatSaisie,
        validations: validationsChoisies(resultatSaisie)
    });
}

// Fiche de l'athlète — papier lue par la caméra (cross-training-scan.js) ou
// numérique (enregistrerFicheSaisie) : une bande « athlète » porte le numéro,
// le temps du WOD et une ligne par exercice de la leçon (niveau + total REP +
// total NO REP). Chaque ligne remplie devient une évaluation de niveau
// accompagnée de ses mesures, avec son propre identifiant d'idempotence :
// rejouer le même QR de secours n'écrit jamais de doublon.
function enregistrerFiche(resultat) {
    if (!resultat || !resultat.ok) return;

    currentCode = String(resultat.code || '');
    currentRole = 'athlete';
    currentMouvement = null;
    currentContrat = null;

    const temps = Math.max(0, parseInt(resultat.temps, 10) || 0);
    const elements = [];
    (resultat.validations || []).forEach((v) => {
        const f = mouvements().find(m => m.id === v.mouvementId);
        if (!f) return;
        // Ligne sans niveau (fiche numérique laissée vierge) : exercice non
        // réalisé, rien n'est envoyé pour elle.
        const rangNum = Math.min(RANG_MAX, parseInt(v.rang, 10) || 0);
        if (rangNum < 1) return;
        const reps = Math.max(0, parseInt(v.reps, 10) || 0);
        const noRep = Math.max(0, parseInt(v.noRep, 10) || 0);
        const data = {
            id: creerIdEvaluation(),
            ...evaluationNiveau({
                code: currentCode,
                role: 'athlete',
                contrat: f.id,
                rang: rangNum,
                seance: currentConfig?.seance || 1,
                reps,
                norep: noRep,
                temps: temps > 0 ? temps : null
            })
        };
        elements.push({ mouvement: f, rang: rangNum, reps, noRep, temps, data });
    });
    if (elements.length === 0) { afficherRoles(); return; }

    dernierEnvoi = { type: 'fiche', elements, temps, data: elements[0].data };
    envoyerFiche(elements.map(e => e.data));
}

// Envoi groupé : chaque évaluation garde son écriture Firebase. Hors ligne (ou
// si une écriture est refusée), le secours QR les présente l'une après
// l'autre — le veilleur les scanne dans l'ordre.
function envoyerFiche(dataList) {
    const envois = dataList.map((data) => {
        const p = addContratsEvaluation(currentClasse, data);
        if (!enLigne) p.catch(err => console.warn('[Cross-training] Envoi différé (hors ligne)', err));
        return p;
    });

    if (!enLigne) {
        afficherSecoursQR(dataList);
        return;
    }

    Promise.all(envois)
        .then(() => afficherConfirmation())
        .catch((err) => {
            console.error('[Cross-training] Envoi Firebase refusé', err);
            afficherSecoursQR(dataList);
        });
}

function validerEvaluation() {
    const mouvements = FAMILLES.map(f => {
        const mouvement = document.getElementById(`ct-eval-mvt-${f.id}`)?.value || '';
        const niveau = parseInt(document.getElementById(`ct-eval-niv-${f.id}`)?.value, 10) || 1;
        return { famille: f.id, mouvement, niveau };
    });
    const reps = parseInt(document.getElementById('ct-eval-reps')?.value, 10) || 0;
    const norep1 = parseInt(document.getElementById('ct-eval-norep1')?.value, 10) || 0;
    const temps = parseInt(document.getElementById('ct-eval-temps')?.value, 10) || 0;
    const norep3 = parseInt(document.getElementById('ct-eval-norep3')?.value, 10) || 0;
    const juge = parseFloat(document.getElementById('ct-eval-juge')?.value) || 0;
    const prepa = parseFloat(document.getElementById('ct-eval-prepa')?.value) || 0;

    const totalNiveaux = mouvements.reduce((acc, m) => acc + (m.mouvement ? m.niveau : 0), 0);
    const norep = norep1 + norep3;

    const data = {
        id: creerIdEvaluation(),
        ...evaluationWod({
            code: currentCode,
            mouvements,
            totalNiveaux,
            reps,
            norep,
            temps,
            juge,
            prepa,
            seance: currentConfig?.seance || 1
        })
    };
    dernierEnvoi = { type: 'evaluation', data };
    envoyer(data);
}

// ============================================================
// ÉCRAN 7 — CONFIRMATION
// ============================================================
function afficherConfirmation() {
    ecranCourant = 'confirmation';
    const container = viderContainer();
    const envoi = dernierEnvoi;
    if (!envoi) { afficherRoles(); return; }

    let corps = '';

    if (envoi.type === 'evaluation') {
        const ev = envoi.data;
        corps = `
            <div class="text-6xl mb-3">📝</div>
            <h2 class="text-2xl font-black text-blue-600 mb-2">Note : ${ev.note} / 20</h2>
            <p class="text-slate-600 text-sm mb-3">D1 Performance : <b>${ev.D1}/6</b> · D2 Compétence : <b>${ev.D2}/6</b> · D3 Rôles : <b>${ev.D3}/8</b></p>`;
    } else if (envoi.type === 'fiche') {
        const elements = envoi.elements || [];
        const lignes = elements.map(e =>
            `<li><b>${niveauLabel(e.rang)}</b> · ${echapper(e.mouvement.label)}`
            + ` · ${e.reps} rep${e.reps > 1 ? 's' : ''} · ${e.noRep} NO REP</li>`).join('');
        const n = elements.length;
        const tempsTxt = formaterTemps(envoi.temps);
        corps = `
            <div class="text-6xl mb-3">🎉</div>
            <h2 class="text-2xl font-black text-blue-600 mb-2">${n} exercice${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}${tempsTxt ? ` · ${tempsTxt}` : ''} !</h2>
            <ul class="text-left inline-block text-slate-700 text-sm mb-3 space-y-1">${lignes}</ul>`;
    } else if (envoi.type === 'niveau') {
        const f = envoi.mouvement;
        corps = `
            <div class="text-6xl mb-3">🎉</div>
            <h2 class="text-2xl font-black text-blue-600 mb-2">${niveauLabel(envoi.rang)} atteint !</h2>
            <p class="text-slate-600 text-sm mb-3">Sur « <b>${echapper(f.label)}</b> ».</p>`;
    } else {
        const c = envoi.contrat;
        corps = `
            <div class="text-6xl mb-3">🎉</div>
            <h2 class="text-2xl font-black text-blue-600 mb-2">${niveauLabel(envoi.rang)} atteint !</h2>
            <p class="text-slate-600 text-sm mb-3">Sur ton rôle « <b>${echapper(c.label)}</b> ».</p>`;
    }

    container.innerHTML = `
        <div class="bg-white p-5 rounded-2xl border-2 border-emerald-500 text-center">
            ${corps}
            <button onclick="window.ctRetourRoles()" class="mt-3 w-full bg-white border border-slate-300 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">🏋️ Mes rôles</button>
            <button onclick="window.ctEleveSuivant()" class="mt-3 w-full bg-blue-600 py-3 rounded-2xl font-black text-white text-sm active:scale-95">🔄 Élève suivant</button>
            <button onclick="window.ctQuitter()" class="mt-3 w-full bg-slate-200 py-3 rounded-2xl font-black text-sm text-slate-600 active:scale-95">← Quitter</button>
        </div>`;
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
        console.error('[Cross-training] Rendu du QR impossible', e);
        return false;
    }
}

// `data` : une évaluation, ou la LISTE des évaluations d'une fiche scannée
// (une par ligne cochée) — présentées alors l'une après l'autre.
function afficherSecoursQR(data) {
    secoursListe = (Array.isArray(data) ? data : [data]).filter(Boolean);
    secoursIndex = 0;
    afficherSecoursCourant();
}

function afficherSecoursCourant() {
    const liste = secoursListe;
    const index = secoursIndex;
    if (!liste.length) { afficherConfirmation(); return; }

    ecranCourant = 'secours';
    const container = viderContainer();
    const plusieurs = liste.length > 1;
    const libelle = index + 1 < liste.length
        ? `✅ Code scanné — suivant (${index + 2}/${liste.length})`
        : '✅ C’est scanné — continuer';

    const payload = encoderEvaluation({
        ...liste[index],
        classe: currentClasse,
        profCode: localStorage.getItem('eps_arena_profCode') || ''
    });

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border-2 border-amber-500 text-center">
            <p class="text-[11px] font-black uppercase text-amber-600 mb-1">Pas de réseau — passage par QR${plusieurs ? ` (${index + 1}/${liste.length})` : ''}</p>
            <h2 class="text-xl font-black text-white mb-1">📤 Fais scanner ce code</h2>
            <p class="text-xs text-slate-400 mb-3">Le professeur le scanne avec son téléphone : ton résultat sera enregistré dès que le réseau revient.</p>
            <div id="ct-qr-secours" class="bg-white p-3 rounded-2xl inline-block mx-auto"></div>
            <p class="text-[11px] text-slate-400 mt-3">Numéro <span class="text-yellow-400 font-black">${echapper(currentCode)}</span> · ✅ résultat enregistré</p>
            <details class="mt-3 text-left">
                <summary class="text-[11px] font-black uppercase text-slate-500 cursor-pointer">Le scanner ne marche pas ?</summary>
                <textarea readonly rows="4" class="mt-2 w-full bg-slate-900 border border-slate-600 rounded-lg p-2 text-[10px] font-mono text-slate-300">${echapper(payload)}</textarea>
            </details>
            <button onclick="window.ctSecoursContinue()" class="mt-4 w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">${libelle}</button>
            <button onclick="window.ctRetourRoles()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de rôle</button>
        </div>
    `;

    const zoneQR = document.getElementById('ct-qr-secours');
    if (dessinerQRCode(zoneQR, payload)) return;

    if (typeof window.QRCode === 'undefined') {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js';
        script.async = true;
        script.onload = () => {
            if (ecranCourant === 'secours') {
                const cible = document.getElementById('ct-qr-secours');
                if (cible) dessinerQRCode(cible, payload);
            }
        };
        document.head.appendChild(script);
    }
}

// ============================================================
// PONT VERS LES BOUTONS (onclick inline)
// ============================================================
window.ctRole = (id) => {
    currentRole = id;
    currentMouvement = null;
    currentContrat = null;
    if (id === 'athlete') afficherMouvements();
    else {
        currentContrat = contratNiveau(id);
        afficherPaliers();
    }
};
window.ctRetourRoles = () => afficherRoles();
window.ctMouvement = (id) => {
    currentMouvement = mouvements().find(f => f.id === id) || null;
    if (currentMouvement) afficherNiveaux();
    else afficherMouvements();
};
window.ctRetourMouvements = () => afficherMouvements();
window.ctValiderNiveau = (rang) => validerNiveau(rang);
window.ctValiderPalier = (rang) => validerPalier(rang);
window.ctEvaluation = () => afficherEvaluation();
window.ctValiderEvaluation = () => validerEvaluation();
window.ctEnregistrerFiche = () => enregistrerFicheSaisie();
window.ctEleveSuivant = () => { currentCode = ''; afficherSaisieNumero(); };
window.ctQuitter = () => { if (typeof window.resetToLogin === 'function') window.resetToLogin(); };
window.ctSecoursContinue = () => {
    if (secoursIndex + 1 < secoursListe.length) {
        secoursIndex += 1;
        afficherSecoursCourant();
    } else {
        afficherConfirmation();
    }
};
window.ctScanFiche = () => {
    ouvrirScanFiche({
        config: currentConfig,
        onValider: (resultat) => enregistrerFiche(resultat)
    });
};







