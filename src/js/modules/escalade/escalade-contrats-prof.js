// src/js/modules/escalade/escalade-contrats-prof.js
// Interface professeur du module « Contrats » escalade.
// - Onglet Config : paramétrage (dégaines, erreurs libres, rôles, contrats, couleurs).
// - Onglet Séance : suivi de la séance courante (relais kiosk consolidé).
// - Onglet Séquence : progression multi-séances.
// RGPD : les noms sont résolus en local uniquement (localStorage), jamais transmis.

import { getEtab, db, ref, set } from '../../core/firebase-service.js';
import {
    listenContratsConfig,
    setContratsConfig,
    listenContratsEvaluations,
    getContratsConfigSnapshot,
    setDecisionContratsEvaluation,
    supprimerContratsEvaluation
} from './escalade-contrats-firebase.js';
import {
    construireConfigContratsDefaut,
    EPREUVES_GRIMPEUR,
    COTATION_CHIFFRES,
    competencesCatalogue,
    nouveauNiveauDefaut,
    nouvelleCompetenceDefaut
} from './escalade-contrats-config.js';
import {
    cibleEpreuve,
    evaluationCompte,
    contratAtteint,
    seuilContrat,
    nbReussites,
    nbPassages,
    meilleureDegaines
} from './escalade-contrats-core.js';
import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';

const STORAGE_RESULTATS = 'eps_arena_escalade_contrats_resultats';

let currentClasse = '';
let config = null;
// Classe à laquelle appartient `config` : empêche de transmettre la config
// d'une classe vers une autre.
let classeConfig = '';
let evaluations = {};
let resultats = [];
let configListener = null;
let evaluationsListener = null;
let onglet = 'config'; // 'config' | 'seance' | 'sequence'
// Fiche élève actuellement ouverte (modale) : permet de la rafraîchir après
// une décision du professeur (✅ / ❌ / 🗑).
let ficheEleveId = null;

// Une config est exploitable si elle porte au moins un rôle décrit.
// `{}` (chemin Firebase vide) et `{ activite: ... }` ne le sont pas.
function configValide(cfg) {
    return !!(cfg && Array.isArray(cfg.roles) && cfg.roles.length > 0);
}

// Échappement minimal des champs libres (consigne, texte d'aide, titre de
// document, URL) : une valeur saisie ne doit jamais casser une balise ni un
// attribut de l'interface professeur.
function echapperHTML(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Blocs (niveaux, compétences) dépliés dans l'onglet Config. Chaque ajout de
// vidéo / document re-rend l'onglet : on rouvre donc ce que le prof avait
// ouvert, sinon chaque clic refermerait le niveau en cours d'édition.
let blocsOuverts = new Set();

// Migration v2 : le contre-assureur (Orange) devient un RÔLE À PART, en
// parallèle de l'assureur (Vert → Bleu → Rouge → Noir). Deux maquettes sont
// concernées :
//  · la maquette « 4 niveaux » où l'Orange était encore le 1er niveau de
//    l'assureur ;
//  · la maquette d'origine (5 niveaux dont Vert, sans aucun titre).
// Un kiosk resté sur l'une de ces maquettes afficherait un rôle manquant ou un
// Orange mal placé : on rétablit les deux rôles. Rien n'est écrit sur Firebase
// tant que le prof ne clique pas « Transmettre ».
let migrationAssureur = false;

// Exportée pour être vérifiable hors interface (harnais de test) : la
// migration ne touche que la config en mémoire, elle n'écrit rien.
export function migrerConfig(cfg) {
    if (!configValide(cfg)) return cfg;

    const defauts = construireConfigContratsDefaut().roles;
    const roleDefaut = defauts.find(r => r.id === 'assureur');
    const contreDefaut = defauts.find(r => r.id === 'contre-assureur');

    const role = cfg.roles.find(r => r && r.id === 'assureur');
    const dejaSepare = cfg.roles.some(r => r && r.id === 'contre-assureur');
    const contrats = Array.isArray(role?.contrats) ? role.contrats : null;

    // Orange encore rattaché à l'assureur : c'est l'ancienne maquette.
    const orangeDansAssureur = !!contrats && contrats.some(c => c && c.id === 'orange');
    // Maquette d'origine : un Vert, aucun titre de niveau.
    const ancienneMaquette = !!contrats
        && contrats.some(c => c && c.id === 'vert')
        && contrats.every(c => !c.titre);

    if (dejaSepare && !orangeDansAssureur && !ancienneMaquette) return cfg;

    // 1. Le rôle contre-assureur (Orange) est créé une seule fois, juste après
    //    le grimpeur (l'ordre des rôles est celui du kiosk).
    if (!dejaSepare) {
        const idxGrimpeur = cfg.roles.findIndex(r => r && r.id === 'grimpeur');
        cfg.roles.splice(idxGrimpeur >= 0 ? idxGrimpeur + 1 : 0, 0, {
            ...contreDefaut,
            contrats: contreDefaut.contrats
        });
    }

    // 2. L'assureur retrouve ses 4 niveaux (Vert, Bleu, Rouge, Noir).
    if (role) {
        if (orangeDansAssureur || ancienneMaquette) role.contrats = roleDefaut.contrats;
        if (!role.label) role.label = roleDefaut.label;
    }

    migrationAssureur = true;
    return cfg;
}

// ============================================================
// INITIALISATION
// ============================================================
export function initContratsProf(classe) {
    if (!classe) return;
    // Changement de classe : on repart d'une config neuve (sinon la config de
    // la classe précédente serait transmise / affichée pour la nouvelle).
    if (classe !== currentClasse) {
        config = null;
        evaluations = {};
        resultats = [];
        // Les blocs dépliés de l'onglet Config valent pour la classe précédente.
        blocsOuverts.clear();
    }
    currentClasse = classe;

    // Config par défaut disponible IMMÉDIATEMENT : la transmission ne doit pas
    // dépendre de l'arrivée du listener Firebase (cause du kiosk vide).
    if (!configValide(config)) config = construireConfigContratsDefaut();
    classeConfig = classe;

    let container = document.getElementById('contrats-prof-container');
    if (!container) {
        const parent = document.getElementById('viewEscaladeSettings');
        if (!parent) return;
        container = document.createElement('div');
        container.id = 'contrats-prof-container';
        container.className = 'space-y-4 mt-6';
        parent.appendChild(container);
    }

    if (configListener) configListener();
    if (evaluationsListener) evaluationsListener();

    configListener = listenContratsConfig(classe, (data) => {
        // `{}` (config jamais enregistrée) ou config incomplète -> défaut.
        config = configValide(data) ? migrerConfig(data) : construireConfigContratsDefaut();
        classeConfig = classe;
        resultats = lireResultatsClasse(classe);
        afficherInterface();
    });

    evaluationsListener = listenContratsEvaluations(classe, (data) => {
        evaluations = data || {};
        resultats = consoliderEvaluations();
        afficherInterface();
    });
}

export function cleanupContratsProf() {
    if (configListener) { configListener(); configListener = null; }
    if (evaluationsListener) { evaluationsListener(); evaluationsListener = null; }
    ficheEleveId = null;
}

// ============================================================
// STOCKAGE LOCAL DES RÉSULTATS (nominatif, jamais sur Firebase)
// ============================================================
function lireResultatsClasse(classe) {
    const all = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
    return all[classe] || [];
}

function ecrireResultatsClasse(classe, liste) {
    const all = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
    all[classe] = liste;
    localStorage.setItem(STORAGE_RESULTATS, JSON.stringify(all));
}

// Clé « logique » d'une évaluation : elle identifie une saisie dans le cache
// nominatif local, indépendamment de la clé de push Firebase.
function cleLocale(ev) {
    return `${ev.code}_${ev.timestamp}_${ev.role}`;
}

// Consolide le relais anonyme (code) en résultats nominatifs locaux.
// Chaque entrée conserve `cle` — la clé de push du nœud Firebase — car c'est
// elle qui permet au professeur de cibler exactement l'évaluation à valider
// (✅), invalider (❌) ou supprimer (🗑).
function consoliderEvaluations() {
    const eleves = getExistingEleves(currentClasse);
    const codeToId = {};
    eleves.forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) {
            codeToId[String(e.codeAutoEval)] = e.id;
        }
    });

    const liste = lireResultatsClasse(currentClasse);
    const parCleLocale = new Map(liste.map(r => [cleLocale(r), r]));
    const presents = new Set();
    let changed = false;

    Object.entries(evaluations || {}).forEach(([cle, ev]) => {
        if (!ev || ev.code === undefined || ev.code === null) return;
        const id = cleLocale(ev);
        presents.add(id);

        const existant = parCleLocale.get(id);
        if (existant) {
            // Le professeur a pu valider / invalider entre deux lectures :
            // la décision Firebase est la référence.
            if (ev.valideParProf !== undefined && existant.valideParProf !== ev.valideParProf) {
                existant.valideParProf = ev.valideParProf;
                changed = true;
            }
            if (existant.cle !== cle) {
                existant.cle = cle;
                changed = true;
            }
            return;
        }

        const record = { eleveId: codeToId[String(ev.code)] || null, cle, ...ev };
        liste.push(record);
        parCleLocale.set(id, record);
        changed = true;
    });

    // Une évaluation supprimée sur Firebase (par le professeur) disparaît aussi
    // du cache nominatif local.
    const gardees = liste.filter(r => presents.has(cleLocale(r)));
    if (gardees.length !== liste.length) {
        liste.length = 0;
        gardees.forEach(r => liste.push(r));
        changed = true;
    }

    if (changed) ecrireResultatsClasse(currentClasse, liste);
    return liste;
}

