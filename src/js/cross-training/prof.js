// src/js/cross-training/prof.js
// Coque légère de la version autonome « Cross Training – Contrats » (côté professeur).
// Réutilise les modules existants sans les modifier :
//   - cross-training-prof.js  (config / suivi / transmettre)
//   - cross-training-live.js  (progression)
//   - cross-training-tv.js    (répartition par niveaux)
//   - admin-service / ine-import / import-service / export-service / sync-service

import { db, ref, onValue, set, getEtab } from '../core/firebase-service.js';
import { initContratsProf, cleanupContratsProf } from '../modules/cross-training/cross-training-prof.js';
import { renderContratsLive } from '../modules/cross-training/cross-training-live.js';
import { renderContratsTV } from '../modules/cross-training/cross-training-tv.js';
import { getContratsConfigSnapshot } from '../modules/cross-training/cross-training-firebase.js';
import { construireConfigContratsDefaut } from '../modules/cross-training/cross-training-config.js';
import {
    getExistingEleves,
    saveEleves,
    getPhotoUrl,
    importZIP,
    migrerCodesAutoEval
} from '../services/admin-service.js';
import { openImportModal } from '../services/import-service.js';
import { openImportINE } from '../services/ine-import.js';
import { exporterVersExcel } from '../services/export-service.js';
import { normaliserGenerique, archiver } from '../services/archive-service.js';
import { exporterToutesLesDonnees, importerFichierSync } from '../services/sync-service.js';
import { identiteCourante } from '../core/auth-service.js';
import { lireEspaceLocal, alignerEspaceLocal } from '../core/espace-local.js';
import { initCompteEnseignant } from '../ui/prof/compte-enseignant.js';
import { etatEspace } from '../contrats/espace-prof.js';
import { construireLienSession, etatSession, texteLienSession } from '../contrats/session-contrats.js';
import {
    demarrerSessionFirebase,
    terminerSessionFirebase,
    depublierClasseFirebase,
    ecouterSessionFirebase
} from '../contrats/session-firebase.js';

const KEY_CLASSES = 'eps_arena_classes';
const KEY_PROF = 'eps_arena_profCode';
const KEY_SELECTED = 'eps_arena_cross_training_classe';
// Session affichée par la page professeur : { token, classe }. Elle survit
// à un rechargement, sinon le QR affiché serait perdu au premier F5.
const KEY_SESSION = 'eps_arena_cross_training_session_prof';
const STORAGE_RESULTATS = 'eps_arena_cross_training_contrats_resultats';
const DEFAULT_PROF_CODE = 'CONTRATS';

/** Onglets internes de la tuile « Classe » : une seule section ouverte. */
const SECTIONS_SESSION = ['classe', 'session', 'eleves', 'sauvegarde'];

let selectedClasse = '';
let contratsInitializedFor = '';
let currentTab = 'admin';
let liveUnsub = null;
let tvUnsub = null;
let statutTimer = null;
// Jeton de rendu : deux appels concurrents (changement d'onglet + changement de
// classe) ne doivent pas empiler deux fois les cartes élèves.
let renduElevesToken = 0;

// ---- Session de classe -------------------------------------------
let sessionCourante = null;   // { token, classe, espace, active, createdAt… }
let sessionUnsub = null;
let sectionSession = 'session'; // « Session » ouverte par défaut
// Deux clics rapides sur « Publier » créeraient DEUX sessions : la seconde
// remplacerait le QR affiché et l'autre resterait ouverte dans le vide.
let publicationEnCours = false;


// ============================================================
// POINT D'ENTRÉE
// ============================================================
export function initCrossTrainingPage() {
    initProfCode();
    initClasses();
    initSession();
    initTabs();
    initAdminActions();
    initConnection();

    // Panneau « Compte enseignant » : le MÊME bloc que maitre.html (adresse
    // du compte, uid de l'espace, comptes de groupe pour les iPads).
    initCompteEnseignant();

    // La session Firebase se restaure toute seule au chargement : c'est donc
    // elle qui décide de l'espace, juste après le rendu provisoire ci-dessus.
    // Un échec de lecture ne doit pas empêcher la page de fonctionner.
    initEspaceCompte().catch((erreur) => {
        console.warn('[Contrats] Lecture du compte impossible :', erreur);
    });

    const btnFull = document.getElementById('btnTvFullscreen');
    if (btnFull) {
        btnFull.addEventListener('click', async () => {
            try {
                if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
                else await document.exitFullscreen();
            } catch (e) {
                alert('Plein écran indisponible : ' + e.message);
            }
        });
    }

    window.addEventListener('eleves-imported', () => {
        renderClasses();
        renderEleves();
    });
}

// ============================================================
// ESPACE DE TRAVAIL (uid)
// ============================================================
function initProfCode() {
    const input = document.getElementById('contratsProfCode');
    if (!input) return;

    // Valeur provisoire, purement locale : `initEspaceCompte` la remplacera
    // dès que la session Firebase aura répondu. On n'écrit RIEN ici — le
    // `setItem(KEY_PROF, 'CONTRATS')` d'autrefois écrasait l'uid du compte,
    // et les règles Firebase refusaient ensuite chaque écriture, sans la
    // moindre erreur affichée (module vide, rien à cliquer).
    const local = lireEspaceLocal();
    input.value = local || DEFAULT_PROF_CODE;
    const affichage = document.getElementById('espaceAffichage');
    if (affichage) affichage.value = input.value;

    input.addEventListener('change', () => {
        // Saisie explicite : c'est l'appareil qui désigne cet espace.
        // Aucune mise en majuscules : un uid Firebase y est sensible.
        const valeur = input.value.trim();
        if (!valeur) {
            input.value = local || DEFAULT_PROF_CODE;
            return;
        }
        localStorage.setItem(KEY_PROF, valeur);
        // Les écouteurs Firebase sont ouverts sur l'ancien chemin : on repart proprement.
        location.reload();
    });
}

