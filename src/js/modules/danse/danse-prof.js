// src/js/modules/danse/danse-prof.js
// Interface professeur du module Danse « La Phrase ».
// Onglets : Config · Contrats · Groupes · Séance · Séquence.
// L'évaluation repose sur l'AUTO-ÉVALUATION de l'élève (progression officielle) ;
// le juge confirme ou ajuste, et le score parlant reste un indicateur secondaire.
// RGPD : les noms sont résolus en local uniquement (localStorage), jamais transmis.

import { registerModule } from '../registry.js';
import {
    listenDanseConfig,
    setDanseConfig,
    listenDanseTentatives,
    listenDanseTirages,
    listenDanseAutoevals,
    listenDanseMusiques,
    supprimerDanseMusique,
    validerTentativeDanse,
    publierActiviteDanse,
    publierClassesActives,
    getDanseTiragesSnapshot,
    majTiragesCible
} from './danse-firebase.js';
import {
    construireConfigDanseDefaut,
    normaliserConfigDanse,
    EXIGENCES,
    ROLES_DANSE,
    EMOJI_DANSE,
    TAILLES_GROUPE,
    CARTES_PHRASE,
    BLOCS_VITESSE,
    COULEUR_VITESSE,
    COULEUR_VITESSE_DEFAUT
} from './danse-config.js';
import {
    contratSuivant,
    contratAtteint,
    genererProcede,
    lignesCarte,
    libelleCarte,
    libelleCarteLongue,
    libelleCode,
    libellePlace,
    signatureCarte,
    pairesCodeCarte,
    texteSurFond,
    resoudreCarte,
    normaliserCartePerso,
    numeroCarte,
    VOCABULAIRE_CARTE,
    libelleContrat,
    infoContrat,
    niveauOfficiel,
    autoevalPrecedente,
    autoevalDeSeance,
    contratDepuisAutoeval,
    autoevalsDuCode
} from './danse-core.js';
import {
    normaliserTirages,
    construireTirage,
    enregistrerTirageCode,
    sauvegarderTirages,
    diffTirages,
    composerGroupe,
    enregistrerGroupe,
    ajouterMembreGroupe,
    retirerMembreGroupe,
    remplacerCarteAleatoire,
    affecterCarteGroupe,
    retirerCartesGroupe,
    supprimerGroupe,
    majGroupe,
    tirerProcedeGroupe,
    resumeTirage,
    resumeGroupe
} from './danse-tirages.js';
import { getExistingEleves } from '../../services/admin-service.js';
import { exporterDanseExcel, archiverDanse } from './danse-exports.js';

let classeCourante = '';
let config = null;
let tentatives = {};
let autoevals = {};
let tirages = normaliserTirages({});
let musiques = {};
let onglet = 'config';
let choixCarte = null;
let unsubConfig = null;
let unsubTentatives = null;
let unsubTirages = null;
let unsubAutoevals = null;
let unsubMusiques = null;

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function contrats() {
    const role = (config?.roles || []).find(r => r.id === 'danseur');
    return (role?.contrats || []).filter(c => c && c.id);
}

// Tentatives qui comptent pour le badge atteint (respecte le verrou prof).
function tentativesValides(evs) {
    const verrou = !!config?.validationProfRequise;
    return (evs || []).filter(x => x && x.valide && (!verrou || x.valideParProf === true));
}

// Séance courante (réglée dans Config).
function seanceCourante() {
    const n = parseInt(config?.seance, 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
}

// Niveau OFFICIEL : l'auto-évaluation de l'élève, ajustée par le juge si besoin.
function niveauDuCode(code) {
    return niveauOfficiel(autoevals, code, contrats());
}

// Niveau de la séance précédente (archive affichée à côté du niveau courant).
function niveauPrecedent(code) {
    return contratDepuisAutoeval(autoevalPrecedente(autoevals, code, seanceCourante()), contrats());
}

// Identifiant de contrat -> « Vert N°1 » (repli : l'identifiant brut).
function libelleDepuisId(id) {
    const info = infoContrat((contrats() || []).find(c => c.id === id), contrats());
    return info ? libelleContrat(info) : (id || '—');
}

function codeVersEleve() {
    const map = {};
    (getExistingEleves(classeCourante) || []).forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) map[String(e.codeAutoEval)] = e;
    });
    return map;
}

// ============================================================
// INITIALISATION
// ============================================================
export function initDanseProf(classe) {
    if (!classe) return;
    classeCourante = classe;
    choixCarte = null;

    let container = document.getElementById('danse-prof-container');
    if (!container) {
        const parent = document.getElementById('viewDanseSettings');
        if (!parent) {
            console.warn('[danse] viewDanseSettings introuvable');
            return;
        }
        container = document.createElement('div');
        container.id = 'danse-prof-container';
        container.className = 'space-y-4';
        parent.appendChild(container);
    }

    cleanupDanseProf();

    unsubConfig = listenDanseConfig(classe, (data) => {
        config = normaliserConfigDanse(data);
        afficherInterface();
    });
    unsubTentatives = listenDanseTentatives(classe, (data) => {
        tentatives = data || {};
        if (onglet === 'seance' || onglet === 'sequence') afficherInterface();
    });
    unsubAutoevals = listenDanseAutoevals(classe, (data) => {
        autoevals = data || {};
        if (onglet === 'seance' || onglet === 'sequence') afficherInterface();
    });
    unsubTirages = listenDanseTirages(classe, (data) => {
        tirages = normaliserTirages(data);
        if (onglet === 'tirages') afficherInterface();
    });
    unsubMusiques = listenDanseMusiques(classe, (data) => {
        musiques = data || {};
        if (onglet === 'musiques') afficherInterface();
    });
}

export function cleanupDanseProf() {
    if (typeof unsubConfig === 'function') { unsubConfig(); unsubConfig = null; }
    if (typeof unsubTentatives === 'function') { unsubTentatives(); unsubTentatives = null; }
    if (typeof unsubTirages === 'function') { unsubTirages(); unsubTirages = null; }
    if (typeof unsubAutoevals === 'function') { unsubAutoevals(); unsubAutoevals = null; }
    if (typeof unsubMusiques === 'function') { unsubMusiques(); unsubMusiques = null; }
}

