// src/js/modules/acrosport/acrosport-prof.js
// Interface professeur du module « Acrosport ».
// - Onglet Validation : valider un palier par groupe (ultra-rapide ou détail).
//                        En mode détail, on attribue « qui fait quoi » FIGURE PAR FIGURE
//                        et on consulte le schéma « fil de fer » tracé au kiosk.
// - Onglet Groupes    : groupes composés PAR LES ÉLÈVES au kiosk (temps réel,
//                        cartes élèves photo/nom/code). Le professeur peut y
//                        corriger un groupe, en créer un ou le dissoudre.
// - Onglet Config     : taille du groupe composé au kiosk + nombre de figures
//                        (enregistrement AUTOMATIQUE, aucun bouton à oublier)
//                        + descriptif qualitatif des paliers (aucun barème
//                        chiffré, plus de tenue chronométrée).
// Les groupes composés par les élèves sont la SEULE source de composition : il
// n'y a ni interrupteur « composition élève » à enregistrer, ni glisser-déposer
// professeur à tenir à jour.
// RGPD : les noms/photos restent en local ; Firebase ne reçoit que des codes
// anonymes et des identifiants de groupes.

import { getEtab, db, ref, set } from '../../core/firebase-service.js';
import {
    listenAcrosportConfig,
    getAcrosportConfigSnapshot,
    setAcrosportConfig,
    listenAcrosportPerformances,
    listenAcrosportGroupesComposes,
    addAcrosportPerformance
} from './acrosport-firebase.js';
import {
    migrerConfigAcrosport,
    ROLES,
    FIGURES,
    etapesStructure,
    NIVEAUX_PROF,
    RUBRIQUE_CRITERES,
    CRITERES_FIGURE,
    slugDossier
} from './acrosport-config.js';
import {
    palierGroupe,
    enchainementVide,
    prochainPalier,
    couvertureRoles,
    figureVide,
    figuresDe,
    normaliserEnchainement,
    rubriqueVide,
    evaluationFigureVide,
    CHAMP_ROLE
} from './acrosport-core.js';
import { dessinerCroquis } from './acrosport-croquis.js';
import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import {
    bornesGroupeCompose,
    groupesComposesListe,
    groupesComposesAffichage,
    COULEURS_GROUPE,
    codesEnGroupeCompose,
    prochainIdGroupeCompose,
    ajouterCodeGroupeCompose,
    retirerCodeGroupeCompose,
    normaliserGroupesComposes,
    enregistrerGroupeComposeClasse,
    dissoudreGroupeCompose,
    viderGroupesComposesClasse
} from './acrosport-groupes.js';
import { registerModule } from '../registry.js';

let currentClasse = '';
let config = null;
let performances = {};
let onglet = 'validation';
let configListener = null;
let perfListener = null;
let detail = null; // { groupeId, palierId, enchainement }
let croquisAgrandi = false; // mode détail : schéma fil de fer agrandi

// Enregistrement AUTOMATIQUE de l'onglet Config : les clics +/- sont regroupés
// (le professeur n'a plus de bouton « 💾 Enregistrer » à penser à cliquer, ce
// qui était la cause d'une configuration silencieusement non enregistrée).
const DELAI_SAUVEGARDE_CONFIG = 400; // ms
let sauvegardeConfigTimer = null;

// Groupes composés par les élèves au kiosk (nœud /acrosport/groupees).
let groupesComposes = {};
let composesListener = null;

// Cache des photos : une seule lecture IndexedDB par élève et par session.
const photosCache = new Map();

// ============================================================
// HELPERS
// ============================================================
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

// ============================================================
// GROUPES AFFICHÉS (composition élève au kiosk)
// ============================================================
// Les groupes composés au kiosk ne contiennent que des CODES : le nom et la
// photo de chaque élève sont résolus ICI, en local (jamais dans Firebase).
function elevesParCode() {
    const map = {};
    (getExistingEleves(currentClasse) || []).forEach(e => {
        const code = e && e.codeAutoEval;
        if (code === undefined || code === null || String(code).trim() === '') return;
        map[String(code).trim()] = e;
    });
    return map;
}

function groupesAffiches() {
    const parCode = elevesParCode();
    return groupesComposesAffichage(groupesComposes).map(g => ({
        ...g,
        membres: (g.membres || []).map(m => {
            const eleve = parCode[String(m.code)] || null;
            return {
                ...m,
                eleveId: eleve ? eleve.id : null,
                nom: eleve
                    ? `${eleve.prenom || ''} ${eleve.nom || ''}`.trim()
                    : `Code ${m.code}`
            };
        })
    }));
}

function depuis(ts) {
    const t = Number(ts) || 0;
    if (!t) return '—';
    const minutes = Math.max(0, Math.floor((Date.now() - t) / 60000));
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return `il y a ${minutes} min`;
    const heures = Math.floor(minutes / 60);
    if (heures < 24) return `il y a ${heures} h`;
    return `il y a ${Math.floor(heures / 24)} j`;
}

// Carte élève (photo + prénom/nom + code), rendue sans lecture asynchrone :
// la photo est remplie après coup par chargerPhotosCartes().
function htmlCarteEleve(membre) {
    const nom = membre.nom || `Code ${membre.code ?? '?'}`;
    const photo = membre.eleveId
        ? `<div data-photo="${echapper(membre.eleveId)}" class="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-base overflow-hidden shrink-0">👤</div>`
        : `<div class="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-base shrink-0">👤</div>`;
    return `<span class="inline-flex items-center gap-1.5 pl-0.5 pr-2 py-0.5 rounded-full bg-slate-950 border border-slate-700">
        ${photo}
        <span class="flex flex-col leading-tight min-w-0">
            <span class="text-[11px] font-black text-white truncate max-w-[8rem]">${echapper(nom)}</span>
            <span class="text-[10px] font-bold text-amber-400">#${echapper(membre.code ?? '—')}</span>
        </span>
    </span>`;
}

// Remplit les photos des cartes élèves APRÈS injection du HTML (une lecture
// IndexedDB par élève, mise en cache pour la session).
async function chargerPhotosCartes() {
    const cibles = document.querySelectorAll('#acrosport-prof-container [data-photo]');
    for (const el of cibles) {
        if (el.querySelector('img')) continue;
        const id = el.getAttribute('data-photo');
        if (!id) continue;
        try {
            let url = photosCache.get(id);
            if (url === undefined) {
                url = (await getPhotoUrl(id)) || '';
                photosCache.set(id, url);
            }
            if (url) el.innerHTML = `<img src="${url}" class="w-full h-full object-cover">`;
        } catch (err) { /* photo absente : le pictogramme reste */ }
    }
}

function performancesDuGroupe(groupeId) {
    return Object.values(performances || {}).filter(p => p && p.groupeId === groupeId);
}

function palierActuel(groupeId) {
    const paliers = config?.paliers || [];
    return palierGroupe(performancesDuGroupe(groupeId), paliers);
}

function dernierePerformance(groupeId) {
    return performancesDuGroupe(groupeId).reduce((best, p) => {
        const ts = Number(p.timestamp) || 0;
        const bestTs = best ? (Number(best.timestamp) || 0) : -1;
        return ts > bestTs ? p : best;
    }, null);
}

// Dernière SOUmission du groupe depuis le kiosk : c'est elle qui porte les
// types de figures, les niveaux de complexité déclarés et les croquis.
// Elle est prioritaire sur une validation rapide du prof (qui, elle, ne
// contient ni type ni couleur et masquerait le travail des élèves).
function dernierePerformanceEleve(groupeId) {
    return performancesDuGroupe(groupeId)
        .filter(p => p && p.source === 'kiosk' && p.enchainement)
        .reduce((best, p) => {
            const ts = Number(p.timestamp) || 0;
            const bestTs = best ? (Number(best.timestamp) || 0) : -1;
            return ts > bestTs ? p : best;
        }, null);
}