/**
 * Cale le champ « Espace (uid) » sur la session réellement connectée.
 *
 * Les cas sont décidés par `etatEspace` (module pur, testé) :
 *   - compte enseignant ou compte de groupe → champ VERROUILLÉ sur l'uid de
 *     l'espace, et appareil réaligné s'il visait encore un ancien code ;
 *   - appareil déjà jumelé (lien `?owner=…`) → uid affiché, modifiable ;
 *   - aucun compte → démonstration CONTRATS, modifiable.
 */
async function initEspaceCompte() {
    const input = document.getElementById('contratsProfCode');
    if (!input) return;

    let identite = null;
    try {
        identite = await identiteCourante();
    } catch (erreur) {
        console.warn('[Contrats] État du compte illisible :', erreur);
    }

    // Même geste que les pages maitre.html : un appareil qui visait encore un
    // autre uid est réécrit sur l'espace du compte, puis la page recharge.
    // `alignerEspaceLocal` porte la marque anti-boucle : on ne rend rien après.
    let alerte = '';
    if (identite && identite.estAnonyme !== true && identite.ownerUid) {
        const alignement = alignerEspaceLocal(identite.ownerUid);
        if (alignement.action === 'recharge') return;
        if (alignement.action === 'bloque') {
            alerte = ' · appareil non réaligné : recharge la page';
        }
    }

    const etat = etatEspace({ espaceLocal: lireEspaceLocal(), identite });

    input.value = etat.valeur;
    input.readOnly = etat.verrouille;
    input.title = etat.libelle;
    input.classList.toggle('opacity-60', etat.verrouille);
    input.classList.toggle('cursor-not-allowed', etat.verrouille);

    const affichage = document.getElementById('espaceAffichage');
    if (affichage) affichage.value = etat.valeur;

    // Seule la démonstration a besoin d'être enregistrée : c'est la valeur
    // affichée qui n'est pas encore dans le stockage. Un compte, lui, vient
    // d'être réaligné juste au-dessus ; un appareil jumelé l'est déjà.
    if (etat.persister) {
        try { localStorage.setItem(KEY_PROF, etat.valeur); } catch (e) { /* stockage refusé */ }
    }

    afficherEtatEspace(etat, alerte);
}

/** Badge de l'en-tête : dit d'où vient l'espace, sans ouvrir l'onglet Classe. */
function afficherEtatEspace(etat, alerte = '') {
    const badge = document.getElementById('contratsEspaceEtat');
    if (!badge) return;
    const couleurs = {
        compte: 'text-emerald-600',
        groupe: 'text-fuchsia-600',
        appareil: 'text-slate-600',
        demo: 'text-amber-600',
        aucun: 'text-red-600'
    };
    const couleur = alerte ? 'text-red-600' : (couleurs[etat.source] || 'text-slate-500');
    badge.className = `text-[11px] font-bold ${couleur}`;
    badge.textContent = etat.libelle + alerte;
    badge.title = etat.valeur ? `data/profs/${etat.valeur}` : '';
}

// ============================================================
// CLASSES
// ============================================================
function lireClasses() {
    try {
        const liste = JSON.parse(localStorage.getItem(KEY_CLASSES) || '[]');
        return Array.isArray(liste) ? liste : [];
    } catch (e) {
        return [];
    }
}

function ecrireClasses(liste) {
    localStorage.setItem(KEY_CLASSES, JSON.stringify([...new Set(liste)]));
}

function initClasses() {
    const select = document.getElementById('selectClasse');
    if (!select) return;

    renderClasses();

    select.addEventListener('change', () => setSelectedClasse(select.value));

    const btnAdd = document.getElementById('btnAddClasse');
    if (btnAdd) {
        btnAdd.addEventListener('click', () => {
            const input = document.getElementById('inputNouvelleClasse');
            const nom = input ? input.value.trim() : '';
            if (!nom) {
                if (input) input.focus();
                return alert('Saisis un nom de classe.');
            }
            ajouterClasse(nom);
            if (input) input.value = '';
        });
    }
}

function renderClasses() {
    const select = document.getElementById('selectClasse');
    if (!select) return;

    const classes = lireClasses();
    const valeur = selectedClasse || localStorage.getItem(KEY_SELECTED) || '';
    select.innerHTML = '<option value="">-- Choisir la classe --</option>'
        + classes.map(c => `<option value="${echapper(c)}">${echapper(c)}</option>`).join('');

    if (valeur && classes.includes(valeur)) select.value = valeur;
    else if (classes.length === 1) select.value = classes[0];
    else select.value = '';

    setSelectedClasse(select.value, { silencieux: true });
}

function ajouterClasse(nom) {
    const classes = lireClasses();
    if (!classes.includes(nom)) {
        classes.push(nom);
        ecrireClasses(classes);
    }
    renderClasses();
    const select = document.getElementById('selectClasse');
    if (select) select.value = nom;
    setSelectedClasse(nom);
    statut(`Classe « ${nom} » ajoutée.`);
}

function setSelectedClasse(classe, options = {}) {
    const nouvelle = (classe || '').trim();
    const changee = nouvelle !== selectedClasse;
    selectedClasse = nouvelle;

    if (selectedClasse) localStorage.setItem(KEY_SELECTED, selectedClasse);
    else localStorage.removeItem(KEY_SELECTED);

    majBoutonsClasse();
    majTuilesSession();
    majLienOuvrirKiosk();

    if (changee || options.forcer) {
        contratsInitializedFor = '';
        renderEleves();
    }

    if (!selectedClasse) {
        try { cleanupContratsProf(); } catch (e) { /* noop */ }
        const conteneur = document.getElementById('ct-prof-container');
        if (conteneur) conteneur.innerHTML = '<p class="text-slate-500 text-sm">Choisis une classe pour configurer les contrats.</p>';
        if (liveUnsub) { liveUnsub(); liveUnsub = null; }
        if (tvUnsub) { tvUnsub(); tvUnsub = null; }
        return;
    }

    if (currentTab === 'contrats') ouvrirContrats();
    if (currentTab === 'live') ouvrirLive();
    if (currentTab === 'tv') ouvrirTV();
}

