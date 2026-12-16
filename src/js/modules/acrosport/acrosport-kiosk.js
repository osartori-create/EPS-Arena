// src/js/modules/acrosport/acrosport-kiosk.js
// Kiosk élève du module « Acrosport ».
// Flux : code personnel -> groupe (composé au kiosk, ou transmis par le
// professeur) -> construction de l'enchaînement (avec attribution « qui fait
// quoi » FIGURE PAR FIGURE) -> schéma fil de fer facultatif sur une photo
// LOCALE -> envoi libre au professeur (aucun palier n'est calculé ici : le prof
// choisit la couleur après avoir vu la prestation).
// Comme en Danse, les élèves peuvent COMPOSER EUX-MÊMES leur groupe : ils
// saisissent les codes de leurs camarades, le groupe est publié en temps réel
// dans /acrosport/groupees (nœud séparé de `config`, cf. acrosport-groupes.js).
// Aucun réglage à activer : la composition est TOUJOURS proposée. Le
// glisser-déposer du professeur reste le filet de sécurité — s'il a déjà placé
// l'élève dans un groupe, ce groupe est trouvé en premier et l'élève y entre
// directement ; sinon il compose le sien.
// 100 % anonyme côté Firebase : seul le code circule, jamais le nom ni la photo.
// Les membres d'un groupe ne sont connus que par leur code anonyme.

import {
    listenAcrosportConfig,
    listenAcrosportPerformances,
    listenAcrosportGroupesComposes,
    addAcrosportPerformance
} from './acrosport-firebase.js';
import {
    bornesGroupeCompose,
    composerGroupeCompose,
    groupeComposeDeCode,
    groupesComposesListe,
    enregistrerGroupeComposeClasse
} from './acrosport-groupes.js';
import { getExistingEleves } from '../../services/admin-service.js';
import {
    enchainementVide,
    palierGroupe,
    prochainPalier,
    couvertureRoles,
    figureVide,
    croquisVide,
    normaliserEnchainement,
    CHAMP_ROLE
} from './acrosport-core.js';
import {
    ROLES,
    FIGURES,
    etapesStructure,
    NIVEAUX_COMPLEXITE,
    COULEURS_CROQUIS,
    normaliserRessources
} from './acrosport-config.js';
import { dessinerCroquis, attacherDessinCroquis } from './acrosport-croquis.js';
import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';

let currentClasse = '';
let currentConfig = null;
let performances = {};
let currentCode = '';
let currentGroupe = null;
let enchainement = enchainementVide();
let ecranConfirmation = false;
let configListener = null;
let perfListener = null;

// Groupes composés PAR LES ÉLÈVES (nœud /acrosport/groupees, temps réel).
let groupesComposes = {};
let groupesListener = null;

// Écran affiché : sert à ce que les listeners Firebase ne re-rendent QUE les
// écrans en lecture (code / groupe) et ne détruisent jamais une saisie en
// cours de composition.
let ecranCourant = 'code';

// Composition en cours (écran « Composer notre groupe »).
let codeEnComposition = '';
let codesSaisis = [];
let erreurComposition = '';

// Ressourcethèque : chemin du dossier affiché (dossiers/sous-dossiers) + visionneuse.
let ressourcesChemin = [];
let ressourceOuverte = null;

// « Carnet d'entraînement » : quand un élève revient avec son code, on recharge
// le dernier enchaînement envoyé par son groupe au lieu de repartir de zéro.
let performancesChargees = false; // le listener Firebase a-t-il déjà livré les données ?
let restauree = false;            // a-t-on déjà rechargé l'état pour ce groupe ?

// « Schéma fil de fer » PAR FIGURE : chaque figure a son propre croquis, et sa
// photo de référence reste EN MÉMOIRE sur la tablette (jamais envoyée) ; seuls
// les traits partent dans l'enchaînement.
let croquisPhotos = {}; // { [indexFigure]: { image: HTMLImageElement, url: string } }
let croquisCouleur = COULEURS_CROQUIS[0].couleur;
let croquisPleinEcran = null;      // { index } : figure en édition plein écran (ou null)
let detacherCroquisPleinEcran = null;

