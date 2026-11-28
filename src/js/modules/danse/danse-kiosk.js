// src/js/modules/danse/danse-kiosk.js
// Kiosk élève du module Danse « La Phrase ».
// Flux : numéro personnel -> groupe (3 à 6) -> roue du destin (1 seul tirage)
//        -> rôle -> écran.
//   🕺 Danseur     : les cartes du groupe, le procédé, sa carte.
//   ⚖️ Juge        : grille d'observation (4 indicateurs × 2 passages) -> relais.
//   👁️ Observateur : fiche de rôle complète (grille, profils, conseils).
// 100 % anonyme côté Firebase (codes uniquement). Aucune donnée nominative.
//
// Modes de contrat :
//   - « à par défaut » (modeDefaut: 'individuel') : le danseur tente le contrat
//     suivant sans attendre le professeur ;
//   - « verrou prof » (validationProfRequise: true) : la tentative est marquée
//     `valideParProf: false` et n'est entérinée que par le professeur.

import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';
import { getExistingEleves } from '../../services/admin-service.js';
import { listenDanseConfig, listenDanseTentatives, listenDanseTirages, addDanseTentative, getDanseTiragesSnapshot } from './danse-firebase.js';
import {
    normaliserTirages,
    groupeDeCode,
    cartesLibres,
    composerGroupe,
    enregistrerGroupe
} from './danse-tirages.js';
import {
    construireConfigDanseDefaut,
    EMOJI_DANSE,
    EMOJI_DANSEUR,
    GRILLE_OBSERVATEUR,
    CONSEILS,
    PROFILS,
    REGLE_D_OR,
    MEMO_CYCLE,
    EXIGENCES,
    CARTES_ESPACE,
    COULEUR_VITESSE,
    COULEUR_VITESSE_DEFAUT
} from './danse-config.js';
import {
    evaluerContratDanse,
    contratSuivant,
    deduireScores,
    profilDuGroupe,
    conseilPrioritaire,
    lignesCarte,
    resoudreCarte,
    libelleCarte,
    libelleCode,
    libellePlace,
    libelleCarteLongue,
    signatureCarte,
    pairesCodeCarte,
    texteSurFond,
    STYLE_BADGE_CODE,
    genererProcede
} from './danse-core.js';
import { ouvrirRoueDuDestin, jouerFanfare, lancerFeuxArtifice, fermerAudio } from './danse-roue.js';

const VERSION_TIRAGE = 'v2';

let container = null;
let classe = '';
let config = construireConfigDanseDefaut();
let tentatives = {};
let unsubConfig = null;
let unsubTentatives = null;
let unsubTirages = null;

let codeDanseur = '';
let codeJuge = '';
let codeCible = '';
let groupeCourant = null;
let tiragesCourants = normaliserTirages({});
let codesSaisis = [];
let erreurComposition = '';
let roleChoisi = '';
// Écran affiché : sert à rafraîchir Rôles/Danseur quand le prof modifie les cartes.
let ecranCourant = '';
let passageActif = 1;
let notes = { 1: {}, 2: {} };
let declarees = { 1: {}, 2: {} };
let conseilChoisi = '';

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

function contratsDanseur() {
    const role = (config.roles || []).find(r => r.id === 'danseur');
    return (role?.contrats || []).filter(c => c && c.id);
}

function roleActif(id) {
    const role = (config.roles || []).find(r => r.id === id);
    return !role || role.actif !== false;
}

function tentativesDuCode(code) {
    return Object.entries(tentatives || {})
        .map(([cle, valeur]) => ({ cle, ...valeur }))
        .filter(t => t && t.code !== undefined && String(t.code) === String(code));
}

function contratDuCode(code) {
    const contrats = contratsDanseur();
    if (!contrats.length) return null;
    return contratSuivant(tentativesDuCode(code), contrats, {
        verrouProf: !!config.validationProfRequise
    }) || contrats[0];
}

function codeExiste(code) {
    const eleves = getExistingEleves(classe) || [];
    if (!eleves.length) return true; // classe non synchronisée : on reste permissif
    return eleves.some(e => e.codeAutoEval !== undefined
        && e.codeAutoEval !== null
        && String(e.codeAutoEval) === String(code));
}

// ============================================================
// INITIALISATION / NETTOYAGE
// ============================================================
export function initDanseKiosk(classeKiosk) {
    container = document.getElementById('danse-module');
    if (!container) {
        console.error('[danse] Conteneur danse-module introuvable');
        return;
    }
    classe = classeKiosk;
    codeDanseur = '';
    codeJuge = '';
    codeCible = '';
    roleChoisi = '';
    groupeCourant = null;
    tiragesCourants = normaliserTirages({});
    codesSaisis = [];
    erreurComposition = '';
    passageActif = 1;
    notes = { 1: {}, 2: {} };
    declarees = { 1: {}, 2: {} };
    conseilChoisi = '';
    ecranCourant = '';

    cleanupDanseKiosk(false);

    unsubConfig = listenDanseConfig(classe, (data) => {
        config = (data && data.roles && data.roles.length) ? data : construireConfigDanseDefaut();
        if (!codeDanseur) afficherSaisieCode();
    });
    unsubTentatives = listenDanseTentatives(classe, (data) => {
        tentatives = data || {};
    });
    unsubTirages = listenDanseTirages(classe, (data) => rafraichirTirages(data));

    afficherSaisieCode();
}

// Le professeur peut réaffecter une carte en direct : on suit les tirages.
// On ne re-rend que les écrans en lecture (Rôles, Danseur) pour ne jamais
// perdre une saisie en cours (composition, grille du juge, observateur).
function rafraichirTirages(data) {
    tiragesCourants = normaliserTirages(data);
    if (!codeDanseur) return;

    const groupe = groupeDeCode(tiragesCourants, codeDanseur);
    if (!groupe) {
        groupeCourant = null;
        if (ecranCourant === 'roles' || ecranCourant === 'danseur') afficherMenuRoles();
        return;
    }

    const avant = JSON.stringify(groupeCourant?.cartes || []);
    groupeCourant = groupe;
    if (avant === JSON.stringify(groupe.cartes || [])) return;

    if (ecranCourant === 'roles') afficherMenuRoles();
    else if (ecranCourant === 'danseur') afficherDanseur();
}