// ============================================================
// AFFICHAGE PRINCIPAL
// ============================================================
function afficherInterface() {
    const container = document.getElementById('contrats-prof-container');
    if (!container) return;

    container.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex justify-between items-center flex-wrap gap-2">
                <div>
                    <h3 class="font-black text-blue-400 uppercase text-sm">⛰️ Contrats escalade</h3>
                    <p class="text-xs text-slate-400">Classe : ${currentClasse} · RGPD : codes anonymes, noms en local</p>
                </div>
                <div class="flex gap-2 flex-wrap">
                    <button onclick="window.contratsOnglet('config')" class="${onglet === 'config' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">⚙️ Config</button>
                    <button onclick="window.contratsOnglet('seance')" class="${onglet === 'seance' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">📋 Séance</button>
                    <button onclick="window.contratsOnglet('sequence')" class="${onglet === 'sequence' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">📈 Séquence</button>
                    <button onclick="window.contratsTransmettre()" class="bg-emerald-600 px-4 py-2 rounded-xl font-black text-xs text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
                </div>
            </div>
        </div>
        <div id="contrats-onglet-content" class="space-y-4"></div>
    `;

    if (!config) {
        const contenu = document.getElementById('contrats-onglet-content');
        if (contenu) contenu.innerHTML = '<p class="text-slate-400 text-sm p-4">Chargement…</p>';
        return;
    }

    if (onglet === 'config') renderConfig();
    else if (onglet === 'seance') renderSeance();
    else renderSequence();
}

window.contratsOnglet = function(ong) {
    onglet = ong;
    afficherInterface();
};

// ============================================================
// ONGLET CONFIG
// ============================================================
function renderConfig() {
    const el = document.getElementById('contrats-onglet-content');
    if (!el) return;

    const erreursHTML = (config.erreurs || []).map((e, i) => `
        <div class="flex items-center gap-2">
            <input value="${e.label}" onchange="window.contratsSetErreur(${i}, this.value)"
                   class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-xs font-bold text-white">
            <button onclick="window.contratsSupprimerErreur(${i})" class="bg-red-600 px-3 py-2 rounded-lg font-black text-xs text-white active:scale-95">✕</button>
        </div>
    `).join('');

    const rolesHTML = (config.roles || []).map((r) => {
        const contratsHTML = (r.contrats || []).map((c, ci) => contratHTML(r.id, c, ci)).join('');
        return `
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
                <div class="flex items-center gap-2 mb-2">
                    <label class="flex items-center gap-2 text-xs font-bold text-slate-300">
                        <input type="checkbox" ${r.actif ? 'checked' : ''} onchange="window.contratsToggleRole('${r.id}')">
                        Actif
                    </label>
                    <input value="${r.label}" onchange="window.contratsSetRoleLabel('${r.id}', this.value)"
                           class="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm font-black text-white">
                </div>
                <div class="space-y-2">${contratsHTML}</div>
                <button onclick="window.contratsAjouterNiveau('${r.id}')"
                        class="mt-2 w-full bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Ajouter un niveau</button>
            </div>
        `;
    }).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-4">
            ${migrationAssureur ? `
            <div class="bg-amber-900/40 border border-amber-700 rounded-xl p-3">
                <p class="text-xs font-black text-amber-300">🔄 Contrats mis à jour : deux rôles séparés</p>
                <p class="text-[11px] text-amber-200/90">
                    Le <b>contre-assureur</b> (Orange) devient un rôle à part entière, en parallèle de
                    l'<b>assureur</b> (Vert → Bleu → Rouge → Noir). Validation « toutes les compétences notées 3 ».
                    Clique sur <b>📡 Transmettre</b> pour envoyer aux iPads.
                </p>
            </div>` : ''}
            <div class="grid grid-cols-3 gap-3">
                <div>
                    <label class="text-xs font-bold text-slate-400 uppercase">Nb dégaines max (sommet)</label>
                    <input type="number" min="1" max="9" value="${config.nbDegainesMax}"
                           onchange="window.contratsSetGlobal('nbDegainesMax', parseInt(this.value))"
                           class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </div>
                <div>
                    <label class="text-xs font-bold text-slate-400 uppercase">Réussites / niveau (grimpeur)</label>
                    <input type="number" min="1" max="9" value="${config.nbReussitesRequises || 3}"
                           onchange="window.contratsSetGlobal('nbReussitesRequises', parseInt(this.value))"
                           class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </div>
                <div>
                    <label class="text-xs font-bold text-slate-400 uppercase">Séance courante</label>
                    <input type="number" min="1" value="${config.seance}"
                           onchange="window.contratsSetGlobal('seance', parseInt(this.value))"
                           class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </div>
            </div>
            <p class="text-[11px] text-slate-500">
                Chaque sous-niveau du grimpeur se valide <b class="text-slate-300">${config.nbReussitesRequises || 3} fois</b>
                (réussites cumulées sur toutes les séances ; une invalidation les retire).
                Les contrats « échelle » (assureur, contre-assureur) restent à 1 réussite.
            </p>
            <div>
                <label class="text-xs font-bold text-slate-400 uppercase">Libellé de séquence</label>
                <input value="${config.sequence || ''}" onchange="window.contratsSetGlobal('sequence', this.value)"
                       class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm font-black text-white">
            </div>
            <div>
                <p class="text-xs font-bold text-slate-400 uppercase mb-1">Codes erreurs (saisie libre)</p>
                <div class="space-y-2">${erreursHTML}</div>
                <button onclick="window.contratsAjouterErreur()" class="mt-2 bg-slate-700 px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">+ Ajouter un code erreur</button>
            </div>
            <div class="space-y-3">${rolesHTML}</div>
            <button onclick="window.contratsEnregistrer()" class="w-full bg-emerald-600 py-3 rounded-2xl font-black text-white active:scale-95">💾 Enregistrer la config</button>
        </div>
    `;
}

// ------------------------------------------------------------
// ÉDITEUR D'UN NIVEAU
// ------------------------------------------------------------
// Un niveau est replié par défaut (`<details>`), comme ses compétences : la
// config d'un rôle peut compter beaucoup de niveaux. L'état d'ouverture est
// mémorisé dans `blocsOuverts` pour survivre au re-rendu de l'onglet (chaque
// ajout de vidéo / document re-rend l'onglet, sinon on refermerait le niveau
// en cours d'édition).
function attributsBloc(cle) {
    const ouvert = blocsOuverts.has(cle) ? ' open' : '';
    return `${ouvert} ontoggle="window.contratsToggleBloc('${cle}', this.open)"`;
}

// Choix proposés par « ＋ Compétence » : le vivier du rôle (moins les
// compétences déjà présentes dans ce niveau), et une compétence libre.
function optionsCatalogueHTML(roleId, contrat) {
    const dejaLa = new Set((contrat.competences || []).map(x => x.id));
    const options = competencesCatalogue(roleId)
        .filter(x => !dejaLa.has(x.id))
        .map(x => `<option value="${echapperHTML(x.id)}">${echapperHTML(x.label)}</option>`)
        .join('');
    return `<option value="__libre__">➕ Nouvelle compétence (libre)</option>${options}`;
}

function contratHTML(roleId, c, ci) {
    return c.mode === 'grimpeur'
        ? contratGrimpeurHTML(roleId, c, ci)
        : contratEchelleHTML(roleId, c, ci);
}