// ============================================================
// HELPERS DOM
// ============================================================
function getContainer() {
    let el = document.getElementById('acrosport-module');
    if (!el) {
        el = document.createElement('div');
        el.id = 'acrosport-module';
        el.className = 'space-y-4';
        const screen = document.getElementById('activity-screen');
        if (screen) screen.appendChild(el);
    }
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

function chip(actif, action, label) {
    const cls = actif
        ? 'bg-blue-600 text-white border-blue-400'
        : 'bg-slate-900 text-slate-300 border-slate-700';
    return `<button onclick="${action}" class="px-3 py-2 rounded-xl text-xs font-bold border ${cls} active:scale-95">${echapper(label)}</button>`;
}

// ============================================================
// SCHÉMA « FIL DE FER » PAR FIGURE (photo locale + traits anonymes)
// ============================================================
function libererPhotoFigure(index) {
    const photo = croquisPhotos[index];
    if (photo && photo.url) {
        try { URL.revokeObjectURL(photo.url); } catch (err) { /* noop */ }
    }
    delete croquisPhotos[index];
}

function libererPhotosCroquis() {
    Object.keys(croquisPhotos).forEach(k => libererPhotoFigure(k));
    croquisPhotos = {};
}

// Croquis PROPRE à la figure `index` (créé à la volée si absent).
function croquisFigure(index) {
    const fig = (enchainement.figures || [])[index];
    if (!fig) return croquisVide();
    if (!fig.croquis || typeof fig.croquis !== 'object') fig.croquis = croquisVide();
    if (!Array.isArray(fig.croquis.traits)) fig.croquis.traits = [];
    return fig.croquis;
}

function dessinerCroquisKiosk(index) {
    const canvas = document.getElementById(`acrosport-croquis-canvas-${index}`);
    if (!canvas) return;
    const photo = croquisPhotos[index];
    dessinerCroquis(canvas, croquisFigure(index), {
        photo: photo ? photo.image : null
    });
}

function majCompteurCroquis(index) {
    const el = document.getElementById(`acrosport-croquis-compteur-${index}`);
    if (el) el.textContent = `${croquisFigure(index).traits.length} trait(s)`;
}

// Ré-attache les éditeurs après chaque re-rendu (l'écran est reconstruit en innerHTML).
function monterEditeurCroquis() {
    (enchainement.figures || []).forEach((_, index) => {
        const canvas = document.getElementById(`acrosport-croquis-canvas-${index}`);
        if (!canvas) return;
        const c = croquisFigure(index);
        if (!c.largeur) c.largeur = Math.round(canvas.clientWidth || 0);
        if (!c.hauteur) c.hauteur = Math.round(canvas.clientHeight || 0);
        dessinerCroquisKiosk(index);
        attacherDessinCroquis(canvas, {
            getCroquis: () => croquisFigure(index),
            getCouleur: () => croquisCouleur,
            getPhoto: () => (croquisPhotos[index] ? croquisPhotos[index].image : null),
            surModifie: () => majCompteurCroquis(index)
        });
    });
}

// Éditeur PROPRE à une figure (colonne de droite de la carte figure).
// Le bouton 🗑️ n'efface QUE le croquis de cette figure (traits + photo).
function blocCroquisKiosk(index) {
    const nbTraits = croquisFigure(index).traits.length;
    const aPhoto = !!croquisPhotos[index];
    const palette = COULEURS_CROQUIS.map((n, i) => {
        const actif = croquisCouleur === n.couleur;
        const cls = actif ? 'border-white scale-110' : 'border-slate-600 opacity-70';
        return `<button type="button" data-croquis-couleur="${i}"
            onclick="window.acrosportKioskCroquisCouleur(${index},${i})"
            title="${echapper(n.label)}"
            aria-label="${echapper(n.label)}"
            class="w-8 h-8 rounded-full border-2 ${cls} active:scale-95"
            style="background:${n.couleur}"></button>`;
    }).join('');

    return `<div class="bg-slate-800/60 p-2 rounded-xl border border-slate-700 space-y-1.5">
        <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[10px] font-black uppercase text-slate-500">📐 Fil de fer</span>
            <span id="acrosport-croquis-compteur-${index}" class="text-[10px] font-bold text-slate-400">${nbTraits} trait(s)</span>
            <button type="button" onclick="window.acrosportKioskCroquisAgrandir(${index})" title="Tracer en plein écran"
                class="ml-auto bg-slate-700 px-2 py-1 rounded-lg text-[11px] font-black text-white active:scale-95">⛶ Plein écran</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
            ${palette}
            <button type="button" onclick="window.acrosportKioskCroquisPhoto(${index})" title="Prendre une photo"
                class="bg-slate-700 px-2 py-1 rounded-lg text-[11px] font-black text-white active:scale-95">📷</button>
            ${aPhoto ? `<button type="button" onclick="window.acrosportKioskCroquisSansPhoto(${index})" title="Retirer la photo (les traits restent)"
                class="bg-slate-900 px-2 py-1 rounded-lg text-[11px] font-black text-slate-300 border border-slate-700 active:scale-95">🚫</button>` : ''}
            <button type="button" onclick="window.acrosportKioskCroquisAnnuler(${index})" title="Annuler le dernier trait"
                class="bg-slate-900 px-2 py-1 rounded-lg text-[11px] font-black text-slate-300 border border-slate-700 active:scale-95">↩️</button>
            <button type="button" onclick="window.acrosportKioskCroquisEffacer(${index})" title="Effacer le croquis de cette figure"
                class="bg-red-950 px-2 py-1 rounded-lg text-[11px] font-black text-red-300 border border-red-800 active:scale-95">🗑️</button>
        </div>
        <canvas id="acrosport-croquis-canvas-${index}"
            class="w-full rounded-lg border border-slate-600 bg-slate-950"
            style="height:150px;touch-action:none"></canvas>
        <input id="acrosport-croquis-photo-input-${index}" type="file" accept="image/*" capture="environment"
            class="hidden" onchange="window.acrosportKioskCroquisFichier(${index}, this)">
    </div>`;
}

// Échelle de complexification utilisée pour l'auto-évaluation : on reprend les
// paliers configurés par le prof (id/label/couleur), avec repli sur la constante.
function niveauxComplexite() {
    const paliers = (currentConfig && Array.isArray(currentConfig.paliers)) ? currentConfig.paliers : [];
    if (paliers.length) {
        return paliers.map(p => ({ id: p.id, label: p.label, couleur: p.couleur }));
    }
    return NIVEAUX_COMPLEXITE;
}

// Boutons de niveau de complexification d'une figure (auto-déclaration groupe).
// Le niveau choisi est TRÈS visible : anneau jaune épais + agrandissement + ✓
// (un simple fond jaune serait illisible sur le niveau « Noir »).
function boutonsComplexite(figure, index) {
    const niveaux = niveauxComplexite();
    const choisi = niveaux.find(n => n.id === figure.couleur) || null;

    const btns = niveaux.map(n => {
        const actif = figure.couleur === n.id;
        const style = `background:${n.couleur};color:${texteLisible(n.couleur)}`;
        const cls = actif
            ? 'ring-4 ring-yellow-300 scale-110 border-white shadow-xl z-10'
            : 'border-transparent opacity-85';
        return `<button onclick="window.acrosportKioskFigureCouleur(${index},'${n.id}')"
            class="relative flex-1 min-w-[64px] px-2 py-2.5 rounded-xl text-xs font-black text-center border-2 transition-transform active:scale-95 ${cls}"
            style="${style}">
            ${actif ? '<span class="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-yellow-300 text-slate-900 text-[11px] font-black flex items-center justify-center border-2 border-slate-900">✓</span>' : ''}
            ${echapper(n.label)}
        </button>`;
    }).join(' ');

    const badge = choisi
        ? `<span class="px-2 py-1 rounded-full text-[11px] font-black border-2 border-yellow-300" style="background:${choisi.couleur};color:${texteLisible(choisi.couleur)}">Niveau : ${echapper(choisi.label)}</span>`
        : '<span class="px-2 py-1 rounded-full text-[11px] font-bold text-slate-500 bg-slate-900 border border-slate-700">Niveau : non précisé</span>';

    return `<div class="space-y-2 bg-slate-800/60 p-2 rounded-xl border border-slate-700">
        <div class="flex flex-wrap items-center gap-2">
            <span class="text-[10px] font-black uppercase text-slate-400">Complexité déclarée</span>
            ${badge}
        </div>
        <div class="flex flex-wrap items-stretch gap-2">${btns}</div>
    </div>`;
}

// Champ libre d'un temps de structure : TOUJOURS visible (aucun bouton à
// cocher). Simple note informative relue par le professeur.
function blocStructureKiosk(etape) {
    const note = ((enchainement.structureNotes || {})[etape.id]) || '';
    return `<label class="block">
        <span class="block text-[10px] font-black uppercase text-slate-400 mb-1">${echapper(etape.label)}</span>
        <textarea rows="2" placeholder="${echapper(etape.placeholder || 'Décris ce temps…')}"
            oninput="window.acrosportKioskStructureNote('${etape.id}', this.value)"
            class="w-full bg-slate-900 text-[11px] text-white rounded-lg px-2 py-1 border border-slate-600">${echapper(note)}</textarea>
    </label>`;
}

function badgePalier(palier) {
    if (!palier) {
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold text-slate-400 bg-slate-900 border border-slate-700">Aucun palier</span>';
    }
    return `<span class="px-2 py-1 rounded-full text-xs font-black" style="background:${palier.couleur};color:${texteLisible(palier.couleur)}">${echapper(palier.label)}</span>`;
}

function membresDuGroupe() {
    const liste = Array.isArray(currentGroupe && currentGroupe.membres)
        ? currentGroupe.membres
        : ((currentGroupe && currentGroupe.membres && typeof currentGroupe.membres === 'object')
            ? Object.values(currentGroupe.membres)
            : []);
    return liste
        .filter(m => m && m.code !== null && m.code !== undefined && String(m.code).trim() !== '');
}

// ============================================================
// INITIALISATION
// ============================================================
export function initAcrosportKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentGroupe = null;
    enchainement = enchainementVide();
    ecranConfirmation = false;
    performancesChargees = false;
    restauree = false;
    groupesComposes = {};
    codeEnComposition = '';
    codesSaisis = [];
    erreurComposition = '';
    ecranCourant = 'code';
    fermerCroquisPleinEcran();
    libererPhotosCroquis();
    croquisCouleur = COULEURS_CROQUIS[0].couleur;

    if (configListener) configListener();
    configListener = listenAcrosportConfig(classe, (data) => {
        currentConfig = data || {};
        rafraichirEcranLecture();
    });

    // Composition des groupes par les élèves : alimente l'écran de composition
    // et la liste des codes déjà engagés (aucun nom ne circule).
    if (groupesListener) groupesListener();
    groupesListener = listenAcrosportGroupesComposes(classe, (data) => {
        groupesComposes = data || {};
        rafraichirEcranLecture();
    });

    if (perfListener) perfListener();
    perfListener = listenAcrosportPerformances(classe, (data) => {
        performances = data || {};
        performancesChargees = true;
        if (currentGroupe && !ecranConfirmation) {
            // Les performances viennent d'arriver : si le rechargement n'était pas
            // encore possible à la saisie du code, on le fait maintenant.
            restaurerEnchainementSiPossible();
            afficherEspaceGroupe();
        }
    });

    afficherSaisieCode();
}