export function cleanupDanseKiosk(vider = true) {
    if (typeof unsubConfig === 'function') { unsubConfig(); unsubConfig = null; }
    if (typeof unsubTentatives === 'function') { unsubTentatives(); unsubTentatives = null; }
    if (typeof unsubTirages === 'function') { unsubTirages(); unsubTirages = null; }
    fermerAudio();
    if (vider && container) container.innerHTML = '';
}

// ============================================================
// ÉCRAN 1 — SAISIE DU CODE PERSONNEL
// ============================================================
function afficherSaisieCode(erreur = '') {
    if (!container) return;
    ecranCourant = 'code';
    afficherPaveCode(container, {
        titre: 'Entre ton code personnel',
        sousTitre: 'Danse 5e — La Phrase',
        emoji: EMOJI_DANSE,
        maxLength: 4,
        prefixe: 'danse',
        erreur,
        onValider: (code) => {
            if (!codeExiste(code)) {
                afficherSaisieCode(`Code inconnu (${echapper(code)}). Vérifie ton numéro.`);
                return;
            }
            codeDanseur = code;
            demarrerParcours();
        }
    });
}

// ============================================================
// ÉCRAN 2 — LE GROUPE : COMPOSITION PUIS ROUE DU DESTIN
// ============================================================
function cleTirageVu() {
    return `eps_arena_danse_tirage_${VERSION_TIRAGE}_${classe}`;
}

function tirageDejaVu(code) {
    try {
        const vues = JSON.parse(localStorage.getItem(cleTirageVu()) || '[]');
        return Array.isArray(vues) && vues.includes(String(code));
    } catch (e) {
        return false;
    }
}

function marquerTirageVu(code) {
    try {
        const vues = JSON.parse(localStorage.getItem(cleTirageVu()) || '[]');
        const liste = Array.isArray(vues) ? vues : [];
        if (!liste.includes(String(code))) liste.push(String(code));
        localStorage.setItem(cleTirageVu(), JSON.stringify(liste));
    } catch (e) { /* stockage indisponible : la roue sera rejouée */ }
}

// Lit une fois les tirages de la classe (cache local pour les écrans suivants).
async function chargerTirages() {
    try {
        tiragesCourants = normaliserTirages(await getDanseTiragesSnapshot(classe));
    } catch (err) {
        console.warn('[danse] Tirages indisponibles :', err);
        tiragesCourants = normaliserTirages({});
    }
    return tiragesCourants;
}

// Cartes du groupe (objets complets), dans l'ordre des codes.
function cartesDuGroupe(groupe) {
    return (groupe?.cartes || []).map(ref => resoudreCarte(ref)).filter(Boolean);
}

// Secteurs de la roue = cartes libres de la classe + cartes déjà attribuées
// au groupe (la cible doit toujours être sur la roue).
function secteursRoue(groupe) {
    const libres = cartesLibres(tiragesCourants).map(n => resoudreCarte(n)).filter(Boolean);
    const secteurs = libres.slice();
    cartesDuGroupe(groupe).forEach(c => {
        if (!secteurs.includes(c)) secteurs.push(c);
    });
    return secteurs.length >= 2 ? secteurs : cartesDuGroupe(groupe);
}

/**
 * Ouvre la roue du groupe. Un seul geste suffit : les cartes du groupe sont
 * révélées une par une, puis on entre dans le parcours.
 */
function lancerRoue(groupe, onTermine) {
    const paires = pairesCodeCarte(groupe).filter(p => p.carte);
    const revelees = paires.map(p => p.carte);
    if (!revelees.length) { onTermine(); return; }
    if (config.miseEnScene === false) { onTermine(); return; }

    // La roue s'arrête sur LA carte du danseur qui tient l'iPad.
    const maPaire = paires.find(p => p.code === String(codeDanseur)) || paires[0];
    const maCarte = maPaire.carte || revelees[0];

    marquerTirageVu(codeDanseur);
    ouvrirRoueDuDestin({
        cartes: secteursRoue(groupe),
        carteCible: maCarte,
        cartesRevelees: revelees,
        paires,
        titre: 'La roue du groupe',
        sousTitre: `Groupe de ${(groupe.codes || []).length} — glisse la roue du doigt`,
        onTermine: () => onTermine()
    });
}

// Entrée dans le parcours : groupe existant -> roue -> rôles, sinon composition.
async function demarrerParcours() {
    await chargerTirages();
    const groupe = groupeDeCode(tiragesCourants, codeDanseur);

    if (!groupe) {
        groupeCourant = null;
        afficherCompositionGroupe();
        return;
    }

    groupeCourant = groupe;
    if (config.miseEnScene !== false && !tirageDejaVu(codeDanseur)) {
        lancerRoue(groupe, () => afficherMenuRoles());
        return;
    }
    afficherMenuRoles();
}

// ============================================================
// ÉCRAN 2 bis — COMPOSITION DU GROUPE (3 à 6 codes)
// ============================================================
function bornesGroupe() {
    const min = Math.max(1, Number(config.groupeMin) || 3);
    const max = Math.max(min, Number(config.groupeMax) || 6);
    return { min: Math.min(6, min), max: Math.min(6, max) };
}

