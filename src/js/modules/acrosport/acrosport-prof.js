// src/js/modules/acrosport/acrosport-prof.js
// Interface professeur du module « Acrosport ».
// - Onglet Validation : valider un palier par groupe (ultra-rapide ou détail).
//                        En mode détail, on attribue « qui fait quoi » FIGURE PAR FIGURE
//                        et on consulte le schéma « fil de fer » tracé au kiosk.
// - Onglet Config     : nombre de figures + descriptif qualitatif des paliers
//                        (aucun barème chiffré, plus de tenue chronométrée).
// La composition des groupes se fait par glisser-déposer (acrosport-interface.js),
// comme en Escalade, SANS rôle au niveau du groupe.
// RGPD : les noms/photos restent en local ; Firebase ne reçoit que des codes
// anonymes et des identifiants de groupes.

import { getEtab, db, ref, set } from '../../core/firebase-service.js';
import {
    listenAcrosportConfig,
    getAcrosportConfigSnapshot,
    setAcrosportConfig,
    listenAcrosportPerformances,
    addAcrosportPerformance
} from './acrosport-firebase.js';
import {
    migrerConfigAcrosport,
    ROLES,
    FIGURES,
    etapesStructure,
    NIVEAUX_PROF,
    RUBRIQUE_CRITERES,
    CRITERES_FIGURE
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
import {
    initAcrosportInterface,
    loadAcrosportAssignments,
    lireGroupesAcrosport
} from './acrosport-interface.js';
import { dessinerCroquis } from './acrosport-croquis.js';
import { getExistingEleves } from '../../services/admin-service.js';
import { registerModule } from '../registry.js';

let currentClasse = '';
let config = null;
let performances = {};
let groupes = [];
let onglet = 'validation';
let configListener = null;
let perfListener = null;
let detail = null; // { groupeId, palierId, enchainement }
let croquisAgrandi = false; // mode détail : schéma fil de fer agrandi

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

function rafraichirGroupes() {
    groupes = currentClasse ? lireGroupesAcrosport(currentClasse) : [];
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
    rafraichirGroupes();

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

    // Composition des groupes par glisser-déposer (bloc au-dessus des onglets).
    initAcrosportInterface();
    loadAcrosportAssignments();

    if (configListener) configListener();
    if (perfListener) perfListener();

    configListener = listenAcrosportConfig(classe, (data) => {
        config = migrerConfig(data);
        afficherInterface();
    });

    perfListener = listenAcrosportPerformances(classe, (data) => {
        performances = data || {};
        afficherInterface();
    });

    afficherInterface();
}

export function cleanupAcrosportProf() {
    if (configListener) { configListener(); configListener = null; }
    if (perfListener) { perfListener(); perfListener = null; }
    detail = null;
}

// Appelé par acrosport-interface.js après chaque modification des groupes.
window.acrosportOnGroupesChange = function () {
    rafraichirGroupes();
    if (config) afficherInterface();
};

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

    container.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex flex-wrap items-center gap-2 mb-3">
                <h3 class="font-black text-blue-400 uppercase text-sm">🤸 Acrosport</h3>
                <span class="text-xs text-slate-500">${groupes.length} groupe(s)</span>
                <button onclick="window.acrosportTransmettre()" class="ml-auto bg-emerald-600 px-3 py-2 rounded-xl font-black text-xs uppercase text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
            </div>
            <div class="flex flex-wrap gap-2 font-black text-xs uppercase">
                ${ongletBtn('validation', '🏅 Validation')}
                ${ongletBtn('config', '⚙️ Config')}
            </div>
        </div>
        <div id="acrosport-prof-content"></div>
    `;

    const zone = document.getElementById('acrosport-prof-content');
    if (!zone) return;
    if (detail) { zone.innerHTML = renderDetail(); dessinerCroquisProf(); }
    else if (onglet === 'config') zone.innerHTML = renderConfig();
    else zone.innerHTML = renderValidation();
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
    return (groupes.find(g => g.id === groupeId) || {}).nom || 'Groupe';
}

function labelPalier(palierId) {
    const p = (config?.paliers || []).find(x => x.id === palierId);
    return p ? p.label : palierId;
}


// ============================================================
// ONGLET VALIDATION
// ============================================================
function renderValidation() {
    if (!groupes.length) {
        return `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <p class="text-slate-400 text-sm">Aucun groupe composé. Glisse des élèves dans les colonnes <b>A</b>, <b>B</b>, <b>C</b>… ci-dessus pour former les groupes.</p>
            <p class="text-slate-500 text-xs mt-2">Le bouton « 🔄 Générer Acrosport » place tous les élèves dans la réserve.</p>
        </div>`;
    }
    return `<div class="space-y-3">${groupes.map(renderCarteGroupe).join('')}</div>`;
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

    const membresHtml = membres.map(m =>
        `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-slate-300 border border-slate-700">👤 ${echapper(m.nom || m.code || '?')}</span>`
    ).join(' ');

    return `<div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
        <div class="flex flex-wrap items-center gap-2 mb-2">
            <span class="inline-block w-3 h-3 rounded-full" style="background:${groupe.couleur}"></span>
            <span class="font-black text-white text-sm">${echapper(groupe.nom)}</span>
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
    const groupe = groupes.find(g => g.id === detail.groupeId);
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
    const groupe = groupes.find(g => g.id === detail.groupeId);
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
// ONGLET CONFIG (paliers + nombre de figures)
// ============================================================
function renderConfig() {
    const paliers = (config.paliers || []).map(renderCartePalier).join('');
    const nb = config.nbFigures || 5;

    return `<div class="space-y-3">
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex flex-wrap items-center gap-2">
                <h4 class="font-black text-blue-400 uppercase text-xs">Nombre de figures par enchaînement</h4>
                <div class="ml-auto flex items-center gap-2">
                    <button onclick="window.acrosportConfigNbFigures(-1)" class="w-8 h-8 rounded-lg bg-slate-700 font-black text-white">−</button>
                    <span class="w-8 text-center font-black text-white">${nb}</span>
                    <button onclick="window.acrosportConfigNbFigures(1)" class="w-8 h-8 rounded-lg bg-slate-700 font-black text-white">+</button>
                </div>
                <button onclick="window.acrosportConfigSauver()" class="bg-emerald-600 px-3 py-2 rounded-xl text-xs font-black text-white border-2 border-emerald-400">💾 Enregistrer</button>
            </div>
            <p class="text-[11px] text-slate-500 mt-1">Nombre de figures proposé par défaut au kiosk. Les élèves peuvent en ajouter ou en retirer.</p>
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <h4 class="font-black text-blue-400 uppercase text-xs">Paliers (repères qualitatifs)</h4>
            <p class="text-[11px] text-slate-500 mt-1">Aucun barème chiffré : le professeur choisit librement la couleur du palier atteint.</p>
        </div>
        ${paliers}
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