// Les données temps réel ne re-rendent QUE les écrans en lecture : l'écran de
// composition (saisie en cours) et la confirmation restent intacts.
function rafraichirEcranLecture() {
    if (ecranCourant === 'code') afficherSaisieCode();
    else if (ecranCourant === 'groupe') afficherEspaceGroupe();
    else if (ecranCourant === 'ressources') afficherRessources();
}

export function cleanupAcrosportKiosk() {
    fermerCroquisPleinEcran();
    if (configListener) { configListener(); configListener = null; }
    if (perfListener) { perfListener(); perfListener = null; }
    if (groupesListener) { groupesListener(); groupesListener = null; }
    currentClasse = '';
    currentCode = '';
    currentGroupe = null;
    enchainement = enchainementVide();
    ecranConfirmation = false;
    performancesChargees = false;
    restauree = false;
    groupesComposes = {};
    codeEnComposition = '';
    codesSaisis = [];
    erreurComposition = '';
    ecranCourant = 'code';
    libererPhotosCroquis();
}

// ============================================================
// ÉCRAN 1 — SAISIE DU CODE
// ============================================================
// Groupes composés par les élèves, au format d'affichage du kiosk.
function groupesElevesAffichage() {
    return groupesComposesListe(groupesComposes).map(g => ({
        id: g.id,
        nom: g.label,
        couleur: g.couleur,
        source: 'eleves',
        membres: g.codes.map(code => ({ code }))
    }));
}

// Groupes du glisser-déposer du professeur (transmis dans `config.groupes`).
function groupesProfAffichage() {
    const groupes = (currentConfig && Array.isArray(currentConfig.groupes)) ? currentConfig.groupes : [];
    return groupes.map(g => ({ ...g, source: 'prof' }));
}

// Ordre de priorité : groupe composé par les élèves, PUIS groupe du professeur
// (le glisser-déposer reste le filet de sécurité : un élève déjà placé par le
// professeur entre directement dans son groupe, un autre compose le sien).
function groupesPourCode() {
    return groupesElevesAffichage().concat(groupesProfAffichage());
}

function trouverGroupeParCode(code) {
    const c = String(code);
    for (const g of groupesPourCode()) {
        const liste = Array.isArray(g.membres)
            ? g.membres
            : (g.membres && typeof g.membres === 'object' ? Object.values(g.membres) : []);
        const membre = liste.find(m => m && String(m.code) === c);
        if (membre) return { groupe: g, membre };
    }
    return null;
}

// Le code correspond-il à un élève de la classe ? Le kiosk n'a pas toujours la
// liste locale : la transmission du professeur embarque les codes (`config.codes`).
function codeExiste(code) {
    const eleves = getExistingEleves(currentClasse) || [];
    const locaux = eleves
        .map(e => e.codeAutoEval)
        .filter(c => c !== undefined && c !== null && String(c).trim() !== '')
        .map(c => String(c).trim());
    if (locaux.length) return locaux.includes(String(code));

    const transmis = Array.isArray(currentConfig?.codes)
        ? currentConfig.codes.map(c => String(c).trim()).filter(Boolean)
        : [];
    if (transmis.length) return transmis.includes(String(code));

    return true; // classe non synchronisée : on reste permissif
}

function afficherSaisieCode(erreur = '') {
    const container = getContainer();
    if (!container) return;
    ecranCourant = 'code';
    const nbGroupes = groupesPourCode().length;

    afficherPaveCode(container, {
        titre: 'Acrosport — entre ton code',
        sousTitre: nbGroupes
            ? `${nbGroupes} groupe(s) prêt(s)`
            : 'Aucun groupe pour l’instant : tu pourras composer le tien',
        emoji: '🤸',
        prefixe: 'acrosport',
        erreur,
        onValider: (code) => traiterCode(code),
        onQuitter: () => window.acrosportKioskQuitter(),
        labelQuitter: '← Quitter'
    });
}

// Un code mène TOUJOURS au même endroit, sans réglage à activer :
//   • groupe trouvé (composé au kiosk ou placé par le professeur) -> on entre ;
//   • code connu mais sans groupe -> on compose le sien ;
//   • code inconnu -> erreur explicite.
function traiterCode(code) {
    const trouve = trouverGroupeParCode(code);
    if (trouve) {
        ouvrirGroupe(code, trouve.groupe);
        return;
    }

    if (!codeExiste(code)) {
        afficherSaisieCode(`Code inconnu (${code}).`);
        return;
    }

    codeEnComposition = String(code);
    codesSaisis = [];
    erreurComposition = '';
    afficherCompositionGroupe();
}

// Entrée dans l'espace de travail d'un groupe (composé au kiosk ou transmis).
function ouvrirGroupe(code, groupe) {
    currentCode = String(code);
    currentGroupe = groupe;
    restauree = false;
    enchainement = enchainementVide(currentConfig?.nbFigures || 5);
    // Carnet d'entraînement : si le groupe a déjà envoyé un enchaînement lors
    // d'une séance précédente, on le recharge (figures, rôles, notes, fil de fer)
    // au lieu de présenter une feuille blanche.
    restaurerEnchainementSiPossible();
    ecranConfirmation = false;
    libererPhotosCroquis();
    afficherEspaceGroupe();
}