function afficherCompositionGroupe() {
    if (!container) return;
    ecranCourant = 'composition';

    const { min, max } = bornesGroupe();
    const soloAutorise = config.soloAutorise !== false;

    if (config.compositionEleve === false) {
        container.innerHTML = `
            <div class="text-center space-y-2">
                <div class="text-5xl">👥</div>
                <h2 class="font-black text-white text-lg uppercase">Groupe en attente</h2>
                <p class="text-sm text-slate-400 font-bold">
                    C'est le professeur qui compose les groupes. Attends son signal, puis reviens avec ton code.
                </p>
            </div>
            <button onclick="window.danseQuitter()" class="w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de code</button>
        `;
        return;
    }

    const total = 1 + codesSaisis.length;
    const peutComposer = total >= min && total <= max;
    const membres = [`<span class="px-3 py-1 rounded-xl bg-emerald-600 text-white font-black text-sm">${echapper(codeDanseur)} (toi)</span>`]
        .concat(codesSaisis.map(c => `
            <button onclick="window.danseComposerRetirer('${echapper(c)}')"
                    class="px-3 py-1 rounded-xl bg-slate-700 text-white font-black text-sm active:scale-95">
                ${echapper(c)} ✖
            </button>`))
        .join('');

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-emerald-400 uppercase text-sm">👥 Notre groupe</h2>
            <button onclick="window.danseQuitter()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Code</button>
        </div>
        <div class="bg-slate-800 border-2 border-emerald-500 rounded-2xl p-3 space-y-2">
            <p class="text-xs font-black text-white uppercase">Composez votre groupe</p>
            <p class="text-[11px] text-slate-400 font-bold">
                Ajoutez les codes de vos camarades : <span class="text-white">${min} à ${max} danseurs</span>.
                Chacun aura une carte différente et la roue tournera une seule fois pour tout le groupe.
            </p>
            <div class="flex flex-wrap gap-1">${membres}</div>
            <div class="flex gap-2">
                <input id="danse-compo-input" type="text" inputmode="numeric" maxlength="4" placeholder="Code"
                       onkeydown="if(event.key==='Enter'){window.danseComposerAjouter();}"
                       class="w-24 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white text-center">
                <button onclick="window.danseComposerAjouter()"
                        class="flex-1 bg-blue-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Ajouter</button>
            </div>
            ${erreurComposition ? `<p class="text-[11px] font-black text-red-400">⚠️ ${echapper(erreurComposition)}</p>` : ''}
            <p class="text-[10px] text-slate-500 font-bold">${total}/${max} danseur(s)${total < min ? ` — encore ${min - total}` : ''}</p>
        </div>
        <button onclick="window.danseComposerValider()" ${peutComposer ? '' : 'disabled'}
                class="${peutComposer ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-700 border-slate-600 opacity-60'} w-full py-3 rounded-2xl font-black text-base text-white border-2 active:scale-95">
            🎡 Composer et tourner la roue
        </button>
        ${soloAutorise && min > 1 ? `
            <button onclick="window.danseComposerSolo()" class="w-full bg-slate-800 py-2 rounded-2xl font-black text-[11px] text-slate-300 active:scale-95">
                👤 Je danse seul(e) (sans groupe)
            </button>` : ''}
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-[11px] text-slate-400 font-bold">
                🛡️ Un code = un danseur. On n'écrit jamais son nom : seulement son numéro personnel.
            </p>
        </div>
    `;
}

function codeAjoutable(code) {
    const propre = String(code || '').trim();
    if (!/^\d{1,4}$/.test(propre)) return 'Code à chiffres uniquement (ex : 1234).';
    if (propre === String(codeDanseur)) return "C'est déjà toi.";
    if (codesSaisis.includes(propre)) return 'Ce code est déjà dans le groupe.';
    if (groupeDeCode(tiragesCourants, propre)) return 'Ce camarade a déjà son groupe.';
    if (!codeExiste(propre)) return `Code inconnu (${propre}).`;
    const { max } = bornesGroupe();
    if (1 + codesSaisis.length >= max) return `Le groupe est complet (${max} danseurs).`;
    return '';
}

window.danseComposerAjouter = function () {
    const input = document.getElementById('danse-compo-input');
    const code = (input?.value || '').trim();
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

window.danseComposerRetirer = function (code) {
    codesSaisis = codesSaisis.filter(c => c !== String(code));
    erreurComposition = '';
    afficherCompositionGroupe();
};

// Compose puis enregistre le groupe, puis lance la roue (un seul tirage).
async function composerEtTourner(solo = false) {
    const { min, max } = bornesGroupe();
    const codes = solo ? [codeDanseur] : [codeDanseur, ...codesSaisis];

    const resultat = composerGroupe(tiragesCourants, codes, {
        min,
        max,
        soloAutorise: config.soloAutorise !== false
    });

    if (resultat.erreur) {
        erreurComposition = resultat.erreur;
        afficherCompositionGroupe();
        return;
    }

    if (container) container.innerHTML = '<p class="text-slate-400 text-center font-bold">Le groupe est enregistré, la roue arrive…</p>';

    try {
        tiragesCourants = await enregistrerGroupe(classe, resultat.id, resultat.groupe, config.seance);
    } catch (err) {
        console.error('[danse] Enregistrement du groupe impossible :', err);
        erreurComposition = 'Enregistrement impossible : vérifie la connexion.';
        afficherCompositionGroupe();
        return;
    }

    groupeCourant = { id: resultat.id, ...resultat.groupe };
    codesSaisis = [];
    erreurComposition = '';
    lancerRoue(groupeCourant, () => afficherMenuRoles());
}

window.danseComposerValider = function () { composerEtTourner(false); };
window.danseComposerSolo = function () { composerEtTourner(true); };

// ============================================================
// ÉCRAN 3 — CHOIX DU RÔLE (+ récapitulatif du groupe)
// ============================================================
function afficherMenuRoles() {
    if (!container) return;
    ecranCourant = 'roles';

    const contrat = contratDuCode(codeDanseur);
    const bandeauContrat = contrat
        ? `<div class="rounded-2xl p-3 text-center font-black" style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
               ${contrat.emoji || EMOJI_DANSEUR} Contrat ${echapper(contrat.label)} ${contrat.numero} — ${echapper(contrat.titre || '')}
           </div>`
        : '';

    const cartes = [
        { id: 'danseur', emoji: EMOJI_DANSEUR, titre: 'Je danse', texte: 'Qui a quelle carte + le procédé', couleur: 'emerald' },
        { id: 'juge', emoji: '⚖️', titre: 'Je juge', texte: "Remplir la grille d'observation", couleur: 'blue' },
        { id: 'observateur', emoji: '👁️', titre: "J'observe", texte: 'Consulter la fiche de rôle', couleur: 'violet' }
    ].filter(c => roleActif(c.id));

    container.innerHTML = `
        ${bandeauContrat}
        ${htmlRecapGroupe(groupeCourant, { codeMoi: codeDanseur })}
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            ${cartes.map(c => `
                <button onclick="window.danseRole('${c.id}')"
                        class="bg-slate-800 border-2 border-slate-600 p-4 rounded-2xl text-center active:scale-95 transition-transform">
                    <div class="text-4xl mb-1">${c.emoji}</div>
                    <div class="font-black text-white text-lg">${c.titre}</div>
                    <div class="text-xs text-slate-400 font-bold mt-1">${c.texte}</div>
                </button>`).join('')}
        </div>
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-[11px] text-slate-400 font-bold">🛡️ Règle d'or</p>
            <p class="text-xs text-slate-300">${echapper(REGLE_D_OR)}</p>
        </div>
        <div class="grid grid-cols-1 gap-2">
            <button onclick="window.danseQuitter()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Changer de code</button>
        </div>
    `;
}

window.danseRole = function (role) {
    roleChoisi = role;
    if (role === 'danseur') afficherDanseur();
    else if (role === 'juge') afficherSaisieCodeJuge();
    else afficherObservateur();
};

window.danseQuitter = function () {
    codeDanseur = '';
    codeJuge = '';
    codeCible = '';
    roleChoisi = '';
    groupeCourant = null;
    codesSaisis = [];
    erreurComposition = '';
    afficherSaisieCode();
};

// ============================================================
// BLOCS HTML PARTAGÉS (danseur / juge / observateur)
// ============================================================
function htmlContrat(contrat) {
    if (!contrat) return '';
    const exigences = (contrat.exigences || []).map(id => {
        const ex = EXIGENCES.find(e => e.id === id);
        return ex ? `<li class="text-[11px] text-amber-300">• ${echapper(ex.label)}</li>` : '';
    }).join('');
    return `
        <div class="rounded-2xl overflow-hidden border-2" style="border-color:${contrat.couleur}">
            <div class="p-3 text-center" style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
                <div class="text-3xl">${contrat.emoji || EMOJI_DANSEUR}</div>
                <div class="font-black text-lg uppercase">${echapper(contrat.label)} ${contrat.numero} — ${echapper(contrat.titre || '')}</div>
            </div>
            <div class="bg-slate-900 p-3 space-y-1">
                <p class="text-xs text-slate-300">${echapper(contrat.descriptif || '')}</p>
                <p class="text-[11px] font-bold text-blue-300">
                    Objectif : exécution ${contrat.niveaux?.execution ?? 1}/4 · interprétation ${contrat.niveaux?.interpretation ?? 1}/4
                </p>
                ${exigences ? `<ul class="mt-1">${exigences}</ul>` : ''}
            </div>
        </div>`;
}

function couleurCarte(carte) {
    return COULEUR_VITESSE[carte?.qualites?.vitesse] || COULEUR_VITESSE_DEFAUT;
}

// Table d'appariement « qui danse quelle carte ». Une ligne par danseur, avec
// trois repères TOUJOURS étiquetés : D5 = place, code 1115 = numéro personnel,
// N°28 = carte du catalogue (ou SUR MESURE). Aucun nombre ne peut plus être
// confondu avec un autre.
//   codeMoi  -> « ⭐ toi » (danseur connecté)
//   codeVise -> « 🎯 observé » (danseur jugé par le juge)
function htmlPairesGroupe(groupe, { titre = '🎴 Qui danse quelle carte ?', codeMoi = '', codeVise = '' } = {}) {
    const paires = pairesCodeCarte(groupe);
    if (!paires.length) return '';

    const lignes = paires.map(p => {
        const carte = p.carte;
        const couleur = couleurCarte(carte);
        const estMoi = codeMoi !== '' && p.code === String(codeMoi);
        const estVise = !estMoi && codeVise !== '' && p.code === String(codeVise);
        const marque = estMoi
            ? '<span class="text-[10px] font-black text-emerald-400">⭐ toi</span>'
            : (estVise ? '<span class="text-[10px] font-black text-blue-300">🎯 observé</span>' : '');
        return `
            <div class="flex items-center gap-1.5 flex-wrap ${estMoi ? 'bg-emerald-900/40 rounded-lg px-1 py-0.5' : (estVise ? 'bg-blue-900/40 rounded-lg px-1 py-0.5' : '')}">
                <span class="w-6 shrink-0 text-[10px] font-black text-slate-300 tabular-nums">${echapper(libellePlace(p.index))}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-black tabular-nums" style="${STYLE_BADGE_CODE}">${echapper(libelleCode(p.code))}</span>
                <span class="text-slate-400 text-[11px] font-black">→</span>
                ${carte
                    ? `<span class="px-2 py-0.5 rounded-lg font-black text-[11px]" style="background:${couleur}; color:${texteSurFond(couleur)}">${echapper(libelleCarte(carte))}</span>
                       <span class="text-[11px] font-bold text-slate-300">${echapper(signatureCarte(carte))}</span>`
                    : '<span class="text-[11px] font-black text-amber-400">carte non attribuée</span>'}
                ${marque}
            </div>`;
    }).join('');

    return `
        <div class="space-y-1">
            <div class="text-[10px] font-black text-slate-400 uppercase">${titre}</div>
            ${lignes}
            <p class="text-[10px] text-slate-500 font-bold leading-tight">
                D = place dans le groupe · code = numéro personnel du danseur · N°… = carte du catalogue (1 à 30) · SUR MESURE = carte créée par le prof.
            </p>
        </div>`;
}

// Récapitulatif compact du groupe (écran des rôles).
function htmlRecapGroupe(groupe, opts = {}) {
    if (!groupe) return '';
    const procedure = groupe.organisation
        ? genererProcede(groupe.organisation, (groupe.codes || []).length, { dureePointFinal: config.dureePointFinal })
        : null;

    return `
        <div class="bg-slate-800 border-2 border-emerald-500 rounded-2xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="text-xs font-black text-emerald-400 uppercase">${echapper(opts.entete || '👥 Notre groupe')} (${(groupe.codes || []).length})</span>
                <span class="text-[11px] font-black text-slate-400">${echapper(groupe.label || '')}</span>
            </div>
            ${htmlPairesGroupe(groupe, opts)}
            <div class="text-[11px] font-black ${procedure ? 'text-blue-300' : 'text-slate-400'}">
                ${procedure ? `${procedure.emoji} Procédé : ${echapper(procedure.nom)}` : '👤 Solo : pas de procédé collectif.'}
            </div>
        </div>`;
}

// Les cartes du groupe, chacune avec ses 5 contraintes (accordéon natif).
// Chaque en-tête nomme le danseur par son code (« code 1115 »), jamais par un
// numéro de position qui se confondrait avec le numéro de la carte.
function htmlCartesGroupe(groupe, { titre = '🎴 Les cartes de notre groupe', codeMoi = '', codeVise = '' } = {}) {
    const paires = pairesCodeCarte(groupe).filter(p => p.carte);
    if (!paires.length) {
        return '<p class="text-sm text-slate-400 font-bold">Aucune carte attribuée pour le moment.</p>';
    }

    const blocs = paires.map((p, rang) => {
        const carte = p.carte;
        const couleur = couleurCarte(carte);
        const estMoi = codeMoi !== '' && p.code === String(codeMoi);
        const estVise = !estMoi && codeVise !== '' && p.code === String(codeVise);
        return `
            <details class="bg-slate-900 border-l-4 rounded-xl" style="border-color:${couleur}" ${rang === 0 ? 'open' : ''}>
                <summary class="cursor-pointer px-3 py-2 flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded-lg font-black text-[11px]" style="background:${couleur}; color:${texteSurFond(couleur)}">${echapper(libelleCarte(carte))}</span>
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-black tabular-nums" style="${STYLE_BADGE_CODE}">${echapper(libelleCode(p.code))}</span>
                    <span class="text-[11px] font-bold text-slate-400">${echapper(signatureCarte(carte))}</span>
                    ${estMoi ? '<span class="text-[10px] font-black text-emerald-400">⭐ ta carte</span>' : ''}
                    ${estVise ? '<span class="text-[10px] font-black text-blue-300">🎯 à juger</span>' : ''}
                </summary>
                <div class="px-3 pb-2 space-y-0.5">
                    ${lignesCarte(carte).map(l => `
                        <div class="flex gap-1 text-[11px] leading-tight">
                            <span class="text-slate-500 font-bold shrink-0">${l.n}.</span>
                            <span class="text-slate-400 font-bold shrink-0">${echapper(l.titre)} :</span>
                            <span class="text-slate-100 font-bold">${echapper(l.texte)}</span>
                        </div>`).join('')}
                </div>
            </details>`;
    }).join('');

    return `
        <div class="space-y-1">
            <div class="text-xs font-black text-blue-400 uppercase">${titre}</div>
            ${blocs}
        </div>`;
}

// Procédé temporel paramétré pour n danseurs (ordres + déroulé).
function htmlProcede(groupe) {
    const total = (groupe?.codes || []).length;
    const duree = Number(config.dureePointFinal) || 4;

    if (!groupe || total <= 1) {
        return `
            <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
                <div class="text-xs font-black text-slate-300 uppercase">👤 Solo</div>
                <p class="text-[11px] text-slate-400 mt-1">
                    Tu tiens seul(e) ta carte, avec un point final de ${duree} s.
                </p>
            </div>`;
    }

    const p = genererProcede(groupe.organisation, total, { dureePointFinal: duree });
    const ordres = p.ordres.map(o => `
        <div class="text-[11px] text-slate-300">
            <span class="font-black text-white">D${o.danseur}</span> :
            ${o.sequence.map(n => `<span class="px-1 rounded bg-slate-800 font-black text-white">carte de D${n}</span>`).join(' → ')}
            ${o.detail ? `<span class="text-slate-500">(${echapper(o.detail)})</span>` : ''}
        </div>`).join('');
    const phases = p.phases.map(ph => `
        <li class="text-[11px] text-slate-300">
            <span class="font-black text-white">${echapper(ph.titre)}</span> — ${echapper(ph.detail)}
        </li>`).join('');

    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-emerald-400 uppercase">${p.emoji} Procédé : ${echapper(p.nom)}</div>
            <p class="text-[11px] text-slate-400 mt-1">${echapper(p.principe)}</p>
            <div class="mt-2 space-y-1">${ordres}</div>
            <div class="mt-2">
                <div class="text-[10px] uppercase font-black text-slate-500">Déroulé</div>
                <ol class="list-decimal list-inside space-y-0.5 mt-0.5">${phases}</ol>
            </div>
            ${p.regle ? `<p class="text-[11px] text-amber-300 mt-2">⚠️ ${echapper(p.regle)}</p>` : ''}
            <p class="text-[11px] font-bold text-blue-300 mt-1">${echapper(p.exigence)}</p>
        </div>`;
}