// Met à jour le lien « 📱 Ouvrir le kiosk » de l'en-tête pour qu'il ouvre
// directement la classe sélectionnée (lien direct ?owner=…&classe=…, sans
// passer par une session).
function majLienOuvrirKiosk() {
    const lien = document.getElementById('lienOuvrirKiosk');
    if (!lien) return;
    if (selectedClasse) {
        const uid = localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE;
        lien.href = `cross-training-eleve.html?owner=${encodeURIComponent(uid)}&classe=${encodeURIComponent(selectedClasse)}`;
    } else {
        lien.href = 'cross-training-eleve.html';
    }
}

function majBoutonsClasse() {
    const ids = ['btnTransmettre', 'btnArchiverGrist', 'btnExportExcel', 'btnPurgeEleves', 'btnImportIDoceo', 'btnImportZIP'];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = !selectedClasse;
        el.style.opacity = selectedClasse ? '1' : '0.45';
        el.style.cursor = selectedClasse ? 'pointer' : 'not-allowed';
    });
}


// ============================================================
// ONGLETS
// ============================================================
function initTabs() {
    document.querySelectorAll('[data-contrats-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.contratsTab));
    });
    switchTab('admin');
}

function switchTab(nom) {
    currentTab = nom;

    document.querySelectorAll('[data-contrats-tab]').forEach(btn => {
        const actif = btn.dataset.contratsTab === nom;
        btn.classList.toggle('tab-active', actif);
        btn.classList.toggle('text-slate-600', !actif);
    });

    ['admin', 'contrats', 'live', 'tv'].forEach(t => {
        const section = document.getElementById(`tab-${t}`);
        if (section) section.classList.toggle('hidden', t !== nom);
    });

    if (nom === 'admin') {
        renderClasses();
        renderEleves();
        appliquerSectionsSession();
        majTuilesSession();
    }
    if (nom === 'contrats') ouvrirContrats();
    if (nom === 'live') ouvrirLive();
    if (nom === 'tv') ouvrirTV();

    if (nom !== 'live' && liveUnsub) { liveUnsub(); liveUnsub = null; }
    if (nom !== 'tv' && tvUnsub) { tvUnsub(); tvUnsub = null; }
}

function ouvrirContrats() {
    if (!selectedClasse) {
        const conteneur = document.getElementById('ct-prof-container');
        if (conteneur) conteneur.innerHTML = '<p class="text-slate-500 text-sm">Choisis une classe pour configurer les contrats.</p>';
        return;
    }
    if (contratsInitializedFor !== selectedClasse) {
        initContratsProf(selectedClasse);
        contratsInitializedFor = selectedClasse;
    }
}

function ouvrirLive() {
    const conteneur = document.getElementById('contrats-live-container');
    if (!conteneur) return;
    if (liveUnsub) { liveUnsub(); liveUnsub = null; }
    conteneur.innerHTML = '';
    if (!selectedClasse) {
        conteneur.innerHTML = '<p class="text-slate-500 text-sm">Choisis une classe pour afficher le mur des badges.</p>';
        return;
    }
    liveUnsub = renderContratsLive(conteneur, selectedClasse) || null;
}

function ouvrirTV() {
    const conteneur = document.getElementById('contrats-tv-container');
    if (!conteneur) return;
    if (tvUnsub) { tvUnsub(); tvUnsub = null; }
    conteneur.innerHTML = '';
    if (!selectedClasse) {
        conteneur.innerHTML = '<p class="text-slate-500 text-sm">Choisis une classe pour afficher la TV.</p>';
        return;
    }
    tvUnsub = renderContratsTV(conteneur, selectedClasse) || null;
}

// ============================================================
// CONNEXION FIREBASE
// ============================================================
function initConnection() {
    onValue(ref(db, '.info/connected'), (snap) => {
        const enLigne = !!snap.val();
        const dot = document.getElementById('connDot');
        const label = document.getElementById('connLabel');
        if (dot) dot.className = `w-3 h-3 rounded-full ${enLigne ? 'bg-emerald-500' : 'bg-red-500'}`;
        if (label) label.textContent = enLigne ? 'En ligne' : 'Hors ligne';
    });
}

// ============================================================
// HELPERS UI
// ============================================================
function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function statut(message, erreur = false) {
    const el = document.getElementById('adminStatut');
    if (!el) return;
    el.textContent = message;
    el.className = `text-xs font-bold ml-auto ${erreur ? 'text-red-500' : 'text-slate-500'}`;
    clearTimeout(statutTimer);
    statutTimer = setTimeout(() => { el.textContent = ''; }, 6000);
}