// ============================================================
// ÉCRAN 1 bis — COMPOSITION DU GROUPE PAR LES ÉLÈVES
// ============================================================
function afficherCompositionGroupe() {
    const container = getContainer();
    if (!container) return;
    ecranCourant = 'composition';

    const { min, max } = bornesGroupeCompose(currentConfig);
    const total = 1 + codesSaisis.length;
    const peutValider = total >= min && total <= max;

    const membres = [`<span class="px-3 py-1 rounded-xl bg-emerald-600 text-white font-black text-sm">${echapper(codeEnComposition)} (toi)</span>`]
        .concat(codesSaisis.map(c => `
            <button onclick="window.acrosportKioskComposerRetirer('${echapper(c)}')"
                    class="px-3 py-1 rounded-xl bg-slate-700 text-white font-black text-sm active:scale-95">
                ${echapper(c)} ✖
            </button>`))
        .join('');

    container.innerHTML = `<div class="space-y-3">
        <div class="flex items-center justify-between">
            <h2 class="font-black text-emerald-400 uppercase text-sm">👥 Notre groupe</h2>
            <button onclick="window.acrosportKioskComposerAnnuler()"
                    class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Code</button>
        </div>

        <div class="bg-slate-800 border-2 border-emerald-500 rounded-2xl p-3 space-y-2">
            <p class="text-xs font-black text-white uppercase">Composez votre groupe</p>
            <p class="text-[11px] text-slate-400 font-bold">
                Ajoutez les codes de vos camarades : <span class="text-white">${min} à ${max} élèves</span>.
                Vous construirez ensuite l'enchaînement ensemble, avec les rôles figure par figure.
            </p>
            <div class="flex flex-wrap gap-1">${membres}</div>
            <div class="flex gap-2">
                <input id="acrosport-compo-input" type="text" inputmode="numeric" maxlength="4" placeholder="Code"
                       onkeydown="if(event.key==='Enter'){window.acrosportKioskComposerAjouter();}"
                       class="w-24 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white text-center">
                <button onclick="window.acrosportKioskComposerAjouter()"
                        class="flex-1 bg-blue-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Ajouter</button>
            </div>
            ${erreurComposition ? `<p class="text-[11px] font-black text-red-400">⚠️ ${echapper(erreurComposition)}</p>` : ''}
            <p class="text-[10px] text-slate-500 font-bold">${total}/${max} élève(s)${total < min ? ` — encore ${min - total}` : ''}</p>
        </div>

        <button onclick="window.acrosportKioskComposerValider()" ${peutValider ? '' : 'disabled'}
                class="${peutValider ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-700 border-slate-600 opacity-60'} w-full py-3 rounded-2xl font-black text-base text-white border-2 active:scale-95">
            ✅ Créer notre groupe
        </button>

        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-[11px] text-slate-400 font-bold">
                🛡️ Un code = un élève. On n'écrit jamais son nom : seulement son numéro personnel.
            </p>
        </div>
    </div>`;
}



// Un code peut-il être ajouté au groupe en composition ? (chaîne vide = oui)
function codeAjoutable(code) {
    const propre = String(code || '').trim();
    if (!/^\d{1,4}$/.test(propre)) return 'Code à chiffres uniquement (ex : 1234).';
    if (propre === String(codeEnComposition)) return "C'est déjà toi.";
    if (codesSaisis.includes(propre)) return 'Ce code est déjà dans le groupe.';
    if (groupeComposeDeCode(groupesComposes, propre)) return 'Ce camarade a déjà son groupe.';
    if (!codeExiste(propre)) return `Code inconnu (${propre}).`;
    const { max } = bornesGroupeCompose(currentConfig);
    if (1 + codesSaisis.length >= max) return `Le groupe est complet (${max} élèves).`;
    return '';
}

window.acrosportKioskComposerAjouter = function () {
    const input = document.getElementById('acrosport-compo-input');
    const code = (input && input.value ? input.value : '').trim();
    if (!code) return;
    const erreur = codeAjoutable(code);
    if (erreur) {
        erreurComposition = erreur;
        afficherCompositionGroupe();
        return;
    }
    codesSaisis.push(code);
    erreurComposition = '';
    afficherCompositionGroupe();
};

window.acrosportKioskComposerRetirer = function (code) {
    codesSaisis = codesSaisis.filter(c => c !== String(code));
    erreurComposition = '';
    afficherCompositionGroupe();
};

window.acrosportKioskComposerAnnuler = function () {
    codeEnComposition = '';
    codesSaisis = [];
    erreurComposition = '';
    afficherSaisieCode();
};

window.acrosportKioskComposerValider = async function () {
    if (!codeEnComposition || !currentClasse) return;

    const { min, max } = bornesGroupeCompose(currentConfig);
    const codes = [codeEnComposition, ...codesSaisis];

    const resultat = composerGroupeCompose(groupesComposes, codes, { groupeMin: min, groupeMax: max });
    if (resultat.erreur) {
        erreurComposition = resultat.erreur;
        afficherCompositionGroupe();
        return;
    }

    const container = getContainer();
    if (container) {
        container.innerHTML = '<p class="text-slate-400 text-center font-bold">Le groupe est enregistré, on prépare l’enchaînement…</p>';
    }

    try {
        await enregistrerGroupeComposeClasse(currentClasse, resultat.id, resultat.groupe);
    } catch (err) {
        console.error('[acrosport] Enregistrement du groupe impossible :', err);
        erreurComposition = 'Enregistrement impossible : vérifie la connexion.';
        afficherCompositionGroupe();
        return;
    }

    // Le listener Firebase va livrer la même composition ; on l'applique aussi
    // localement pour entrer immédiatement dans l'espace du groupe.
    groupesComposes = resultat.data;

    const groupe = {
        id: resultat.id,
        nom: resultat.groupe.label,
        couleur: resultat.groupe.couleur,
        source: 'eleves',
        membres: resultat.groupe.codes.map(code => ({ code }))
    };
    const code = codeEnComposition;
    codeEnComposition = '';
    codesSaisis = [];
    erreurComposition = '';
    ouvrirGroupe(code, groupe);
};


// ============================================================
// ÉCRAN 2 — CONSTRUCTION DE L'ENCHAÎNEMENT
// ============================================================
function palierDuGroupeActuel() {
    if (!currentGroupe) return null;
    const perfs = Object.values(performances || {}).filter(p => p && p.groupeId === currentGroupe.id);
    return palierGroupe(perfs, currentConfig?.paliers || []);
}

// Dernière soumission kiosk du groupe (la plus récente), pour recharger le
// « carnet » à la ré-entrée. On trie par `timestamp` décroissant car Firebase
// renvoie un objet à clés aléatoires : l'ordre d'énumération n'est pas fiable.
function dernierePerformanceKiosk(groupeId) {
    let derniere = null;
    let meilleurTs = -1;
    Object.values(performances || {}).forEach(p => {
        if (!p || p.groupeId !== groupeId || p.source !== 'kiosk' || !p.enchainement) return;
        const ts = Number(p.timestamp) || 0;
        if (ts > meilleurTs) { meilleurTs = ts; derniere = p; }
    });
    return derniere;
}