function htmlEspace(groupe) {
    const esp = groupe?.espace;
    if (!esp) return '';
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-violet-400 uppercase">🗺️ Espace du groupe</div>
            <div class="grid grid-cols-3 gap-2 mt-2 text-center">
                <div><div class="text-[10px] text-slate-500 uppercase font-bold">Formation</div><div class="text-xs font-black text-white">${echapper(esp.formation?.label || '—')}</div></div>
                <div><div class="text-[10px] text-slate-500 uppercase font-bold">Distance</div><div class="text-xs font-black text-white">${echapper(esp.distance?.label || '—')}</div></div>
                <div><div class="text-[10px] text-slate-500 uppercase font-bold">Orientation</div><div class="text-xs font-black text-white">${echapper(esp.orientation?.label || '—')}</div></div>
            </div>
        </div>`;
}

// ============================================================
// ÉCRAN 4 — DANSEUR : CARTES DU GROUPE + PROCÉDÉ + ESPACE
// ============================================================
async function afficherDanseur() {
    if (!container) return;
    ecranCourant = 'danseur';

    if (!groupeCourant) {
        container.innerHTML = '<p class="text-slate-400 text-center">Chargement de votre groupe…</p>';
        await demarrerParcours();
        return;
    }

    const contrat = contratDuCode(codeDanseur);
    const maPaire = pairesCodeCarte(groupeCourant).find(p => p.code === String(codeDanseur));
    const maCarte = maPaire ? maPaire.carte : null;

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-emerald-400 uppercase text-sm">${EMOJI_DANSEUR} Danseur · ${echapper(libelleCode(codeDanseur))}</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        ${htmlContrat(contrat)}
        ${htmlRecapGroupe(groupeCourant, { codeMoi: codeDanseur })}
        ${htmlCartesGroupe(groupeCourant, { codeMoi: codeDanseur })}
        ${htmlProcede(groupeCourant)}
        ${htmlEspace(groupeCourant)}
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-xs font-bold text-slate-300">
                ⚖️ Pour être évalué, donne ton code
                <span class="text-white font-black">${echapper(codeDanseur)}</span>
                à un camarade juge.
            </p>
            ${maCarte ? `<p class="text-[11px] text-slate-400 font-bold mt-1">Ta carte : ${echapper(libelleCarteLongue(maCarte))} · ${echapper(signatureCarte(maCarte))}.</p>` : ''}
        </div>
        <div class="grid grid-cols-1 gap-2">
            <button onclick="window.danseQuitter()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Changer de code</button>
        </div>
    `;
}