// ============================================================
// GRILLE DES ÉLÈVES (photos + codes)
// ============================================================
async function renderEleves() {
    const token = ++renduElevesToken;
    const conteneur = document.getElementById('contratsEleveList');
    const compteur = document.getElementById('contratsEleveCount');
    if (!conteneur) return;

    if (!selectedClasse) {
        conteneur.innerHTML = '';
        if (compteur) compteur.textContent = '';
        majTuilesSession();
        return;
    }

    let eleves = getExistingEleves(selectedClasse);
    if (eleves.some(e => e.codeAutoEval === undefined || e.codeAutoEval === null)) {
        migrerCodesAutoEval(selectedClasse);
        eleves = getExistingEleves(selectedClasse);
    }
    eleves.sort((a, b) => (a.nom || '').localeCompare(b.nom || '') || (a.prenom || '').localeCompare(b.prenom || ''));

    if (compteur) {
        compteur.textContent = `${eleves.length} élève(s) · classe « ${selectedClasse} »`;
    }

    if (eleves.length === 0) {
        conteneur.innerHTML = `
            <div class="col-span-full bg-slate-800 border border-slate-700 rounded-2xl p-5 text-center">
                <p class="text-sm text-slate-500 mb-2">Aucun élève dans cette classe.</p>
                <p class="text-xs text-slate-400">
                    Importe une liste SIECLE / INE, un ZIP de photos iDoceo,
                    ou clique sur <b>🧪 Classe fictive</b> pour tester immédiatement.
                </p>
            </div>`;
        majTuilesSession();
        return;
    }

    conteneur.innerHTML = '';
    for (const eleve of eleves) {
        let url = null;
        try { url = await getPhotoUrl(eleve.id); } catch (e) { url = null; }

        const carte = document.createElement('div');
        carte.className = 'bg-slate-800 border border-slate-700 rounded-2xl p-3 text-center';
        carte.innerHTML = `
            ${url
                ? `<img src="${echapper(url)}" alt="" class="w-20 h-20 mx-auto rounded-full object-cover border-2 border-slate-600">`
                : `<div class="w-20 h-20 mx-auto rounded-full bg-slate-700 flex items-center justify-center text-3xl">👤</div>`}
            <p class="mt-2 text-xs font-black text-slate-200 leading-tight">${echapper(eleve.prenom || '')} ${echapper(eleve.nom || '')}</p>
            <p class="text-[11px] text-slate-400">${echapper(eleve.sexe || '—')}</p>
            <p class="mt-1 inline-block bg-blue-600 text-white text-sm font-black px-3 py-1 rounded-lg">Code ${eleve.codeAutoEval ?? '—'}</p>
        `;
        if (token !== renduElevesToken) return;
        conteneur.appendChild(carte);
    }

    majTuilesSession();
}


// ============================================================
// ADMIN MINIMAL
// ============================================================
function initAdminActions() {
    const btnINE = document.getElementById('btnImportINE');
    if (btnINE) {
        btnINE.addEventListener('click', () => {
            openImportINE();
            // openImportINE pose window.closeImportINE : on l'enveloppe pour
            // rafraîchir classes + élèves à la fermeture (aucun événement émis).
            const fermerOriginal = window.closeImportINE;
            window.closeImportINE = () => {
                try { if (typeof fermerOriginal === 'function') fermerOriginal(); } finally {
                    renderClasses();
                    renderEleves();
                }
            };
        });
    }

    const btnZIP = document.getElementById('btnImportZIP');
    const inputZIP = document.getElementById('contratsZipFile');
    if (btnZIP && inputZIP) {
        btnZIP.addEventListener('click', () => {
            if (!selectedClasse) return alert('Sélectionne une classe d’abord.');
            inputZIP.click();
        });
        inputZIP.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                await importZIP(file, selectedClasse);
                await renderEleves();
                statut(`Photos importées pour « ${selectedClasse} ».`);
            } catch (err) {
                console.error(err);
                alert('Erreur lors de l’import ZIP : ' + err.message);
            }
            e.target.value = '';
        });
    }

    const btnIDoceo = document.getElementById('btnImportIDoceo');
    if (btnIDoceo) {
        btnIDoceo.addEventListener('click', () => {
            if (!selectedClasse) return alert('Sélectionne une classe d’abord.');
            openImportModal(selectedClasse);
        });
    }

    const btnExport = document.getElementById('btnExportExcel');
    if (btnExport) btnExport.addEventListener('click', exporterClasseExcel);

    const btnArchive = document.getElementById('btnArchiverGrist');
    if (btnArchive) btnArchive.addEventListener('click', archiverContratsGrist);

    const btnRefresh = document.getElementById('btnRefreshEleves');
    if (btnRefresh) {
        btnRefresh.addEventListener('click', () => {
            renderClasses();
            renderEleves();
            statut('Liste actualisée.');
        });
    }

    const btnPurge = document.getElementById('btnPurgeEleves');
    if (btnPurge) {
        btnPurge.addEventListener('click', () => {
            if (!selectedClasse) return;
            if (!confirm(`Supprimer TOUS les élèves de la classe « ${selectedClasse} » ?`)) return;
            saveEleves(selectedClasse, []);
            // On efface aussi les résultats nominatifs locaux de cette classe.
            try {
                const tous = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
                delete tous[selectedClasse];
                localStorage.setItem(STORAGE_RESULTATS, JSON.stringify(tous));
            } catch (e) { /* noop */ }
            renderEleves();
            statut('Classe vidée (élèves + résultats locaux).');
        });
    }

    const btnFictive = document.getElementById('btnClasseFictive');
    if (btnFictive) btnFictive.addEventListener('click', creerClasseFictive);

    // « Publier la classe » = l'ancien « Transmettre » + ouverture de la
    // session. Les deux partent ensemble : publier sans session laisserait
    // les iPads sans moyen de se verrouiller à la fin de la séance.
    const btnTransmettre = document.getElementById('btnTransmettre');
    if (btnTransmettre) btnTransmettre.addEventListener('click', publierClasse);

    initBackupActions();
}