// ============================================================
// COQUILLE + ONGLETS
// ============================================================
function afficherInterface() {
    const container = document.getElementById('danse-prof-container');
    if (!container) return;

    const onglets = [
        { id: 'config', label: '⚙️ Config' },
        { id: 'contrats', label: '🎴 Contrats' },
        { id: 'tirages', label: '🎲 Groupes' },
        { id: 'seance', label: '📋 Séance' },
        { id: 'sequence', label: '📈 Séquence' },
        { id: 'musiques', label: '🎵 Musiques' }
    ];

    container.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex justify-between items-center flex-wrap gap-2">
                <div>
                    <h3 class="font-black text-blue-400 uppercase text-sm">${EMOJI_DANSE} Danse — La Phrase</h3>
                    <p class="text-xs text-slate-400">Classe : ${echapper(classeCourante)} · RGPD : codes anonymes, noms en local</p>
                </div>
                <div class="flex gap-2 flex-wrap">
                    ${onglets.map(o => `
                        <button onclick="window.danseProfOnglet('${o.id}')"
                                class="${onglet === o.id ? 'bg-blue-600' : 'bg-slate-700'} px-3 py-2 rounded-xl font-black text-xs text-white active:scale-95">
                            ${o.label}
                        </button>`).join('')}
                    <button onclick="window.danseProfTransmettre()" class="bg-emerald-600 px-3 py-2 rounded-xl font-black text-xs text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
                </div>
            </div>
        </div>
        <div id="danse-onglet-content" class="space-y-4"></div>
    `;

    if (!config) {
        const el = document.getElementById('danse-onglet-content');
        if (el) el.innerHTML = '<p class="text-slate-400 text-sm p-4">Chargement de la configuration…</p>';
        return;
    }

    if (onglet === 'config') renderConfig();
    else if (onglet === 'contrats') renderContrats();
    else if (onglet === 'tirages') renderTirages();
    else if (onglet === 'seance') renderSeance();
    else if (onglet === 'musiques') renderMusiques();
    else renderSequence();
}

window.danseProfOnglet = function (id) {
    onglet = id;
    afficherInterface();
};

// ============================================================
// ONGLET CONFIG
// ============================================================
function renderConfig() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;

    const modeBouton = (id, label, desc) => `
        <button onclick="window.danseProfSetMode('${id}')"
                class="${(config.validationProfRequise ? 'verrou' : 'individuel') === id ? 'border-blue-500 bg-blue-900/40' : 'border-slate-600 bg-slate-900'} border-2 rounded-2xl p-3 text-left flex-1">
            <div class="font-black text-white text-sm">${label}</div>
            <div class="text-[11px] text-slate-400">${desc}</div>
        </button>`;

    const rolesHtml = ROLES_DANSE.map(r => {
        const role = (config.roles || []).find(x => x.id === r.id) || {};
        return `
            <label class="flex items-center gap-2 text-xs font-bold text-slate-300">
                <input type="checkbox" ${role.actif !== false ? 'checked' : ''} onchange="window.danseProfToggleRole('${r.id}')">
                ${r.emoji} ${echapper(r.label)}
            </label>`;
    }).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-4">
            <div class="grid grid-cols-2 gap-3">
                <div>
                    <label class="text-xs font-bold text-slate-400 uppercase">Séance courante</label>
                    <input type="number" min="1" value="${config.seance || 1}"
                           onchange="window.danseProfSetGlobal('seance', parseInt(this.value))"
                           class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </div>
                <div>
                    <label class="text-xs font-bold text-slate-400 uppercase">Point final (s)</label>
                    <input type="number" min="2" max="10" value="${config.dureePointFinal || 4}"
                           onchange="window.danseProfSetGlobal('dureePointFinal', parseInt(this.value))"
                           class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-lg font-black text-white">
                </div>
            </div>
            <div>
                <label class="text-xs font-bold text-slate-400 uppercase">Libellé de séquence</label>
                <input value="${echapper(config.sequence || '')}" onchange="window.danseProfSetGlobal('sequence', this.value)"
                       class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm font-black text-white">
            </div>
            <div class="bg-slate-900 border border-amber-700 rounded-xl p-3">
                <p class="text-xs font-bold text-amber-300 uppercase mb-1">🪞 Évaluation centrée sur l'auto-évaluation</p>
                <p class="text-[11px] text-slate-400 font-bold">
                    L'élève déclare son niveau (rôle 🪞 au kiosk) : c'est sa progression officielle.
                    Un camarade juge observe un seul passage et <span class="text-white">confirme</span> ou <span class="text-white">ajuste</span> ce niveau.
                    Le score parlant (grille du juge) reste un indicateur secondaire, jamais une condition de passage.
                </p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-400 uppercase mb-2">Validation des contrats</p>
                <div class="flex gap-2 flex-col sm:flex-row">
                    ${modeBouton('individuel', '🔓 À par défaut', "Le danseur tente le contrat suivant sans attendre le professeur.")}
                    ${modeBouton('verrou', '🔒 Verrou prof', "Le danseur reste sur son contrat tant que le professeur n'a pas validé.")}
                </div>
            </div>
            <label class="flex items-center gap-2 text-xs font-bold text-slate-300">
                <input type="checkbox" ${config.miseEnScene !== false ? 'checked' : ''}
                       onchange="window.danseProfSetGlobal('miseEnScene', this.checked)">
                🎡 Mise en scène au tirage (roue + cartes révélées + feux d'artifice + fanfare)
            </label>
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-3 space-y-2">
                <p class="text-xs font-bold text-slate-400 uppercase">Groupes de passage</p>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="text-[11px] font-bold text-slate-400 uppercase">Minimum</label>
                        <select onchange="window.danseProfSetGlobal('groupeMin', parseInt(this.value))"
                                class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white">
                            ${TAILLES_GROUPE.map(n => `<option value="${n}" ${(config.groupeMin || 3) === n ? 'selected' : ''}>${n} danseurs</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="text-[11px] font-bold text-slate-400 uppercase">Maximum</label>
                        <select onchange="window.danseProfSetGlobal('groupeMax', parseInt(this.value))"
                                class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white">
                            ${TAILLES_GROUPE.map(n => `<option value="${n}" ${(config.groupeMax || 6) === n ? 'selected' : ''}>${n} danseurs</option>`).join('')}
                        </select>
                    </div>
                </div>
                <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300">
                    <input type="checkbox" ${config.compositionEleve !== false ? 'checked' : ''}
                           onchange="window.danseProfSetGlobal('compositionEleve', this.checked)">
                    Les élèves composent eux-mêmes leur groupe au kiosk
                </label>
                <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300">
                    <input type="checkbox" ${config.soloAutorise !== false ? 'checked' : ''}
                           onchange="window.danseProfSetGlobal('soloAutorise', this.checked)">
                    Autoriser un danseur seul (classe impaire, absence)
                </label>
                <p class="text-[10px] text-slate-500 font-bold">
                    Un groupe reçoit une carte différente par danseur (toutes distinctes dans la classe)
                    et un seul procédé parmi DÉCALAGE, CANON, UNISSON, VAGUE, MIROIR.
                </p>
            </div>
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-3">
                <p class="text-xs font-bold text-slate-400 uppercase mb-2">Rôles ouverts au kiosk</p>
                <div class="flex flex-wrap gap-4">${rolesHtml}</div>
            </div>
            <div class="flex gap-2">
                <button onclick="window.danseProfEnregistrer()" class="flex-1 bg-emerald-600 py-3 rounded-2xl font-black text-white active:scale-95">💾 Enregistrer</button>
                <button onclick="window.danseProfReinit()" class="bg-slate-700 px-4 py-3 rounded-2xl font-black text-xs text-white active:scale-95">↺ Défaut</button>
            </div>
        </div>
    `;
}

window.danseProfSetMode = function (mode) {
    if (!config) return;
    config.modeDefaut = mode === 'verrou' ? 'verrou' : 'individuel';
    config.validationProfRequise = mode === 'verrou';
    afficherInterface();
};

window.danseProfSetGlobal = function (champ, valeur) {
    if (!config) return;
    if (champ === 'seance') config.seance = Math.max(1, parseInt(valeur, 10) || 1);
    else if (champ === 'dureePointFinal') config.dureePointFinal = Math.max(2, Math.min(10, parseInt(valeur, 10) || 4));
    else if (champ === 'groupeMin') {
        config.groupeMin = Math.max(3, Math.min(6, parseInt(valeur, 10) || 3));
        if ((config.groupeMax || 6) < config.groupeMin) config.groupeMax = config.groupeMin;
    } else if (champ === 'groupeMax') {
        config.groupeMax = Math.max(3, Math.min(6, parseInt(valeur, 10) || 6));
        if ((config.groupeMin || 3) > config.groupeMax) config.groupeMin = config.groupeMax;
    } else config[champ] = valeur;
    afficherInterface();
};

window.danseProfToggleRole = function (roleId) {
    if (!config.roles) config.roles = [];
    const role = config.roles.find(r => r && r.id === roleId);
    if (!role) {
        // Configuration ancienne (transmise avant l'ajout d'un rôle) : le rôle
        // est effectivement ouvert, le premier clic doit donc le refermer.
        const modele = ROLES_DANSE.find(r => r.id === roleId) || { id: roleId, label: roleId, emoji: '' };
        config.roles.push({ ...modele, actif: false, contrats: [] });
        return;
    }
    role.actif = role.actif === false;
};

window.danseProfEnregistrer = async function () {
    if (!config) return;
    try {
        await setDanseConfig(classeCourante, config);
        alert('✅ Configuration danse enregistrée.');
        afficherInterface();
    } catch (err) {
        console.error('[danse] Enregistrement impossible :', err);
        alert('❌ Enregistrement impossible.');
    }
};

window.danseProfReinit = function () {
    if (!confirm('Revenir à la configuration par défaut (15 contrats, « à par défaut ») ?')) return;
    config = construireConfigDanseDefaut();
    afficherInterface();
};

// ============================================================
// ONGLET CONTRATS (les 15 contrats éditables)
// ============================================================
function renderContrats() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;
    const liste = contrats();

    const lignes = liste.map((c, i) => {
        const exigences = EXIGENCES.map(ex => `
            <label class="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                <input type="checkbox" ${(c.exigences || []).includes(ex.id) ? 'checked' : ''}
                       onchange="window.danseProfToggleExigence(${i}, '${ex.id}')">
                ${echapper(ex.label)}
            </label>`).join('');

        return `
            <div class="bg-slate-900 border-2 rounded-xl p-3 space-y-2" style="border-color:${c.couleur}">
                <div class="flex items-center gap-2">
                    <input type="color" value="${c.couleur}" onchange="window.danseProfSetContrat(${i}, 'couleur', this.value)"
                           class="w-8 h-8 rounded cursor-pointer bg-slate-700 border-0">
                    <span class="font-black text-white text-sm">${echapper(c.label)} ${c.numero}</span>
                    <input value="${echapper(c.titre || '')}" onchange="window.danseProfSetContrat(${i}, 'titre', this.value)"
                           class="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-xs font-bold text-white">
                </div>
                <input value="${echapper(c.descriptif || '')}" onchange="window.danseProfSetContrat(${i}, 'descriptif', this.value)"
                       placeholder="Descriptif du contrat"
                       class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-bold text-white">
                <div class="flex gap-2 items-center flex-wrap">
                    <label class="text-[10px] font-bold text-slate-400 uppercase">Exécution</label>
                    <input type="number" min="1" max="4" value="${c.niveaux?.execution ?? 1}"
                           onchange="window.danseProfSetNiveau(${i}, 'execution', parseInt(this.value))"
                           class="w-16 bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-sm font-black text-white">
                    <label class="text-[10px] font-bold text-slate-400 uppercase">Interprétation</label>
                    <input type="number" min="1" max="4" value="${c.niveaux?.interpretation ?? 1}"
                           onchange="window.danseProfSetNiveau(${i}, 'interpretation', parseInt(this.value))"
                           class="w-16 bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-sm font-black text-white">
                </div>
                <details class="text-[10px]">
                    <summary class="cursor-pointer text-slate-500 font-bold uppercase">Exigences supplémentaires</summary>
                    <div class="mt-1 space-y-0.5">${exigences}</div>
                </details>
            </div>`;
    }).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
            <p class="text-xs text-slate-400">
                Score parlant à 2 chiffres : <span class="text-white font-bold">exécution</span> (1-4) puis
                <span class="text-white font-bold">interprétation</span> (1-4) → de 11 à 44.
                Exécution = 1 + contacts tatami + point final ; interprétation = 1 + contraste + espace/organisation.
            </p>
            <div class="space-y-2">${lignes}</div>
            <button onclick="window.danseProfEnregistrer()" class="w-full bg-emerald-600 py-3 rounded-2xl font-black text-white active:scale-95">💾 Enregistrer les contrats</button>
        </div>
    `;
}

