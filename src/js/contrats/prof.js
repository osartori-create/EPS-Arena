// src/js/contrats/prof.js
// Coque légère de la version autonome « Escalade – Contrats » (côté professeur).
// Réutilise les modules existants sans les modifier :
//   - escalade-contrats-prof.js  (config / séance / séquence / transmettre)
//   - escalade-contrats-live.js  (mur des badges)
//   - escalade-contrats-tv.js    (distribution par couleurs)
//   - admin-service / ine-import / import-service / export-service / sync-service
//
// Transport v0 : Firebase (comme le projet principal). Le sélecteur
// auto / hub / QR viendra s'insérer ici plus tard sans toucher aux modules.

import { db, ref, onValue, set, getEtab } from '../core/firebase-service.js';
import { initContratsProf, cleanupContratsProf } from '../modules/escalade/escalade-contrats-prof.js';
import { renderContratsLive } from '../modules/escalade/escalade-contrats-live.js';
import { renderContratsTV } from '../modules/escalade/escalade-contrats-tv.js';
import { getContratsConfigSnapshot } from '../modules/escalade/escalade-contrats-firebase.js';
import { construireConfigContratsDefaut } from '../modules/escalade/escalade-contrats-config.js';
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
import { normaliserContrats, archiver } from '../services/archive-service.js';
import { exporterToutesLesDonnees, importerFichierSync } from '../services/sync-service.js';
import { identiteCourante } from '../core/auth-service.js';
import { lireEspaceLocal, alignerEspaceLocal } from '../core/espace-local.js';
import { initCompteEnseignant } from '../ui/prof/compte-enseignant.js';
import { etatEspace } from './espace-prof.js';

const KEY_CLASSES = 'eps_arena_classes';
const KEY_PROF = 'eps_arena_profCode';
const KEY_SELECTED = 'eps_arena_contrats_classe';
const STORAGE_RESULTATS = 'eps_arena_escalade_contrats_resultats';
const DEFAULT_PROF_CODE = 'CONTRATS';

let selectedClasse = '';
let contratsInitializedFor = '';
let currentTab = 'admin';
let liveUnsub = null;
let tvUnsub = null;
let statutTimer = null;
// Jeton de rendu : deux appels concurrents (changement d'onglet + changement de
// classe) ne doivent pas empiler deux fois les cartes élèves.
let renduElevesToken = 0;

// ============================================================
// POINT D'ENTRÉE
// ============================================================
export function initContratsPage() {
    initProfCode();
    initClasses();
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

    if (changee || options.forcer) {
        contratsInitializedFor = '';
        renderEleves();
    }

    if (!selectedClasse) {
        try { cleanupContratsProf(); } catch (e) { /* noop */ }
        const conteneur = document.getElementById('contrats-prof-container');
        if (conteneur) conteneur.innerHTML = '<p class="text-slate-500 text-sm">Choisis une classe pour configurer les contrats.</p>';
        if (liveUnsub) { liveUnsub(); liveUnsub = null; }
        if (tvUnsub) { tvUnsub(); tvUnsub = null; }
        return;
    }

    if (currentTab === 'contrats') ouvrirContrats();
    if (currentTab === 'live') ouvrirLive();
    if (currentTab === 'tv') ouvrirTV();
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
    }
    if (nom === 'contrats') ouvrirContrats();
    if (nom === 'live') ouvrirLive();
    if (nom === 'tv') ouvrirTV();

    if (nom !== 'live' && liveUnsub) { liveUnsub(); liveUnsub = null; }
    if (nom !== 'tv' && tvUnsub) { tvUnsub(); tvUnsub = null; }
}

function ouvrirContrats() {
    if (!selectedClasse) {
        const conteneur = document.getElementById('contrats-prof-container');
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

    const btnTransmettre = document.getElementById('btnTransmettre');
    if (btnTransmettre) {
        btnTransmettre.addEventListener('click', async () => {
            if (!selectedClasse) return alert('Sélectionne une classe d’abord.');
            if (typeof window.contratsTransmettre !== 'function') {
                return alert('Le module Contrats n’est pas chargé.');
            }
            try {
                await window.contratsTransmettre(selectedClasse);
                statut(`Contrats transmis pour « ${selectedClasse} ».`);
            } catch (e) {
                statut('Transmission impossible : ' + e.message, true);
            }
        });
    }

    initBackupActions();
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
                { nom: 'Contrat', cle: 'contrat' },
                { nom: 'Score parlant', cle: 'score' },
                { nom: 'Réussi', cle: 'reussi' },
                { nom: 'Décision prof', cle: 'decision' },
                { nom: 'Séance', cle: 'seance' }
            ],
            donnees: resultats.map(r => {
                const eleve = parCode[String(r.code)] || null;
                return {
                    date: r.timestamp ? new Date(r.timestamp).toLocaleString('fr-FR') : '',
                    eleve: eleve ? `${eleve.prenom} ${eleve.nom}` : '',
                    code: r.code ?? '',
                    role: r.role || '',
                    contrat: libelleContrat(config, r.role, r.contrat),
                    score: r.scoreParlant ?? '',
                    reussi: r.valide === true ? 'Oui' : (r.valide === false ? 'Non' : ''),
                    decision: r.valideParProf === true ? 'Validée' : (r.valideParProf === false ? 'Invalidée' : ''),
                    seance: r.seance ?? ''
                };
            })
        });
    }

    exporterVersExcel('ContratsEscalade', selectedClasse, feuilles);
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

    const lignes = normaliserContrats(selectedClasse, resultats, getExistingEleves(selectedClasse), config);
    if (lignes.length === 0) {
        statut('Rien à archiver.');
        return;
    }

    statut(`Archivage de ${lignes.length} résultat(s)…`);
    try {
        const { cible, nb } = await archiver('Contrats escalade', selectedClasse, lignes);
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

function libelleContrat(config, roleId, contratId) {
    const role = (config?.roles || []).find(r => r && r.id === roleId);
    const contrat = (role?.contrats || []).find(c => c && c.id === contratId);
    return contrat ? `${contrat.label} · ${contrat.titre || ''}`.trim() : (contratId || '');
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
        if (typeof window.contratsTransmettre === 'function') {
            await window.contratsTransmettre(nom, { silencieux: true });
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