window.danseRoles = function () { afficherMenuRoles(); };

// ============================================================
// ÉCRAN 5 — JUGE : GRILLE D'OBSERVATION (2 PASSAGES)
// ============================================================
function afficherSaisieCodeJuge(erreur = '') {
    if (!container) return;
    ecranCourant = 'juge-code';
    afficherPaveCode(container, {
        titre: 'Code du danseur à juger',
        sousTitre: 'Tu es juge : saisis son code (4 chiffres)',
        emoji: '⚖️',
        maxLength: 4,
        prefixe: 'danseJuge',
        erreur,
        onValider: (code) => {
            if (String(code) === String(codeDanseur)) {
                afficherSaisieCodeJuge('Tu ne peux pas te juger toi-même.');
                return;
            }
            if (!codeExiste(code)) {
                afficherSaisieCodeJuge(`Code inconnu (${echapper(code)}).`);
                return;
            }
            codeCible = code;
            codeJuge = codeDanseur;
            passageActif = 1;
            notes = { 1: {}, 2: {} };
            declarees = { 1: {}, 2: {} };
            conseilChoisi = '';
            afficherGrilleJuge();
        },
        onQuitter: () => afficherMenuRoles(),
        labelQuitter: '← Retour aux rôles'
    });
}

function htmlIndicateur(ind) {
    const options = ind.options.map(o => `
        <button id="danse-opt-${ind.id}-${o.valeur}"
                onclick="window.danseNoter('${ind.id}', ${o.valeur})"
                class="w-full text-left px-3 py-2 rounded-xl border-2 border-slate-600 bg-slate-800 text-xs font-bold text-slate-300 active:scale-95">
            ${o.valeur === 0 ? '⬜' : o.valeur === 1 ? '🟨' : '🟩'} ${echapper(o.label)}
        </button>`).join('');
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-blue-400 uppercase">Indicateur ${ind.n} — ${echapper(ind.titre)}</div>
            <p class="text-[11px] text-slate-500 mt-1 mb-2">${echapper(ind.aide)}</p>
            <div class="space-y-1">${options}</div>
        </div>`;
}

function htmlExigencesDeclaratives() {
    const contrat = contratDuCode(codeCible);
    const ids = (contrat?.exigences || []).filter(id => id === 'orientations-3' || id === 'procede' || id === 'memoire' || id === 'regard-public' || id === 'creation');
    if (!ids.length) return '';
    const lignes = ids.map(id => {
        const ex = EXIGENCES.find(e => e.id === id);
        if (!ex) return '';
        return `
            <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300 py-1">
                <input type="checkbox" ${declarees[passageActif]?.[id] ? 'checked' : ''}
                       onchange="window.danseExigence('${id}', this.checked)">
                ${echapper(ex.label)}
            </label>`;
    }).join('');
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-amber-400 uppercase">Exigences du contrat à cocher</div>
            <div class="mt-1">${lignes}</div>
        </div>`;
}