// ============================================================
// SESSION DE CLASSE (tuile « 📡 Session »)
// ============================================================
//  Un seul geste publie la classe ET ouvre une session : la config part
//  vers le kiosk, `active_classes` est publié, et un jeton est créé dans
//  `sessions/<jeton>`. Le QR affiché ici ouvre `contrats-eleve.html?s=…`.
//
//  « ⏹ Terminer » ferme la session (le kiosk se verrouille en temps réel)
//  ET retire la classe de `active_classes` : même un iPad ouvert par un
//  ancien lien `?owner=…&classe=…` ne peut plus la choisir.
//
//  Le lien ne transporte que le jeton — ni uid, ni classe, ni mot de passe.
//  Un QR photographié de loin ne donne donc accès à rien d'autre qu'à
//  cette séance, et seulement tant qu'elle est ouverte.
function initSession() {
    document.querySelectorAll('[data-contrats-tuile]').forEach((bouton) => {
        bouton.addEventListener('click', () => ouvrirSectionSession(bouton.dataset.contratsTuile));
    });

    const btnPublier = document.getElementById('btnPublierClasse');
    if (btnPublier) btnPublier.addEventListener('click', publierClasse);

    const btnTerminer = document.getElementById('btnTerminerSession');
    if (btnTerminer) btnTerminer.addEventListener('click', terminerSession);

    const btnCopier = document.getElementById('btnCopierLienSession');
    if (btnCopier) btnCopier.addEventListener('click', copierLienSession);

    const btnOuvrir = document.getElementById('btnOuvrirKioskSession');
    if (btnOuvrir) btnOuvrir.addEventListener('click', ouvrirKioskSession);

    appliquerSectionsSession();
    restaurerSession();
    rendreSession();
}

/** Ouvre une section de la tuile (ou la referme si elle est déjà ouverte). */
function ouvrirSectionSession(id) {
    const cible = SECTIONS_SESSION.includes(id) ? id : '';
    sectionSession = sectionSession === cible ? '' : cible;
    appliquerSectionsSession();
}

function appliquerSectionsSession() {
    document.querySelectorAll('[data-contrats-section]').forEach((section) => {
        section.classList.toggle('hidden', section.dataset.contratsSection !== sectionSession);
    });
    document.querySelectorAll('#contrats-session-tuiles [data-contrats-tuile]').forEach((bouton) => {
        const actif = bouton.dataset.contratsTuile === sectionSession;
        bouton.classList.toggle('border-blue-500', actif);
        bouton.classList.toggle('border-slate-700', !actif);
        bouton.setAttribute('aria-expanded', actif ? 'true' : 'false');
    });
}

// ---- Mémoire de la session affichée -------------------------------
function lireSessionMemorisee() {
    try {
        const valeur = JSON.parse(localStorage.getItem(KEY_SESSION) || 'null');
        if (!valeur || typeof valeur !== 'object') return null;
        const token = String(valeur.token || '').trim();
        return token ? { token, classe: String(valeur.classe || '') } : null;
    } catch (e) {
        return null;
    }
}

function memoriserSession(token, classe) {
    try {
        localStorage.setItem(KEY_SESSION, JSON.stringify({ token, classe }));
    } catch (e) { /* stockage refusé : la session reste affichée jusqu'au rechargement */ }
}

function oublierSessionMemorisee() {
    try { localStorage.removeItem(KEY_SESSION); } catch (e) { /* noop */ }
}

// ---- Ouvrir / fermer la session -----------------------------------
/**
 * « 📡 Publier la classe » : publie la config puis ouvre la session.
 * L'ordre compte — un kiosk qui ouvrirait la session avant la publication
 * afficherait la config par défaut le temps d'un aller-retour.
 */
async function publierClasse() {
    if (publicationEnCours) return;
    if (!selectedClasse) {
        alert('Sélectionne une classe d’abord.');
        return;
    }

    publicationEnCours = true;
    const espace = localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE;
    const bouton = document.getElementById('btnPublierClasse');
    const boutonBarre = document.getElementById('btnTransmettre');

    if (bouton) {
        bouton.disabled = true;
        bouton.textContent = 'Publication…';
    }
    if (boutonBarre) boutonBarre.disabled = true;
    statut(`Publication de « ${selectedClasse} »…`);

    try {
        if (typeof window.ctTransmettre !== 'function') {
            throw new Error('Le module Contrats n’est pas chargé.');
        }

        // 1. Config + activité + active_classes (geste historique).
        await window.ctTransmettre(selectedClasse, { silencieux: true });

        // 2. Une seule session à la fois : republier ferme la précédente.
        //    Sans cela, son QR resterait valide jusqu'à l'expiration (8 h) et
        //    « ⏹ Terminer » ne verrouillerait que la nouvelle session.
        if (sessionCourante && sessionCourante.token) {
            await terminerSessionFirebase(sessionCourante.token).catch(() => null);
        }

        // 3. Session : c'est elle qui porte le lien et le verrouillage.
        //    Écriture VOLONTAIREMENT séparée : une règle Firebase refusant
        //    `sessions/…` ne doit pas se cacher derrière un message générique
        //    — la configuration, elle, est bien partie et les iPads la lisent.
        let token = '';
        try {
            ({ token } = await demarrerSessionFirebase({ classe: selectedClasse, espace }));
        } catch (erreurSession) {
            console.error('[Contrats] Ouverture de session impossible :', erreurSession);
            throw new Error(
                'La classe est publiée, mais la session n’a pas pu être ouverte ('
                + erreurSession.message
                + '). Vérifie la règle Firebase du nœud « sessions ».'
            );
        }

        memoriserSession(token, selectedClasse);
        ecouterSession(token);

        sectionSession = 'session';
        appliquerSectionsSession();
        statut(`Classe « ${selectedClasse} » publiée : session ouverte.`);
    } catch (erreur) {
        console.error('[Contrats] Publication impossible :', erreur);
        statut('Publication impossible : ' + erreur.message, true);
        alert('❌ Publication impossible : ' + erreur.message);
    } finally {
        publicationEnCours = false;
        if (bouton) {
            bouton.disabled = false;
            bouton.textContent = '📡 Publier la classe';
        }
        if (boutonBarre) boutonBarre.disabled = !selectedClasse;
    }
}

/**
 * « ⏹ Terminer la session » : ferme la session PUIS dépublie la classe.
 * Fermer d'abord est volontaire : le kiosk se verrouille sur le nœud de
 * session, sans attendre que la dépublication arrive.
 */