// Recharge l'enchaînement déjà envoyé par le groupe, UNE SEULE FOIS par saisie
// de code : ensuite on ne réécrase jamais le travail en cours de l'élève quand
// Firebase notifie un changement (envoi d'un autre groupe, validation prof…).
function restaurerEnchainementSiPossible() {
    if (!currentGroupe || restauree) return;
    const derniere = dernierePerformanceKiosk(currentGroupe.id);
    if (derniere) {
        // `normaliserEnchainement` tolère le format Firebase (listes en objets,
        // figures indexées par clés numériques) et purifie le schéma.
        enchainement = normaliserEnchainement(derniere.enchainement);
        restauree = true;
    } else if (performancesChargees) {
        // Aucune soumission antérieure : première utilisation, on garde le vide.
        restauree = true;
    }
    // Sinon : performances pas encore reçues, on retentera au prochain listener.
}

// Carte d'une figure : type, attribution des rôles membre par membre et niveau
// de complexité auto-déclaré (aucun chronomètre : plus de « tenue » à saisir).
function renderFigureKiosk(figure, index) {
    const membres = membresDuGroupe();

    const typeOptions = FIGURES.map(f =>
        `<option value="${f.id}" ${figure.type === f.id ? 'selected' : ''}>${echapper(f.label)}</option>`
    ).join('');
    const typeSelect = `<select onchange="window.acrosportKioskFigureType(${index}, this.value)"
        class="bg-slate-800 text-xs text-white rounded-lg px-2 py-1.5 border border-slate-600 min-w-[8rem]">
        <option value="">— Choisir un type —</option>${typeOptions}
    </select>`;

    const lignesRoles = ROLES.map(role => {
        const champ = CHAMP_ROLE[role.id];
        const actifs = (figure[champ] || []).map(String);
        const chips = membres.map((m, mi) => {
            const code = String(m.code).trim();
            const actif = actifs.includes(code);
            const moi = code === currentCode ? ' ★' : '';
            return chip(actif, `window.acrosportKioskFigureRole(${index},${mi},'${role.id}')`, code + moi);
        }).join(' ');
        return `<div class="flex flex-wrap items-center gap-1">
            <span class="text-[10px] font-black uppercase w-24 shrink-0" style="color:${role.couleur}">${role.emoji} ${role.label}</span>
            <div class="flex flex-wrap gap-1">${chips || '<span class="text-[11px] text-slate-600">—</span>'}</div>
        </div>`;
    }).join('');

    // Carte 2 colonnes : paramètres + rôles à gauche, croquis de la figure à droite.
    return `<div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
        <div class="flex flex-col md:flex-row gap-3">
            <div class="flex-1 min-w-0 space-y-2">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="text-[10px] font-black uppercase text-slate-500">Figure ${index + 1}</span>
                    <span class="text-[10px] font-black uppercase text-slate-400">Type</span>
                    ${typeSelect}
                    <button onclick="window.acrosportKioskRemoveFigure(${index})" title="Supprimer la figure"
                        class="ml-auto bg-red-950 text-red-400 px-2 py-1 rounded-lg text-[11px] font-black border border-red-800 active:scale-95">✖️</button>
                </div>
                <div class="space-y-1">${lignesRoles}</div>
                ${boutonsComplexite(figure, index)}
            </div>
            <div class="md:w-64 shrink-0">${blocCroquisKiosk(index)}</div>
        </div>
    </div>`;
}


function afficherEspaceGroupe() {
    if (!currentGroupe) {
        afficherSaisieCode();
        return;
    }
    const container = getContainer();
    if (!container) return;
    ecranCourant = 'groupe';

    const paliers = currentConfig?.paliers || [];
    const actuel = palierDuGroupeActuel();
    const cible = prochainPalier(paliers, actuel ? actuel.id : null);
    const rotation = couvertureRoles(currentGroupe, enchainement);

    const structure = etapesStructure((enchainement.figures || []).length).map(blocStructureKiosk).join('');

    const figuresHtml = (enchainement.figures || []).map((f, i) => renderFigureKiosk(f, i)).join('');

    const rotationDetail = membresDuGroupe().map(m => {
        const code = String(m.code).trim();
        const r = rotation.parCode[code] || null;
        const badges = ROLES.map(role =>
            `<span class="text-[11px]" style="opacity:${r && r[role.id] > 0 ? 1 : 0.22}">${role.emoji}</span>`
        ).join('');
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">${echapper(code)} ${badges}</span>`;
    }).join(' ');

    const objectif = cible
        ? `<span class="text-[11px] text-slate-400">Prochain palier : ${echapper(cible.label)}</span>`
        : '<span class="text-[11px] text-emerald-400 font-bold">Palier maximal atteint 🎉</span>';

    container.innerHTML = `<div class="space-y-3">
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex flex-wrap items-center gap-2">
                <span class="inline-block w-3 h-3 rounded-full" style="background:${currentGroupe.couleur || '#64748b'}"></span>
                <span class="font-black text-white text-lg">${echapper(currentGroupe.nom)}</span>
                <span class="text-xs font-bold text-slate-400">Tu es : ${echapper(currentCode)}</span>
                <button onclick="window.acrosportKioskChanger()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl text-[11px] font-black text-white">👥 Changer</button>
            </div>
            <div class="flex flex-wrap items-center gap-2 mt-2">
                <span class="text-[11px] text-slate-400">Palier du groupe :</span>
                ${badgePalier(actuel)}
                ${objectif}
            </div>
        </div>

        <button onclick="window.acrosportKioskRessources()" class="w-full bg-slate-800 border-2 border-slate-600 py-3 rounded-2xl font-black text-sm text-white active:scale-95">
            📚 Ressources — figures en images & vidéos
        </button>

        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
            <div>
                <div class="text-[10px] font-black uppercase text-slate-500 mb-1">Structure de l'enchaînement (composition + liaisons + formation finale)</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${structure}</div>
            </div>

            <div class="space-y-2">
                <div class="flex items-center gap-2">
                    <div class="text-[10px] font-black uppercase text-slate-500">Figures, rôles & croquis (qui fait quoi)</div>
                    <button onclick="window.acrosportKioskAddFigure()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl text-[11px] font-black text-white">➕ Figure</button>
                </div>
                ${figuresHtml || '<p class="text-[11px] text-slate-600">Aucune figure.</p>'}
                <p class="text-[11px] text-slate-500">
                    Chaque figure a son propre <b>fil de fer</b> (facultatif) : la photo reste sur la tablette, seuls les traits partent au professeur.
                </p>
            </div>
        </div>

        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="text-[10px] font-black uppercase text-slate-500 mb-1">🔁 Rotation des rôles (indicateur)</div>
            <div class="flex flex-wrap gap-1">${rotationDetail || '<span class="text-[11px] text-slate-600">Aucun membre.</span>'}</div>
        </div>

        <button onclick="window.acrosportKioskEnvoyer()" class="w-full py-4 rounded-2xl font-black text-white text-lg active:scale-95 bg-emerald-600">
            📨 Envoyer au professeur
        </button>
        <p class="text-[11px] text-slate-500 text-center">
            L'envoi est possible à tout moment : le professeur verra ton travail et choisira le palier.
        </p>
        <button onclick="window.acrosportKioskQuitter()" class="w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Quitter</button>
    </div>`;

    monterEditeurCroquis();
}