function htmlConseils() {
    const lignes = CONSEILS.map(c => `
        <label class="flex items-start gap-2 text-[11px] font-bold text-slate-300 py-1">
            <input type="radio" name="danse-conseil" ${conseilChoisi === c.id ? 'checked' : ''}
                   onchange="window.danseConseil('${c.id}')">
            <span>${echapper(c.label)}</span>
        </label>`).join('');
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-emerald-400 uppercase">🎯 Conseil — 1 seule priorité</div>
            <div class="mt-1">${lignes}</div>
        </div>`;
}

function htmlScoreLive() {
    const scores = deduireScores(notes[passageActif] || {});
    const total = scores.execution * 10 + scores.interpretation;
    return `Exécution <span class="text-white">${scores.execution}</span> · Interprétation <span class="text-white">${scores.interpretation}</span> → score <span class="text-white">${total}</span>`;
}

function rafraichirScoreLive() {
    const el = document.getElementById('danse-score-live');
    if (el) el.innerHTML = htmlScoreLive();
}

function majBoutonsIndicateur(indId) {
    const ind = GRILLE_OBSERVATEUR.find(i => i.id === indId);
    if (!ind) return;
    const valeur = notes[passageActif]?.[indId];
    ind.options.forEach(o => {
        const btn = document.getElementById(`danse-opt-${indId}-${o.valeur}`);
        if (!btn) return;
        const actif = valeur === o.valeur;
        btn.classList.toggle('border-blue-500', actif);
        btn.classList.toggle('bg-blue-600', actif);
        btn.classList.toggle('text-white', actif);
        btn.classList.toggle('border-slate-600', !actif);
        btn.classList.toggle('bg-slate-800', !actif);
        btn.classList.toggle('text-slate-300', !actif);
    });
}

function majTousBoutons() {
    GRILLE_OBSERVATEUR.forEach(ind => majBoutonsIndicateur(ind.id));
    rafraichirScoreLive();
}

function htmlBlocPassage() {
    return `
        <div class="flex gap-2">
            ${[1, 2].map(n => `
                <button onclick="window.dansePassage(${n})"
                        class="${passageActif === n ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300'} flex-1 py-2 rounded-xl font-black text-xs">
                    PASSAGE ${n}
                </button>`).join('')}
        </div>`;
}

let tirageCible = null;
// Carte personnelle du danseur observé (index = position dans le groupe).
let carteCibleJuge = null;

function rendreCorpsGrille() {
    const el = document.getElementById('danse-corps');
    if (!el) return;
    const indicateurs = GRILLE_OBSERVATEUR.map(ind => htmlIndicateur(ind)).join('');
    el.innerHTML = `
        ${htmlBlocPassage()}
        <div class="bg-slate-800 border-2 border-blue-500 rounded-2xl p-3 text-center">
            <div class="text-[10px] uppercase font-bold text-slate-400">Score du passage ${passageActif}</div>
            <div id="danse-score-live" class="text-xs font-bold text-slate-300 mt-1">${htmlScoreLive()}</div>
        </div>
        <div class="space-y-2">${indicateurs}</div>
        ${htmlExigencesDeclaratives()}
        ${htmlConseils()}
        <button onclick="window.danseValider()" class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-base text-white border-2 border-emerald-400 active:scale-95">
            ✅ Valider l'observation
        </button>
    `;
}

async function afficherGrilleJuge() {
    if (!container) return;
    ecranCourant = 'juge';
    container.innerHTML = '<p class="text-slate-400 text-center">Chargement de la grille…</p>';

    await chargerTirages();
    const groupe = groupeDeCode(tiragesCourants, codeCible);
    tirageCible = groupe ? { cartes: groupe.cartes, organisation: groupe.organisation, espace: groupe.espace } : null;
    const paireCible = groupe
        ? pairesCodeCarte(groupe).find(p => p.code === String(codeCible))
        : null;
    carteCibleJuge = paireCible ? paireCible.carte : null;
    const contrat = contratDuCode(codeCible);

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-blue-400 uppercase text-sm">⚖️ Juge (${echapper(libelleCode(codeJuge))}) → danseur (${echapper(libelleCode(codeCible))})</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        ${htmlContrat(contrat)}
        ${groupe
            ? `${htmlRecapGroupe(groupe, { entete: '👥 Groupe observé', codeVise: codeCible })}${htmlCartesGroupe(groupe, { titre: '🎴 Les cartes du groupe observé', codeVise: codeCible })}${htmlProcede(groupe)}`
            : `<div class="bg-amber-950 border border-amber-700 rounded-2xl p-3">
                   <p class="text-xs font-bold text-amber-200">
                       Ce danseur n'a pas encore de groupe : sa phrase n'est pas encore tirée. Tu peux observer sans les cartes.
                   </p>
               </div>`}
        <div id="danse-corps" class="space-y-3"></div>
    `;
    rendreCorpsGrille();
}