window.danseProfSetContrat = function (index, champ, valeur) {
    const c = contrats()[index];
    if (!c) return;
    c[champ] = valeur;
};

window.danseProfSetNiveau = function (index, axe, valeur) {
    const c = contrats()[index];
    if (!c) return;
    c.niveaux = c.niveaux || { execution: 1, interpretation: 1 };
    c.niveaux[axe] = Math.max(1, Math.min(4, valeur || 1));
};

window.danseProfToggleExigence = function (index, exId) {
    const c = contrats()[index];
    if (!c) return;
    const set = new Set(c.exigences || []);
    if (set.has(exId)) set.delete(exId); else set.add(exId);
    c.exigences = Array.from(set);
};

// ============================================================
// ONGLET GROUPES (composition des groupes de passage)
// ============================================================
// Une carte de groupe : membres, cartes, procédé, espace et actions.
function htmlGroupeCarte(id, groupe, mapCodes) {
    const resum = resumeGroupe(groupe);
    const procedure = groupe.organisation
        ? genererProcede(groupe.organisation, (groupe.codes || []).length, { dureePointFinal: config?.dureePointFinal })
        : null;

    // Une ligne par danseur : D1 · 👤 code élève : 1111 · [H] · actions.
    // La place (D), le code élève et la lettre de la carte sont toujours
    // étiquetés pour rester lisibles côte à côte.
    const lignesDanseurs = (groupe.codes || []).map((code, index) => {
        const eleve = mapCodes[String(code)];
        const nom = eleve ? `${eleve.prenom} ${eleve.nom}` : '';
        const carte = resoudreCarte((groupe.cartes || [])[index]);
        const couleur = carte ? (COULEUR_VITESSE[carte.qualites.vitesse] || COULEUR_VITESSE_DEFAUT) : '#475569';
        return `
            <div class="flex items-center gap-1 flex-wrap">
                <span class="w-5 shrink-0 text-[10px] font-black text-slate-300 tabular-nums">${echapper(libellePlace(index))}</span>
                <span class="whitespace-nowrap text-[10px] font-black text-white">👤 ${echapper(libelleCode(code))}</span>
                ${nom ? `<span class="text-[9px] text-slate-500 truncate max-w-[6rem]">${echapper(nom)}</span>` : ''}
                <button onclick="window.danseProfChoisirCarte('${id}', ${index})"
                        title="Choisir la carte de ce danseur (catalogue ou sur mesure)"
                        class="px-2 py-0.5 rounded-lg bg-blue-700 text-[10px] font-black text-white active:scale-95">
                    <span class="px-1 rounded text-[10px] font-black" style="background:${couleur}; color:${texteSurFond(couleur)}">${echapper(carte ? libelleCarte(carte) : '—')}</span> ▸
                </button>
                <button onclick="window.danseProfChangerCarte('${id}', ${index})"
                        title="Tirer une autre carte au hasard"
                        class="px-1.5 py-0.5 rounded-lg bg-slate-700 text-[10px] font-black text-white active:scale-95">🔄</button>
                <button onclick="window.danseProfRetirerMembre('${id}', '${echapper(code)}')"
                        title="Retirer ce danseur du groupe"
                        class="px-1.5 py-0.5 rounded-lg bg-slate-700 text-[10px] font-black text-slate-300 active:scale-95">✖</button>
            </div>`;
    }).join('');

    const detailCartes = pairesCodeCarte(groupe).filter(p => p.carte).map(p => `
        <div class="mt-1">
            <div class="text-[10px] font-black text-white">${echapper(libellePlace(p.index))} · <span class="whitespace-nowrap">${echapper(libelleCode(p.code))}</span> — ${echapper(libelleCarteLongue(p.carte))} (${echapper(signatureCarte(p.carte))})</div>
            <div class="text-[10px] text-slate-400">
                ${lignesCarte(p.carte).map(l => `${echapper(l.titre)} : ${echapper(l.texte)}`).join(' · ')}
            </div>
        </div>`).join('');

    return `
        <div class="bg-slate-900 border ${resum.valide ? 'border-emerald-700' : 'border-amber-700'} rounded-xl p-2 space-y-1">
            <div class="flex items-center gap-2">
                <input value="${echapper(groupe.label || '')}"
                       onchange="window.danseProfRenommerGroupe('${id}', this.value)"
                       class="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-xs font-black text-white">
                <span class="text-[10px] font-black text-slate-400">${(groupe.codes || []).length} danseur(s)</span>
                <button onclick="window.danseProfSupprimerGroupe('${id}')"
                        class="bg-red-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">✖</button>
            </div>
            <div class="space-y-1">${lignesDanseurs || '<span class="text-[10px] text-slate-500">Aucun membre.</span>'}</div>
            <p class="text-[9px] text-slate-500 font-bold leading-tight">
                D = ordre dans le groupe · code élève = numéro personnel de l'élève · A…AD = carte du catalogue (lettre) · SUR MESURE = carte créée ici.
            </p>
            <div class="text-[10px] font-black ${procedure ? 'text-emerald-300' : 'text-slate-400'}">
                ${procedure ? `${procedure.emoji} ${echapper(procedure.nom)}` : '👤 Solo (pas de procédé)'}
            </div>
            ${procedure ? `<div class="text-[10px] text-slate-500">${echapper(procedure.principe)}</div>` : ''}
            <div class="text-[10px] text-slate-500">🗺️ ${echapper(resum.espace)}</div>
            <details class="text-[10px]">
                <summary class="cursor-pointer text-slate-500 font-bold uppercase">Contraintes des cartes</summary>
                ${detailCartes || '<p class="text-[10px] text-slate-500">Aucune carte.</p>'}
            </details>
            <div class="flex flex-wrap gap-1">
                <input id="danse-groupe-${id}-code" placeholder="Code" maxlength="4" inputmode="numeric"
                       class="w-16 bg-slate-800 border border-slate-600 rounded-lg px-1 py-1 text-[11px] font-black text-white text-center">
                <button onclick="window.danseProfAjouterMembre('${id}')"
                        class="bg-blue-600 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">＋ Membre</button>
                <button onclick="window.danseProfRelancerCartes('${id}')"
                        class="bg-slate-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">♻️ Cartes</button>
                <button onclick="window.danseProfRelancerProcede('${id}')"
                        class="bg-slate-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">🎲 Procédé</button>
            </div>
        </div>`;
}