window.acrosportConfigNbFigures = function (delta) {
    if (!config) return;
    const v = (Number(config.nbFigures) || 5) + delta;
    config.nbFigures = Math.max(1, Math.min(8, v));
    afficherInterface();
};

window.acrosportConfigSauver = async function () {
    if (!currentClasse || !config) return;
    try {
        rafraichirGroupes();
        const anonymes = groupesAnonymes();
        const aEnvoyer = { ...config, groupes: anonymes, codes: codesValidesClasse() };
        await setAcrosportConfig(currentClasse, aEnvoyer);
        config.groupes = anonymes;
        afficherToast('💾 Configuration enregistrée');
    } catch (err) {
        console.error(err);
        alert('❌ Erreur lors de l\'enregistrement.');
    }
};

// ============================================================
// TRANSMISSION (anonymisée) + ENREGISTREMENT MODULE
// ============================================================
function codesValidesClasse() {
    return getExistingEleves(currentClasse)
        .map(e => e.codeAutoEval)
        .filter(c => c !== undefined && c !== null && String(c).trim() !== '')
        .map(c => String(c).trim());
}

// Transforme les groupes locaux (nominatifs) en groupes anonymes (codes seuls).
// Plus AUCUN rôle ici : les rôles sont attribués figure par figure au kiosk.
function groupesAnonymes() {
    return groupes.map(g => ({
        id: g.id,
        nom: g.nom,
        couleur: g.couleur,
        membres: (g.membres || [])
            .filter(m => m.code !== null && m.code !== undefined && String(m.code).trim() !== '')
            .map(m => ({ code: String(m.code).trim() }))
    }));
}

window.acrosportTransmettre = async function (classeArg, opts = {}) {
    if (classeArg) currentClasse = classeArg;
    if (!currentClasse) return alert('Sélectionne une classe.');

    rafraichirGroupes();

    if (!config) {
        let existant = null;
        try { existant = await getAcrosportConfigSnapshot(currentClasse); } catch (e) { /* noop */ }
        config = migrerConfig(existant);
    }

    if (!groupes.length) {
        return alert('Aucun groupe. Compose les groupes par glisser-déposer avant de transmettre.');
    }

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const baseProf = `${getEtab()}/profs/${profCode}`;

    const anonymes = groupesAnonymes();
    const configAEnvoyer = {
        ...config,
        seance: config.seance || 1,
        groupes: anonymes,
        codes: codesValidesClasse()
    };

    try {
        await setAcrosportConfig(currentClasse, configAEnvoyer);
        await set(ref(db, `${baseProf}/${currentClasse}/config`), { activite: 'acrosport' });
        await set(ref(db, `${baseProf}/active_classes/${currentClasse}`), true);
        config.groupes = anonymes;
        if (!opts.silencieux) {
            const sansCode = anonymes.filter(g => !(g.membres || []).length).length;
            const note = sansCode ? `\n⚠️ ${sansCode} groupe(s) sans code élève.` : '';
            alert(`✅ Acrosport transmis aux iPads !${note}`);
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
        label: '🤸 Acrosport',
        icon: '🤸',
        initProf: initAcrosportProf,
        initKiosk: (classe) => import('./acrosport-kiosk.js').then(m => m.initAcrosportKiosk(classe)),
        transmettre: (classe) => { currentClasse = classe; return window.acrosportTransmettre(); },
        isDefault: false,
        cleanup: cleanupAcrosportProf
    };
}

// Enregistrement automatique à l'import (le registre est consommé par switchDiscipline).
registerModule(registerAcrosportModule());