// ============================================================
// INTERACTIONS
// ============================================================
// Note libre d'un temps de structure : mise à jour SANS re-rendu (garde le focus).
window.acrosportKioskStructureNote = function (id, value) {
    enchainement.structureNotes = enchainement.structureNotes || {};
    enchainement.structureNotes[id] = String(value ?? '');
};

// --- Schéma fil de fer PAR FIGURE (photo locale + traits anonymes) ---
// La couleur de tracé est partagée par toutes les figures (un gymnaste = une
// couleur), mais chaque figure garde ses propres traits.
window.acrosportKioskCroquisCouleur = function (figureIndex, paletteIndex) {
    const n = COULEURS_CROQUIS[paletteIndex];
    if (!n) return;
    croquisCouleur = n.couleur;
    document.querySelectorAll('[data-croquis-couleur]').forEach(el => {
        const actif = Number(el.getAttribute('data-croquis-couleur')) === paletteIndex;
        el.classList.toggle('border-white', actif);
        el.classList.toggle('scale-110', actif);
        el.classList.toggle('border-slate-600', !actif);
        el.classList.toggle('opacity-70', !actif);
    });
};

window.acrosportKioskCroquisAnnuler = function (index) {
    const traits = croquisFigure(index).traits;
    if (traits.length) traits.pop();
    dessinerCroquisKiosk(index);
    majCompteurCroquis(index);
};

// 🗑️ Efface UNIQUEMENT le croquis de la figure visée (traits + photo locale).
window.acrosportKioskCroquisEffacer = function (index) {
    croquisFigure(index).traits = [];
    libererPhotoFigure(index);
    afficherEspaceGroupe();
};

window.acrosportKioskCroquisPhoto = function (index) {
    const input = document.getElementById(`acrosport-croquis-photo-input-${index}`);
    if (input) input.click();
};

window.acrosportKioskCroquisSansPhoto = function (index) {
    libererPhotoFigure(index);
    afficherEspaceGroupe();
};

window.acrosportKioskCroquisFichier = function (index, input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    if (!/^image\//i.test(String(file.type || ''))) {
        alert('Choisis une image (photo).');
        return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
        libererPhotoFigure(index);
        croquisPhotos[index] = { image, url };
        if (croquisPleinEcran !== null) {
            // Éditeur plein écran déjà ouvert : on redessine le grand canvas.
            const canvas = document.getElementById('acrosport-croquis-plein-ecran-canvas');
            if (canvas) dessinerCroquis(canvas, croquisFigure(index), { photo: image });
        } else {
            // Ouvre directement l'éditeur plein écran sur cette figure.
            ouvrirCroquisPleinEcran(index);
        }
    };
    image.onerror = () => {
        try { URL.revokeObjectURL(url); } catch (err) { /* noop */ }
        alert('❌ Photo illisible.');
    };
    image.src = url;
    input.value = '';
};

// ============================================================
// ÉDITEUR « FIL DE FER » PLEIN ÉCRAN (tracé au doigt confortable)
// ============================================================
// La photo s'affiche en grand (format de l'appareil conservé) et le canvas
// occupe l'écran : le groupe trace ses silhouettes au doigt sans vignette.
// Les traits restent en coordonnées normalisées 0..1 : ils se replient
// automatiquement dans la vignette inline à la fermeture.
function fermerCroquisPleinEcran() {
    if (typeof detacherCroquisPleinEcran === 'function') {
        detacherCroquisPleinEcran();
        detacherCroquisPleinEcran = null;
    }
    const overlay = document.getElementById('acrosport-croquis-plein-ecran');
    if (overlay) overlay.remove();
    croquisPleinEcran = null;
}

function ouvrirCroquisPleinEcran(index) {
    if (croquisPleinEcran !== null) return; // déjà ouvert
    const fig = (enchainement.figures || [])[index];
    if (!fig) return;

    croquisPleinEcran = index;

    const palette = COULEURS_CROQUIS.map((n, i) => {
        const actif = croquisCouleur === n.couleur;
        const cls = actif ? 'border-white scale-110' : 'border-slate-600 opacity-70';
        return `<button type="button" data-croquis-couleur="${i}"
            onclick="window.acrosportKioskCroquisCouleur(${index},${i})"
            title="${echapper(n.label)}" aria-label="${echapper(n.label)}"
            class="w-9 h-9 rounded-full border-2 ${cls} active:scale-95"
            style="background:${n.couleur}"></button>`;
    }).join('');

    const overlay = document.createElement('div');
    overlay.id = 'acrosport-croquis-plein-ecran';
    overlay.className = 'fixed inset-0 z-[60] bg-slate-950 flex flex-col';
    overlay.innerHTML = `
        <div class="flex flex-wrap items-center gap-2 p-3 border-b border-slate-800">
            <span class="font-black text-white text-sm">📐 Fil de fer — figure ${index + 1}</span>
            <span id="acrosport-croquis-plein-ecran-compteur" class="text-[11px] font-bold text-slate-400">${croquisFigure(index).traits.length} trait(s)</span>
            <div class="flex gap-1.5 ml-2">${palette}</div>
            <div class="ml-auto flex flex-wrap gap-1.5">
                <button onclick="window.acrosportKioskCroquisPleinEcranAnnuler()" title="Annuler le dernier trait"
                    class="bg-slate-800 px-2.5 py-1.5 rounded-lg text-[12px] font-black text-white active:scale-95">↩️</button>
                <button onclick="window.acrosportKioskCroquisPleinEcranEffacer()" title="Effacer le croquis"
                    class="bg-red-950 px-2.5 py-1.5 rounded-lg text-[12px] font-black text-red-300 border border-red-800 active:scale-95">🗑️</button>
                <button onclick="window.acrosportKioskCroquisPleinEcranPhoto()" title="Choisir une photo"
                    class="bg-slate-800 px-2.5 py-1.5 rounded-lg text-[12px] font-black text-white active:scale-95">📷</button>
                <button onclick="window.acrosportKioskCroquisFermer()"
                    class="bg-emerald-600 px-3 py-1.5 rounded-lg text-[12px] font-black text-white active:scale-95">✓ Terminer</button>
            </div>
        </div>
        <div class="flex-1 min-h-0 relative">
            <canvas id="acrosport-croquis-plein-ecran-canvas"
                class="absolute inset-0 w-full h-full"
                style="touch-action:none"></canvas>
        </div>
        <input id="acrosport-croquis-plein-ecran-photo-input" type="file" accept="image/*" capture="environment"
            class="hidden" onchange="window.acrosportKioskCroquisFichier(${index}, this)">
    `;
    document.body.appendChild(overlay);

    const canvas = document.getElementById('acrosport-croquis-plein-ecran-canvas');
    dessinerCroquis(canvas, croquisFigure(index), { photo: croquisPhotos[index] ? croquisPhotos[index].image : null });
    const attache = attacherDessinCroquis(canvas, {
        getCroquis: () => croquisFigure(index),
        getCouleur: () => croquisCouleur,
        getPhoto: () => (croquisPhotos[index] ? croquisPhotos[index].image : null),
        surModifie: () => {
            const el = document.getElementById('acrosport-croquis-plein-ecran-compteur');
            if (el) el.textContent = `${croquisFigure(index).traits.length} trait(s)`;
        }
    });
    detacherCroquisPleinEcran = attache.detacher;
}