// ============================================================
// PANNEAU D'AFFECTATION D'UNE CARTE À UN DANSEUR
// ============================================================
// Le professeur choisit soit une carte du catalogue (30), soit une carte
// sur mesure réglée paramètre par paramètre (mêmes 5 contraintes).

// Numéro de carte du catalogue → libellé du groupe qui la détient.
function cartesPrisesParGroupe() {
    const prises = {};
    Object.entries(tirages.groupes || {}).forEach(([id, groupe]) => {
        const label = groupe?.label || id;
        (groupe?.cartes || []).forEach(ref => {
            const n = numeroCarte(ref);
            if (n) prises[n] = label;
        });
    });
    return prises;
}

// Valeurs initiales des 8 sélecteurs : celles de la carte actuelle si elle est
// déjà sur mesure, sinon les premières valeurs du catalogue.
function valeursPersoInitiales(groupe, index) {
    const carte = resoudreCarte((groupe?.cartes || [])[index]);
    const v = VOCABULAIRE_CARTE;
    const perso = carte && carte.perso ? carte : null;
    return {
        partie: perso ? perso.majuscule.partie : v.parties[0],
        verbe: perso ? perso.verbe.label : v.verbes[0],
        cible: perso ? perso.verbe.par : v.cibles[0],
        vitesse: perso ? perso.qualites.vitesse : v.vitesses[0],
        energie: perso ? perso.qualites.energie : v.energies[0],
        direction: perso ? perso.espace.direction : v.directions[0],
        forme: perso ? perso.espace.forme : v.formes[0],
        posture: perso ? perso.pointFinal : v.postures[0]
    };
}

// Carte sur mesure construite depuis les sélecteurs du panneau.
function carteDepuisPerso(valeurs) {
    return normaliserCartePerso({
        majuscule: { partie: valeurs.partie, amplitude: 'max' },
        verbe: { label: valeurs.verbe, par: valeurs.cible },
        qualites: { vitesse: valeurs.vitesse, energie: valeurs.energie },
        espace: { direction: valeurs.direction, forme: valeurs.forme },
        pointFinal: valeurs.posture,
        dureePointFinal: Number(config?.dureePointFinal) || 4
    });
}

// Catalogue complet : 10 blocs de vitesse (couleur = couleur de la carte).
function htmlCatalogueCartes() {
    const prises = cartesPrisesParGroupe();
    const groupe = tirages.groupes?.[choixCarte?.groupeId];
    const actuelle = numeroCarte((groupe?.cartes || [])[choixCarte?.index]);

    const blocs = BLOCS_VITESSE.map(vitesse => {
        const cartes = CARTES_PHRASE.filter(c => c.qualites.vitesse === vitesse);
        if (!cartes.length) return '';
        const couleur = COULEUR_VITESSE[vitesse] || COULEUR_VITESSE_DEFAUT;
        const boutons = cartes.map(c => {
            const prise = prises[c.n];
            const estActuelle = actuelle === c.n;
            const apercu = `${libelleCarte(c)} — ${c.verbe.label} · ${c.qualites.energie} · ${c.espace.direction} · ${c.pointFinal}`;
            return `
                <button onclick="window.danseProfAffecterCarte(${c.n})"
                        ${prise ? 'disabled' : ''}
                        title="${echapper(apercu)}"
                        class="${prise ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : 'bg-slate-700 text-white active:scale-95'} ${estActuelle ? 'ring-2 ring-blue-400' : ''} rounded-lg px-1 py-1 text-center">
                    <div class="text-[10px] font-black">${libelleCarte(c)}</div>
                    <div class="text-[8px] font-bold truncate">${prise ? echapper(prise) : echapper(c.qualites.energie)}</div>
                </button>`;
        }).join('');
        return `
            <div>
                <div class="text-[10px] font-black uppercase px-2 py-0.5 rounded" style="background:${couleur}; color:${texteSurFond(couleur)}">${echapper(vitesse)}</div>
                <div class="grid grid-cols-3 gap-1 mt-1">${boutons}</div>
            </div>`;
    }).join('');

    return `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${blocs}</div>
        <p class="text-[10px] text-slate-500 font-bold">Les cartes grisées sont déjà dans un groupe (nom affiché).</p>`;
}