// Résumé compact des figures déclarées au kiosk (type + niveau), pour la liste
// de validation : le prof voit d'un coup d'œil ce que les élèves ont envoyé.
function resumeFiguresEleve(groupeId) {
    const perf = dernierePerformanceEleve(groupeId);
    if (!perf) return '';
    const figures = figuresDe(perf.enchainement);
    const chips = figures.map((fig, i) => {
        if (!fig || (!fig.type && !fig.couleur)) return '';
        const type = FIGURES.find(f => f.id === fig.type) || null;
        const niveau = fig.couleur
            ? ((config && config.paliers) || []).find(p => p.id === fig.couleur) || null
            : null;
        const badgeNiveau = niveau
            ? `<span class="px-1.5 rounded-full text-[10px] font-black" style="background:${niveau.couleur};color:${texteLisible(niveau.couleur)}">${echapper(niveau.label)}</span>`
            : '';
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-slate-300 border border-slate-700">
            F${i + 1}${type ? ` · ${echapper(type.label)}` : ''} ${badgeNiveau}
        </span>`;
    }).filter(Boolean).join(' ');
    return chips;
}

// Bouton de niveau coloré, au visuel « sélection » du kiosque : niveau choisi =
// anneau jaune épais + agrandissement + pastille jaune ✓. Utilisé partout où le
// prof choisit UNE couleur (grille 7 critères, maîtrise par figure, palier).
function boutonNiveau(action, niveau, actif, opts = {}) {
    const compact = !!opts.compact;
    const coche = opts.coche !== undefined ? opts.coche : (actif ? '✓' : '');
    const mention = opts.mention || '';
    const style = `background:${niveau.couleur};color:${texteLisible(niveau.couleur)}`;
    const cls = actif
        ? 'ring-4 ring-yellow-300 scale-105 border-white shadow-xl z-10 opacity-100'
        : 'border-transparent opacity-70 hover:opacity-100';
    const taille = compact
        ? 'px-1.5 py-0.5 rounded-md text-[9px]'
        : (opts.large ? 'px-3 py-2 rounded-xl text-xs' : 'px-2 py-1 rounded-lg text-[10px]');
    const pastille = coche
        ? `<span class="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-yellow-300 text-slate-900 text-[10px] font-black flex items-center justify-center border-2 border-slate-900">${coche}</span>`
        : '';
    return `<button onclick="${action}" title="${echapper(niveau.descriptif || niveau.label)}"
        class="relative ${taille} font-black border-2 active:scale-95 transition-transform ${cls}"
        style="${style}">${pastille}${niveau.emoji ? `${niveau.emoji} ` : ''}${echapper(niveau.label)}${mention}</button>`;
}

// Sélecteur de validation du niveau DÉCLARÉ par le groupe, figure par figure.
// Même langage visuel que le kiosque : la couleur déclarée est cliquable et
// cycle « à valider → ✓ d'accord (anneau jaune) → ✗ pas d'accord (anneau orange) ».
function selecteurValidationFigure(index, niveau, validation) {
    if (!niveau) {
        return `<div class="bg-slate-950/40 rounded-lg p-2 border border-slate-800 text-[10px] text-slate-500">
            Aucun niveau déclaré par le groupe : rien à valider.</div>`;
    }
    const etat = (validation === 'ok' || validation === 'ko') ? validation : null;
    const style = `background:${niveau.couleur};color:${texteLisible(niveau.couleur)}`;
    const cls = etat === 'ok'
        ? 'ring-4 ring-yellow-300 scale-105 border-white shadow-xl'
        : etat === 'ko'
            ? 'ring-4 ring-orange-400 scale-105 border-white shadow-xl'
            : 'border-slate-500 opacity-90 hover:opacity-100';
    const pastille = etat
        ? `<span class="absolute -top-2 -right-2 w-6 h-6 rounded-full ${etat === 'ok' ? 'bg-yellow-300' : 'bg-orange-400'} text-slate-900 text-sm font-black flex items-center justify-center border-2 border-slate-900">${etat === 'ok' ? '✓' : '✗'}</span>`
        : '';
    const libelle = etat === 'ok'
        ? '<span class="text-[10px] font-black text-emerald-400">D’accord</span>'
        : etat === 'ko'
            ? '<span class="text-[10px] font-black text-orange-400">Pas d’accord</span>'
            : '<span class="text-[10px] font-bold text-slate-500">À valider</span>';
    return `<div class="bg-slate-950/40 rounded-lg p-2 border border-slate-800">
        <div class="flex flex-wrap items-center gap-2">
            <span class="text-[9px] font-black uppercase text-slate-500">Niveau déclaré</span>
            <button onclick="window.acrosportDetailFigureValidation(${index})"
                title="Cliquer : ✓ d’accord → ✗ pas d’accord → rien"
                class="relative px-3 py-1.5 rounded-lg text-xs font-black border-2 active:scale-95 transition-transform ${cls}"
                style="${style}">${pastille}${echapper(niveau.label)}</button>
            ${libelle}
        </div>
    </div>`;
}

function badgePalier(palier) {
    if (!palier) {
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold text-slate-400 bg-slate-900 border border-slate-700">Aucun palier</span>';
    }
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-black" style="background:${palier.couleur};color:${texteLisible(palier.couleur)}">${echapper(palier.label)}</span>`;
}

function badgeRotation(rotation) {
    if (!rotation || !rotation.codes.length) return '';
    if (rotation.complet) {
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-900 text-emerald-300 border border-emerald-700">🔁 Rôles couverts</span>';
    }
    const titre = echapper((rotation.manquants || []).join(', '));
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-900 text-amber-300 border border-amber-700" title="${titre}">🔁 ${rotation.manquants.length} élève(s) sans les 3 rôles</span>`;
}

// ============================================================
// INITIALISATION
// ============================================================
export function initAcrosportProf(classe) {
    if (!classe) return;
    currentClasse = classe;

    let container = document.getElementById('acrosport-prof-container');
    if (!container) {
        const parent = document.getElementById('viewAcrosportSettings');
        if (!parent) {
            console.warn('[Acrosport] viewAcrosportSettings introuvable.');
            return;
        }
        container = document.createElement('div');
        container.id = 'acrosport-prof-container';
        container.className = 'space-y-4 mt-2';
        parent.appendChild(container);
    }

    if (configListener) configListener();
    if (perfListener) perfListener();
    if (composesListener) composesListener();

    configListener = listenAcrosportConfig(classe, (data) => {
        config = migrerConfig(data);
        afficherInterface();
    });

    perfListener = listenAcrosportPerformances(classe, (data) => {
        performances = data || {};
        afficherInterface();
    });

    // Groupes composés en direct par les élèves : ils apparaissent dans l'onglet
    // Groupes et dans la validation, sans passer par « Transmettre ».
    composesListener = listenAcrosportGroupesComposes(classe, (data) => {
        groupesComposes = normaliserGroupesComposes(data);
        afficherInterface();
    });

    afficherInterface();
}

export function cleanupAcrosportProf() {
    if (configListener) { configListener(); configListener = null; }
    if (perfListener) { perfListener(); perfListener = null; }
    if (composesListener) { composesListener(); composesListener = null; }
    if (sauvegardeConfigTimer) { clearTimeout(sauvegardeConfigTimer); sauvegardeConfigTimer = null; }
    detail = null;
}

function migrerConfig(data) {
    return migrerConfigAcrosport(data);
}

// ============================================================
// RENDU PRINCIPAL (onglets)
// ============================================================
function ongletBtn(id, label) {
    const actif = onglet === id && !detail;
    const cls = actif ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300';
    return `<button onclick="window.acrosportOnglet('${id}')" class="px-3 py-2 rounded-lg ${cls}">${label}</button>`;
}

function afficherInterface() {
    if (!config) return;
    const container = document.getElementById('acrosport-prof-container');
    if (!container) return;

    const nbComposes = groupesComposesListe(groupesComposes).length;

    container.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex flex-wrap items-center gap-2 mb-3">
                <h3 class="font-black text-blue-400 uppercase text-sm">🤸 Acrosport</h3>
                ${nbComposes ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-900 text-emerald-300 border border-emerald-700">👥 ${nbComposes} composé(s) au kiosk</span>` : ''}
                <button onclick="window.acrosportTransmettre()" class="ml-auto bg-emerald-600 px-3 py-2 rounded-xl font-black text-xs uppercase text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
            </div>
            <div class="flex flex-wrap gap-2 font-black text-xs uppercase">
                ${ongletBtn('validation', '🏅 Validation')}
                ${ongletBtn('groupes', '👥 Groupes')}
                ${ongletBtn('config', '⚙️ Config')}
            </div>
        </div>
        <div id="acrosport-prof-content"></div>
    `;

    const zone = document.getElementById('acrosport-prof-content');
    if (!zone) return;
    if (detail) { zone.innerHTML = renderDetail(); dessinerCroquisProf(); }
    else if (onglet === 'config') zone.innerHTML = renderConfig();
    else if (onglet === 'groupes') zone.innerHTML = renderGroupes();
    else zone.innerHTML = renderValidation();
    chargerPhotosCartes();
}

window.acrosportOnglet = function (id) {
    onglet = id;
    detail = null;
    afficherInterface();
};

function afficherToast(message) {
    const el = document.createElement('div');
    el.className = 'fixed bottom-4 left-1/2 -translate-x-1/2 bg-emerald-600 text-white px-4 py-2 rounded-xl font-black text-sm shadow-lg z-50';
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2000);
}

function nomGroupe(groupeId) {
    return (groupesAffiches().find(g => g.id === groupeId) || {}).nom || 'Groupe';
}

function labelPalier(palierId) {
    const p = (config?.paliers || []).find(x => x.id === palierId);
    return p ? p.label : palierId;
}


// ============================================================
// ONGLET VALIDATION
// ============================================================
function renderValidation() {
    const liste = groupesAffiches();
    if (!liste.length) {
        return `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <p class="text-slate-400 text-sm">Aucun groupe pour l'instant.</p>
            <p class="text-slate-500 text-xs mt-2">Les élèves composent leur groupe directement au kiosk : les groupes apparaissent ici en direct.</p>
            <p class="text-slate-500 text-xs mt-1">Tu peux aussi en créer un à la main dans l'onglet « 👥 Groupes ».</p>
        </div>`;
    }
    return `<div class="space-y-3">${liste.map(renderCarteGroupe).join('')}</div>`;
}

function renderCarteGroupe(groupe) {
    const membres = groupe.membres || [];
    const actuel = palierActuel(groupe.id);
    const suivant = prochainPalier(config.paliers, actuel ? actuel.id : null);
    // Priorité à la soumission kiosk : elle porte les rôles, types et niveaux
    // réellement déclarés par les élèves (une validation rapide du prof les
    // masquerait).
    const derniere = dernierePerformanceEleve(groupe.id) || dernierePerformance(groupe.id);
    const rotation = derniere && derniere.enchainement
        ? couvertureRoles(groupe, derniere.enchainement)
        : null;
    const resume = resumeFiguresEleve(groupe.id);

    // Choix MANUEL du palier atteint : un clic valide directement ce niveau.
    // Le palier déjà validé porte le visuel « sélection » (anneau jaune + ✓).
    const boutons = (config.paliers || []).map(p =>
        boutonNiveau(`window.acrosportValiderRapide('${groupe.id}','${p.id}')`, p,
            !!actuel && actuel.id === p.id, { large: true })
    ).join('');

    const membresHtml = membres.map(htmlCarteEleve).join(' ');

    // Origine du groupe : composé en autonomie au kiosk, ou glisser-déposer prof.
    const badgeSource = groupe.source === 'eleves'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-900 text-emerald-300 border border-emerald-700">👥 Composé au kiosk</span>'
        : '';

    return `<div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
        <div class="flex flex-wrap items-center gap-2 mb-2">
            <span class="inline-block w-3 h-3 rounded-full" style="background:${groupe.couleur}"></span>
            <span class="font-black text-white text-sm">${echapper(groupe.nom)}</span>
            ${badgeSource}
            ${badgePalier(actuel)}
            ${badgeRotation(rotation)}
            <span class="text-[11px] text-slate-400">${suivant ? `Objectif : ${echapper(suivant.label)}` : 'Palier maximal atteint'}</span>
            <button onclick="window.acrosportOuvrirDetail('${groupe.id}')" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl text-[11px] font-black text-white active:scale-95">🔍 Détail</button>
        </div>
        <div class="flex flex-wrap gap-1 mb-3">${membresHtml}</div>
        ${resume ? `<div class="mb-3">
            <div class="text-[10px] font-black uppercase text-slate-500 mb-1">Figures déclarées au kiosk</div>
            <div class="flex flex-wrap gap-1">${resume}</div>
        </div>` : ''}
        <div class="flex flex-wrap gap-2">${boutons}</div>
    </div>`;
}

// Validation rapide : le professeur choisit DIRECTEMENT le palier du groupe.
// Aucun palier n'est calculé (plus de barème) : seule la couleur cliquée compte.
// L'enchaînement transmis est celui du kiosk (figures, rôles, croquis) pour ne
// pas écraser le travail des élèves ; sinon un enchaînement vide.
window.acrosportValiderRapide = async function (groupeId, palierId) {
    const palier = (config.paliers || []).find(p => p.id === palierId);
    if (!palier || !currentClasse) return;

    const eleve = dernierePerformanceEleve(groupeId);
    const enchainement = (eleve && eleve.enchainement)
        ? normaliserEnchainement(eleve.enchainement)
        : enchainementVide(config.nbFigures || 5);

    try {
        await addAcrosportPerformance(currentClasse, {
            groupeId,
            code: null,
            palier: palier.id,
            valide: true,
            enchainement,
            timestamp: Date.now(),
            seance: config.seance || 1,
            source: 'prof'
        });
        afficherToast(`✅ ${nomGroupe(groupeId)} → palier ${labelPalier(palier.id)}`);
    } catch (err) {
        console.error(err);
        alert('❌ Erreur lors de la validation.');
    }
};


// ============================================================
// ONGLET VALIDATION — MODE DÉTAIL
// ============================================================
function chip(actif, action, label) {
    const cls = actif
        ? 'bg-blue-600 text-white border-blue-400'
        : 'bg-slate-900 text-slate-300 border-slate-700';
    return `<button onclick="${action}" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${cls} active:scale-95">${echapper(label)}</button>`;
}

// Carte d'une figure : type + niveau déclaré, validation du niveau, attribution
// des rôles membre par membre et APERÇU DU CROQUIS de la figure (fil de fer).
function renderFigureCard(groupe, figure, index) {
    const membres = groupe.membres || [];
    const niveauAuto = figure.couleur
        ? ((config && config.paliers) || []).find(p => p.id === figure.couleur)
        : null;
    const badgeAuto = niveauAuto
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black" style="background:${niveauAuto.couleur};color:${texteLisible(niveauAuto.couleur)}">Déclaré : ${echapper(niveauAuto.label)}</span>`
        : '';
    // Validation du niveau déclaré : sélecteur à 3 états (à valider / ✓ / ✗).
    const blocValidation = selecteurValidationFigure(index, niveauAuto, figure.validation);
    const typeActuel = FIGURES.find(f => f.id === figure.type) || null;
    const badgeType = typeActuel
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-800 text-slate-200 border border-slate-600">Type : ${echapper(typeActuel.label)}</span>`
        : '';

    const typeOptions = FIGURES.map(f =>
        `<option value="${f.id}" ${figure.type === f.id ? 'selected' : ''}>${echapper(f.label)}</option>`
    ).join('');
    const typeSelect = `<select onchange="window.acrosportDetailFigureType(${index}, this.value)"
        class="bg-slate-800 text-xs text-white rounded-lg px-2 py-1 border border-slate-600">
        <option value="">— Choisir une figure —</option>${typeOptions}
    </select>`;

    const lignesRoles = ROLES.map(role => {
        const champ = CHAMP_ROLE[role.id];
        const actifs = (figure[champ] || []).map(String);
        const chips = membres.map((m, mi) => {
            if (!m.code) {
                return `<span class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-slate-600 border border-slate-800" title="Aucun code anonyme attribué">${echapper(m.nom || '?')} (sans code)</span>`;
            }
            const actif = actifs.includes(String(m.code));
            return chip(actif, `window.acrosportDetailFigureRole(${index},${mi},'${role.id}')`, m.nom || m.code);
        }).join(' ');
        return `<div class="flex flex-wrap items-center gap-1">
            <span class="text-[10px] font-black uppercase w-24 shrink-0" style="color:${role.couleur}">${role.emoji} ${role.label}</span>
            <div class="flex flex-wrap gap-1">${chips || '<span class="text-[11px] text-slate-600">Aucun élève</span>'}</div>
        </div>`;
    }).join('');

    const croquis = figure.croquis;
    const aCroquis = !!(croquis && Array.isArray(croquis.traits) && croquis.traits.length);
    const hauteur = croquisAgrandi ? 320 : 150;
    const blocCroquis = `<div class="shrink-0 md:w-56">
        <div class="text-[10px] font-black uppercase text-slate-500 mb-1">📐 Fil de fer</div>
        ${aCroquis
            ? `<canvas id="acrosport-prof-croquis-${index}"
                class="w-full rounded-lg border border-slate-700 bg-slate-950"
                style="height:${hauteur}px"></canvas>`
            : `<div class="w-full rounded-lg border border-dashed border-slate-700 bg-slate-950 flex items-center justify-center text-[10px] text-slate-600"
                style="height:${hauteur}px">Aucun schéma</div>`}
    </div>`;

    // Grille de maîtrise de la figure : 3 critères x 4 niveaux prof colorés.
    // Re-clic sur le niveau actif = efface la note du critère.
    const evaluation = figure.evaluation || {};
    const lignesEval = CRITERES_FIGURE.map(c => {
        const valeur = evaluation[c.id] || null;
        const btns = NIVEAUX_PROF.map(n =>
            boutonNiveau(`window.acrosportDetailFigureEval(${index},'${c.id}','${n.id}')`, n, valeur === n.id, { compact: true })
        ).join(' ');
        return `<div class="flex flex-wrap items-center gap-1">
            <span class="text-[10px] font-bold text-slate-300 w-20 shrink-0" title="${echapper(c.descriptif)}">${echapper(c.label)}</span>
            <div class="flex flex-wrap gap-1">${btns}</div>
        </div>`;
    }).join('');
    const blocEvalFigure = `<div class="bg-slate-950/40 rounded-lg p-2 space-y-1 border border-slate-800">
        <div class="text-[9px] font-black uppercase text-slate-500">Niveau de maîtrise</div>
        ${lignesEval}
    </div>`;

    return `<div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
        <div class="flex flex-col md:flex-row gap-3">
            <div class="flex-1 min-w-0 space-y-2">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="text-[10px] font-black uppercase text-slate-500">Figure ${index + 1}</span>
                    ${badgeType}
                    ${badgeAuto}
                    ${typeSelect}
                    <button onclick="window.acrosportDetailRemoveFigure(${index})" title="Supprimer la figure"
                        class="ml-auto bg-red-950 text-red-400 px-2 py-1 rounded-lg text-[11px] font-black border border-red-800 active:scale-95">✖️</button>
                </div>
                <div class="space-y-1">${lignesRoles}</div>
                ${blocValidation}
                ${blocEvalFigure}
            </div>
            ${blocCroquis}
        </div>
    </div>`;
}


function renderDetail() {
    const groupe = groupesAffiches().find(g => g.id === detail.groupeId);
    if (!groupe) {
        detail = null;
        return renderValidation();
    }

    const e = detail.enchainement;
    const membres = groupe.membres || [];
    const palierCourant = palierActuel(detail.groupeId);
    const rotation = couvertureRoles(groupe, e);

    // Palier à valider : choix MANUEL de la couleur (visuel « sélection »).
    const palierBtns = (config.paliers || []).map(p =>
        boutonNiveau(`window.acrosportDetailPalier('${p.id}')`, p, detail.palierId === p.id, { large: true })
    ).join('');

    // Composition de départ, (N-1) liaisons et formation finale : champs libres
    // TOUJOURS visibles (aucun bouton à cocher), adaptés au nombre de figures.
    const structure = etapesStructure((e.figures || []).length).map(s => {
        const note = ((e.structureNotes || {})[s.id]) || '';
        return `<label class="block">
            <span class="block text-[10px] font-black uppercase text-slate-400 mb-1">${echapper(s.label)}</span>
            <textarea rows="2" placeholder="${echapper(s.placeholder || 'Décris ce temps…')}"
                oninput="window.acrosportDetailStructureNote('${s.id}', this.value)"
                class="w-full bg-slate-800 text-[11px] text-white rounded-lg px-2 py-1 border border-slate-600">${echapper(note)}</textarea>
        </label>`;
    }).join('');

    const figuresHtml = (e.figures || []).map((f, i) => renderFigureCard(groupe, f, i)).join('');
    // Un croquis existe-t-il pour au moins une figure ? (active « Agrandir »)
    const aUnCroquis = (e.figures || []).some(f =>
        f && f.croquis && Array.isArray(f.croquis.traits) && f.croquis.traits.length);

    const rotationDetail = membres.map(m => {
        const code = m.code != null ? String(m.code) : null;
        const r = code && rotation.parCode[code] ? rotation.parCode[code] : null;
        const badges = ROLES.map(role =>
            `<span class="text-[11px]" style="opacity:${r && r[role.id] > 0 ? 1 : 0.22}">${role.emoji}</span>`
        ).join('');
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">${echapper(m.nom || code || '?')} ${badges}</span>`;
    }).join(' ');

    const entete = `
        <div class="flex flex-wrap items-center gap-2">
            <button onclick="window.acrosportDetailFermer()" class="bg-slate-700 px-3 py-1.5 rounded-xl text-xs font-black text-white">← Retour</button>
            <span class="font-black text-white text-sm">${echapper(groupe.nom)}</span>
            ${badgePalier(palierCourant)}
        </div>
        <div>
            <div class="text-[10px] font-black uppercase text-slate-500 mb-1">Palier à valider</div>
            <div class="flex flex-wrap gap-2">${palierBtns}</div>
        </div>`;

    const blocStructure = `
        <div class="space-y-2">
            <div class="text-[10px] font-black uppercase text-slate-500">Structure de l'enchaînement (composition + liaisons + formation finale)</div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${structure}</div>
        </div>`;

    const blocFigures = `
        <div class="space-y-2">
            <div class="flex flex-wrap items-center gap-2">
                <span class="text-[10px] font-black uppercase text-slate-500">Figures, types, rôles & croquis (qui fait quoi)</span>
                ${aUnCroquis ? `<button onclick="window.acrosportCroquisAgrandir()"
                    class="bg-slate-800 px-2 py-1 rounded-lg text-[10px] font-black text-slate-300 border border-slate-600 active:scale-95">${croquisAgrandi ? '🔎 Réduire les schémas' : '🔍 Agrandir les schémas'}</button>` : ''}
                <button onclick="window.acrosportDetailAddFigure()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl text-[11px] font-black text-white">➕ Ajouter une figure</button>
            </div>
            ${figuresHtml || '<p class="text-[11px] text-slate-600">Aucune figure.</p>'}
        </div>
        <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
            <div class="flex items-center gap-2 mb-1">
                <span class="text-[10px] font-black uppercase text-slate-500">🔁 Rotation des rôles (indicateur, non bloquant)</span>
                ${badgeRotation(rotation)}
            </div>
            <div class="flex flex-wrap gap-1">${rotationDetail || '<span class="text-[11px] text-slate-600">Aucun membre.</span>'}</div>
        </div>`;

    // Grille d'évaluation prof : 7 critères x 4 niveaux (re-clic = efface).
    // Même sélecteur coloré que le kiosque (anneau jaune + ✓ sur le niveau actif).
    const blocRubrique = `
        <div class="bg-slate-900 p-3 rounded-xl border border-slate-700 space-y-2">
            <div class="text-[10px] font-black uppercase text-slate-500">Grille d'évaluation (prof)</div>
            ${RUBRIQUE_CRITERES.map(c => {
                const valeur = (detail.rubrique || {})[c.id] || null;
                const btns = NIVEAUX_PROF.map(n =>
                    boutonNiveau(`window.acrosportDetailRubrique('${c.id}','${n.id}')`, n, valeur === n.id)
                ).join(' ');
                return `<div class="flex flex-wrap items-center gap-1">
                    <span class="text-[11px] font-bold text-slate-300 w-48 shrink-0" title="${echapper(c.descriptif)}">${echapper(c.label)}</span>
                    <div class="flex flex-wrap gap-1">${btns}</div>
                </div>`;
            }).join('')}
        </div>`;

    // Aucun palier n'est calculé : le prof choisit la couleur puis valide.
    const blocActions = `
        <div class="flex flex-wrap items-center gap-2">
            <span class="text-[10px] font-black uppercase text-slate-500">Valider le palier sélectionné :</span>
            ${badgePalier((config.paliers || []).find(p => p.id === detail.palierId) || null)}
            <button onclick="window.acrosportDetailValider()" class="ml-auto bg-emerald-600 px-3 py-2 rounded-xl text-xs font-black text-white border-2 border-emerald-400 active:scale-95">✅ Valider</button>
        </div>`;

    return `<div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">${entete}${blocStructure}${blocFigures}${blocRubrique}${blocActions}</div>`;
}

// Redessine les schémas fil de fer APRÈS l'injection du HTML (les canvas sont
// recréés à chaque re-rendu). Lecture seule : le prof ne modifie pas le tracé.
function dessinerCroquisProf() {
    if (!detail || !detail.enchainement) return;
    (detail.enchainement.figures || []).forEach((figure, index) => {
        const canvas = document.getElementById(`acrosport-prof-croquis-${index}`);
        if (canvas) dessinerCroquis(canvas, figure.croquis);
    });
}


// ============================================================
// INTERACTIONS — DÉTAIL
// ============================================================
window.acrosportOuvrirDetail = function (groupeId) {
    const suivant = prochainPalier(config.paliers, (palierActuel(groupeId) || {}).id || null)
        || (config.paliers || [])[0];
    // Enchaînement : priorité à la soumission kiosk (figures, types, niveaux,
    // rôles, notes de structure et croquis). La grille d'évaluation, elle, vient
    // de la dernière validation du prof si elle existe.
    const eleve = dernierePerformanceEleve(groupeId);
    const derniere = dernierePerformance(groupeId);
    const source = eleve || derniere;
    const enchainement = (source && source.enchainement)
        ? normaliserEnchainement(source.enchainement)
        : enchainementVide(config.nbFigures || 5);
    const rubrique = (derniere && derniere.rubrique)
        ? { ...rubriqueVide(), ...derniere.rubrique }
        : rubriqueVide();
    detail = {
        groupeId,
        palierId: suivant ? suivant.id : null,
        enchainement,
        rubrique
    };
    croquisAgrandi = false;
    afficherInterface();
};

window.acrosportDetailFermer = function () {
    detail = null;
    croquisAgrandi = false;
    afficherInterface();
};

// Agrandir / réduire le schéma fil de fer en mode détail.
window.acrosportCroquisAgrandir = function () {
    croquisAgrandi = !croquisAgrandi;
    afficherInterface();
};

window.acrosportDetailPalier = function (id) {
    if (!detail) return;
    detail.palierId = id;
    afficherInterface();
};

// Note libre d'un temps de structure (mise à jour SANS re-rendu, garde le focus).
window.acrosportDetailStructureNote = function (id, value) {
    if (!detail) return;
    detail.enchainement.structureNotes = detail.enchainement.structureNotes || {};
    detail.enchainement.structureNotes[id] = String(value ?? '');
};

// Grille d'évaluation prof : 7 critères x 4 niveaux (re-clic = efface).
window.acrosportDetailRubrique = function (critere, niveau) {
    if (!detail) return;
    detail.rubrique = detail.rubrique || rubriqueVide();
    detail.rubrique[critere] = detail.rubrique[critere] === niveau ? null : niveau;
    afficherInterface();
};

// --- Figures & rôles par figure ---
window.acrosportDetailAddFigure = function () {
    if (!detail) return;
    detail.enchainement.figures = detail.enchainement.figures || [];
    detail.enchainement.figures.push(figureVide(detail.enchainement.figures.length));
    afficherInterface();
};

window.acrosportDetailRemoveFigure = function (index) {
    if (!detail) return;
    const figures = detail.enchainement.figures || [];
    if (figures.length <= 1) {
        figures[0] = figureVide(0);
    } else {
        figures.splice(index, 1);
        figures.forEach((f, i) => { f.id = `f${i + 1}`; });
    }
    afficherInterface();
};

window.acrosportDetailFigureType = function (index, type) {
    if (!detail) return;
    const fig = (detail.enchainement.figures || [])[index];
    if (!fig) return;
    // Type et niveau de complexité sont deux informations distinctes : changer
    // de type ne doit PAS effacer le niveau déclaré par le groupe.
    fig.type = type || null;
    afficherInterface();
};

// Validation du niveau déclaré par le groupe, figure par figure : 3 états.
// Un clic cycle  rien (à valider) -> ✓ d'accord -> ✗ pas d'accord -> rien.
window.acrosportDetailFigureValidation = function (index) {
    if (!detail) return;
    const fig = (detail.enchainement.figures || [])[index];
    if (!fig || !fig.couleur) return;
    fig.validation = fig.validation === 'ok' ? 'ko' : (fig.validation === 'ko' ? null : 'ok');
    afficherInterface();
};

// Grille de maîtrise d'une figure : 3 critères x 4 niveaux (re-clic = efface).
window.acrosportDetailFigureEval = function (index, critere, niveau) {
    if (!detail) return;
    const fig = (detail.enchainement.figures || [])[index];
    if (!fig) return;
    fig.evaluation = fig.evaluation || evaluationFigureVide();
    fig.evaluation[critere] = fig.evaluation[critere] === niveau ? null : niveau;
    afficherInterface();
};

window.acrosportDetailFigureRole = function (index, membreIndex, role) {
    if (!detail) return;
    const groupe = groupesAffiches().find(g => g.id === detail.groupeId);
    const membre = (groupe && groupe.membres) ? groupe.membres[membreIndex] : null;
    const fig = (detail.enchainement.figures || [])[index];
    const champCible = CHAMP_ROLE[role];
    if (!membre || !membre.code || !fig || !champCible) return;

    const code = String(membre.code);
    const dejaPresent = (fig[champCible] || []).map(String).includes(code);

    ROLES.forEach(r => {
        const champ = CHAMP_ROLE[r.id];
        fig[champ] = (fig[champ] || []).filter(c => String(c) !== code);
    });

    if (!dejaPresent) fig[champCible].push(code);
    afficherInterface();
};

window.acrosportDetailValider = async function () {
    if (!detail || !currentClasse) return;
    const palier = (config.paliers || []).find(p => p.id === detail.palierId);
    if (!palier) {
        alert('Choisis d’abord le palier atteint (une couleur).');
        return;
    }
    try {
        await addAcrosportPerformance(currentClasse, {
            groupeId: detail.groupeId,
            code: null,
            palier: palier.id,
            valide: true,
            enchainement: detail.enchainement,
            rubrique: detail.rubrique || null,
            timestamp: Date.now(),
            seance: config.seance || 1,
            source: 'prof'
        });
        afficherToast(`✅ ${nomGroupe(detail.groupeId)} → palier ${labelPalier(palier.id)}`);
        detail = null;
        croquisAgrandi = false;
        afficherInterface();
    } catch (err) {
        console.error(err);
        alert('❌ Erreur lors de la validation.');
    }
};


// ============================================================
// ONGLET GROUPES (composition élève au kiosk)
// ============================================================
// Les élèves composent leur groupe au kiosk : ces groupes arrivent ici en
// direct (nœud /acrosport/groupees) et sont affichés en CARTES ÉLÈVES
// (photo + prénom/nom + code), résolues en local.
// Le professeur garde la main : il peut créer un groupe à la main (tablette
// indisponible, élève absent), ajouter/retirer un élève, dissoudre.
function renderGroupes() {
    const { min, max } = bornesGroupeCompose(config || {});
    const affiches = groupesAffiches();
    const parIdAff = {};
    affiches.forEach(g => { parIdAff[g.id] = g; });
    const composes = groupesComposesListe(groupesComposes);

    const cartesComposees = composes.map(g => {
        const affiche = parIdAff[g.id] || { membres: [] };
        const membres = (affiche.membres || []).map(m => `
            <span class="inline-flex items-center gap-1">
                ${htmlCarteEleve(m)}
                <button onclick="window.acrosportProfRetirerMembreCompose('${g.id}','${echapper(m.code)}')"
                        title="Retirer cet élève du groupe"
                        class="text-[11px] font-black text-slate-400 hover:text-red-400 px-0.5 active:scale-95">✖</button>
            </span>`).join(' ');

        return `<div class="bg-slate-900 border border-slate-700 rounded-xl p-2 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
                <span class="inline-block w-3 h-3 rounded-full shrink-0" style="background:${g.couleur}"></span>
                <span class="font-black text-white text-xs">${echapper(g.label)}</span>
                <span class="text-[10px] font-bold text-slate-400">${g.codes.length} élève(s)</span>
                <span class="text-[10px] text-slate-500">${echapper(depuis(g.cree))}</span>
                <button onclick="window.acrosportProfDissoudreGroupe('${g.id}')"
                        class="ml-auto bg-red-950 px-2 py-1 rounded-lg text-[10px] font-black text-red-300 border border-red-800 active:scale-95">🗑️ Dissoudre</button>
            </div>
            <div class="flex flex-wrap items-center gap-1">${membres || '<span class="text-[10px] text-slate-500">Aucun membre.</span>'}</div>
            <div class="flex gap-1">
                <input id="acrosport-compose-code-${g.id}" placeholder="Code" maxlength="4" inputmode="numeric"
                       onkeydown="if(event.key==='Enter'){window.acrosportProfAjouterMembreCompose('${g.id}');}"
                       class="w-16 bg-slate-950 border border-slate-600 rounded-lg px-1 py-1 text-[11px] font-black text-white text-center">
                <button onclick="window.acrosportProfAjouterMembreCompose('${g.id}')"
                        class="bg-blue-600 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">＋ Élève</button>
            </div>
        </div>`;
    }).join('');

    return `<div class="space-y-3">
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
                <h4 class="font-black text-blue-400 uppercase text-xs">👥 Groupes composés au kiosk</h4>
                <span class="text-[11px] font-bold text-slate-400">${composes.length} groupe(s) · ${min}–${max} élèves</span>
                ${composes.length ? `<button onclick="window.acrosportProfViderGroupesComposes()"
                    class="ml-auto bg-red-800 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">🧹 Tout effacer</button>` : ''}
            </div>
            <p class="text-[11px] text-slate-500">Les élèves composent librement au kiosk avec leurs codes. Les groupes apparaissent ici en direct ; tu peux corriger un groupe ou le dissoudre.</p>
            ${cartesComposees || '<p class="text-[11px] text-slate-600">Aucun groupe composé pour l’instant.</p>'}
            <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700">
                <input id="acrosport-nouveau-code" placeholder="Code du 1er élève" maxlength="4" inputmode="numeric"
                       onkeydown="if(event.key==='Enter'){window.acrosportProfNouveauGroupe();}"
                       class="w-32 bg-slate-950 border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-black text-white text-center">
                <button onclick="window.acrosportProfNouveauGroupe()"
                        class="bg-emerald-600 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">➕ Nouveau groupe</button>
                <span class="text-[10px] text-slate-500">Solution de repli : tablette indisponible ou élève absent.</span>
            </div>
        </div>
    </div>`;
}

// --- Actions sur les groupes composés au kiosk (filet de sécurité prof) ---

window.acrosportProfDissoudreGroupe = async function (id) {
    if (!currentClasse) return;
    if (!confirm('Dissoudre ce groupe ? Les élèves pourront en composer un autre.')) return;
    try {
        await dissoudreGroupeCompose(currentClasse, id);
        afficherToast('🗑️ Groupe dissous');
    } catch (err) {
        console.error('[Acrosport] Dissolution impossible :', err);
        alert('❌ Suppression impossible : vérifie la connexion.');
    }
};

window.acrosportProfRetirerMembreCompose = async function (id, code) {
    if (!currentClasse) return;
    const propre = retirerCodeGroupeCompose(groupesComposes, id, code);
    const groupe = propre.groupes[id];
    try {
        // Groupe vidé -> on le supprime ; sinon on réécrit CE groupe seul.
        if (!groupe) await dissoudreGroupeCompose(currentClasse, id);
        else await enregistrerGroupeComposeClasse(currentClasse, id, groupe);
        groupesComposes = propre;
        afficherInterface();
    } catch (err) {
        console.error('[Acrosport] Retrait impossible :', err);
        alert('❌ Modification impossible : vérifie la connexion.');
    }
};

window.acrosportProfAjouterMembreCompose = async function (id) {
    if (!currentClasse) return;
    const input = document.getElementById(`acrosport-compose-code-${id}`);
    const code = (input && input.value ? input.value : '').trim();
    if (!code) return;

    const { min, max } = bornesGroupeCompose(config || {});
    const resultat = ajouterCodeGroupeCompose(groupesComposes, id, code, { groupeMin: min, groupeMax: max });
    if (resultat.erreur) {
        alert(`⚠️ ${resultat.erreur}`);
        return;
    }
    try {
        await enregistrerGroupeComposeClasse(currentClasse, id, resultat.groupe);
        groupesComposes = resultat.data;
        afficherInterface();
    } catch (err) {
        console.error('[Acrosport] Ajout impossible :', err);
        alert('❌ Modification impossible : vérifie la connexion.');
    }
};

// Crée un groupe à la main (repli professeur) : le premier code est saisi ici,
// les suivants s'ajoutent avec le bouton « ＋ Élève » du groupe. Le groupe est
// enregistré dans le MÊME nœud que ceux composés au kiosk (source « prof »),
// pour que les élèves le retrouvent en entrant leur code.
window.acrosportProfNouveauGroupe = async function () {
    if (!currentClasse) return;
    const input = document.getElementById('acrosport-nouveau-code');
    const code = (input && input.value ? input.value : '').trim();
    if (!code) return;

    if (codesEnGroupeCompose(groupesComposes).includes(code)) {
        alert('⚠️ Ce code est déjà dans un groupe.');
        return;
    }

    const liste = groupesComposesListe(groupesComposes);
    const prises = new Set(liste.map(g => g.couleur));
    const couleur = COULEURS_GROUPE.find(c => !prises.has(c)) || COULEURS_GROUPE[0];
    const id = prochainIdGroupeCompose(groupesComposes);
    const maintenant = Date.now();
    const groupe = {
        label: `Groupe ${id.replace(/^compo-/, '')}`,
        couleur,
        codes: [code],
        cree: maintenant,
        maj: maintenant,
        source: 'prof'
    };

    try {
        await enregistrerGroupeComposeClasse(currentClasse, id, groupe);
        if (input) input.value = '';
        afficherToast('➕ Groupe créé');
    } catch (err) {
        console.error('[Acrosport] Création de groupe impossible :', err);
        alert('❌ Création impossible : vérifie la connexion.');
    }
};

window.acrosportProfViderGroupesComposes = async function () {
    if (!currentClasse) return;
    if (!confirm('Effacer TOUS les groupes composés au kiosk ? Les élèves recomposeront leurs groupes.')) return;
    try {
        await viderGroupesComposesClasse(currentClasse);
        groupesComposes = normaliserGroupesComposes({});
        afficherToast('🧹 Groupes composés effacés');
    } catch (err) {
        console.error('[Acrosport] Effacement impossible :', err);
        alert('❌ Suppression impossible : vérifie la connexion.');
    }
};

// ============================================================
// ONGLET CONFIG (taille du groupe + nombre de figures + paliers)
// ============================================================
function renderConfig() {
    const paliers = (config.paliers || []).map(renderCartePalier).join('');
    const nb = config.nbFigures || 5;
    const { min, max } = bornesGroupeCompose(config);

    return `<div class="space-y-3">
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
                <h4 class="font-black text-blue-400 uppercase text-xs">Composition des groupes</h4>
                <span class="ml-auto text-[10px] font-bold text-emerald-400">💾 enregistré automatiquement</span>
            </div>
            <div class="flex flex-wrap items-center gap-3">
                <span class="text-[11px] font-bold text-slate-400 uppercase">Taille du groupe</span>
                <div class="flex items-center gap-1">
                    <button onclick="window.acrosportConfigBornes(-1,0)" class="w-7 h-7 rounded-lg bg-slate-700 font-black text-white active:scale-95">−</button>
                    <span class="w-6 text-center font-black text-white">${min}</span>
                    <button onclick="window.acrosportConfigBornes(1,0)" class="w-7 h-7 rounded-lg bg-slate-700 font-black text-white active:scale-95">+</button>
                </div>
                <span class="text-[11px] text-slate-500">à</span>
                <div class="flex items-center gap-1">
                    <button onclick="window.acrosportConfigBornes(-1,1)" class="w-7 h-7 rounded-lg bg-slate-700 font-black text-white active:scale-95">−</button>
                    <span class="w-6 text-center font-black text-white">${max}</span>
                    <button onclick="window.acrosportConfigBornes(1,1)" class="w-7 h-7 rounded-lg bg-slate-700 font-black text-white active:scale-95">+</button>
                </div>
            </div>
            <p class="text-[11px] text-slate-500">
                Les élèves composent TOUJOURS leur groupe au kiosk (codes de leurs camarades). Le glisser-déposer reste le filet de sécurité :
                un élève déjà placé dans un groupe y entre directement, les autres composent le leur.
            </p>
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex flex-wrap items-center gap-2">
                <h4 class="font-black text-blue-400 uppercase text-xs">Nombre de figures par enchaînement</h4>
                <div class="ml-auto flex items-center gap-2">
                    <button onclick="window.acrosportConfigNbFigures(-1)" class="w-8 h-8 rounded-lg bg-slate-700 font-black text-white">−</button>
                    <span class="w-8 text-center font-black text-white">${nb}</span>
                    <button onclick="window.acrosportConfigNbFigures(1)" class="w-8 h-8 rounded-lg bg-slate-700 font-black text-white">+</button>
                </div>
                <span class="text-[10px] font-bold text-emerald-400">💾 enregistré automatiquement</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-1">Nombre de figures proposé par défaut au kiosk. Les élèves peuvent en ajouter ou en retirer.</p>
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <h4 class="font-black text-blue-400 uppercase text-xs">Paliers (repères qualitatifs)</h4>
            <p class="text-[11px] text-slate-500 mt-1">Aucun barème chiffré : le professeur choisit librement la couleur du palier atteint.</p>
        </div>
        ${paliers}
        ${renderRessourcesConfig()}
    </div>`;
}

// Carte d'un palier : purement DESCRIPTIVE (plus aucun barème chiffré).
// Le professeur choisit la couleur qui correspond au niveau du groupe.
function renderCartePalier(palier) {
    return `<div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-1">
        <div class="flex flex-wrap items-center gap-2">
            <span class="inline-block w-3 h-3 rounded-full" style="background:${palier.couleur}"></span>
            <span class="font-black text-white text-sm">${echapper(palier.label)}</span>
        </div>
        <p class="text-[11px] text-slate-400">${echapper(palier.descriptif || '')}</p>
    </div>`;
}

// ============================================================
// RESSOURCETHÈQUE (édition prof — dossiers dynamiques)
// ============================================================
function trouverDossierDans(dossiers, id) {
    for (const d of (Array.isArray(dossiers) ? dossiers : [])) {
        if (d && d.id === id) return d;
        if (d && Array.isArray(d.dossiers)) {
            const trou = trouverDossierDans(d.dossiers, id);
            if (trou) return trou;
        }
    }
    return null;
}

function dossierRessourcesProf(id) {
    return trouverDossierDans(config?.ressources, id);
}

function retirerDossierDans(dossiers, id) {
    for (let i = 0; i < dossiers.length; i++) {
        const d = dossiers[i];
        if (d && d.id === id) { dossiers.splice(i, 1); return true; }
        if (d && Array.isArray(d.dossiers) && retirerDossierDans(d.dossiers, id)) return true;
    }
    return false;
}

function renderDossierRessource(dossier) {
    const entrees = (Array.isArray(dossier.entrees) ? dossier.entrees : [])
        .map(e => (e && typeof e === 'object') ? e : { titre: '', type: 'image', src: '' });
    const lignes = entrees.map((e, i) => `
        <div class="flex flex-wrap items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg p-1.5">
            <input value="${echapper(e.titre || '')}" onchange="window.acrosportProfRessourceMaj('${echapper(dossier.id)}', ${i}, 'titre', this.value)"
                   placeholder="Titre" class="flex-1 min-w-[90px] bg-slate-800 border border-slate-600 rounded px-2 py-1 text-[11px] font-bold text-white">
            <select onchange="window.acrosportProfRessourceMaj('${echapper(dossier.id)}', ${i}, 'type', this.value)"
                    class="bg-slate-800 border border-slate-600 rounded px-1 py-1 text-[11px] font-bold text-white">
                <option value="image" ${e.type !== 'video' ? 'selected' : ''}>Image</option>
                <option value="video" ${e.type === 'video' ? 'selected' : ''}>Vidéo</option>
            </select>
            <input value="${echapper(e.src || '')}" onchange="window.acrosportProfRessourceMaj('${echapper(dossier.id)}', ${i}, 'src', this.value)"
                   placeholder="assets/Acro/Ressources/… ou https://…"
                   class="flex-1 min-w-[140px] bg-slate-800 border border-slate-600 rounded px-2 py-1 text-[11px] font-mono text-white">
            <button onclick="window.acrosportProfRessourceRetirer('${echapper(dossier.id)}', ${i})"
                    class="px-1.5 py-1 rounded bg-slate-700 text-[10px] font-black text-slate-300 active:scale-95">✖</button>
        </div>`).join('');

    const sousDossiers = (Array.isArray(dossier.dossiers) ? dossier.dossiers : [])
        .map(sd => renderDossierRessource(sd)).join('');

    return `
        <div class="bg-slate-900 border border-slate-700 rounded-xl p-2 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
                <span class="text-[13px]">📁</span>
                <input value="${echapper(dossier.label || '')}" onchange="window.acrosportProfDossierRenommer('${echapper(dossier.id)}', this.value)"
                       class="flex-1 min-w-[120px] bg-slate-800 border border-slate-600 rounded px-2 py-1 text-[12px] font-black text-white">
                <span class="text-[10px] text-slate-500 font-mono">${echapper(dossier.id)}/</span>
                <span class="text-[10px] font-bold text-slate-500">(${entrees.length})</span>
                <button onclick="window.acrosportProfDossierSupprimer('${echapper(dossier.id)}')"
                        class="px-2 py-1 rounded-lg bg-red-950 text-[10px] font-black text-red-300 border border-red-800 active:scale-95">🗑️</button>
            </div>
            ${lignes || '<p class="text-[10px] text-slate-600">Aucune photo/vidéo.</p>'}
            <div class="flex flex-wrap gap-1.5">
                <button onclick="window.acrosportProfRessourceAjouter('${echapper(dossier.id)}')"
                        class="bg-slate-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">＋ Joindre photo/vidéo</button>
                <button onclick="window.acrosportProfDossierAjouter('${echapper(dossier.id)}')"
                        class="bg-slate-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">＋ Sous-dossier</button>
            </div>
            ${sousDossiers ? `<div class="space-y-1.5 ml-4 pl-2 border-l-2 border-slate-700">${sousDossiers}</div>` : ''}
        </div>`;
}

function renderRessourcesConfig() {
    const dossiers = Array.isArray(config.ressources) ? config.ressources : [];
    const blocs = dossiers.map(d => renderDossierRessource(d)).join('');

    return `<div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
        <div class="flex flex-wrap items-center gap-2">
            <h4 class="font-black text-blue-400 uppercase text-xs">📚 Ressourcethèque</h4>
            <span class="ml-auto text-[10px] font-bold text-emerald-400">💾 enregistré automatiquement</span>
        </div>
        <p class="text-[11px] text-slate-500">
            Crée tes dossiers (et sous-dossiers), puis joins des photos/vidéos : chemin local
            <span class="font-mono">assets/Acro/Ressources/&lt;dossier&gt;/…</span> ou lien (PeerTube/YouTube/Drive).
            Chaque groupe consulte ce contenu au kiosk.
        </p>
        <div class="space-y-2">${blocs || '<p class="text-[10px] text-slate-600">Aucun dossier pour le moment.</p>'}</div>
        <button onclick="window.acrosportProfDossierAjouter()"
                class="w-full bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Créer un dossier</button>
    </div>`;
}

window.acrosportProfRessourceMaj = function (dossier, index, champ, valeur) {
    if (!config) return;
    const d = dossierRessourcesProf(dossier);
    if (!d || !Array.isArray(d.entrees) || !d.entrees[index]) return;
    if (champ === 'type') d.entrees[index].type = String(valeur) === 'video' ? 'video' : 'image';
    else d.entrees[index][champ] = String(valeur ?? '');
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportProfRessourceAjouter = function (dossier) {
    if (!config) return;
    const d = dossierRessourcesProf(dossier);
    if (!d) return;
    if (!Array.isArray(d.entrees)) d.entrees = [];
    d.entrees.push({ titre: '', type: 'image', src: '' });
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportProfRessourceRetirer = function (dossier, index) {
    if (!config) return;
    const d = dossierRessourcesProf(dossier);
    if (d && Array.isArray(d.entrees)) d.entrees.splice(index, 1);
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportProfDossierAjouter = function (parentId) {
    if (!config) return;
    if (!Array.isArray(config.ressources)) config.ressources = [];
    const nom = prompt(parentId ? 'Nom du sous-dossier ?' : 'Nom du nouveau dossier ?', '');
    if (!nom) return;
    const id = slugDossier(nom) || `dossier-${Date.now().toString(36)}`;
    const nouveau = { id, label: String(nom).trim() || id, entrees: [], dossiers: [] };
    if (parentId) {
        const parent = dossierRessourcesProf(parentId);
        if (!parent) return;
        if (!Array.isArray(parent.dossiers)) parent.dossiers = [];
        parent.dossiers.push(nouveau);
    } else {
        config.ressources.push(nouveau);
    }
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportProfDossierRenommer = function (id, valeur) {
    if (!config) return;
    const d = dossierRessourcesProf(id);
    if (!d) return;
    d.label = String(valeur ?? '').trim() || d.label;
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportProfDossierSupprimer = function (id) {
    if (!config) return;
    if (!confirm('Supprimer ce dossier, ses sous-dossiers et ses ressources ?')) return;
    if (Array.isArray(config.ressources)) {
        retirerDossierDans(config.ressources, id);
    }
    afficherInterface();
    planifierSauvegardeConfig();
};

// Bornes de taille du groupe composé : quelle = 0 (min) ou 1 (max).
window.acrosportConfigBornes = function (delta, quelle) {
    if (!config) return;
    const { min, max } = bornesGroupeCompose(config);
    if (quelle === 0) config.groupeMin = Math.max(2, Math.min(max, min + delta));
    else config.groupeMax = Math.max(min, Math.min(8, max + delta));
    afficherInterface();
    planifierSauvegardeConfig();
};

window.acrosportConfigNbFigures = function (delta) {
    if (!config) return;
    const v = (Number(config.nbFigures) || 5) + delta;
    config.nbFigures = Math.max(1, Math.min(8, v));
    afficherInterface();
    planifierSauvegardeConfig();
};

// Enregistre la configuration courante + les codes de la classe.
// `groupes` reste VIDE : la composition vit dans /acrosport/groupees (kiosk),
// jamais dupliquée dans la config.
async function sauvegarderConfig() {
    if (!currentClasse || !config) return;
    try {
        const aEnvoyer = { ...config, groupes: [], codes: codesValidesClasse() };
        await setAcrosportConfig(currentClasse, aEnvoyer);
        config.groupes = [];
        afficherToast('💾 Configuration enregistrée');
    } catch (err) {
        console.error('[Acrosport] Enregistrement de la configuration impossible :', err);
        afficherToast('⚠️ Enregistrement impossible');
    }
}

// Regroupe les clics successifs sur −/+ en UNE seule écriture Firebase : à
// chaque modification, la config part toute seule après 400 ms d'inactivité.
function planifierSauvegardeConfig() {
    if (sauvegardeConfigTimer) clearTimeout(sauvegardeConfigTimer);
    sauvegardeConfigTimer = setTimeout(() => {
        sauvegardeConfigTimer = null;
        sauvegarderConfig();
    }, DELAI_SAUVEGARDE_CONFIG);
}

// ============================================================
// TRANSMISSION (anonymisée) + ENREGISTREMENT MODULE
// ============================================================
function codesValidesClasse() {
    return getExistingEleves(currentClasse)
        .map(e => e.codeAutoEval)
        .filter(c => c !== undefined && c !== null && String(c).trim() !== '')
        .map(c => String(c).trim());
}

window.acrosportTransmettre = async function (classeArg, opts = {}) {
    if (classeArg) currentClasse = classeArg;
    if (!currentClasse) return alert('Sélectionne une classe.');

    if (!config) {
        let existant = null;
        try { existant = await getAcrosportConfigSnapshot(currentClasse); } catch (e) { /* noop */ }
        config = migrerConfig(existant);
    }

    // Les groupes ne sont JAMAIS transmis : ils vivent dans /acrosport/groupees
    // (composés au kiosk). On transmet la config + les codes de la classe.
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const baseProf = `${getEtab()}/profs/${profCode}`;

    const configAEnvoyer = {
        ...config,
        seance: config.seance || 1,
        groupes: [],
        codes: codesValidesClasse()
    };

    try {
        await setAcrosportConfig(currentClasse, configAEnvoyer);
        await set(ref(db, `${baseProf}/${currentClasse}/config`), { activite: 'acrosport' });
        await set(ref(db, `${baseProf}/active_classes/${currentClasse}`), true);
        config.groupes = [];
        if (!opts.silencieux) {
            alert('✅ Acrosport transmis aux iPads !\n👥 Les élèves composeront leur groupe au kiosk (codes des camarades).');
        }
    } catch (err) {
        console.error(err);
        if (opts.silencieux) throw err;
        alert(`❌ Erreur transmission : ${err.message}`);
    }
};

export function registerAcrosportModule() {
    return {
        id: 'acrosport',
        label: '🤸🤸 Acrosport',
        icon: '🤸🤸',
        initProf: initAcrosportProf,
        initKiosk: (classe) => import('./acrosport-kiosk.js').then(m => m.initAcrosportKiosk(classe)),
        transmettre: (classe) => { currentClasse = classe; return window.acrosportTransmettre(); },
        isDefault: false,
        cleanup: cleanupAcrosportProf
    };
}

// Enregistrement automatique à l'import (le registre est consommé par switchDiscipline).
registerModule(registerAcrosportModule());