window.acrosportKioskCroquisAgrandir = function (index) { ouvrirCroquisPleinEcran(index); };
window.acrosportKioskCroquisFermer = function () {
    fermerCroquisPleinEcran();
    afficherEspaceGroupe();
};
window.acrosportKioskCroquisPleinEcranAnnuler = function () {
    if (croquisPleinEcran === null) return;
    const traits = croquisFigure(croquisPleinEcran).traits;
    if (traits.length) traits.pop();
    const canvas = document.getElementById('acrosport-croquis-plein-ecran-canvas');
    if (canvas) dessinerCroquis(canvas, croquisFigure(croquisPleinEcran), { photo: croquisPhotos[croquisPleinEcran] ? croquisPhotos[croquisPleinEcran].image : null });
    const el = document.getElementById('acrosport-croquis-plein-ecran-compteur');
    if (el) el.textContent = `${traits.length} trait(s)`;
};
window.acrosportKioskCroquisPleinEcranEffacer = function () {
    if (croquisPleinEcran === null) return;
    croquisFigure(croquisPleinEcran).traits = [];
    libererPhotoFigure(croquisPleinEcran);
    const canvas = document.getElementById('acrosport-croquis-plein-ecran-canvas');
    if (canvas) dessinerCroquis(canvas, croquisFigure(croquisPleinEcran), { photo: null });
    const el = document.getElementById('acrosport-croquis-plein-ecran-compteur');
    if (el) el.textContent = '0 trait(s)';
};
window.acrosportKioskCroquisPleinEcranPhoto = function () {
    const input = document.getElementById('acrosport-croquis-plein-ecran-photo-input');
    if (input) input.click();
};

// Niveau de complexification auto-déclaré d'une figure (re-clic = efface).
window.acrosportKioskFigureCouleur = function (index, couleur) {
    const fig = (enchainement.figures || [])[index];
    if (!fig) return;
    fig.couleur = fig.couleur === couleur ? null : couleur;
    afficherEspaceGroupe();
};

// --- Figures & rôles par figure ---
window.acrosportKioskAddFigure = function () {
    enchainement.figures = enchainement.figures || [];
    enchainement.figures.push(figureVide(enchainement.figures.length));
    afficherEspaceGroupe();
};

window.acrosportKioskRemoveFigure = function (index) {
    const figures = enchainement.figures || [];
    // La photo de la figure supprimée est libérée ; celles des figures
    // suivantes sont réindexées (elles sont mémorisées par position).
    libererPhotoFigure(index);
    const restantes = {};
    Object.keys(croquisPhotos).forEach(k => {
        const n = Number(k);
        if (n < index) restantes[n] = croquisPhotos[k];
        else if (n > index) restantes[n - 1] = croquisPhotos[k];
    });
    croquisPhotos = restantes;

    if (figures.length <= 1) {
        figures[0] = figureVide(0);
    } else {
        figures.splice(index, 1);
        figures.forEach((f, i) => { f.id = `f${i + 1}`; });
    }
    afficherEspaceGroupe();
};

window.acrosportKioskFigureType = function (index, type) {
    const fig = (enchainement.figures || [])[index];
    if (!fig) return;
    // Le type et le niveau de complexité sont deux informations distinctes :
    // changer de type ne doit PAS effacer le niveau déjà déclaré.
    fig.type = type || null;
    afficherEspaceGroupe();
};

window.acrosportKioskFigureRole = function (index, membreIndex, role) {
    const membres = membresDuGroupe();
    const membre = membres[membreIndex];
    const fig = (enchainement.figures || [])[index];
    const champCible = CHAMP_ROLE[role];
    if (!membre || !fig || !champCible) return;

    const code = String(membre.code).trim();
    const dejaPresent = (fig[champCible] || []).map(String).includes(code);

    ROLES.forEach(r => {
        const champ = CHAMP_ROLE[r.id];
        fig[champ] = (fig[champ] || []).filter(c => String(c) !== code);
    });

    if (!dejaPresent) fig[champCible].push(code);
    afficherEspaceGroupe();
};

window.acrosportKioskChanger = function () {
    currentGroupe = null;
    currentCode = '';
    // Le prochain code saisi correspondra à un autre groupe : il devra charger
    // SON propre carnet.
    restauree = false;
    // On repart du nombre de figures configuré par le professeur (et non de 1).
    enchainement = enchainementVide(currentConfig?.nbFigures || 5);
    ecranConfirmation = false;
    codeEnComposition = '';
    codesSaisis = [];
    erreurComposition = '';
    libererPhotosCroquis();
    afficherSaisieCode();
};

// ============================================================
// ÉCRAN 3 — ENVOI + CONFIRMATION
// ============================================================
window.acrosportKioskEnvoyer = async function () {
    if (!currentGroupe || !currentClasse) return;

    // Envoi LIBRE : l'enchaînement part tel quel. Aucun palier n'est calculé côté
    // kiosk (plus de barème au temps) : c'est le professeur qui choisit la
    // couleur du palier après avoir vu la prestation.
    // On n'envoie JAMAIS la photo : elle reste en mémoire sur la tablette.
    // Les croquis vides sont retirés pour garder un JSON léger.
    const envoi = {
        ...enchainement,
        figures: (enchainement.figures || []).map(f => {
            const fig = { ...f };
            if (!fig.croquis || !Array.isArray(fig.croquis.traits) || !fig.croquis.traits.length) {
                delete fig.croquis;
            }
            return fig;
        })
    };

    try {
        await addAcrosportPerformance(currentClasse, {
            groupeId: currentGroupe.id,
            code: currentCode,
            palier: null,
            valide: false,
            enchainement: envoi,
            timestamp: Date.now(),
            seance: currentConfig?.seance || 1,
            source: 'kiosk'
        });
        afficherConfirmation();
    } catch (err) {
        console.error(err);
        alert('❌ Erreur lors de l\'envoi. Réessaye.');
    }
};

function afficherConfirmation() {
    const container = getContainer();
    if (!container) return;
    ecranConfirmation = true;
    ecranCourant = 'confirmation';

    container.innerHTML = `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
        <div class="text-6xl mb-3">📨</div>
        <h2 class="text-2xl font-black text-white mb-1">Envoi effectué</h2>
        <p class="text-slate-400 text-sm mb-4">
            Ton enchaînement a bien été transmis au professeur.
        </p>
        <button onclick="window.acrosportKioskChanger()" class="w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">👥 Groupe / élève suivant</button>
        <button onclick="window.acrosportKioskQuitter()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Quitter</button>
    </div>`;
}