function htmlSelecteurCarte(label, champ, options, valeur) {
    return `
        <label class="block">
            <span class="text-[10px] font-bold text-slate-400 uppercase">${echapper(label)}</span>
            <select onchange="window.danseProfPerso('${champ}', this.value)"
                    class="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-black text-white">
                ${options.map(o => `<option value="${echapper(o)}" ${o === valeur ? 'selected' : ''}>${echapper(o)}</option>`).join('')}
            </select>
        </label>`;
}

// Carte sur mesure : 8 sélecteurs (une valeur par paramètre).
function htmlCarteSurMesure(code) {
    const valeur = choixCarte?.perso || {};
    const v = VOCABULAIRE_CARTE;
    const carte = carteDepuisPerso(valeur);

    return `
        <div class="grid grid-cols-2 gap-2">
            ${htmlSelecteurCarte('Majuscule', 'partie', v.parties, valeur.partie)}
            ${htmlSelecteurCarte('Verbe', 'verbe', v.verbes, valeur.verbe)}
            ${htmlSelecteurCarte('Partie visée', 'cible', v.cibles, valeur.cible)}
            ${htmlSelecteurCarte('Vitesse', 'vitesse', v.vitesses, valeur.vitesse)}
            ${htmlSelecteurCarte('Énergie', 'energie', v.energies, valeur.energie)}
            ${htmlSelecteurCarte('Direction', 'direction', v.directions, valeur.direction)}
            ${htmlSelecteurCarte('Forme', 'forme', v.formes, valeur.forme)}
            ${htmlSelecteurCarte('Posture finale', 'posture', v.postures, valeur.posture)}
        </div>
        <div class="bg-slate-800 rounded-xl p-2">
            <div class="text-[10px] font-black text-violet-300 uppercase">Aperçu — carte sur mesure</div>
            <div class="text-[10px] text-slate-300">
                ${carte ? lignesCarte(carte).map(l => `${echapper(l.titre)} : ${echapper(l.texte)}`).join(' · ') : '—'}
            </div>
        </div>
        <button onclick="window.danseProfAffecterCartePerso()"
                class="w-full bg-violet-600 py-2 rounded-xl text-[11px] font-black text-white active:scale-95">
            ✍️ Affecter au danseur · ${echapper(libelleCode(code))}
        </button>`;
}

function htmlChoixCarte() {
    if (!choixCarte) return '';
    const groupe = tirages.groupes?.[choixCarte.groupeId];
    if (!groupe) return '';
    const code = (groupe.codes || [])[choixCarte.index];
    if (code === undefined) return '';

    const perso = choixCarte.sousOnglet === 'perso';
    return `
        <div class="bg-slate-900 border-2 border-blue-500 rounded-2xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="text-xs font-black text-white uppercase">
                    🎴 Carte du danseur <span class="text-slate-400 normal-case">${echapper(libellePlace(choixCarte.index))}</span> · <span class="text-blue-300 normal-case whitespace-nowrap">${echapper(libelleCode(code))}</span>
                    <span class="text-slate-500 normal-case">(${echapper(groupe.label || choixCarte.groupeId)})</span>
                </div>
                <button onclick="window.danseProfAnnulerChoix()"
                        class="bg-slate-700 px-2 py-1 rounded-lg text-[10px] font-black text-white active:scale-95">✖ Annuler</button>
            </div>
            <div class="flex gap-1">
                <button onclick="window.danseProfSousOnglet('catalogue')"
                        class="${perso ? 'bg-slate-700' : 'bg-blue-600'} flex-1 px-2 py-1.5 rounded-lg text-[10px] font-black text-white active:scale-95">📚 Catalogue (30)</button>
                <button onclick="window.danseProfSousOnglet('perso')"
                        class="${perso ? 'bg-violet-600' : 'bg-slate-700'} flex-1 px-2 py-1.5 rounded-lg text-[10px] font-black text-white active:scale-95">✍️ Sur mesure</button>
            </div>
            ${choixCarte.message ? `<p class="text-[10px] font-black text-amber-400">⚠️ ${echapper(choixCarte.message)}</p>` : ''}
            ${perso ? htmlCarteSurMesure(code) : htmlCatalogueCartes()}
        </div>`;
}

function renderTirages() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;

    const codes = Object.keys(tirages.cartes || {});
    const lignes = codes.map(code => {
        const t = tirages.cartes[code];
        const resume = resumeTirage(t);
        return `
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-2 flex items-center gap-2">
                <span class="shrink-0 whitespace-nowrap font-black text-white text-[11px]">${echapper(libelleCode(code))}</span>
                <div class="flex-1 min-w-0">
                    <div class="text-xs font-black text-blue-300">${echapper(resume.phrase)}</div>
                    <div class="text-[10px] text-slate-500 truncate">${echapper(resume.organisation)} · ${echapper(resume.espace)}</div>
                </div>
                <button onclick="window.danseProfRelancer('${echapper(code)}')" class="bg-slate-700 px-2 py-1 rounded-lg text-xs font-black text-white active:scale-95">🔄</button>
                <button onclick="window.danseProfSupprimerTirage('${echapper(code)}')" class="bg-red-700 px-2 py-1 rounded-lg text-xs font-black text-white active:scale-95">✖</button>
            </div>`;
    }).join('') || '<p class="text-xs text-slate-500">Aucun tirage enregistré.</p>';

    const groupes = Object.entries(tirages.groupes || {})
        .map(([id, g]) => htmlGroupeCarte(id, g, codeVersEleve()))
        .join('') || '<p class="text-xs text-slate-500">Aucun groupe constitué pour cette classe.</p>';

    el.innerHTML = `
        ${htmlChoixCarte()}
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
            <div>
                <p class="text-xs font-bold text-slate-400 uppercase mb-1">Groupes de passage (${config?.groupeMin || 3} à ${config?.groupeMax || 6} codes)</p>
                <div class="flex gap-2">
                    <input id="danse-groupe-codes" placeholder="ex: 1234, 5678, 9012"
                           class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-xs font-bold text-white">
                    <button onclick="window.danseProfCreerGroupe()" class="bg-emerald-600 px-3 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Groupe</button>
                </div>
                <p class="text-[10px] text-slate-500 font-bold mt-1">
                    Une carte différente par danseur + 1 procédé (DÉCALAGE, CANON, UNISSON, VAGUE, MIROIR).
                    Chaque ligne d'un groupe affiche : D = ordre · 👤 code élève = numéro personnel · 🎴 A…AD = carte (ou SUR MESURE).
                </p>
            </div>
            <div class="space-y-2">${groupes}</div>
            <details class="border-t border-slate-700 pt-2">
                <summary class="cursor-pointer text-[11px] font-black text-slate-400 uppercase">Cartes individuelles (anciennes données, ${codes.length})</summary>
                <div class="flex gap-2 my-2">
                    <input id="danse-tirage-code" placeholder="Code" inputmode="numeric"
                           class="w-24 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white">
                    <button onclick="window.danseProfTirerPourCode()" class="flex-1 bg-blue-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">🎲 Tirer une carte</button>
                    <button onclick="window.danseProfToutRelancer()" class="bg-slate-700 px-3 py-2 rounded-xl font-black text-xs text-white active:scale-95">♻️ Tous</button>
                </div>
                <div class="space-y-1">${lignes}</div>
            </details>
            <button onclick="window.danseProfViderTirages()" class="w-full bg-red-800 py-2 rounded-xl font-black text-xs text-white active:scale-95">🧹 Nouvelle séance : vider les groupes et les cartes</button>
        </div>
    `;
}