// Champs communs aux deux modes : couleur, nom, titre, descriptif et consigne
// de travail (celle que l'élève lit au-dessus de la saisie kiosk).
function champsNiveauHTML(roleId, c, ci) {
    return `
        <div class="flex items-center gap-2">
            <input type="color" value="${c.couleur}" onchange="window.contratsSetContrat('${roleId}', ${ci}, 'couleur', this.value)" class="w-8 h-8 rounded cursor-pointer bg-slate-700 border-0">
            <input value="${echapperHTML(c.label)}" onchange="window.contratsSetContrat('${roleId}', ${ci}, 'label', this.value)"
                   placeholder="Nom du niveau (couleur…)" class="flex-1 min-w-0 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm font-black text-white">
            <button onclick="window.contratsSupprimerNiveau('${roleId}', ${ci})" title="Supprimer ce niveau"
                    class="shrink-0 bg-red-600 px-2 py-2 rounded-lg font-black text-xs text-white active:scale-95">✕</button>
        </div>
        <input value="${echapperHTML(c.titre || '')}" onchange="window.contratsSetContrat('${roleId}', ${ci}, 'titre', this.value)"
               placeholder="Titre du niveau affiché à l'élève" class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-xs font-black text-white">
        <input value="${echapperHTML(c.descriptif || '')}" onchange="window.contratsSetContrat('${roleId}', ${ci}, 'descriptif', this.value)"
               placeholder="Descriptif du contrat" class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-xs font-bold text-white">
        <div>
            <label class="text-[10px] font-bold text-slate-400 uppercase">📋 Consigne affichée à l'élève</label>
            <textarea onchange="window.contratsSetContrat('${roleId}', ${ci}, 'consigne', this.value)"
                      placeholder="Ce que l'élève doit faire sur CE niveau (affiché au-dessus de la saisie kiosk)."
                      class="w-full h-20 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-xs font-bold text-white">${echapperHTML(c.consigne || '')}</textarea>
        </div>
    `;
}

// En-tête replié : couleur, nom, titre et un résumé de ce que contient le
// niveau (nombre d'épreuves ou de compétences). Un niveau « échelle » sans
// compétence est signalé : le kiosk refusera de l'ouvrir.
function resumeNiveauHTML(c) {
    const nb = (c.competences || []).length;
    const detail = c.mode === 'grimpeur'
        ? `${(c.epreuves || []).length} épreuve(s)${c.modeActivite === true ? ' · découverte' : ''}`
        : (nb ? `${nb} compétence(s)` : '⚠️ à remplir');
    return `
        <summary class="cursor-pointer flex items-center gap-2 flex-wrap px-1 py-1">
            <span class="inline-block w-3 h-3 rounded-full shrink-0" style="background:${c.couleur}"></span>
            <span class="flex-1 min-w-0 text-xs font-black text-white truncate">${echapperHTML(c.label)}${c.titre ? ' · ' + echapperHTML(c.titre) : ''}</span>
            <span class="text-[10px] font-bold ${c.mode !== 'grimpeur' && !nb ? 'text-amber-400' : 'text-slate-400'} shrink-0">${detail}</span>
        </summary>`;
}
// Contrat « grimpeur » : épreuves « score parlant » (dégaines, erreurs,
// cotation) — même éditeur qu'avant, replié, avec la consigne du niveau.
function contratGrimpeurHTML(roleId, c, ci) {
    const epreuvesHTML = (c.epreuves || []).map((ep, ei) => epreuveHTML(roleId, ci, ei, ep)).join('');
    return `
        <details class="bg-slate-800 p-2 rounded-xl border border-slate-600"${attributsBloc(`${roleId}:${ci}`)}>
            ${resumeNiveauHTML(c)}
            <div class="space-y-2 mt-2">
                ${champsNiveauHTML(roleId, c, ci)}
                <label class="flex items-center gap-2 text-xs font-bold text-slate-300">
                    <input type="checkbox" ${c.modeActivite === true ? 'checked' : ''}
                           onchange="window.contratsSetContrat('${roleId}', ${ci}, 'modeActivite', this.checked)">
                    Niveau découverte (enregistre les passages, ne valide rien)
                </label>
                <p class="text-[10px] font-bold text-emerald-400">
                    Validation : ${c.modeActivite === true
                        ? 'aucune — chaque passage est enregistré (record de dégaines)'
                        : `${config?.nbReussitesRequises || 3} réussite(s) cumulée(s) sur toutes les séances`}
                </p>
                <div class="space-y-2">${epreuvesHTML}</div>
                <button onclick="window.contratsAjouterEpreuve('${roleId}', ${ci})" class="w-full bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">+ Ajouter une épreuve</button>
            </div>
        </details>
    `;
}
// Contrat « échelle » : compétences (libellé, 💡 texte d'aide, 🎬 vidéos,
// 📄 documents) et consigne du niveau, tous éditables ici. Le vivier du rôle
// reste proposé par « ＋ Compétence » (les aides et vidéos du catalogue
// arrivent pré-remplies), mais rien n'est imposé.
function contratEchelleHTML(roleId, c, ci) {
    const competences = c.competences || [];
    const avecAide = competences.filter(x => typeof x.aide === 'string' && x.aide.trim()).length;
    const avecVideo = competences.filter(x => Array.isArray(x.videos) && x.videos.length).length;
    const avecDoc = competences.filter(x => Array.isArray(x.documents) && x.documents.length).length;
    const competencesHTML = competences.map((comp, k) => competenceHTML(roleId, ci, comp, k)).join('');

    return `
        <details class="bg-slate-800 p-2 rounded-xl border border-slate-600"${attributsBloc(`${roleId}:${ci}`)}>
            ${resumeNiveauHTML(c)}
            <div class="space-y-2 mt-2">
                ${champsNiveauHTML(roleId, c, ci)}
                <p class="text-[10px] font-bold text-emerald-400">
                    Validation : ${competences.length} compétence(s), toutes notées 3 · Sans hésitation (pas de seuil).
                </p>
                <p class="text-[10px] text-amber-300/80">
                    💡 Aide kiosk : ${avecAide}/${competences.length} texte(s) · ${avecVideo} vidéo(s) · ${avecDoc} document(s).
                </p>
                <div class="space-y-2">
                    ${competencesHTML || '<p class="text-[11px] text-slate-500">Aucune compétence : ajoute-s-en une ci-dessous.</p>'}
                </div>
                <div class="flex items-center gap-1">
                    <select class="flex-1 min-w-0 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-[11px] font-bold text-white">
                        ${optionsCatalogueHTML(roleId, c)}
                    </select>
                    <button onclick="window.contratsAjouterCompetence('${roleId}', ${ci}, this)"
                            class="shrink-0 bg-slate-700 px-3 py-2 rounded-lg font-black text-[11px] text-white active:scale-95">＋ Compétence</button>
                </div>
            </div>
        </details>
    `;
}