async function terminerSession() {
    if (!sessionCourante || !sessionCourante.token) return;

    const classe = String(sessionCourante.classe || selectedClasse || '');
    const question = classe
        ? `Terminer la session de « ${classe} » ?\n\nLes iPads branchés sur le QR seront bloqués immédiatement.`
        : 'Terminer la session ?\n\nLes iPads branchés sur le QR seront bloqués immédiatement.';
    if (!confirm(question)) return;

    const espace = String(sessionCourante.espace || localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE);
    const bouton = document.getElementById('btnTerminerSession');
    if (bouton) bouton.disabled = true;
    statut('Fermeture de la session…');

    try {
        await terminerSessionFirebase(sessionCourante.token);
        if (classe) await depublierClasseFirebase(espace, classe);
        oublierSessionMemorisee();
        statut('Session terminée : les kiosks sont bloqués.');
    } catch (erreur) {
        console.error('[Contrats] Fermeture impossible :', erreur);
        statut('Fermeture impossible : ' + erreur.message, true);
    }

    // L'écouteur met l'affichage à jour ; on force un rendu même hors réseau.
    rendreSession();
}

/** Suit la session en temps réel (elle peut expirer ou être fermée ailleurs). */
function ecouterSession(token) {
    if (sessionUnsub) { sessionUnsub(); sessionUnsub = null; }

    const memorisee = lireSessionMemorisee();
    sessionCourante = {
        token,
        classe: memorisee && memorisee.classe ? memorisee.classe : selectedClasse
    };
    rendreSession();

    sessionUnsub = ecouterSessionFirebase(token, (session) => {
        sessionCourante = session ? { token, ...session } : null;
        if (!session) oublierSessionMemorisee();
        rendreSession();
        if (session && !etatSession(session).active) oublierSessionMemorisee();
    }, (erreur) => {
        console.warn('[Contrats] Suivi de session indisponible :', erreur);
    });
}

/** Rouvre le panneau sur la session en cours après un rechargement. */
function restaurerSession() {
    const memorisee = lireSessionMemorisee();
    if (!memorisee) return;
    ecouterSession(memorisee.token);
}

// ---- Lien, QR, actions --------------------------------------------
function lienSessionCourant() {
    if (!sessionCourante || !sessionCourante.token) return '';
    return construireLienSession({
        base: 'cross-training-eleve.html',
        token: sessionCourante.token,
        urlCourante: window.location.href
    });
}

async function copierLienSession() {
    const lien = lienSessionCourant();
    if (!lien) return;
    try {
        await navigator.clipboard.writeText(lien);
        statut('Lien de session copié.');
    } catch (erreur) {
        alert(`Copie impossible. Lien à recopier :\n\n${lien}`);
    }
}

function ouvrirKioskSession() {
    const lien = lienSessionCourant();
    if (!lien) return;
    window.open(lien, '_blank', 'noopener');
}

// ---- Rendu ---------------------------------------------------------
/**
 * Reflète l'état de la session : badge, boutons, mode d'emploi ou QR.
 * Appelé à chaque mise à jour Firebase, donc aussi quand la session
 * expire ou est fermée depuis un autre appareil.
 */