async function enregistrerTiragesMaj(nouveaux) {
    const patch = diffTirages(tirages, nouveaux);
    patch.maj = Date.now();
    try {
        await majTiragesCible(classeCourante, patch);
        tirages = normaliserTirages(nouveaux);
        afficherInterface();
    } catch (err) {
        console.error('[danse] Sauvegarde des tirages impossible :', err);
        alert('❌ Sauvegarde des tirages impossible.');
    }
}

async function relireTirages() {
    tirages = normaliserTirages(await getDanseTiragesSnapshot(classeCourante));
    afficherInterface();
}

window.danseProfTirerPourCode = async function () {
    const input = document.getElementById('danse-tirage-code');
    const code = (input?.value || '').trim();
    if (!code) { alert('Saisis un code élève.'); return; }
    const tirage = construireTirage({ tailleTrio: 1, exclues: [] });
    try {
        await enregistrerTirageCode(classeCourante, code, tirage, config?.seance || 1);
        await relireTirages();
    } catch (err) {
        console.error('[danse] Tirage impossible :', err);
        alert('❌ Tirage impossible.');
    }
};

window.danseProfRelancer = async function (code) {
    const tirage = construireTirage({ tailleTrio: 1, exclues: [] });
    try {
        await enregistrerTirageCode(classeCourante, code, tirage, config?.seance || 1);
        await relireTirages();
    } catch (err) {
        console.error('[danse] Relance impossible :', err);
    }
};

window.danseProfSupprimerTirage = async function (code) {
    const cartes = { ...tirages.cartes };
    delete cartes[String(code)];
    await enregistrerTiragesMaj({ ...tirages, cartes });
};

window.danseProfToutRelancer = async function () {
    if (!confirm('Relancer un nouveau tirage pour tous les codes déjà tirés ?')) return;
    const codes = Object.keys(tirages.cartes || {});
    if (!codes.length) return;
    const cartes = {};
    const utilisees = [];
    codes.forEach(code => {
        const t = construireTirage({ tailleTrio: 1, exclues: utilisees });
        utilisees.push(...t.cartes);
        cartes[code] = t;
    });
    await enregistrerTiragesMaj({ ...tirages, cartes });
};

window.danseProfViderTirages = async function () {
    if (!confirm('Vider tous les groupes et toutes les cartes de la classe ?')) return;
    try {
        // Suppression atomique des deux sous-arbres (sans réécrire le nœud entier).
        await majTiragesCible(classeCourante, {
            maj: Date.now(),
            seance: config?.seance || 1,
            cartes: null,
            groupes: null
        });
        tirages = normaliserTirages({ seance: config?.seance || 1, cartes: {}, groupes: {} });
        afficherInterface();
    } catch (err) {
        console.error('[danse] Vidage impossible :', err);
        alert('❌ Vidage impossible.');
    }
};

// Composition d'un groupe par le professeur (codes séparés par , ; ou espace).
window.danseProfCreerGroupe = async function () {
    const input = document.getElementById('danse-groupe-codes');
    const codes = (input?.value || '').split(/[,;\s]+/).map(c => c.trim()).filter(Boolean);
    const min = Number(config?.groupeMin) || 3;
    const max = Number(config?.groupeMax) || 6;

    const resultat = composerGroupe(tirages, codes, {
        min,
        max,
        soloAutorise: config?.soloAutorise !== false
    });
    if (resultat.erreur) { alert(resultat.erreur); return; }

    try {
        tirages = await enregistrerGroupe(classeCourante, resultat.id, resultat.groupe, config?.seance || 1);
        if (input) input.value = '';
        afficherInterface();
    } catch (err) {
        console.error('[danse] Création du groupe impossible :', err);
        alert('❌ Création du groupe impossible.');
    }
};

window.danseProfRenommerGroupe = async function (groupeId, label) {
    const groupe = tirages.groupes?.[groupeId];
    if (!groupe) return;
    await enregistrerTiragesMaj(majGroupe(tirages, groupeId, { label: String(label || '').trim() || groupe.label }));
};

window.danseProfSupprimerGroupe = async function (groupeId) {
    if (!confirm('Supprimer ce groupe ? Ses cartes redeviennent disponibles.')) return;
    await enregistrerTiragesMaj(supprimerGroupe(tirages, groupeId));
};

window.danseProfAjouterMembre = async function (groupeId) {
    const input = document.getElementById(`danse-groupe-${groupeId}-code`);
    const code = (input?.value || '').trim();
    if (!code) return;

    const avant = tirages.groupes?.[groupeId]?.codes?.length || 0;
    const maj = ajouterMembreGroupe(tirages, groupeId, code, { max: Number(config?.groupeMax) || 6 });
    const apres = maj.groupes?.[groupeId]?.codes?.length || 0;
    if (apres === avant) {
        alert('Membre non ajouté : code déjà présent, déjà dans un autre groupe, ou groupe complet.');
        return;
    }
    await enregistrerTiragesMaj(maj);
};

window.danseProfRetirerMembre = async function (groupeId, code) {
    await enregistrerTiragesMaj(retirerMembreGroupe(tirages, groupeId, code));
};

// 🔄 Tire une autre carte au hasard pour le danseur à cette place.
window.danseProfChangerCarte = async function (groupeId, index) {
    await enregistrerTiragesMaj(remplacerCarteAleatoire(tirages, groupeId, index));
};

// Ouvre le panneau d'affectation pour un danseur (place dans le groupe).
window.danseProfChoisirCarte = function (groupeId, index) {
    const groupe = tirages.groupes?.[groupeId];
    const place = Number(index);
    if (!groupe || !Number.isInteger(place) || place < 0 || place >= groupe.codes.length) return;
    choixCarte = {
        groupeId,
        index: place,
        sousOnglet: 'catalogue',
        perso: valeursPersoInitiales(groupe, place),
        message: ''
    };
    afficherInterface();
};

window.danseProfSousOnglet = function (id) {
    if (!choixCarte) return;
    choixCarte.sousOnglet = id === 'perso' ? 'perso' : 'catalogue';
    choixCarte.message = '';
    afficherInterface();
};

window.danseProfPerso = function (champ, valeur) {
    if (!choixCarte) return;
    choixCarte.perso = { ...choixCarte.perso, [champ]: String(valeur || '') };
    choixCarte.message = '';
    afficherInterface();
};

window.danseProfAnnulerChoix = function () {
    choixCarte = null;
    afficherInterface();
};

// Affecte la carte choisie (numéro du catalogue ou carte sur mesure).
async function affecterCarteChoisie(ref) {
    if (!choixCarte) return;
    const resultat = affecterCarteGroupe(tirages, choixCarte.groupeId, choixCarte.index, ref);
    if (resultat.erreur) {
        choixCarte.message = resultat.erreur;
        afficherInterface();
        return;
    }
    choixCarte = null;
    await enregistrerTiragesMaj(resultat.tirages);
}

window.danseProfAffecterCarte = function (numero) {
    affecterCarteChoisie(Number(numero)).catch(err => {
        console.error('[danse] Affectation impossible :', err);
        alert('❌ Affectation impossible.');
    });
};

window.danseProfAffecterCartePerso = function () {
    if (!choixCarte) return;
    affecterCarteChoisie(carteDepuisPerso(choixCarte.perso)).catch(err => {
        console.error('[danse] Affectation impossible :', err);
        alert('❌ Affectation impossible.');
    });
};

window.danseProfRelancerCartes = async function (groupeId) {
    await enregistrerTiragesMaj(retirerCartesGroupe(tirages, groupeId));
};