// Éditeur d'une compétence : libellé, 💡 texte d'aide, 🎬 vidéos et
// 📄 documents (liens). Vidéos et documents sont listés avec un ✕ et un
// champ « ＋ » pour en ajouter un — des tableaux, pas une URL unique.
function competenceHTML(roleId, ci, comp, k) {
    const cle = `${roleId}:${ci}:${comp.id}`;
    const videos = Array.isArray(comp.videos) ? comp.videos : [];
    const documents = Array.isArray(comp.documents) ? comp.documents : [];

    const lignesVideos = videos.map((url, vi) => `
        <div class="flex items-center gap-1">
            <span class="flex-1 min-w-0 text-[10px] text-slate-400 truncate">${echapperHTML(url)}</span>
            <button onclick="window.contratsSupprimerVideo('${roleId}', ${ci}, '${comp.id}', ${vi})"
                    class="shrink-0 bg-red-600 px-2 py-1 rounded-lg font-black text-[10px] text-white active:scale-95">✕</button>
        </div>
    `).join('');

    const lignesDocuments = documents.map((doc, di) => `
        <div class="bg-slate-800 rounded-lg p-2 space-y-1">
            <div class="flex items-center gap-1">
                <input value="${echapperHTML(doc.titre || '')}" placeholder="Titre du document"
                       onchange="window.contratsSetDocument('${roleId}', ${ci}, '${comp.id}', ${di}, 'titre', this.value)"
                       class="flex-1 min-w-0 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-bold text-white">
                <button onclick="window.contratsSupprimerDocument('${roleId}', ${ci}, '${comp.id}', ${di})"
                        class="shrink-0 bg-red-600 px-2 py-1 rounded-lg font-black text-[10px] text-white active:scale-95">✕</button>
            </div>
            <input value="${echapperHTML(doc.url || '')}" placeholder="https://…"
                   onchange="window.contratsSetDocument('${roleId}', ${ci}, '${comp.id}', ${di}, 'url', this.value)"
                   class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] text-slate-300">
        </div>
    `).join('');

    return `
        <details class="bg-slate-900 border border-slate-700 rounded-lg"${attributsBloc(cle)}>
            <summary class="cursor-pointer flex items-center gap-2 px-2 py-2">
                <span class="flex-1 min-w-0 text-[11px] font-bold text-slate-200 truncate">${k + 1}. ${echapperHTML(comp.label)}</span>
                <span class="text-[10px] text-slate-500 shrink-0">${videos.length ? `🎬 ${videos.length}` : ''}${documents.length ? ` 📄 ${documents.length}` : ''}</span>
            </summary>
            <div class="px-2 pb-2 space-y-2">
                <div class="flex items-center gap-1">
                    <input value="${echapperHTML(comp.label)}"
                           onchange="window.contratsSetCompetence('${roleId}', ${ci}, '${comp.id}', 'label', this.value)"
                           class="flex-1 min-w-0 bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-xs font-bold text-white">
                    <button onclick="window.contratsSupprimerCompetence('${roleId}', ${ci}, '${comp.id}')" title="Retirer cette compétence du niveau"
                            class="shrink-0 bg-red-600 px-2 py-2 rounded-lg font-black text-[10px] text-white active:scale-95">✕</button>
                </div>
                <div>
                    <label class="text-[10px] font-bold text-slate-400 uppercase">💡 Texte d'aide (kiosk)</label>
                    <textarea onchange="window.contratsSetCompetence('${roleId}', ${ci}, '${comp.id}', 'aide', this.value)"
                              placeholder="Deux phrases maximum, affichées à l'élève par le bouton 💡."
                              class="w-full h-16 bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-[11px] font-bold text-white">${echapperHTML(comp.aide || '')}</textarea>
                </div>
                <div>
                    <label class="text-[10px] font-bold text-slate-400 uppercase">🎬 Vidéos</label>
                    <div class="space-y-1">${lignesVideos || '<p class="text-[10px] text-slate-500">Aucune vidéo.</p>'}</div>
                    <div class="flex items-center gap-1 mt-1">
                        <input placeholder="https://… (PeerTube, YouTube, .mp4)"
                               class="flex-1 min-w-0 bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-[10px] text-white">
                        <button onclick="window.contratsAjouterVideo('${roleId}', ${ci}, '${comp.id}', this)" title="Ajouter cette vidéo"
                                class="shrink-0 bg-slate-700 px-2 py-1 rounded-lg font-black text-[10px] text-white active:scale-95">＋</button>
                    </div>
                </div>
                <div>
                    <label class="text-[10px] font-bold text-slate-400 uppercase">📄 Documents (liens)</label>
                    <div class="space-y-1">${lignesDocuments || '<p class="text-[10px] text-slate-500">Aucun document.</p>'}</div>
                    <div class="js-doc-ajout bg-slate-800 rounded-lg p-2 space-y-1 mt-1">
                        <input class="js-doc-titre w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] text-white" placeholder="Titre du document">
                        <div class="flex items-center gap-1">
                            <input class="js-doc-url flex-1 min-w-0 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] text-white" placeholder="https://…">
                            <button onclick="window.contratsAjouterDocument('${roleId}', ${ci}, '${comp.id}', this.closest('.js-doc-ajout'))" title="Ajouter ce document"
                                    class="shrink-0 bg-slate-700 px-2 py-1 rounded-lg font-black text-[10px] text-white active:scale-95">＋</button>
                        </div>
                    </div>
                </div>
            </div>
        </details>
    `;
}

function erreurTypeOptions(selected) {
    const types = (config?.erreurs || []).map(e => `<option value="${e.id}" ${selected === e.id ? 'selected' : ''}>${e.label}</option>`).join('');
    return `<option value="toutes" ${selected === 'toutes' ? 'selected' : ''}>Toutes erreurs</option>${types}`;
}