function rendreSession() {
    const etat = etatSession(sessionCourante);

    const badge = document.getElementById('sessionBadge');
    if (badge) {
        badge.textContent = etat.existe ? etat.libelle : 'Aucune session';
        badge.className = 'text-[11px] font-black uppercase px-3 py-1 rounded-full '
            + (etat.active
                ? 'bg-emerald-600 text-white'
                : (etat.existe ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'));
    }

    const vide = document.getElementById('session-vide');
    const bloc = document.getElementById('session-active');
    if (vide) vide.classList.toggle('hidden', etat.active);
    if (bloc) bloc.classList.toggle('hidden', !etat.active);

    const btnTerminer = document.getElementById('btnTerminerSession');
    if (btnTerminer) btnTerminer.disabled = !etat.active;

    const classeEl = document.querySelector('#panneau-session [data-session-classe]');
    if (classeEl && etat.classe) classeEl.textContent = etat.classe;

    const heureEl = document.querySelector('#panneau-session [data-session-heure]');
    if (heureEl) {
        const debut = Number(sessionCourante && sessionCourante.createdAt);
        heureEl.textContent = Number.isFinite(debut) && debut > 0
            ? new Date(debut).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
            : '—';
    }

    if (etat.active) afficherQrSession();
    else viderQrSession();

    majTuilesSession();
}

function afficherQrSession() {
    const lien = lienSessionCourant();
    const champ = document.getElementById('session-lien');
    if (champ) champ.textContent = lien;

    const zone = document.getElementById('session-qr');
    if (!zone || !lien) return;

    // Le QR n'est régénéré que si le lien change : chaque rendu Firebase
    // ne doit pas faire clignoter l'image sous les yeux du professeur.
    if (zone.dataset.signature === lien) return;
    zone.dataset.signature = lien;
    zone.innerHTML = '';

    if (typeof window.QRCode === 'function') {
        try {
            new window.QRCode(zone, {
                text: lien,
                width: 208,
                height: 208,
                correctLevel: window.QRCode.CorrectLevel.M
            });
        } catch (erreur) {
            zone.textContent = 'QR indisponible';
        }
    } else {
        zone.innerHTML = '<p class="text-[10px] text-slate-500 p-2 text-center">QR indisponible<br>(librairie absente)</p>';
    }

    zone.title = texteLienSession({
        classe: sessionCourante && sessionCourante.classe,
        lien,
        expireLe: sessionCourante && sessionCourante.expireAt
            ? new Date(sessionCourante.expireAt).toLocaleString('fr-FR')
            : ''
    });
}

function viderQrSession() {
    const zone = document.getElementById('session-qr');
    if (zone) {
        zone.innerHTML = '';
        delete zone.dataset.signature;
    }
    const champ = document.getElementById('session-lien');
    if (champ) champ.textContent = '';
}

// ---- Tuiles --------------------------------------------------------
function ecrireTuile(id, sousTitre, etat) {
    const bouton = document.querySelector(`#contrats-session-tuiles [data-contrats-tuile="${id}"]`);
    if (!bouton) return;

    const sous = bouton.querySelector('[data-sous-titre]');
    if (sous) sous.textContent = sousTitre;

    const badge = bouton.querySelector('[data-badge]');
    if (badge) badge.textContent = etat === 'ok' ? '✅' : (etat === 'a-completer' ? '🟡' : '⬜');

    bouton.title = sousTitre;
}

/** Sous-titres et badges des quatre tuiles (aucun accès réseau). */
function majTuilesSession() {
    const classes = lireClasses();
    const nbEleves = selectedClasse ? getExistingEleves(selectedClasse).length : 0;
    const etat = etatSession(sessionCourante);

    ecrireTuile(
        'classe',
        selectedClasse ? `${selectedClasse} · ${classes.length} classe(s)` : 'choisir une classe',
        selectedClasse ? 'ok' : 'a-completer'
    );
    ecrireTuile('session', etat.libelle, etat.active ? 'ok' : 'a-completer');
    ecrireTuile(
        'eleves',
        selectedClasse ? `${nbEleves} élève(s) · ${selectedClasse}` : 'choisir une classe',
        selectedClasse && nbEleves > 0 ? 'ok' : 'a-completer'
    );
    ecrireTuile('sauvegarde', 'export / import', 'outil');
}


// ============================================================
// SAUVEGARDE / RESTAURATION
// ============================================================
function initBackupActions() {
    const btnExport = document.getElementById('btnExportBackup');
    if (btnExport) {
        btnExport.addEventListener('click', async () => {
            try {
                const res = await exporterToutesLesDonnees('Contrats');
                if (res && res.mode === 'cancelled') statut('Sauvegarde annulée.');
                else statut('Sauvegarde générée.');
            } catch (e) {
                alert('Erreur lors de la sauvegarde : ' + e.message);
            }
        });
    }

    const btnImport = document.getElementById('btnImportBackup');
    const input = document.getElementById('contratsBackupFile');
    if (btnImport && input) {
        btnImport.addEventListener('click', () => input.click());
        input.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            if (!confirm('Restaurer cette sauvegarde ?\nLes données locales actuelles (classes, élèves, codes, résultats) seront écrasées.\n\nLes photos ne sont pas incluses dans le fichier.')) {
                e.target.value = '';
                return;
            }
            try {
                const res = await importerFichierSync(file);
                alert(`✅ Restauration réussie : ${res.nbRestaurées} clé(s).\nLa page va recharger.`);
                location.reload();
            } catch (err) {
                alert('Erreur lors de la restauration : ' + err.message);
                e.target.value = '';
            }
        });
    }
}

// ============================================================
// EXPORT EXCEL (élèves + résultats contrats)
// ============================================================
async function exporterClasseExcel() {
    if (!selectedClasse) return alert('Sélectionne une classe d’abord.');

    const eleves = getExistingEleves(selectedClasse);
    const feuilles = [{
        nom: 'Élèves',
        colonnes: [
            { nom: 'Nom de famille', cle: 'nom' },
            { nom: 'Prénom', cle: 'prenom' },
            { nom: 'Code', cle: 'codeAutoEval' },
            { nom: 'Sexe', cle: 'sexe' }
        ],
        donnees: eleves.map(e => ({ ...e, codeAutoEval: e.codeAutoEval ?? '' }))
    }];

    const resultats = lireResultatsLocaux(selectedClasse);
    if (resultats.length > 0) {
        let config = null;
        try { config = await getContratsConfigSnapshot(selectedClasse); } catch (e) { config = null; }
        if (!config) config = construireConfigContratsDefaut();

        const parCode = {};
        eleves.forEach(e => {
            if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) {
                parCode[String(e.codeAutoEval)] = e;
            }
        });

        feuilles.push({
            nom: 'Résultats',
            colonnes: [
                { nom: 'Date', cle: 'date' },
                { nom: 'Élève', cle: 'eleve' },
                { nom: 'Code', cle: 'code' },
                { nom: 'Rôle', cle: 'role' },
                { nom: 'Mouvement', cle: 'mouvement' },
                { nom: 'Niveau', cle: 'niveau' },
                { nom: 'Rang', cle: 'rang' },
                { nom: 'Reps', cle: 'reps' },
                { nom: 'NO REP', cle: 'norep' },
                { nom: 'Décision prof', cle: 'decision' },
                { nom: 'Séance', cle: 'seance' }
            ],
            donnees: resultats.map(r => {
                const eleve = parCode[String(r.code)] || null;
                return {
                    date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
                    eleve: eleve ? `${eleve.prenom} ${eleve.nom}` : '',
                    code: r.code ?? '',
                    role: r.role ?? '',
                    mouvement: libelleMouvement(config, r.contrat),
                    niveau: r.niveau ?? '',
                    rang: r.rang ?? '',
                    reps: r.reps ?? '',
                    norep: r.norep ?? '',
                    decision: r.valideParProf === true ? 'Validée' : (r.valideParProf === false ? 'Invalidée' : ''),
                    seance: r.seance ?? ''
                };
            })
        });
    }

    exporterVersExcel('CrossTraining', selectedClasse, feuilles);
    statut('Export Excel généré.');
}