window.danseNoter = function (indId, valeur) {
    if (!notes[passageActif]) notes[passageActif] = {};
    notes[passageActif][indId] = Number(valeur);
    majBoutonsIndicateur(indId);
    rafraichirScoreLive();
};

window.dansePassage = function (n) {
    passageActif = n === 2 ? 2 : 1;
    rendreCorpsGrille();
};

window.danseExigence = function (id, coche) {
    if (!declarees[passageActif]) declarees[passageActif] = {};
    declarees[passageActif][id] = !!coche;
};

window.danseConseil = function (id) {
    conseilChoisi = id;
};

// ============================================================
// ENREGISTREMENT DE L'ÉVALUATION
// ============================================================
function passageRenseigne(n) {
    const noms = Object.keys(notes[n] || {});
    return noms.length > 0;
}

async function enregistrerEvaluation() {
    const contrat = contratDuCode(codeCible);
    if (!contrat) return;

    const passages = [1, 2].filter(passageRenseigne);
    if (!passages.length) {
        alert('Coche au moins un indicateur avant de valider.');
        return;
    }

    const profil = profilDuGroupe(notes[passages[passages.length - 1]]);
    const conseil = conseilChoisi || conseilPrioritaire(notes[passages[passages.length - 1]]);
    const resultats = [];

    for (const passage of passages) {
        const resultat = evaluerContratDanse(contrat, notes[passage], declarees[passage] || {});
        const payload = {
            code: String(codeCible),
            juge: String(codeJuge),
            contrat: contrat.id,
            notes: { ...notes[passage] },
            exigences: { ...(declarees[passage] || {}) },
            execution: resultat.execution,
            interpretation: resultat.interpretation,
            scoreParlant: resultat.scoreParlant,
            valide: resultat.valide,
            manques: resultat.manques.join(' | '),
            profil,
            conseil,
            passage,
            seance: Number(config.seance) || 1,
            timestamp: Date.now(),
            valideParProf: config.validationProfRequise ? false : true,
            carte: carteCibleJuge || (tirageCible?.cartes || [])[0] || null,
            cartes: (tirageCible?.cartes || []).slice(),
            organisation: tirageCible?.organisation || null
        };
        try {
            await addDanseTentative(classe, payload);
            // Mise à jour optimiste (l'écouteur Firebase confirmera ensuite).
            tentatives[`local-${passage}-${payload.timestamp}`] = payload;
            resultats.push(resultat);
        } catch (err) {
            console.error('[danse] Enregistrement impossible :', err);
            alert('❌ Enregistrement impossible. Vérifie la connexion.');
            return;
        }
    }

    afficherResultat(contrat, resultats, profil, conseil);
}

function afficherResultat(contrat, resultats, profil, conseil) {
    if (!container) return;
    ecranCourant = 'resultat';
    const meilleur = resultats.reduce((a, b) => (b.scoreParlant > a.scoreParlant ? b : a), resultats[0]);
    const valide = resultats.some(r => r.valide);
    const manques = Array.from(new Set(resultats.flatMap(r => r.manques || [])));
    const profilInfo = PROFILS.find(p => p.id === profil) || null;
    const conseilInfo = CONSEILS.find(c => c.id === conseil) || CONSEILS[0];

    if (valide) {
        jouerFanfare();
        lancerFeuxArtifice({ duree: 1600, couleur: contrat.couleur });
    }

    const detailPassages = resultats.map((r, i) => `
        <div class="flex items-center justify-between bg-slate-900 border border-slate-700 rounded-xl px-3 py-2">
            <span class="text-xs font-bold text-slate-400">Passage ${i + 1}</span>
            <span class="text-sm font-black text-white">${r.scoreParlant} <span class="text-[10px] text-slate-500">(exé ${r.execution} · int ${r.interpretation})</span></span>
            <span class="text-lg">${r.valide ? '✅' : '🔁'}</span>
        </div>`).join('');

    const manquesHtml = (!valide && manques.length)
        ? `<div class="bg-amber-950 border border-amber-700 rounded-2xl p-3">
               <div class="text-xs font-black text-amber-400 uppercase mb-1">Il manque encore</div>
               <ul class="text-[11px] text-amber-200 space-y-0.5">${manques.map(m => `<li>• ${echapper(m)}</li>`).join('')}</ul>
           </div>`
        : '';

    const verrou = (!valide) ? '' : (config.validationProfRequise
        ? `<p class="text-[11px] font-bold text-amber-300 text-center">🔒 En attente de validation du professeur (verrou prof).</p>`
        : `<p class="text-[11px] font-bold text-emerald-300 text-center">🔓 Contrat validé : tu peux tenter le suivant.</p>`);

    container.innerHTML = `
        <div class="text-center space-y-1">
            <div class="text-6xl">${valide ? '🏅' : '💪'}</div>
            <div class="text-4xl font-black ${valide ? 'text-emerald-400' : 'text-amber-400'}">${meilleur.scoreParlant}</div>
            <div class="text-xs font-bold text-slate-400">Score parlant — ${echapper(contrat.label)} ${contrat.numero} (${echapper(contrat.titre || '')})</div>
        </div>
        <div class="space-y-2">${detailPassages}</div>
        ${verrou}
        ${manquesHtml}
        ${profilInfo ? `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-blue-400 uppercase">${profilInfo.emoji} Profil observé</div>
            <p class="text-sm font-black text-white">${echapper(profilInfo.titre)}</p>
            <p class="text-[11px] text-slate-400">${echapper(profilInfo.descriptif)}</p>
        </div>` : ''}
        ${conseilInfo ? `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-emerald-400 uppercase">🎯 Conseil à donner avant le passage 2</div>
            <p class="text-xs text-slate-300 font-bold">${echapper(conseilInfo.label)}</p>
        </div>` : ''}
        <div class="grid grid-cols-2 gap-2">
            <button onclick="window.danseAutreDanseur()" class="bg-blue-600 py-3 rounded-2xl font-black text-xs text-white active:scale-95">⚖️ Juger un autre danseur</button>
            <button onclick="window.danseRoles()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Rôles</button>
        </div>
    `;
}