window.danseProfRelancerProcede = async function (groupeId) {
    await enregistrerTiragesMaj(tirerProcedeGroupe(tirages, groupeId));
};

// ============================================================
// ONGLET SÉANCE (suivi temps réel + validation du verrou prof)
// ============================================================
function tentativesParCode() {
    const parCode = {};
    Object.entries(tentatives || {}).forEach(([cle, t]) => {
        if (!t || t.code === undefined || t.code === null) return;
        const code = String(t.code);
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push({ cle, ...t });
    });
    return parCode;
}

// Index code -> { place, carte } pour l'onglet Séance : le professeur voit la
// carte de chaque élève à côté de son nom pendant la séance.
function planParCode() {
    const plan = {};
    Object.values(tirages.groupes || {}).forEach(g => {
        pairesCodeCarte(g).forEach(p => {
            if (p.code) plan[p.code] = p;
        });
    });
    return plan;
}

function renderSeance() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;

    const listeContrats = contrats();
    const mapCodes = codeVersEleve();
    const parCode = tentativesParCode();
    const plan = planParCode();
    const enAttente = Object.values(parCode).flat()
        .filter(t => t.valide && t.valideParProf === false)
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    const attenteHtml = enAttente.length ? enAttente.map(t => {
        const eleve = mapCodes[String(t.code)];
        return `
            <div class="bg-slate-900 border border-amber-600 rounded-xl p-2 flex items-center gap-2">
                <div class="flex-1 min-w-0">
                    <div class="text-xs font-black text-white truncate">
                        ${eleve ? `${echapper(eleve.prenom)} ${echapper(eleve.nom)}` : echapper(libelleCode(t.code))}
                    </div>
                    <div class="text-[10px] text-slate-400">
                        ${echapper(libelleDepuisId(t.contrat))}${t.contratAnnonce ? ` (annoncé : ${echapper(libelleDepuisId(t.contratAnnonce))})` : ''} · score ${t.scoreParlant ?? '—'}
                    </div>
                </div>
                <button onclick="window.danseProfValider('${t.cle}')" class="bg-emerald-600 px-3 py-1.5 rounded-lg font-black text-[11px] text-white active:scale-95">✅ Valider</button>
            </div>`;
    }).join('') : '<p class="text-xs text-slate-500">Aucune validation en attente.</p>';

    const eleves = getExistingEleves(classeCourante) || [];
    const seance = seanceCourante();
    const nbAutoeval = eleves.filter(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        return code && niveauDuCode(code);
    }).length;

    const cartes = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code ? (parCode[code] || []) : [];
        const niveau = code ? niveauDuCode(code) : null;
        const precedent = code ? niveauPrecedent(code) : null;
        const autoSeance = code ? contratDepuisAutoeval(autoevalDeSeance(autoevals, code, seance), listeContrats) : null;
        const prochain = niveau
            ? listeContrats[Math.min(niveau.index + 1, listeContrats.length - 1)]
            : contratSuivant(evs, listeContrats, { verrouProf: !!config?.validationProfRequise });
        const dernieres = evs.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 2);
        const paire = code ? plan[code] : null;
        const source = niveau ? (niveau.autoeval.source === 'juge' ? '⚖️ juge' : '🪞 élève') : '—';

        return `
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-2">
                <div class="flex items-center gap-2">
                    <div class="flex-1 min-w-0">
                        <div class="text-xs font-black text-white truncate">${echapper(e.prenom)} ${echapper(e.nom)}</div>
                        <div class="text-[10px] text-slate-500">
                            <span class="whitespace-nowrap">${code != null ? echapper(libelleCode(code)) : '—'}</span>${paire && paire.carte
                                ? ` · ${echapper(libellePlace(paire.index))} · <span class="text-slate-300 font-black">${echapper(libelleCarte(paire.carte))}</span>`
                                : ''}
                        </div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-black"
                          style="background:${niveau ? niveau.couleur : '#334155'}; color:${texteSurFond(niveau ? niveau.couleur : '#334155')}">
                        ${niveau ? echapper(`${niveau.label}${niveau.suffixe}`) : 'aucun'}
                    </span>
                </div>
                <div class="text-[10px] font-bold mt-1 ${niveau ? 'text-slate-300' : 'text-amber-400'}">
                    🪞 Séance ${seance} : ${autoSeance ? echapper(libelleContrat(autoSeance.contrat)) : 'pas encore auto-évalué'}
                    ${niveau ? `<span class="text-slate-500">(${source})</span>` : ''}
                    ${precedent ? `<span class="text-slate-500"> · ↩︎ ${echapper(libelleContrat(precedent.contrat))}</span>` : ''}
                </div>
                <div class="text-[10px] text-slate-400 mt-1">
                    À viser : ${prochain ? `${echapper(libelleContrat(infoContrat(prochain, listeContrats)))} — ${echapper(prochain.titre || '')}` : '—'}
                </div>
                <div class="text-[10px] text-slate-500 mt-1">
                    ${dernieres.length
                        ? `Juge : ${dernieres.map(t2 => `${t2.scoreParlant ?? '—'} ${t2.valide ? '✅' : '🔁'}${t2.valideParProf === false ? '⏳' : ''}`).join(' · ')}`
                        : 'aucune observation'}
                </div>
            </div>`;
    }).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
            <div class="flex justify-between items-center">
                <p class="text-xs font-black text-amber-400 uppercase">🔒 Validations en attente (${enAttente.length})</p>
                <button onclick="window.danseProfExcel()" class="bg-emerald-600 px-3 py-1.5 rounded-xl font-black text-[11px] text-white active:scale-95">📥 Export Excel</button>
            </div>
            <div class="space-y-1">${attenteHtml}</div>
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex justify-between items-baseline flex-wrap gap-1 mb-2">
                <p class="text-xs font-black text-blue-400 uppercase">👥 Suivi des danseurs (${eleves.length})</p>
                <p class="text-[10px] font-bold text-slate-400">🪞 ${nbAutoeval}/${eleves.length} niveau(x) auto-évalué(s) · séance ${seance}</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${cartes || '<p class="text-xs text-slate-500">Aucun élève dans cette classe.</p>'}</div>
        </div>
    `;
}

window.danseProfValider = async function (cle) {
    try {
        await validerTentativeDanse(classeCourante, cle, true);
        alert('✅ Passage validé.');
    } catch (err) {
        console.error('[danse] Validation impossible :', err);
        alert('❌ Validation impossible.');
    }
};

window.danseProfExcel = function () {
    exporterDanseExcel(classeCourante).catch(err => {
        console.error('[danse] Export Excel impossible :', err);
        alert('❌ Export Excel impossible.');
    });
};

// ============================================================
// ONGLET SÉQUENCE (progression multi-séances)
// ============================================================
function renderSequence() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;

    const listeContrats = contrats();
    const eleves = getExistingEleves(classeCourante) || [];
    const parCode = tentativesParCode();
    const seance = seanceCourante();

    // La progression officielle est l'auto-évaluation ; le contrat atteint au
    // score du juge ne sert que de repli (élève jamais auto-évalué).
    const badges = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code ? (parCode[code] || []) : [];
        const niveau = code ? niveauDuCode(code) : null;
        return {
            eleve: e,
            badge: niveau || contratAtteint(tentativesValides(evs), listeContrats),
            evs,
            autoeval: code ? autoevalsDuCode(autoevals, code) : []
        };
    });

    const parCouleur = {};
    ['Jaune', 'Vert', 'Bleu', 'Rouge', 'Noir'].forEach(c => { parCouleur[c] = 0; });
    badges.forEach(b => {
        const label = b.badge?.contrat?.label;
        if (label) parCouleur[label] = (parCouleur[label] || 0) + 1;
    });

    const couleursHtml = Object.entries(parCouleur).map(([label, nb]) => {
        const c = listeContrats.find(x => x.label === label);
        return `
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-2 text-center">
                <div class="text-2xl font-black" style="color:${c?.couleur || '#64748b'}">${nb}</div>
                <div class="text-[10px] font-black text-slate-400 uppercase">${echapper(label)}</div>
            </div>`;
    }).join('');

    const statsContrats = listeContrats.map(c => {
        const evs = Object.values(parCode).flat().filter(t => t.contrat === c.id);
        const valides = evs.filter(t => t.valide).length;
        const taux = evs.length ? Math.round((valides / evs.length) * 100) : 0;
        return `
            <div class="flex items-center gap-2">
                <span class="w-16 text-[10px] font-black text-white">${echapper(c.label)} ${c.numero}</span>
                <div class="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden">
                    <div class="h-full" style="width:${taux}%; background:${c.couleur}"></div>
                </div>
                <span class="w-20 text-right text-[10px] text-slate-400">${valides}/${evs.length} (${taux}%)</span>
            </div>`;
    }).join('');

    const sansAutoeval = badges.filter(b => !b.autoeval.length).length;
    const autoSeance = badges.filter(b => b.autoeval.some(a => a.seance === seance)).length;
    const ajustes = badges.filter(b => b.autoeval.some(a => a.source === 'juge')).length;

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-3">
            <p class="text-xs font-black text-blue-400 uppercase">🪞 Répartition des niveaux auto-déclarés</p>
            <div class="grid grid-cols-5 gap-2">${couleursHtml}</div>
            <p class="text-[11px] text-slate-400">
                ${sansAutoeval} élève(s) sans auto-évaluation · ${autoSeance}/${eleves.length} ont déclaré leur niveau en séance ${seance}
                · ${ajustes} niveau(x) confirmé(s) ou ajusté(s) par un juge · ${eleves.length} élève(s) au total
            </p>
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-2">
            <p class="text-xs font-black text-emerald-400 uppercase">Observations du juge — réussite par contrat (indicatif)</p>
            ${statsContrats}
        </div>
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="grid grid-cols-2 gap-2">
                <button onclick="window.danseProfExcel()" class="bg-emerald-600 py-3 rounded-2xl font-black text-xs text-white active:scale-95">📥 Export Excel</button>
                <button onclick="window.danseProfArchiver()" class="bg-blue-600 py-3 rounded-2xl font-black text-xs text-white active:scale-95">🗄️ Archiver (Grist)</button>
            </div>
        </div>
    `;
}