// ============================================================
// ARCHIVAGE LONG TERME (Grist) — fin de séance
// ============================================================
// Le temps réel reste Firebase ; Grist ne reçoit qu'un instantané NOMINATIF
// de fin de séance (principe « deux vitesses » décrit dans archive-service.js).
// Sans configuration Grist, le service propose une saisie unique (stockée dans
// le navigateur) puis bascule sur un export Excel : le professeur ne perd
// jamais ses résultats, même sans jeton Grist.
async function archiverContratsGrist() {
    if (!selectedClasse) return alert('Sélectionne une classe d’abord.');

    // On archive les résultats déjà consolidés en local : ils contiennent les
    // décisions du professeur (validation / invalidation) et les évaluations
    // arrivées par le QR de secours comme par Firebase.
    const resultats = lireResultatsLocaux(selectedClasse);
    if (resultats.length === 0) {
        statut('Aucun résultat à archiver pour l’instant.');
        return alert('Aucun résultat à archiver : les évaluations arrivent du kiosk (ou du veilleur).');
    }

    let config = null;
    try { config = await getContratsConfigSnapshot(selectedClasse); } catch (e) { config = null; }
    if (!config) config = construireConfigContratsDefaut();

    const lignes = normaliserGenerique(selectedClasse, 'cross-training', resultats);
    if (lignes.length === 0) {
        statut('Rien à archiver.');
        return;
    }

    statut(`Archivage de ${lignes.length} résultat(s)…`);
    try {
        const { cible, nb } = await archiver('Cross Training – Contrats', selectedClasse, lignes);
        statut(cible === 'grist'
            ? `🗄️ ${nb} résultat(s) archivé(s) dans Grist.`
            : `Grist indisponible : ${nb} résultat(s) exporté(s) en Excel.`);
    } catch (e) {
        console.error('[Contrats] Archivage impossible', e);
        alert('Archivage impossible : ' + e.message);
    }
}

function lireResultatsLocaux(classe) {
    try {
        const tous = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
        return Array.isArray(tous[classe]) ? tous[classe] : [];
    } catch (e) {
        return [];
    }
}

function libelleMouvement(config, contratId) {
    const role = (config?.roles || []).find(r => r && r.id === 'athlete');
    const mouvement = (role?.contrats || []).find(c => c && c.id === contratId);
    return mouvement ? mouvement.label || contratId : (contratId || '');
}


// ============================================================
// CLASSE FICTIVE (test immédiat, 100 % local)
// ============================================================
async function creerClasseFictive() {
    const saisie = prompt('Combien d’élèves fictifs créer ?', '24');
    if (saisie === null) return;
    const nb = parseInt(saisie, 10);
    if (!nb || nb <= 0) return alert('Nombre invalide.');

    const classes = lireClasses();
    let nom = 'Démo-Contrats';
    let suffixe = 2;
    while (classes.includes(nom)) nom = `Démo-Contrats-${suffixe++}`;

    classes.push(nom);
    ecrireClasses(classes);

    const eleves = genererElevesFictifs(nb);
    saveEleves(nom, eleves);
    migrerCodesAutoEval(nom);

    renderClasses();
    const select = document.getElementById('selectClasse');
    if (select) select.value = nom;
    setSelectedClasse(nom);

    // Publie la classe pour le kiosk et envoie la config par défaut :
    // un élève peut saisir son code immédiatement, sans configuration préalable.
    try {
        const profCode = localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE;
        const baseProf = `${getEtab()}/profs/${profCode}`;
        await set(ref(db, `${baseProf}/active_classes/${nom}`), true);
        if (typeof window.ctTransmettre === 'function') {
            await window.ctTransmettre(nom, { silencieux: true });
        }
        statut(`Classe fictive « ${nom} » créée et publiée pour le kiosk.`);
    } catch (err) {
        console.error('[Contrats] Publication classe fictive impossible :', err);
        statut('Classe fictive créée en local (Firebase indisponible).', true);
    }

    alert(
        `✅ Classe fictive « ${nom} » créée avec ${nb} élève(s).\n\n` +
        `Les codes personnels vont de 1 à ${nb} (visibles sous chaque photo).\n` +
        `La classe a été publiée pour le kiosk : ouvre « 📱 Ouvrir le kiosk », ` +
        `choisis « ${nom} », puis saisis un code.`
    );
}

function genererElevesFictifs(nb) {
    const PRENOMS_M = ['Lucas', 'Hugo', 'Nathan', 'Louis', 'Jules', 'Adam', 'Gabriel', 'Raphaël', 'Arthur', 'Théo', 'Paul', 'Ethan', 'Noah', 'Tom', 'Maxime'];
    const PRENOMS_F = ['Emma', 'Léa', 'Chloé', 'Manon', 'Camille', 'Sarah', 'Inès', 'Lou', 'Jade', 'Alice', 'Lina', 'Rose', 'Anna', 'Zoé', 'Juliette'];
    const NOMS = ['Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'David', 'Bertrand', 'Roux', 'Vincent', 'Fournier', 'Morel', 'Girard', 'André', 'Lefèvre', 'Mercier', 'Dupont', 'Lambert', 'Bonnet', 'François', 'Martinez'];

    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const normalise = str => str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

    const idsUtilises = new Set();
    const eleves = [];

    for (let i = 0; i < nb; i++) {
        const sexe = Math.random() < 0.5 ? 'M' : 'F';
        const prenom = sexe === 'M' ? pick(PRENOMS_M) : pick(PRENOMS_F);
        const nom = pick(NOMS);

        const baseId = `${normalise(nom)}_${normalise(prenom).charAt(0)}`;
        let id = baseId;
        let suffixe = 2;
        while (idsUtilises.has(id)) { id = `${baseId}${suffixe++}`; }
        idsUtilises.add(id);

        eleves.push({
            id,
            prenom,
            nom: nom.toUpperCase(),
            sexe,
            vma: Math.round((8 + Math.random() * 7) * 10) / 10,
            palier: 0,
            longueur: null,
            sprint30: null,
            force: 0
        });
    }

    return eleves;
}