window.danseValider = enregistrerEvaluation;
window.danseAutreDanseur = function () {
    codeCible = '';
    passageActif = 1;
    notes = { 1: {}, 2: {} };
    declarees = { 1: {}, 2: {} };
    conseilChoisi = '';
    afficherSaisieCodeJuge();
};

// ============================================================
// ÉCRAN 6 — OBSERVATEUR : FICHE DE RÔLE COMPLÈTE
// ============================================================
function afficherObservateur() {
    if (!container) return;
    ecranCourant = 'observateur';

    const indicateurs = GRILLE_OBSERVATEUR.map(ind => `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-violet-400 uppercase">Indicateur ${ind.n} — ${echapper(ind.titre)}</div>
            <p class="text-[11px] text-slate-500 mt-1">${echapper(ind.aide)}</p>
            <ul class="mt-2 space-y-0.5">
                ${ind.options.map(o => `<li class="text-[11px] text-slate-300">${o.valeur === 0 ? '⬜' : o.valeur === 1 ? '🟨' : '🟩'} ${echapper(o.label)}</li>`).join('')}
            </ul>
            ${ind.champLibre ? `<p class="text-[10px] text-slate-500 italic mt-1">✏️ ${echapper(ind.champLibre)}</p>` : ''}
        </div>`).join('');

    const profils = PROFILS.map(p => `
        <div class="flex items-start gap-2 py-1">
            <span class="text-xl">${p.emoji}</span>
            <div>
                <div class="text-xs font-black text-white">${echapper(p.titre)}</div>
                <div class="text-[11px] text-slate-400">${echapper(p.descriptif)}</div>
            </div>
        </div>`).join('');

    const conseils = CONSEILS.map(c => `
        <li class="text-[11px] text-slate-300 flex items-start gap-1">
            <span class="text-emerald-400">▢</span><span>${echapper(c.label)}</span>
        </li>`).join('');

    const cycle = MEMO_CYCLE.map(m => `
        <div class="bg-slate-900 border border-slate-700 rounded-xl p-2">
            <div class="text-[11px] font-black text-white">${echapper(m.etape)} <span class="text-slate-500">(${echapper(m.seances)})</span></div>
            <div class="text-[11px] text-slate-400 mt-1"><span class="text-blue-300 font-bold">Imposé :</span> ${echapper(m.impose)}</div>
            <div class="text-[11px] text-slate-400"><span class="text-emerald-300 font-bold">Choisi :</span> ${echapper(m.choisi)}</div>
        </div>`).join('');

    const espace = CARTES_ESPACE.map(carte => `
        <div class="bg-slate-900 border border-slate-700 rounded-xl p-2">
            <div class="text-[11px] font-black text-white">${carte.emoji} ${echapper(carte.titre)}</div>
            <p class="text-[10px] text-slate-500">${echapper(carte.principe)}</p>
            <div class="text-[10px] text-slate-300 mt-1">
                ${carte.options.map(o => echapper(o.label)).join(' · ')}
            </div>
            ${carte.exigence ? `<p class="text-[10px] text-amber-300 mt-1">${echapper(carte.exigence)}</p>` : ''}
        </div>`).join('');

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-violet-400 uppercase text-sm">👁️ Observateur</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        <div class="bg-slate-800 border-2 border-violet-500 rounded-2xl p-3">
            <div class="text-xs font-black text-violet-400 uppercase">🛡️ Règle d'or</div>
            <p class="text-xs text-slate-200 font-bold">${echapper(REGLE_D_OR)}</p>
        </div>
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-white uppercase">Protocole d'observation</div>
            <ol class="text-[11px] text-slate-300 mt-1 space-y-0.5 list-decimal list-inside">
                <li>Je regarde les deux passages sans parler ni aider.</li>
                <li>Je coche <span class="text-white font-bold">une seule case</span> par indicateur et par passage.</li>
                <li>Je compte à voix basse jusqu'à 4 pour vérifier la statue finale.</li>
                <li>Je choisis <span class="text-white font-bold">1 seule priorité</span> de conseil avant le passage 2.</li>
            </ol>
        </div>
        <div class="space-y-2">${indicateurs}</div>
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-blue-400 uppercase mb-1">👤 Profils actuels du groupe</div>
            ${profils}
        </div>
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-emerald-400 uppercase mb-1">🎯 Conseils (1 seule priorité)</div>
            <ul class="space-y-1">${conseils}</ul>
        </div>
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-amber-400 uppercase mb-2">📚 Mémo d'organisation de l'îlot</div>
            <div class="space-y-2">${cycle}</div>
        </div>
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-violet-400 uppercase mb-2">🗺️ Cartes espace</div>
            <div class="space-y-2">${espace}</div>
        </div>
        <button onclick="window.danseRoles()" class="w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Retour aux rôles</button>
    `;
}