window.acrosportKioskQuitter = function () {
    cleanupAcrosportKiosk();
    const container = getContainer();
    if (container) {
        container.innerHTML = '';
        container.classList.add('hidden');
    }
    if (typeof window.resetToLogin === 'function') window.resetToLogin();
};

// ============================================================
// ÉCRAN RESSOURCES — ressourcethèque (lecture seule)
// ============================================================
// Contenu pédagogique non personnel fourni par le professeur (config), consulté
// par le groupe. Images (GIF) en local, vidéos en lien ou mp4 local.

function ressourcesDuConfig() {
    return normaliserRessources(currentConfig?.ressources);
}

function estFichierVideoLocal(src) {
    return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(String(src || ''));
}

function dossierParId(dossiers, id) {
    for (const d of (Array.isArray(dossiers) ? dossiers : [])) {
        if (d && d.id === id) return d;
        if (d && Array.isArray(d.dossiers)) {
            const trou = dossierParId(d.dossiers, id);
            if (trou) return trou;
        }
    }
    return null;
}

function afficherRessources() {
    const container = getContainer();
    if (!container) return;
    ecranCourant = 'ressources';

    const ressources = ressourcesDuConfig();

    // Résout le dossier courant à partir du chemin.
    let dossierCourant = null;
    let niveau = ressources;
    for (const id of ressourcesChemin) {
        dossierCourant = dossierParId(niveau, id);
        if (!dossierCourant) { ressourcesChemin = []; dossierCourant = null; break; }
        niveau = dossierCourant.dossiers || [];
    }

    // Sous-dossiers visibles à ce niveau + entrées du dossier courant.
    const sousDossiers = ressourcesChemin.length === 0
        ? ressources
        : (dossierCourant ? (dossierCourant.dossiers || []) : []);
    const entrees = dossierCourant ? (dossierCourant.entrees || []) : [];

    const filAriane = ressourcesChemin.map(id => dossierParId(ressources, id)).filter(Boolean);
    const filHtml = filAriane.map((d, i) => `
        <span class="text-slate-600">/</span>
        <button onclick="window.acrosportKioskRessourcesNiveau(${i + 1})" class="underline active:scale-95">${echapper(d.label)}</button>
    `).join('');

    const tuilesDossiers = sousDossiers.map(d => `
        <button onclick="window.acrosportKioskRessourcesDescendre('${echapper(d.id)}')"
                class="bg-slate-900 border border-slate-700 rounded-xl p-3 text-center active:scale-95">
            <div class="text-3xl">📁</div>
            <div class="text-[11px] font-black text-white truncate mt-1">${echapper(d.label)}</div>
        </button>`).join('');

    const tuilesEntrees = entrees.map((e, i) => {
        const estVideo = e.type === 'video';
        return `
            <button onclick="window.acrosportKioskRessourcesOuvrir(${i})"
                    class="relative bg-slate-900 border border-slate-700 rounded-xl overflow-hidden text-left active:scale-95">
                ${estVideo
                    ? `<div class="h-24 flex items-center justify-center text-3xl bg-slate-800">▶️</div>`
                    : `<img src="${echapper(e.src)}" alt="${echapper(e.titre)}" loading="lazy" class="h-24 w-full object-contain bg-white p-1">`}
                <div class="px-2 py-1.5">
                    <div class="text-[11px] font-black text-white truncate">${echapper(e.titre)}</div>
                    <div class="text-[10px] text-slate-500 font-bold">${estVideo ? 'Vidéo' : 'Image'}</div>
                </div>
            </button>`;
    }).join('');

    const vide = (!sousDossiers.length && !entrees.length)
        ? '<p class="text-xs text-slate-500 col-span-full">Ce dossier est vide.</p>'
        : '';

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-blue-400 uppercase text-sm">📚 Ressources</h2>
            <button onclick="window.acrosportKioskRetourGroupe()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Groupe</button>
        </div>
        <div class="flex flex-wrap items-center gap-1 text-[11px] font-bold text-slate-400">
            <button onclick="window.acrosportKioskRessourcesNiveau(0)" class="underline active:scale-95">📚 Racine</button>
            ${filHtml}
        </div>
        ${sousDossiers.length ? `<div class="grid grid-cols-3 gap-2">${tuilesDossiers}</div>` : ''}
        ${entrees.length ? `<div class="grid grid-cols-3 gap-2">${tuilesEntrees}</div>` : ''}
        ${vide}
        <p class="text-[10px] text-slate-500 text-center">Contenu fourni par le professeur · consultation libre</p>
        ${ressourceOuverte ? visionneuseRessource(dossierCourant) : ''}
    `;
}

function visionneuseRessource(dossierCourant) {
    const e = dossierCourant ? (dossierCourant.entrees || [])[ressourceOuverte.index] : null;
    if (!e) return '';

    const media = e.type === 'video'
        ? (estFichierVideoLocal(e.src)
            ? `<video controls autoplay playsinline src="${echapper(e.src)}" class="max-h-[70vh] max-w-full rounded-xl bg-black"></video>`
            : `<a href="${echapper(e.src)}" target="_blank" rel="noopener noreferrer" class="inline-block bg-blue-600 px-4 py-3 rounded-xl font-black text-white">▶️ Ouvrir la vidéo</a>`)
        : `<img src="${echapper(e.src)}" alt="${echapper(e.titre)}" class="max-h-[70vh] max-w-full rounded-xl">`;

    return `
        <div class="fixed inset-0 z-50 bg-white/95 flex items-center justify-center p-4" onclick="window.acrosportKioskRessourcesFermer()">
            <div class="text-center max-w-full" onclick="event.stopPropagation()">
                <div class="mb-2 text-sm font-black text-slate-900">${echapper(e.titre)}</div>
                ${media}
                <button onclick="window.acrosportKioskRessourcesFermer()" class="mt-3 bg-slate-700 px-4 py-2 rounded-xl font-black text-sm text-white">✖ Fermer</button>
            </div>
        </div>`;
}

window.acrosportKioskRessources = function () {
    ressourcesChemin = [];
    ressourceOuverte = null;
    afficherRessources();
};
window.acrosportKioskRetourGroupe = function () {
    ressourceOuverte = null;
    afficherEspaceGroupe();
};
window.acrosportKioskRessourcesDescendre = function (id) {
    ressourcesChemin.push(id);
    ressourceOuverte = null;
    afficherRessources();
};
window.acrosportKioskRessourcesNiveau = function (n) {
    ressourcesChemin = ressourcesChemin.slice(0, n);
    ressourceOuverte = null;
    afficherRessources();
};
window.acrosportKioskRessourcesOuvrir = function (index) {
    ressourceOuverte = { index: Number(index) };
    afficherRessources();
};
window.acrosportKioskRessourcesFermer = function () {
    ressourceOuverte = null;
    afficherRessources();
};