function epreuveHTML(roleId, ci, ei, ep) {
    const epreuvesOptions = EPREUVES_GRIMPEUR.map(e => `<option value="${e.id}" ${ep.type === e.id ? 'selected' : ''}>${e.label}</option>`).join('');
    const utiliseErreur = ep.type.includes('erreurs');
    const utiliseCotation = ep.type.includes('cotation');
    const objectif = cibleEpreuve(ep, config?.nbDegainesMax || 7);
    const avecTolerance = utiliseErreur && (ep.erreursMax ?? 0) > 0;

    const erreursBlock = utiliseErreur ? `
        <div class="grid grid-cols-2 gap-2 text-xs">
            <div>
                <label class="text-slate-400 uppercase">Erreurs max</label>
                <input type="number" min="0" max="9" value="${ep.erreursMax ?? 0}"
                       onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'erreursMax', parseInt(this.value))"
                       class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 font-bold text-white">
            </div>
            <div>
                <label class="text-slate-400 uppercase">Type d'erreur</label>
                <select onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'erreurType', this.value)"
                        class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 font-bold text-white">${erreurTypeOptions(ep.erreurType)}</select>
            </div>
        </div>
    ` : '';

    return `
        <div class="bg-slate-900 p-2 rounded-lg border border-slate-700 space-y-2">
            <div class="flex items-center gap-2">
                <select onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'type', this.value)"
                        class="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-xs font-bold text-white">${epreuvesOptions}</select>
                <button onclick="window.contratsSupprimerEpreuve('${roleId}', ${ci}, ${ei})" class="bg-red-600 px-2 py-2 rounded-lg font-black text-xs text-white active:scale-95">✕</button>
            </div>
            <label class="flex items-center gap-2 text-xs font-bold text-slate-300">
                <input type="checkbox" ${ep.exigeSommet !== false ? 'checked' : ''} onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'exigeSommet', this.checked)">
                Exige le sommet (nb dégaines max)
            </label>
            ${erreursBlock}
            ${utiliseCotation ? `
                <div class="grid grid-cols-2 gap-2 text-xs">
                    <div>
                        <label class="text-slate-400 uppercase">Cotation chiffre min</label>
                        <select onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'cotationChiffre', parseInt(this.value))"
                                class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 font-bold text-white">
                            ${COTATION_CHIFFRES.map(n => `<option value="${n}" ${ep.cotationChiffre === n ? 'selected' : ''}>${n}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="text-slate-400 uppercase">Lettre min</label>
                        <select onchange="window.contratsSetEpreuve('${roleId}', ${ci}, ${ei}, 'cotationLettre', this.value)"
                                class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 font-bold text-white">
                            ${['a', 'b', 'c'].map(l => `<option value="${l}" ${ep.cotationLettre === l ? 'selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>
                </div>
            ` : ''}
            <p class="text-[10px] font-bold text-blue-300">Objectif : je cherche ${objectif}${avecTolerance ? ' ou ' + (objectif + 1) : ''}</p>
        </div>
    `;
}

// ============================================================
// HANDLERS DE CONFIG (mutation en mémoire, enregistrée à part)
// ============================================================
window.contratsSetGlobal = function(field, value) {
    if (!config) return;
    if (field === 'nbDegainesMax') config.nbDegainesMax = Math.max(1, Math.min(9, value || 1));
    // Seuil de réussites du grimpeur : 1 à 9, 3 par défaut.
    else if (field === 'nbReussitesRequises') config.nbReussitesRequises = Math.max(1, Math.min(9, value || 3));
    else if (field === 'seance') config.seance = Math.max(1, value || 1);
    else config[field] = value;
};

window.contratsToggleRole = function(roleId) {
    const role = (config.roles || []).find(r => r.id === roleId);
    if (role) role.actif = !role.actif;
};

window.contratsSetRoleLabel = function(roleId, value) {
    const role = (config.roles || []).find(r => r.id === roleId);
    if (role) role.label = value;
};

window.contratsSetContrat = function(roleId, ci, field, value) {
    const role = (config.roles || []).find(r => r.id === roleId);
    if (!role || !role.contrats || !role.contrats[ci]) return;
    role.contrats[ci][field] = value;
};

window.contratsSetEpreuve = function(roleId, ci, ei, field, value) {
    const role = (config.roles || []).find(r => r.id === roleId);
    const ep = role?.contrats?.[ci]?.epreuves?.[ei];
    if (!ep) return;
    ep[field] = value;
};

window.contratsAjouterEpreuve = function(roleId, ci) {
    const role = (config.roles || []).find(r => r.id === roleId);
    if (!role || !role.contrats || !role.contrats[ci]) return;
    if (!role.contrats[ci].epreuves) role.contrats[ci].epreuves = [];
    role.contrats[ci].epreuves.push({
        type: 'degaines',
        erreurType: null,
        exigeSommet: true,
        cibleDegaines: null,
        erreursMax: 0,
        cotationChiffre: 5,
        cotationLettre: 'a'
    });
    renderConfig();
};

window.contratsSupprimerEpreuve = function(roleId, ci, ei) {
    const role = (config.roles || []).find(r => r.id === roleId);
    if (!role || !role.contrats || !role.contrats[ci]) return;
    role.contrats[ci].epreuves.splice(ei, 1);
    renderConfig();
};

window.contratsSetErreur = function(index, value) {
    if (config.erreurs && config.erreurs[index]) config.erreurs[index].label = value;
};

window.contratsAjouterErreur = function() {
    if (!config.erreurs) config.erreurs = [];
    config.erreurs.push({ id: `erreur-${Date.now()}`, label: 'Nouveau code erreur' });
    renderConfig();
};

window.contratsSupprimerErreur = function(index) {
    config.erreurs.splice(index, 1);
    renderConfig();
};

// ============================================================
// NIVEAUX ET COMPÉTENCES — contenu pédagogique éditable
// ============================================================
// Consigne de niveau, texte d'aide, vidéos et documents sont modifiés EN
// MÉMOIRE : rien ne part sur Firebase avant « 💾 Enregistrer la config » (ou
// « 📡 Transmettre »). « ＋ Ajouter un niveau » / « ✕ » permettent d'adapter
// le nombre de niveaux au projet de la classe, quel que soit le rôle.

// Un <details> qui s'ouvre ou se ferme mémorise son état : chaque ajout de
// vidéo ou de document re-rend l'onglet, et le niveau en cours d'édition doit
// rester ouvert.
window.contratsToggleBloc = function(cle, ouvert) {
    if (ouvert) blocsOuverts.add(cle);
    else blocsOuverts.delete(cle);
};

function contratEdite(roleId, ci) {
    const role = (config?.roles || []).find(r => r.id === roleId);
    return role?.contrats?.[ci] || null;
}

function competenceEditee(roleId, ci, compId) {
    return (contratEdite(roleId, ci)?.competences || []).find(x => x.id === compId) || null;
}

window.contratsAjouterNiveau = function(roleId) {
    const role = (config?.roles || []).find(r => r.id === roleId);
    if (!role) return;
    if (!Array.isArray(role.contrats)) role.contrats = [];
    role.contrats.push(nouveauNiveauDefaut(roleId, role.contrats.length));
    // Le nouveau niveau s'ouvre directement : c'est là qu'on saisit sa
    // consigne et ses compétences.
    blocsOuverts.add(`${roleId}:${role.contrats.length - 1}`);
    renderConfig();
};

window.contratsSupprimerNiveau = function(roleId, ci) {
    const role = (config?.roles || []).find(r => r.id === roleId);
    const contrat = role?.contrats?.[ci];
    if (!contrat) return;
    if (role.contrats.length <= 1) {
        alert('Un rôle doit garder au moins un niveau.');
        return;
    }
    const nom = `${contrat.label}${contrat.titre ? ' · ' + contrat.titre : ''}`;
    if (!confirm(`Supprimer le niveau « ${nom} » ?\n\nLes évaluations déjà saisies pour ce niveau ne compteront plus dans la progression.`)) return;
    role.contrats.splice(ci, 1);
    renderConfig();
};

window.contratsSetCompetence = function(roleId, ci, compId, field, value) {
    const comp = competenceEditee(roleId, ci, compId);
    if (comp) comp[field] = value;
};

window.contratsSupprimerCompetence = function(roleId, ci, compId) {
    const contrat = contratEdite(roleId, ci);
    if (!contrat || !Array.isArray(contrat.competences)) return;
    const comp = contrat.competences.find(x => x.id === compId);
    if (!comp) return;
    if (!confirm(`Retirer « ${comp.label} » de ce niveau ?\n\nL'aide, les vidéos et les documents saisis pour cette compétence seront perdus.`)) return;
    contrat.competences.splice(contrat.competences.indexOf(comp), 1);
    renderConfig();
};

// Ajoute une compétence choisie dans le vivier du rôle, ou une compétence
// libre (à nommer et à documenter).
window.contratsAjouterCompetence = function(roleId, ci, el) {
    const contrat = contratEdite(roleId, ci);
    if (!contrat) return;
    const choix = el?.previousElementSibling?.value || '__libre__';
    if (!Array.isArray(contrat.competences)) contrat.competences = [];

    if (choix === '__libre__') {
        contrat.competences.push(nouvelleCompetenceDefaut());
    } else {
        const modele = competencesCatalogue(roleId).find(x => x.id === choix);
        if (!modele) return;
        contrat.competences.push(modele);
    }
    // La compétence ajoutée s'ouvre : on va la documenter tout de suite.
    const ajoutee = contrat.competences[contrat.competences.length - 1];
    blocsOuverts.add(`${roleId}:${ci}:${ajoutee.id}`);
    renderConfig();
};

// --- Vidéos : un tableau, chaque ligne porte son ✕ ---
window.contratsAjouterVideo = function(roleId, ci, compId, el) {
    const comp = competenceEditee(roleId, ci, compId);
    const url = String(el?.previousElementSibling?.value || '').trim();
    if (!comp || !url) return;
    if (!Array.isArray(comp.videos)) comp.videos = [];
    if (!comp.videos.some(v => String(v).trim() === url)) comp.videos.push(url);
    renderConfig();
};

window.contratsSupprimerVideo = function(roleId, ci, compId, vi) {
    const comp = competenceEditee(roleId, ci, compId);
    if (!comp || !Array.isArray(comp.videos) || !comp.videos[vi]) return;
    comp.videos.splice(vi, 1);
    renderConfig();
};

// --- Documents : { titre, url } — des LIENS, ouverts dans un onglet ---
window.contratsAjouterDocument = function(roleId, ci, compId, box) {
    const comp = competenceEditee(roleId, ci, compId);
    if (!comp || !box) return;
    const titre = String(box.querySelector('.js-doc-titre')?.value || '').trim();
    const url = String(box.querySelector('.js-doc-url')?.value || '').trim();
    if (!url) return;
    if (!Array.isArray(comp.documents)) comp.documents = [];
    comp.documents.push({ titre: titre || url, url });
    renderConfig();
};

window.contratsSetDocument = function(roleId, ci, compId, di, field, value) {
    const comp = competenceEditee(roleId, ci, compId);
    const doc = comp?.documents?.[di];
    if (doc) doc[field] = value;
};

window.contratsSupprimerDocument = function(roleId, ci, compId, di) {
    const comp = competenceEditee(roleId, ci, compId);
    if (!comp || !Array.isArray(comp.documents) || !comp.documents[di]) return;
    comp.documents.splice(di, 1);
    renderConfig();
};

window.contratsEnregistrer = async function() {
    if (!currentClasse || !config) return;
    try {
        await setContratsConfig(currentClasse, config);
        alert('✅ Configuration enregistrée.');
    } catch (err) {
        console.error(err);
        alert(`❌ Erreur enregistrement : ${err.message}`);
    }
};

// ============================================================
// VALIDATION PROFESSEUR DES ÉVALUATIONS (✅ / ❌ / 🗑)
// ============================================================
// Le professeur a le dernier mot sur chaque évaluation reçue du kiosk :
//   ✅ Valider   -> confirme la validité (l'auto-éval comptait déjà) ;
//   ❌ Invalider -> le niveau ne compte plus, l'élève doit refaire le contrat ;
//   🗑 Supprimer -> retire la saisie (mauvais contrat, mauvais numéro…).
// Une évaluation réussie compte immédiatement : rien n'est « bloqué » en
// attendant le professeur (pas de mode verrou).
function evaluationsSeanceTriees() {
    const seance = config?.seance || 1;
    return resultats
        .filter(r => String(r.seance) === String(seance))
        .slice()
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

function boutonsDecisionHTML(ev) {
    if (!ev.cle) return '<span class="text-[10px] text-slate-500">non modifiable</span>';
    const boutons = [];
    if (ev.valideParProf !== true) {
        boutons.push(`<button onclick="window.contratsDecider('${ev.cle}', true)" title="Confirmer la validation"
            class="bg-emerald-600 px-2 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">✅</button>`);
    }
    if (ev.valideParProf !== false) {
        boutons.push(`<button onclick="window.contratsDecider('${ev.cle}', false)" title="Invalider : le niveau ne compte plus, l'élève doit le refaire"
            class="bg-amber-600 px-2 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">❌</button>`);
    }
    boutons.push(`<button onclick="window.contratsSupprimer('${ev.cle}')" title="Supprimer cette évaluation"
        class="bg-red-600 px-2 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">🗑</button>`);
    return `<div class="flex gap-1 shrink-0">${boutons.join('')}</div>`;
}

function statutEvaluationHTML(ev, contrat = null) {
    // Contrat « découverte » (Jaune) : le passage est enregistré, il ne valide
    // rien — afficher « ✗ non réussi » serait faux et décourageant.
    if (contrat && contrat.modeActivite === true) {
        return `<span class="text-[10px] font-black text-amber-300">🧗 passage (${ev.degaines ?? 0} dégaine(s))</span>`;
    }
    if (evaluationCompte(ev)) {
        return ev.valideParProf === true
            ? '<span class="text-[10px] font-black text-emerald-400">✅ validé par toi</span>'
            : '<span class="text-[10px] font-black text-emerald-300">⏳ auto-éval (compte déjà)</span>';
    }
    if (ev.valide && ev.valideParProf === false) {
        return '<span class="text-[10px] font-black text-amber-400">❌ invalidé (à refaire)</span>';
    }
    return '<span class="text-[10px] font-black text-red-400">✗ non réussi</span>';
}

function blocValidationsHTML() {
    const evs = evaluationsSeanceTriees();
    const eleves = getExistingEleves(currentClasse);
    const parId = {};
    eleves.forEach(e => { parId[e.id] = e; });

    const enAttente = evs.filter(ev => evaluationCompte(ev) && ev.valideParProf !== true).length;
    const invalidees = evs.filter(ev => ev.valideParProf === false).length;

    const items = evs.map(ev => {
        const role = (config?.roles || []).find(r => r.id === ev.role);
        const contrat = (role?.contrats || []).find(c => c.id === ev.contrat);
        const couleur = contrat?.couleur || '#64748b';
        const num = numeroContrat(role, contrat);
        const suffix = (role?.contrats || []).filter(x => x.label === contrat?.label).length > 1 ? ` N°${num}` : '';
        const eleve = ev.eleveId ? parId[ev.eleveId] : null;
        const nom = eleve ? `${eleve.prenom} ${eleve.nom}` : `Code ${ev.code}`;
        const libelle = contrat ? `${contrat.label}${suffix}` : String(ev.contrat ?? '—');

        return `
            <div class="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-xl p-2">
                <span class="inline-block w-3 h-3 rounded-full shrink-0" style="background:${couleur}"></span>
                <div class="flex-1 min-w-0">
                    <div class="text-xs font-black text-white truncate">${nom}</div>
                    <div class="text-[10px] text-slate-400 truncate">${role?.label || ev.role} · ${libelle} · ${statutEvaluationHTML(ev, contrat)}</div>
                </div>
                ${boutonsDecisionHTML(ev)}
            </div>
        `;
    }).join('');

    return `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex justify-between items-baseline flex-wrap gap-1 mb-2">
                <h4 class="font-black text-white text-sm">🔎 Évaluations — séance ${config?.seance || 1}</h4>
                <p class="text-[10px] font-bold text-slate-400">⏳ ${enAttente} à confirmer · ❌ ${invalidees} invalidée(s)</p>
            </div>
            <div class="space-y-1 max-h-72 overflow-y-auto">${items || '<p class="text-xs text-slate-500">Aucune évaluation pour cette séance.</p>'}</div>
        </div>
    `;
}

// ============================================================
// ONGLET SÉANCE
// ============================================================
function renderSeance() {
    const el = document.getElementById('contrats-onglet-content');
    if (!el) return;

    const eleves = getExistingEleves(currentClasse);
    const seanceCourante = config?.seance || 1;
    const rolesActifs = (config?.roles || []).filter(r => r.actif);

    const parEleve = {};
    resultats.filter(r => String(r.seance) === String(seanceCourante)).forEach(r => {
        if (!r.eleveId) return;
        if (!parEleve[r.eleveId]) parEleve[r.eleveId] = {};
        const prev = parEleve[r.eleveId][r.role];
        if (!prev || (r.timestamp || 0) > (prev.timestamp || 0)) parEleve[r.eleveId][r.role] = r;
    });

    if (eleves.length === 0) {
        el.innerHTML = `<div class="bg-slate-800 p-6 rounded-2xl border border-slate-700 text-center"><p class="text-slate-400">Aucun élève dans cette classe.</p></div>`;
        return;
    }

    const lignes = eleves.map(e => {
        const cellules = rolesActifs.map(r => {
            const ev = parEleve[e.id]?.[r.id];
            if (!ev) return '<td class="px-2 py-2 text-center text-slate-600">—</td>';
            const contrat = (config.roles.find(x => x.id === r.id)?.contrats || []).find(c => c.id === ev.contrat);
            const couleur = contrat?.couleur || '#64748b';
            const num = numeroContrat(r, contrat);
            const suffix = (r.contrats || []).filter(x => x.label === contrat?.label).length > 1 ? ` N°${num}` : '';

            // Carré = validation du professeur, au-dessus du rond = auto-éval élève.
            const carre = ev.valideParProf === true
                ? '<span title="Validé par le prof" class="inline-block w-3 h-3 rounded-[3px] bg-emerald-400"></span>'
                : (ev.valideParProf === false
                    ? '<span title="Invalidé par le prof" class="inline-block w-3 h-3 rounded-[3px] bg-amber-400"></span>'
                    : '<span title="Pas encore confirmé par le prof" class="inline-block w-3 h-3 rounded-[3px] border border-slate-500"></span>');
            const rond = `<span title="Auto-évaluation élève" class="inline-block w-3 h-3 rounded-full" style="background:${ev.valide ? couleur : '#475569'}"></span>`;
            const compte = evaluationCompte(ev);
            // Contrat « découverte » (Jaune) : le passage est enregistré mais ne
            // valide rien — on affiche le nombre de passages et le record.
            const activite = contrat?.modeActivite === true;
            const marque = activite ? '·' : (compte ? '✓' : '✗');
            const compteur = contrat ? pastilleCompteurHTML(compteurContrat(e.id, r, contrat)) : '';

            return `<td class="px-2 py-2 text-center">
                <div class="flex flex-col items-center gap-1">
                    <span class="inline-block px-2 py-1 rounded-lg text-white text-xs font-black ${compte || activite ? '' : 'opacity-50'}" style="background:${couleur}">${contrat?.label || ev.contrat}${suffix} ${marque}</span>
                    <div class="flex items-center gap-1">${carre}${rond}</div>
                    ${compteur}
                </div>
            </td>`;
        }).join('');
        return `<tr class="border-t border-slate-700"><td class="px-2 py-2"><div class="flex items-center gap-2"><div class="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-sm shrink-0" data-photo="${e.id}">👤</div><button onclick="window.contratsOuvrirFiche('${e.id}')" class="text-xs font-bold text-white hover:text-blue-400 text-left">${e.prenom} ${e.nom}</button><div class="flex gap-1 ml-1">${dotsPositionnement(e.id, rolesActifs)}</div></div></td>${cellules}</tr>`;
    }).join('');

    const entetes = rolesActifs.map(r => `<th class="px-2 py-2 text-xs uppercase text-slate-400">${r.label}</th>`).join('');

    el.innerHTML = blocValidationsHTML() + `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex justify-between items-baseline flex-wrap gap-2 mb-2">
                <h4 class="font-black text-white text-sm">📋 Séance ${seanceCourante} — ${config?.sequence || ''}</h4>
                <p class="text-[10px] font-bold text-slate-400">🔲 validation prof · ⚪ auto-éval élève</p>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left">
                    <thead><tr><th class="px-2 py-2 text-xs uppercase text-slate-400">Élève</th>${entetes}</tr></thead>
                    <tbody>${lignes}</tbody>
                </table>
            </div>
        </div>
    `;
    chargerPhotosEleves(eleves);
}

// ============================================================
// ONGLET SÉQUENCE
// ============================================================
function renderSequence() {
    const el = document.getElementById('contrats-onglet-content');
    if (!el) return;

    const eleves = getExistingEleves(currentClasse);
    const rolesActifs = (config?.roles || []).filter(r => r.actif);
    const seances = [...new Set(resultats.map(r => parseInt(r.seance, 10)).filter(n => !isNaN(n)))].sort((a, b) => a - b);

    if (eleves.length === 0 || seances.length === 0) {
        el.innerHTML = `<div class="bg-slate-800 p-6 rounded-2xl border border-slate-700 text-center"><p class="text-slate-400">Aucune donnée à afficher.</p></div>`;
        return;
    }

    const lignes = eleves.map(e => {
        const cellules = seances.map(s => {
            const evs = resultats.filter(r => r.eleveId === e.id && String(r.seance) === String(s));
            const badges = evs.map(ev => {
                const role = (config.roles || []).find(x => x.id === ev.role);
                const contrat = (role?.contrats || []).find(c => c.id === ev.contrat);
                const couleur = contrat?.couleur || '#64748b';
                const init = (role?.label || ev.role).charAt(0).toUpperCase();
                // Contrat « découverte » (Jaune) : un passage n'est ni ✓ ni ✗.
                const activite = contrat?.modeActivite === true;
                const marque = activite ? '·' : (evaluationCompte(ev) ? '✓' : '✗');
                return `<span class="inline-block px-1.5 py-0.5 rounded text-white text-[10px] font-black mr-1 ${(evaluationCompte(ev) || activite) ? '' : 'opacity-50'}" style="background:${couleur}" title="${contrat?.titre || contrat?.label || ''}">${init} ${marque}</span>`;
            }).join('');
            return `<td class="px-2 py-2 text-center">${badges || '<span class="text-slate-600">—</span>'}</td>`;
        }).join('');
        return `<tr class="border-t border-slate-700"><td class="px-2 py-2"><div class="flex items-center gap-2"><div class="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-sm shrink-0" data-photo="${e.id}">👤</div><button onclick="window.contratsOuvrirFiche('${e.id}')" class="text-xs font-bold text-white hover:text-blue-400 text-left">${e.prenom} ${e.nom}</button><div class="flex gap-1 ml-1">${dotsPositionnement(e.id, rolesActifs)}</div></div></td>${cellules}</tr>`;
    }).join('');

    const entetes = seances.map(s => `<th class="px-2 py-2 text-xs uppercase text-slate-400">S${s}</th>`).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <h4 class="font-black text-white text-sm mb-2">📈 ${config?.sequence || 'Séquence'} — progression</h4>
            <div class="overflow-x-auto">
                <table class="w-full text-left">
                    <thead><tr><th class="px-2 py-2 text-xs uppercase text-slate-400">Élève</th>${entetes}</tr></thead>
                    <tbody>${lignes}</tbody>
                </table>
            </div>
        </div>
    `;
    chargerPhotosEleves(eleves);
}

// ============================================================
// PHOTOS + FICHE ÉLÈVE
// ============================================================
function numeroContrat(role, contrat) {
    if (!role || !contrat) return 0;
    const memeCouleur = (role.contrats || []).filter(c => c.label === contrat.label);
    return memeCouleur.findIndex(c => c.id === contrat.id) + 1;
}

// Badge du rôle : même règle que le kiosk, le Live et la TV (`contratAtteint`).
function dernierContratValide(eleveId, role) {
    const evs = resultats.filter(r => r.eleveId === eleveId && r.role === role.id);
    const badge = contratAtteint(evs, role.contrats, config);
    return badge ? badge.contrat : null;
}

// Compteur de réussites d'un élève sur un sous-niveau (« 2/3 »), ou nombre de
// passages + record pour un contrat « activité » (Jaune).
function compteurContrat(eleveId, role, contrat) {
    const evs = resultats.filter(r => r.eleveId === eleveId && r.role === role.id);
    return {
        compte: nbReussites(evs, contrat.id),
        seuil: seuilContrat(contrat, config),
        passages: nbPassages(evs, contrat.id),
        record: meilleureDegaines(evs, contrat.id)
    };
}

// Pastille compacte du compteur (« 2/3 », « 4 pass. · record 6 », ou rien pour
// un contrat « échelle », qui ne compte qu'une réussite).
function pastilleCompteurHTML(compteur, taille = 'text-[10px]') {
    if (!compteur) return '';
    if (compteur.seuil === Infinity) {
        return `<span class="${taille} font-black text-amber-300" title="Niveau découverte : passages enregistrés, record de dégaines">${compteur.passages} pass. · record ${compteur.record}</span>`;
    }
    if (!(compteur.seuil > 1)) return '';
    const valide = compteur.compte >= compteur.seuil;
    return `<span class="${taille} font-black ${valide ? 'text-emerald-400' : 'text-amber-300'}" title="Réussites cumulées, toutes séances confondues">${Math.min(compteur.compte, compteur.seuil)}/${compteur.seuil}</span>`;
}

function dotsPositionnement(eleveId, roles) {
    return roles.map(r => {
        const c = dernierContratValide(eleveId, r);
        const couleur = c?.couleur || '#475569';
        const suffix = c && (r.contrats || []).filter(x => x.label === c.label).length > 1 ? ` N°${numeroContrat(r, c)}` : '';
        const titre = c ? `${r.label} : ${c.label}${suffix}` : `${r.label} : aucun`;
        return `<span title="${titre}" class="inline-block w-3 h-3 rounded-full border border-slate-500" style="background:${couleur}"></span>`;
    }).join('');
}

async function chargerPhotosEleves(eleves) {
    for (const e of eleves) {
        try {
            const url = await getPhotoUrl(e.id);
            if (url) {
                document.querySelectorAll(`[data-photo="${e.id}"]`).forEach(el => {
                    el.innerHTML = `<img src="${url}" class="w-8 h-8 rounded-full object-cover">`;
                });
            }
        } catch (err) { /* photo absente : on garde l'emoji */ }
    }
}

window.contratsOuvrirFiche = function(eleveId) {
    const eleve = getExistingEleves(currentClasse).find(e => e.id === eleveId);
    if (!eleve) return;
    ficheEleveId = eleveId;
    // Une seule fiche à la fois : on remplace celle déjà ouverte.
    document.getElementById('contrats-fiche-modal')?.remove();

    const modal = document.createElement('div');
    modal.id = 'contrats-fiche-modal';
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60';
    modal.innerHTML = `
        <div class="bg-slate-800 rounded-2xl border border-slate-600 max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5">
            <div class="flex items-center gap-3 mb-4">
                <div id="contrats-fiche-photo" class="w-14 h-14 rounded-full bg-slate-700 flex items-center justify-center text-2xl shrink-0">👤</div>
                <div>
                    <h3 class="text-lg font-black text-white">${eleve.prenom} ${eleve.nom}</h3>
                    <p class="text-xs text-slate-400">${currentClasse} · ${config?.sequence || ''}</p>
                </div>
                <button onclick="document.getElementById('contrats-fiche-modal').remove()" class="ml-auto bg-slate-700 px-3 py-2 rounded-xl font-black text-xs text-white">✕</button>
            </div>
            <div id="contrats-fiche-corps"></div>
        </div>
    `;
    document.body.appendChild(modal);

    getPhotoUrl(eleveId).then(url => {
        const ph = document.getElementById('contrats-fiche-photo');
        if (ph && url) ph.innerHTML = `<img src="${url}" class="w-14 h-14 rounded-full object-cover">`;
    }).catch(() => {});

    const corps = document.getElementById('contrats-fiche-corps');
    const roles = config?.roles || [];
    const evs = resultats.filter(r => r.eleveId === eleveId).sort((a, b) => (parseInt(a.seance, 10) || 0) - (parseInt(b.seance, 10) || 0));

    if (evs.length === 0) {
        corps.innerHTML = '<p class="text-slate-400 text-sm">Aucune évaluation enregistrée.</p>';
        return;
    }

    // Niveau validé par rôle (règle unique du core : 3 réussites pour le
    // grimpeur, 1 pour les contrats « échelle ») + compteurs de sous-niveaux.
    const resume = roles.map(r => {
        const duRole = evs.filter(ev => ev.role === r.id);
        const badge = contratAtteint(duRole, r.contrats, config);
        const badgeHtml = badge
            ? `<span class="inline-block px-2 py-1 rounded-lg text-white text-xs font-black mr-1 mb-1" style="background:${badge.couleur}">${r.label} : ${badge.label}${badge.suffixe}</span>`
            : '';
        const compteurs = (r.contrats || []).map(c => {
            const pastille = pastilleCompteurHTML(compteurContrat(eleveId, r, c));
            if (!pastille) return '';
            const num = numeroContrat(r, c);
            const suffix = (r.contrats || []).filter(x => x.label === c.label).length > 1 ? ` N°${num}` : '';
            return `<span class="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-white text-[10px] font-black mr-1 mb-1" style="background:${c.couleur || '#64748b'}" title="${r.label} · ${c.titre || c.label}">${c.label}${suffix} ${pastille}</span>`;
        }).join('');
        return badgeHtml + compteurs;
    }).join('');

    const parSeance = {};
    evs.forEach(ev => {
        const s = String(ev.seance);
        if (!parSeance[s]) parSeance[s] = [];
        parSeance[s].push(ev);
    });

    const detailSeances = Object.keys(parSeance).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map(s => {
        const items = parSeance[s].map(ev => ficheLigneEvaluation(ev, roles)).join('');
        return `
            <div class="mb-4">
                <h4 class="text-xs font-black text-blue-400 uppercase mb-2">Séance ${s}</h4>
                <div class="space-y-2">${items}</div>
            </div>
        `;
    }).join('');

    corps.innerHTML = (resume ? `<div class="mb-4"><p class="text-xs font-bold text-slate-400 uppercase mb-1">Niveaux validés · compteurs</p><div>${resume}</div></div>` : '') + detailSeances;
};

// Re-rendu de la fiche déjà ouverte (après une décision ✅ / ❌ / 🗑).
function rafraichirFiche() {
    const modal = document.getElementById('contrats-fiche-modal');
    if (!modal || !ficheEleveId) return;
    const id = ficheEleveId;
    modal.remove();
    window.contratsOuvrirFiche(id);
}

function ficheLigneEvaluation(ev, roles) {
    const role = roles.find(x => x.id === ev.role);
    const contrat = (role?.contrats || []).find(c => c.id === ev.contrat);
    const couleur = contrat?.couleur || '#64748b';
    const num = numeroContrat(role, contrat);
    const suffix = (role?.contrats || []).filter(x => x.label === contrat?.label).length > 1 ? ` N°${num}` : '';
    const libelle = contrat ? `${contrat.label}${suffix}` : ev.contrat;

    let detail = '';
    if (contrat && contrat.mode === 'grimpeur') {
        const ep = (ev.epreuves || []).map(e => `<span class="${e.valide ? 'text-emerald-400' : 'text-red-400'}">${e.scoreParlant}${e.valide ? '✓' : '✗'}</span>`).join(' · ');
        detail = `<div class="text-[10px] text-slate-500 mt-1">Épreuves : ${ep}</div>`;
    } else if (ev.notes) {
        detail = `<div class="text-[10px] text-slate-500 mt-1">Notes : ${Object.values(ev.notes).join(' / ')}</div>`;
    }

    // Statut lisible : un contrat « découverte » (Jaune) enregistre un passage,
    // il ne « valide » ni n'« échoue ».
    const statut = (contrat && contrat.modeActivite === true)
        ? { classe: 'text-amber-300', texte: `🧗 passage (${ev.degaines ?? 0} dégaine(s))` }
        : (evaluationCompte(ev)
            ? { classe: 'text-emerald-400', texte: (ev.valideParProf === true ? '✓ Validé (prof)' : '✓ Validé') }
            : {
                classe: (ev.valide && ev.valideParProf === false ? 'text-amber-400' : 'text-red-400'),
                texte: (ev.valide && ev.valideParProf === false ? '❌ Invalidé (à refaire)' : '✗ Non validé')
            });

    return `
        <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
            <div class="flex items-center gap-2 flex-wrap">
                <span class="inline-block w-3 h-3 rounded-full shrink-0" style="background:${couleur}"></span>
                <span class="text-sm font-bold text-white">${role?.label || ev.role} — ${libelle}</span>
                <span class="ml-auto text-xs font-black ${statut.classe}">${statut.texte}</span>
            </div>
            ${detail}
            ${ev.cle ? `<div class="mt-2">${boutonsDecisionHTML(ev)}</div>` : ''}
        </div>
    `;
}

// ============================================================
// DÉCISIONS DU PROFESSEUR (✅ valider / ❌ invalider / 🗑 supprimer)
// ============================================================
// Mise à jour optimiste du cache nominatif local : l'écouteur Firebase
// (`consoliderEvaluations`) confirmera ensuite la valeur écrite.
function appliquerDecisionLocale(cle, valideParProf) {
    let modifie = false;
    resultats.forEach(r => {
        if (r.cle === cle) { r.valideParProf = valideParProf; modifie = true; }
    });
    if (modifie) ecrireResultatsClasse(currentClasse, resultats);
    afficherInterface();
    rafraichirFiche();
}

window.contratsDecider = async function(cle, valide) {
    if (!currentClasse || !cle) return;
    try {
        await setDecisionContratsEvaluation(currentClasse, cle, valide);
        appliquerDecisionLocale(cle, valide);
    } catch (err) {
        console.error('[Contrats] Décision impossible :', err);
        alert(`❌ Décision non enregistrée : ${err.message}`);
    }
};

window.contratsSupprimer = async function(cle) {
    if (!currentClasse || !cle) return;
    if (!confirm('🗑 Supprimer définitivement cette évaluation ? L\'élève devra la refaire.')) return;
    try {
        await supprimerContratsEvaluation(currentClasse, cle);
        const restants = resultats.filter(r => r.cle !== cle);
        resultats = restants;
        ecrireResultatsClasse(currentClasse, restants);
        afficherInterface();
        rafraichirFiche();
    } catch (err) {
        console.error('[Contrats] Suppression impossible :', err);
        alert(`❌ Suppression non effectuée : ${err.message}`);
    }
};

// ============================================================
// TRANSMISSION (activité dédiée) + ENREGISTREMENT MODULE
// ============================================================
// Transmission vers le kiosk.
// - `classe` peut venir de l'extérieur (bouton global « Transmettre », qui
//   appelle `module.transmettre(classe)`), sinon on retombe sur la classe
//   courante du panneau Contrats.
// - `options.silencieux` évite les alertes quand la transmission est chaînée
//   par un autre bouton (le récapitulatif est alors affiché par l'appelant).
// - Filet de sécurité : si la config n'a pas encore été reçue de Firebase
//   (ou n'a jamais été enregistrée), on transmet la config PAR DÉFAUT. Sans
//   cela, la config escalade-contrats n'était pas écrite, le kiosk recevait
//   `{}` et affichait un module vide.
window.contratsTransmettre = async function(classe, options = {}) {
    const silencieux = !!(options && options.silencieux);
    const cible = classe
        || currentClasse
        || document.getElementById('selectClasse')?.value
        || '';

    if (!cible) {
        const msg = 'Sélectionne une classe.';
        if (!silencieux) alert(msg);
        throw new Error(msg);
    }

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const baseProf = `${getEtab()}/profs/${profCode}`;

    try {
        // Config à publier : celle de la classe ciblée. Si le panneau affiche
        // une autre classe (ou si la config n'est pas encore arrivée), on relit
        // celle de la cible sur Firebase, sinon la config par défaut.
        let cfg = config;
        if (classeConfig !== cible || !configValide(cfg)) {
            const stockee = await getContratsConfigSnapshot(cible);
            cfg = configValide(stockee) ? migrerConfig(stockee) : construireConfigContratsDefaut();
        }
        if (cible === currentClasse) {
            config = cfg;
            classeConfig = cible;
        }

        // 1. La config du module (lue par le kiosk, le Live et la TV).
        await setContratsConfig(cible, cfg);
        // 2. L'activité : c'est elle qui route le kiosk vers les Contrats.
        await set(ref(db, `${baseProf}/${cible}/config`), { activite: 'escalade-contrats' });
        // 3. La classe devient visible dans le sélecteur du kiosk.
        await set(ref(db, `${baseProf}/active_classes/${cible}`), true);
        // La maquette est désormais publiée : le bandeau de migration n'a plus lieu d'être.
        if (migrationAssureur) {
            migrationAssureur = false;
            afficherInterface();
        }
        if (!silencieux) alert('✅ Contrats transmis aux iPads !');
        return { ok: true, classe: cible };
    } catch (err) {
        console.error('[Contrats] Erreur transmission :', err);
        if (!silencieux) alert(`❌ Erreur transmission : ${err.message}`);
        throw err;
    }
};

export function registerContratsModule() {
    return {
        id: 'escalade-contrats',
        label: '⛰️ Contrats escalade',
        icon: '⛰️',
        initProf: initContratsProf,
        initKiosk: (classe) => import('./escalade-contrats-kiosk.js').then(m => m.initContratsKiosk(classe)),
        transmettre: (classe) => window.contratsTransmettre(classe),
        isDefault: false,
        cleanup: cleanupContratsProf
    };
}