window.danseProfArchiver = function () {
    archiverDanse(classeCourante).catch(err => {
        console.error('[danse] Archivage impossible :', err);
        alert('❌ Archivage impossible.');
    });
};

// ============================================================
// ONGLET MUSIQUES (boîte à musiques : URL YouTube des groupes)
// ============================================================
// Non personnel : URL YouTube + label du groupe + horodatage. Le professeur
// ouvre un lien dans un nouvel onglet ; l'iPad branché sur l'enceinte Bluetooth
// enchaîne la lecture.
function renderMusiques() {
    const el = document.getElementById('danse-onglet-content');
    if (!el) return;

    const entrees = Object.entries(musiques || {})
        .map(([cle, m]) => ({ cle, ...(m && typeof m === 'object' ? m : {}) }))
        .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

    const lignes = entrees.length
        ? entrees.map(m => {
            const heure = Number(m.timestamp)
                ? new Date(Number(m.timestamp)).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
                : '';
            const url = String(m.url || '');
            return `
                <div class="bg-slate-900 border border-slate-700 rounded-xl p-3 flex items-center gap-2 flex-wrap">
                    <div class="flex-1 min-w-0">
                        <div class="text-xs font-black text-white break-all">${echapper(url)}</div>
                        <div class="text-[10px] font-bold text-slate-400 mt-0.5">👥 ${echapper(m.groupe || '—')}${heure ? ` · ${echapper(heure)}` : ''}</div>
                    </div>
                    <a href="${echapper(url)}" target="_blank" rel="noopener noreferrer"
                       class="bg-rose-600 px-3 py-2 rounded-xl font-black text-xs text-white active:scale-95">▶️ Ouvrir</a>
                    <button onclick="window.danseProfSupprimerMusique('${echapper(m.cle)}')"
                            class="bg-slate-700 px-3 py-2 rounded-xl font-black text-xs text-white active:scale-95">🗑️</button>
                </div>`;
        }).join('')
        : '<p class="text-xs text-slate-500">Aucune musique déposée pour le moment.</p>';

    el.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700 space-y-2">
            <div class="flex items-center justify-between">
                <p class="text-xs font-black text-rose-400 uppercase">🎵 Musiques des groupes (${entrees.length})</p>
                ${entrees.length ? `<button onclick="window.danseProfViderMusiques()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-[11px] text-white active:scale-95">Tout vider</button>` : ''}
            </div>
            <p class="text-[11px] text-slate-400">Les groupes déposent l'URL depuis leur iPad. Ouvre un lien : la vidéo se lit sur l'enceinte Bluetooth.</p>
            ${lignes}
        </div>
    `;
}

window.danseProfSupprimerMusique = async function (cle) {
    try {
        await supprimerDanseMusique(classeCourante, cle);
    } catch (err) {
        console.error('[danse] Suppression impossible :', err);
        alert('❌ Suppression impossible.');
    }
};

window.danseProfViderMusiques = async function () {
    const entrees = Object.keys(musiques || {});
    if (!entrees.length) return;
    if (!confirm(`Retirer les ${entrees.length} musique(s) ?`)) return;
    for (const cle of entrees) {
        try { await supprimerDanseMusique(classeCourante, cle); }
        catch (err) { console.error('[danse] Suppression impossible :', err); }
    }
};

// ============================================================
// TRANSMISSION AUX IPADS
// ============================================================
export async function transmettreDanse(classe) {
    const cible = classe || classeCourante;
    if (!cible) throw new Error('Aucune classe sélectionnée.');
    const donnees = config ? { ...config } : construireConfigDanseDefaut();
    await setDanseConfig(cible, donnees);
    await publierActiviteDanse(cible);
    await publierClassesActives(cible);
    return donnees;
}

window.danseProfTransmettre = async function () {
    try {
        await transmettreDanse(classeCourante);
        alert('✅ Configuration Danse transmise aux iPads !\nLes élèves peuvent entrer leur numéro personnel.');
    } catch (err) {
        console.error('[danse] Transmission impossible :', err);
        alert('❌ Transmission impossible.\nVérifie la connexion (F12 pour le détail).');
    }
};

// ============================================================
// ENREGISTREMENT DU MODULE
// ============================================================
export function registerDanseModule() {
    return {
        id: 'danse',
        label: `${EMOJI_DANSE} Danse — La Phrase`,
        icon: EMOJI_DANSE,
        initProf: initDanseProf,
        initKiosk: (classe) => import('./danse-kiosk.js').then(m => m.initDanseKiosk(classe)),
        transmettre: (classe) => transmettreDanse(classe),
        isDefault: false
    };
}

registerModule(registerDanseModule());
