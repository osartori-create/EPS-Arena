// src/js/modules/danse/danse-kiosk.js
// Kiosk élève du module Danse « La Phrase ».
// Flux : numéro personnel -> groupe (3 à 6) -> roue du destin (1 seul tirage)
//        -> rôle -> écran.
//   🕺 Danseur     : les cartes du groupe, le procédé, sa carte.
//   🪞 Je m'évalue : l'élève déclare SON niveau (progression officielle).
//   ⚖️ Juge        : grille d'observation (1 passage) -> confirme ou ajuste.
//   👁️ Observateur : fiche de rôle complète (grille, profils, conseils).
// 100 % anonyme côté Firebase (codes uniquement). Aucune donnée nominative.
//
// Modèle d'évaluation :
//   - l'auto-évaluation de l'élève EST le niveau officiel (progression) ;
//   - le juge confirme ce niveau, ou l'ajuste (il réécrit alors le même nœud) ;
//   - le score parlant (grille) reste un indicateur secondaire, jamais la
//     condition de passage d'un contrat.

import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';
import { getExistingEleves } from '../../services/admin-service.js';
import {
    listenDanseConfig,
    listenDanseTentatives,
    listenDanseTirages,
    listenDanseAutoevals,
    addDanseTentative,
    addDanseMusique,
    setDanseAutoeval,
    getDanseTiragesSnapshot
} from './danse-firebase.js';
import {
    normaliserTirages,
    groupeDeCode,
    cartesLibres,
    composerGroupe,
    enregistrerGroupe
} from './danse-tirages.js';
import {
    construireConfigDanseDefaut,
    normaliserConfigDanse,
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
    genererProcede,
    infoContrat,
    libelleContrat,
    niveauOfficiel,
    derniereAutoeval,
    autoevalPrecedente,
    autoevalDeSeance,
    contratDepuisAutoeval,
    normaliserUrlYoutube
} from './danse-core.js';
import { ouvrirRoueDuDestin, jouerFanfare, lancerFeuxArtifice, fermerAudio } from './danse-roue.js';

const VERSION_TIRAGE = 'v2';

let container = null;
let classe = '';
let config = construireConfigDanseDefaut();
let tentatives = {};
let autoevals = {};
let unsubConfig = null;
let unsubTentatives = null;
let unsubTirages = null;
let unsubAutoevals = null;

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

// Auto-évaluation de l'élève (kiosk).
// `slotActif` : emplacement qui reçoit la prochaine carte touchée (tap-to-place).
//   'moi'    -> niveau personnel (obligatoire)
//   'groupe' -> niveau du groupe (facultatif)
let choixMoi = '';
let choixNiveauGroupe = '';
let slotActif = 'moi';
let autoevalInitialisee = false;
let autoevalEnCours = false;

// Juge : une seule observation, puis « je confirme » ou « j'ajuste ».
let notes = {};
let declarees = {};
let conseilChoisi = '';
let annonceJuge = null;
let ajustementOuvert = false;
let niveauAjuste = '';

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

// Séance courante du module (réglée par le professeur).
function seanceCourante() {
    const n = parseInt(config.seance, 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
}

// Contrat « à viser » quand l'élève ne s'est jamais auto-évalué : le suivant
// de ses tentatives validées (comportement historique, conservé en repli).
function contratDuCode(code) {
    const contrats = contratsDanseur();
    if (!contrats.length) return null;
    return contratSuivant(tentativesDuCode(code), contrats, {
        verrouProf: !!config.validationProfRequise
    }) || contrats[0];
}

// Niveau OFFICIEL : l'auto-évaluation de l'élève (ou l'ajustement du juge,
// écrit dans le même nœud). C'est lui qui pilote la progression.
function niveauDuCode(code) {
    return niveauOfficiel(autoevals, code, contratsDanseur());
}

// Ce que voit le danseur : son niveau officiel, sinon le contrat à viser.
function contratDuDanseur(code) {
    const officiel = niveauDuCode(code);
    return officiel ? officiel.contrat : contratDuCode(code);
}

// Niveau annoncé au juge, avec sa provenance. Sans auto-évaluation, on retombe
// sur le contrat à viser (le juge « ouvre » alors le niveau).
function niveauAnnonce(code) {
    const contrats = contratsDanseur();
    const officiel = niveauDuCode(code);
    if (officiel) {
        return { contrat: officiel.contrat, info: officiel, source: officiel.autoeval?.source || 'eleve' };
    }
    const suivant = contratDuCode(code);
    return suivant ? { contrat: suivant, info: infoContrat(suivant, contrats), source: 'defaut' } : null;
}

// Écriture optimiste : l'écouteur Firebase confirmera ensuite la valeur.
function majAutoevalLocale(code, seance, entree) {
    const cleCode = String(code);
    const cleSeance = String(seance);
    if (!autoevals[cleCode] || typeof autoevals[cleCode] !== 'object') autoevals[cleCode] = {};
    autoevals[cleCode][cleSeance] = {
        moi: entree.moi,
        source: entree.source === 'juge' ? 'juge' : 'eleve',
        groupe: entree.groupe || null,
        seance: Number(seance) || 1,
        timestamp: Date.now()
    };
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
    notes = {};
    declarees = {};
    conseilChoisi = '';
    ecranCourant = '';
    choixMoi = '';
    choixNiveauGroupe = '';
    slotActif = 'moi';
    autoevalInitialisee = false;
    autoevalEnCours = false;
    annonceJuge = null;
    ajustementOuvert = false;
    niveauAjuste = '';
    autoevals = {};

    cleanupDanseKiosk(false);

    unsubConfig = listenDanseConfig(classe, (data) => {
        config = normaliserConfigDanse(data);
        if (!codeDanseur) afficherSaisieCode();
    });
    unsubTentatives = listenDanseTentatives(classe, (data) => {
        tentatives = data || {};
    });
    unsubTirages = listenDanseTirages(classe, (data) => rafraichirTirages(data));
    unsubAutoevals = listenDanseAutoevals(classe, (data) => {
        autoevals = data || {};
    });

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
    if (typeof unsubAutoevals === 'function') { unsubAutoevals(); unsubAutoevals = null; }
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

    // Le bandeau montre le niveau OFFICIEL (auto-évalué) ; à défaut, le contrat
    // à viser, pour qu'un élève qui ne s'est pas encore évalué ait un repère.
    const niveau = niveauDuCode(codeDanseur);
    const contrat = niveau ? niveau.contrat : contratDuCode(codeDanseur);
    const entete = niveau ? '🪞 Mon niveau' : '🎯 À viser';
    const bandeauContrat = contrat
        ? `<div class="rounded-2xl p-3 text-center font-black" style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
               ${contrat.emoji || EMOJI_DANSEUR} ${entete} : ${echapper(libelleContrat(contrat))} — ${echapper(contrat.titre || '')}
           </div>`
        : '';

    const cartes = [
        { id: 'danseur', emoji: EMOJI_DANSEUR, titre: 'Je danse', texte: 'Qui a quelle carte + le procédé' },
        { id: 'autoeval', emoji: '🪞', titre: "Je m'évalue", texte: 'Dire mon niveau, le juge confirme' },
        { id: 'juge', emoji: '⚖️', titre: 'Je juge', texte: "Confirmer ou ajuster un niveau" },
        { id: 'observateur', emoji: '👁️', titre: "J'observe", texte: 'Consulter la fiche de rôle' },
        { id: 'musique', emoji: '🎵', titre: 'Une musique', texte: "Déposer l'URL YouTube du groupe" }
    ].filter(c => roleActif(c.id));

    container.innerHTML = `
        ${bandeauContrat}
        ${htmlRecapGroupe(groupeCourant, { codeMoi: codeDanseur })}
        <div class="grid grid-cols-2 gap-3">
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
    else if (role === 'autoeval') { initialiserAutoeval(); afficherAutoeval(); }
    else if (role === 'juge') afficherSaisieCodeJuge();
    else if (role === 'musique') afficherMusique();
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
    choixMoi = '';
    choixNiveauGroupe = '';
    slotActif = 'moi';
    autoevalInitialisee = false;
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
// trois repères TOUJOURS étiquetés : D5 = place, « code élève : 1115 » = numéro
// personnel, AB = carte du catalogue (ou SUR MESURE). Aucun repère ne peut plus
// être confondu avec un autre.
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
                <span class="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded text-[11px] font-black tabular-nums" style="${STYLE_BADGE_CODE}">${echapper(libelleCode(p.code))}</span>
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
                D = place dans le groupe · code élève = numéro personnel du danseur · A…AD = carte du catalogue (lettre) · SUR MESURE = carte créée par le prof.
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
// Chaque en-tête nomme le danseur par son code (« code élève : 1115 »), jamais
// par un numéro de position qui se confondrait avec son code personnel.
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
                    <span class="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-black tabular-nums" style="${STYLE_BADGE_CODE}">${echapper(libelleCode(p.code))}</span>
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

    const niveau = niveauDuCode(codeDanseur);
    const contrat = niveau ? niveau.contrat : contratDuCode(codeDanseur);
    const seance = seanceCourante();
    const precedente = autoevalPrecedente(autoevals, codeDanseur, seance);
    const contratPrecedent = contratDepuisAutoeval(precedente, contratsDanseur());
    const maPaire = pairesCodeCarte(groupeCourant).find(p => p.code === String(codeDanseur));
    const maCarte = maPaire ? maPaire.carte : null;

    const rappelNiveau = `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3 space-y-1">
            <div class="text-xs font-black text-amber-400 uppercase">🪞 Mon niveau — séance ${seance}</div>
            ${niveau
                ? `<p class="text-[11px] text-slate-300 font-bold">Auto-évalué : <span class="text-white font-black">${echapper(libelleContrat(niveau.contrat))}</span>${niveau.autoeval.source === 'juge' ? ' <span class="text-slate-500">(confirmé ou ajusté par le juge)</span>' : ''}</p>`
                : '<p class="text-[11px] text-slate-400 font-bold">Tu ne t\'es pas encore évalué pour cette séance. Ton repère est le contrat à viser.</p>'}
            ${contratPrecedent
                ? `<p class="text-[11px] text-slate-400 font-bold">Séance ${precedente.seance} : <span class="text-slate-200 font-black">${echapper(libelleContrat(contratPrecedent.contrat))}</span></p>`
                : ''}
        </div>`;

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-emerald-400 uppercase text-sm">${EMOJI_DANSEUR} Danseur · <span class="whitespace-nowrap">${echapper(libelleCode(codeDanseur))}</span></h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        ${htmlContrat(contrat)}
        ${rappelNiveau}
        ${htmlRecapGroupe(groupeCourant, { codeMoi: codeDanseur })}
        ${htmlCartesGroupe(groupeCourant, { codeMoi: codeDanseur })}
        ${htmlProcede(groupeCourant)}
        ${htmlEspace(groupeCourant)}
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-xs font-bold text-slate-300">
                🪞 Déclare ton niveau : c'est lui qui compte pour progresser.
                ⚖️ Un camarade juge viendra confirmer ou ajuster après ton passage.
            </p>
            ${maCarte ? `<p class="text-[11px] text-slate-400 font-bold mt-1">Ta carte : ${echapper(libelleCarteLongue(maCarte))} · ${echapper(signatureCarte(maCarte))}.</p>` : ''}
        </div>
        <div class="grid grid-cols-1 gap-2">
            <button onclick="window.danseRole('autoeval')" class="bg-amber-600 py-3 rounded-2xl font-black text-sm text-white active:scale-95">🪞 Je m'évalue</button>
            <button onclick="window.danseQuitter()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Changer de code</button>
        </div>
    `;
}

window.danseRoles = function () { afficherMenuRoles(); };

// ============================================================
// ÉCRAN 4 bis — JE M'ÉVALUE (niveau officiel de l'élève)
// ============================================================
// L'élève choisit SON contrat parmi les 15, groupés par couleur, avec le rappel
// de la séance précédente. Le niveau du groupe est facultatif : il décrit le
// collectif, pas la progression individuelle.
function contratsParCouleur() {
    const groupes = [];
    contratsDanseur().forEach(c => {
        let bloc = groupes.find(g => g.label === c.label);
        if (!bloc) {
            bloc = { label: c.label, couleur: c.couleur || '#64748b', contrats: [] };
            groupes.push(bloc);
        }
        bloc.contrats.push(c);
    });
    return groupes;
}

// ---------------------------------------------------------------------------
// Tap-to-place : deux emplacements (mon niveau / niveau du groupe) et une
// grille des 15 contrats. L'élève touche un emplacement, puis une carte ; il
// n'y a aucun glisser-déposer (peu fiable sur iPad, souvent raté en séance).
// ---------------------------------------------------------------------------
function contratParId(id) {
    return contratsDanseur().find(c => c.id === String(id || '')) || null;
}

// Options groupées par couleur : utilisées par l'ajustement du juge (liste
// déroulante). L'auto-évaluation de l'élève, elle, passe par la grille.
function htmlOptionsContrats(selection) {
    return contratsParCouleur().map(bloc => `
        <optgroup label="${echapper(bloc.label)}">
            ${bloc.contrats.map(c => `
                <option value="${echapper(c.id)}" ${c.id === selection ? 'selected' : ''}>
                    ${echapper(libelleContrat(c))} — ${echapper(c.titre || '')}
                </option>`).join('')}
        </optgroup>`).join('');
}

function htmlSlotNiveau(champ) {
    const estMoi = champ === 'moi';
    const contrat = contratParId(estMoi ? choixMoi : choixNiveauGroupe);
    const actif = slotActif === champ;
    const cadre = actif
        ? 'border-amber-400 bg-slate-800 ring-2 ring-amber-400/60'
        : 'border-slate-400 bg-slate-800';

    return `
        <div role="button" tabindex="0" onclick="window.danseAutoevalSlot('${champ}')"
             class="relative rounded-2xl border-2 p-2 ${cadre}">
            <div class="text-[10px] font-black uppercase ${actif ? 'text-amber-700' : 'text-slate-400'}">
                ${estMoi ? '🪞 Mon niveau' : '👥 Niveau du groupe'}
            </div>
            ${contrat
                ? `<div class="mt-1 rounded-lg px-1.5 py-1" style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
                       <div class="text-[11px] font-black leading-tight">${contrat.emoji || EMOJI_DANSEUR} ${echapper(libelleContrat(contrat))}</div>
                       <div class="text-[10px] font-bold leading-tight">${echapper(contrat.titre || '')}</div>
                   </div>`
                : `<div class="mt-1 rounded-lg border border-dashed border-slate-400 px-1.5 py-3 text-[10px] font-bold text-slate-500 text-center leading-tight">
                       ${estMoi ? 'Touche ta carte' : 'Facultatif — touche une carte'}
                   </div>`}
            ${!estMoi && contrat
                ? `<button onclick="event.stopPropagation(); window.danseAutoevalRetirerGroupe()"
                           aria-label="Retirer le niveau du groupe"
                           class="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-slate-700 border border-slate-500 text-white font-black text-xs active:scale-95">✖</button>`
                : ''}
        </div>`;
}

function htmlAideSlot() {
    if (slotActif === 'groupe') return '👥 Touche une carte pour décrire ce que le groupe réussit ensemble.';
    if (choixMoi) return '🪞 Ton niveau est surligné — touche une autre carte pour le changer.';
    return '🪞 Touche la carte de ton niveau.';
}

function htmlCarteNiveau(contrat) {
    const estMoi = contrat.id === choixMoi;
    const estGroupe = contrat.id === choixNiveauGroupe;
    const choisie = estMoi || estGroupe;
    const exigences = (contrat.exigences || [])
        .map(id => (EXIGENCES.find(e => e.id === id) || {}).label)
        .filter(Boolean);

    return `
        <button onclick="window.danseAutoevalCarte('${echapper(contrat.id)}')"
                class="text-left rounded-xl border-2 overflow-hidden ${choisie ? 'ring-2 ring-slate-900' : ''}"
                style="border-color:${contrat.couleur}">
            <div class="px-1.5 py-1" style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
                <div class="text-base leading-none">${contrat.emoji || EMOJI_DANSEUR}</div>
                <div class="text-[10px] font-black uppercase leading-tight">${echapper(libelleContrat(contrat))}</div>
            </div>
            <div class="bg-slate-800 px-1.5 py-1 space-y-0.5">
                <div class="text-[10px] font-black text-white leading-tight">${echapper(contrat.titre || '')}</div>
                <p class="text-[10px] text-slate-400 font-bold leading-tight">${echapper(contrat.descriptif || '')}</p>
                <p class="text-[10px] text-blue-700 font-black leading-tight">
                    exé ${contrat.niveaux?.execution ?? 1}/4 · int ${contrat.niveaux?.interpretation ?? 1}/4
                </p>
                ${exigences.length
                    ? `<p class="text-[10px] text-amber-700 font-bold leading-tight">${exigences.map(e => `• ${echapper(e)}`).join(' ')}</p>`
                    : ''}
                ${choisie
                    ? `<div class="flex flex-wrap gap-0.5 pt-0.5">
                           ${estMoi ? '<span class="px-1 rounded bg-emerald-600 text-white text-[10px] font-black">✓ moi</span>' : ''}
                           ${estGroupe ? '<span class="px-1 rounded bg-violet-600 text-white text-[10px] font-black">👥 groupe</span>' : ''}
                       </div>`
                    : ''}
            </div>
        </button>`;
}

function htmlGrilleNiveaux() {
    return `
        <div class="space-y-2">
            ${contratsParCouleur().map(bloc => `
                <div class="space-y-1">
                    <div class="flex items-center gap-1">
                        <span class="inline-block w-3 h-3 rounded-full border border-white/40" style="background:${bloc.couleur}"></span>
                        <span class="text-[10px] font-black text-slate-300 uppercase">${echapper(bloc.label)}</span>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5">
                        ${bloc.contrats.map(c => htmlCarteNiveau(c)).join('')}
                    </div>
                </div>`).join('')}
        </div>`;
}

function htmlApercuContrat(contrat) {
    if (!contrat) return '';
    const exigences = (contrat.exigences || [])
        .map(id => (EXIGENCES.find(e => e.id === id) || {}).label)
        .filter(Boolean);
    return `
        <div class="rounded-2xl border-2 p-3 space-y-1" style="border-color:${contrat.couleur}">
            <div class="text-sm font-black text-white">${contrat.emoji || EMOJI_DANSEUR} ${echapper(libelleContrat(contrat))} — ${echapper(contrat.titre || '')}</div>
            <p class="text-[11px] text-slate-300 font-bold">${echapper(contrat.descriptif || '')}</p>
            <p class="text-[11px] font-bold text-blue-300">
                Repères du juge (indicatifs) : exécution ${contrat.niveaux?.execution ?? 1}/4 · interprétation ${contrat.niveaux?.interpretation ?? 1}/4
            </p>
            ${exigences.length ? `<ul class="text-[11px] text-amber-300 space-y-0.5">${exigences.map(e => `<li>• ${echapper(e)}</li>`).join('')}</ul>` : ''}
        </div>`;
}

// Valeurs proposées à l'ouverture de l'écran : la déclaration de la séance si
// elle existe, sinon celle de la séance précédente, sinon le niveau officiel.
// Un élève qui ne s'est jamais évalué arrive SANS niveau présélectionné : il
// doit toucher une carte (l'envoi reste désactivé tant que `choixMoi` est vide).
function initialiserAutoeval() {
    const seance = seanceCourante();
    const actuelle = autoevalDeSeance(autoevals, codeDanseur, seance);
    const precedente = autoevalPrecedente(autoevals, codeDanseur, seance);
    const officiel = niveauDuCode(codeDanseur);

    choixMoi = (actuelle && actuelle.moi)
        || (precedente && precedente.moi)
        || (officiel ? officiel.contrat.id : '');
    choixNiveauGroupe = (actuelle && actuelle.groupe) || '';
    slotActif = 'moi';
    autoevalInitialisee = true;
    autoevalEnCours = false;
}

// Dernière auto-évaluation du code (une ligne d'historique lisible).
function htmlHistoriqueAutoeval(code) {
    const liste = contratsDanseur();
    const entrees = Object.keys(autoevals[String(code)] || {})
        .map(cle => autoevals[String(code)][cle])
        .filter(ev => ev && ev.moi)
        .sort((a, b) => (Number(b.seance) || 0) - (Number(a.seance) || 0));
    if (!entrees.length) return '';

    const lignes = entrees.map(ev => {
        const contrat = liste.find(c => c.id === ev.moi);
        const groupe = ev.groupe ? liste.find(c => c.id === ev.groupe) : null;
        return `
            <div class="flex items-center justify-between text-[11px] font-bold text-slate-300">
                <span>Séance ${echapper(ev.seance || '?')}</span>
                <span class="text-white font-black">${echapper(contrat ? libelleContrat(infoContrat(contrat, liste)) : ev.moi)}</span>
                <span class="text-[10px] ${ev.source === 'juge' ? 'text-blue-300' : 'text-slate-500'}">
                    ${ev.source === 'juge' ? '⚖️ juge' : '🪞 élève'}${groupe ? ` · groupe ${echapper(libelleContrat(infoContrat(groupe, liste)))}` : ''}
                </span>
            </div>`;
    }).join('');

    return `
        <details class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <summary class="cursor-pointer text-[10px] font-black text-slate-400 uppercase">Mon historique (${entrees.length})</summary>
            <div class="mt-1 space-y-0.5">${lignes}</div>
        </details>`;
}

// ============================================================
// ÉCRAN 4 bis (suite) — RENDU DE L'AUTO-ÉVALUATION
// ============================================================
function afficherAutoeval() {
    if (!container) return;
    ecranCourant = 'autoeval';

    const liste = contratsDanseur();
    const seance = seanceCourante();
    if (!liste.length) {
        container.innerHTML = `
            <div class="text-center space-y-2">
                <div class="text-5xl">🪞</div>
                <h2 class="font-black text-white text-lg uppercase">Aucun contrat</h2>
                <p class="text-sm text-slate-400 font-bold">Le professeur doit d'abord transmettre la configuration.</p>
            </div>
            <button onclick="window.danseRoles()" class="w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Retour aux rôles</button>`;
        return;
    }

    if (!autoevalInitialisee) initialiserAutoeval();

    const contratChoisi = liste.find(c => c.id === choixMoi) || null;
    const actuelle = autoevalDeSeance(autoevals, codeDanseur, seance);
    const actuelleInfo = contratDepuisAutoeval(actuelle, liste);
    const precedente = autoevalPrecedente(autoevals, codeDanseur, seance);
    const precedenteInfo = contratDepuisAutoeval(precedente, liste);
    const envoiPossible = !!contratChoisi && !autoevalEnCours;

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-amber-400 uppercase text-sm">🪞 Je m'évalue · séance ${seance}</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        <div class="bg-slate-800 border-2 border-amber-500 rounded-2xl p-3 space-y-1">
            <p class="text-xs font-black text-white uppercase">Où en es-tu aujourd'hui ?</p>
            <p class="text-[11px] text-slate-300 font-bold">
                Touche d'abord un emplacement, puis la carte de ton niveau : c'est <span class="text-white">ton auto-évaluation</span>.
                Le juge la confirmera ou l'ajustera après ton passage.
            </p>
            ${precedenteInfo
                ? `<p class="text-[11px] font-bold text-blue-300">↩︎ Séance ${precedente.seance} : ${echapper(libelleContrat(precedenteInfo.contrat))}</p>`
                : ''}
            ${actuelleInfo
                ? `<p class="text-[11px] font-bold text-emerald-300">✅ Déjà enregistré pour cette séance : ${echapper(libelleContrat(actuelleInfo.contrat))} ${actuelle.source === 'juge' ? '(par le juge)' : '(par toi)'}</p>`
                : ''}
        </div>
        <div class="sticky top-0 z-20 -mx-2 px-2 pt-1 pb-2 bg-slate-900/95 backdrop-blur space-y-1">
            <div class="grid grid-cols-2 gap-2">
                ${htmlSlotNiveau('moi')}
                ${htmlSlotNiveau('groupe')}
            </div>
            <p class="text-[10px] font-black text-amber-700 text-center leading-tight">${htmlAideSlot()}</p>
        </div>
        <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
                <div class="text-xs font-black text-blue-400 uppercase">🎯 Les 15 niveaux</div>
                <div class="text-[10px] text-slate-500 font-bold">Touche une carte</div>
            </div>
            ${htmlGrilleNiveaux()}
        </div>
        ${contratChoisi
            ? `<div class="space-y-1">
                   <div class="text-[10px] font-black text-slate-400 uppercase">Ton choix</div>
                   ${htmlApercuContrat(contratChoisi)}
               </div>`
            : ''}
        <button onclick="window.danseEnvoyerAutoeval()" ${envoiPossible ? '' : 'disabled'}
                class="w-full ${envoiPossible ? 'bg-amber-600 border-amber-400' : 'bg-slate-700 border-slate-600 opacity-60'} py-4 rounded-2xl font-black text-base text-white border-2 active:scale-95">
            ${autoevalEnCours ? 'Envoi…' : (contratChoisi ? '📤 Envoyer mon auto-évaluation' : '🪞 Touche d\'abord ta carte')}
        </button>
        ${htmlHistoriqueAutoeval(codeDanseur)}
        <button onclick="window.danseRoles()" class="w-full bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Retour aux rôles</button>
    `;
}

// Re-rendu après un geste : on garde la position de défilement pour que l'élève
// reste sur la carte qu'il vient de toucher (pas de saut en haut de l'écran).
function rerendreAutoeval() {
    const y = window.scrollY;
    afficherAutoeval();
    if (typeof window.scrollTo === 'function') window.scrollTo(0, y);
}

window.danseAutoevalSlot = function (champ) {
    slotActif = champ === 'groupe' ? 'groupe' : 'moi';
    rerendreAutoeval();
};

window.danseAutoevalCarte = function (id) {
    const contrat = contratParId(id);
    if (!contrat) return;
    if (slotActif === 'groupe') choixNiveauGroupe = contrat.id;
    else choixMoi = contrat.id;
    rerendreAutoeval();
};

window.danseAutoevalRetirerGroupe = function () {
    choixNiveauGroupe = '';
    slotActif = 'groupe';
    rerendreAutoeval();
};

window.danseEnvoyerAutoeval = async function () {
    const liste = contratsDanseur();
    const contrat = liste.find(c => c.id === choixMoi);
    if (!contrat) {
        alert("Choisis ton niveau avant d'envoyer.");
        return;
    }
    const seance = seanceCourante();
    autoevalEnCours = true;
    afficherAutoeval();

    const entree = {
        moi: contrat.id,
        groupe: choixNiveauGroupe || null,
        source: 'eleve'
    };
    try {
        await setDanseAutoeval(classe, codeDanseur, seance, entree);
        majAutoevalLocale(codeDanseur, seance, entree);
    } catch (err) {
        console.error('[danse] Auto-évaluation impossible :', err);
        autoevalEnCours = false;
        afficherAutoeval();
        alert('❌ Envoi impossible. Vérifie la connexion.');
        return;
    }
    autoevalEnCours = false;
    afficherConfirmationAutoeval(contrat, seance);
};

function afficherConfirmationAutoeval(contrat, seance) {
    if (!container) return;
    ecranCourant = 'autoeval-resultat';
    const groupe = choixNiveauGroupe
        ? contratsDanseur().find(c => c.id === choixNiveauGroupe)
        : null;

    container.innerHTML = `
        <div class="text-center space-y-1">
            <div class="text-6xl">🪞</div>
            <div class="text-xl font-black text-white">C'est noté !</div>
            <div class="text-xs font-bold text-slate-400">Séance ${seance}</div>
        </div>
        <div class="rounded-2xl p-4 text-center font-black"
             style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
            <div class="text-4xl">${contrat.emoji || EMOJI_DANSEUR}</div>
            <div class="text-lg uppercase">${echapper(libelleContrat(contrat))} — ${echapper(contrat.titre || '')}</div>
        </div>
        ${groupe ? `<p class="text-[11px] text-slate-400 font-bold text-center">Niveau du groupe : <span class="text-white">${echapper(libelleContrat(groupe))}</span></p>` : ''}
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-xs font-bold text-slate-300">
                ⚖️ Pendant ton passage, un camarade juge observera ta phrase : il confirmera ce niveau ou l'ajustera.
                Ton auto-évaluation reste la base de ta progression.
            </p>
        </div>
        <div class="grid grid-cols-1 gap-2">
            <button onclick="window.danseModifierAutoeval()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">✏️ Modifier mon niveau</button>
            <button onclick="window.danseRoles()" class="bg-emerald-600 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Retour aux rôles</button>
        </div>
    `;
}

window.danseModifierAutoeval = function () { afficherAutoeval(); };

// ============================================================
// ÉCRAN 5 — JUGE : UN PASSAGE, PUIS « JE CONFIRME » OU « J'AJUSTE »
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
            notes = {};
            declarees = {};
            conseilChoisi = '';
            annonceJuge = null;
            ajustementOuvert = false;
            niveauAjuste = '';
            afficherGrilleJuge();
        },
        onQuitter: () => afficherMenuRoles(),
        labelQuitter: '← Retour aux rôles'
    });
}

function htmlIndicateur(ind) {
    const valeur = notes[ind.id];
    const options = ind.options.map(o => {
        const actif = valeur === o.valeur;
        return `
        <button id="danse-opt-${ind.id}-${o.valeur}"
                onclick="window.danseNoter('${ind.id}', ${o.valeur})"
                class="w-full text-left px-3 py-2 rounded-xl border-2 ${actif ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-600 bg-slate-800 text-slate-300'} text-xs font-bold active:scale-95">
            ${o.valeur === 0 ? '⬜' : o.valeur === 1 ? '🟨' : '🟩'} ${echapper(o.label)}
        </button>`;
    }).join('');
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-blue-400 uppercase">Indicateur ${ind.n} — ${echapper(ind.titre)}</div>
            <p class="text-[11px] text-slate-500 mt-1 mb-2">${echapper(ind.aide)}</p>
            <div class="space-y-1">${options}</div>
        </div>`;
}

// Contrat sur lequel porte la grille : le niveau annoncé, ou celui que le juge
// est en train de choisir quand il ajuste (les exigences affichées suivent).
function contratCibleJuge() {
    if (!annonceJuge) return null;
    if (ajustementOuvert && niveauAjuste) {
        const choix = contratsDanseur().find(c => c.id === niveauAjuste);
        if (choix) return choix;
    }
    return annonceJuge.contrat;
}

function htmlExigencesDeclaratives() {
    const contrat = contratCibleJuge();
    const ids = (contrat?.exigences || []).filter(id => id === 'orientations-3' || id === 'procede' || id === 'memoire' || id === 'regard-public' || id === 'creation');
    if (!ids.length) return '';
    const lignes = ids.map(id => {
        const ex = EXIGENCES.find(e => e.id === id);
        if (!ex) return '';
        return `
            <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300 py-1">
                <input type="checkbox" ${declarees[id] ? 'checked' : ''}
                       onchange="window.danseExigence('${id}', this.checked)">
                ${echapper(ex.label)}
            </label>`;
    }).join('');
    return `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-amber-400 uppercase">Exigences du niveau à cocher</div>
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
    const scores = deduireScores(notes);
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
    const valeur = notes[indId];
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

// Bandeau « ce que le danseur annonce » : c'est l'indice de départ du juge.
function htmlAnnonceNiveau(annonce) {
    if (!annonce) return '';
    const seance = seanceCourante();
    const derniere = derniereAutoeval(autoevals, codeCible);
    const precedente = autoevalPrecedente(autoevals, codeCible, seance);
    const precedentInfo = contratDepuisAutoeval(precedente, contratsDanseur());

    const provenance = annonce.source === 'juge'
        ? 'niveau déjà ajusté par un juge'
        : annonce.source === 'eleve'
            ? `niveau déclaré par le danseur (séance ${derniere ? derniere.seance : seance})`
            : "aucune auto-évaluation : niveau de référence proposé";
    const groupeInfo = derniere && derniere.groupe
        ? contratDepuisAutoeval({ moi: derniere.groupe }, contratsDanseur())
        : null;

    return `
        <div class="bg-slate-800 border-2 border-amber-500 rounded-2xl p-3 space-y-1">
            <div class="text-[10px] uppercase font-black text-slate-400">🪞 Niveau annoncé</div>
            <div class="text-sm font-black text-white">${echapper(libelleContrat(annonce.info?.contrat || annonce.contrat))} — ${echapper(annonce.contrat.titre || '')}</div>
            <p class="text-[11px] text-slate-400 font-bold">${echapper(provenance)}.</p>
            ${groupeInfo ? `<p class="text-[11px] text-slate-400 font-bold">Niveau du groupe annoncé : <span class="text-slate-200">${echapper(libelleContrat(groupeInfo.contrat))}</span></p>` : ''}
            ${precedentInfo ? `<p class="text-[11px] text-slate-500 font-bold">↩︎ Séance ${precedente.seance} : ${echapper(libelleContrat(precedentInfo.contrat))}</p>` : ''}
        </div>`;
}

// Décision du juge : confirmer le niveau annoncé, ou en choisir un autre.
function htmlDecisionJuge(annonce) {
    if (!annonce) {
        return `<div class="bg-amber-950 border border-amber-700 rounded-2xl p-3">
                    <p class="text-xs font-bold text-amber-200">Aucun contrat disponible : la configuration n'est pas transmise.</p>
                </div>`;
    }
    const libelle = libelleContrat(annonce.info?.contrat || annonce.contrat);
    const liste = contratsDanseur();
    const valeur = niveauAjuste || annonce.contrat.id;

    return `
        <div class="bg-slate-900 border-2 border-emerald-600 rounded-2xl p-3 space-y-2">
            <div class="text-[10px] uppercase font-black text-emerald-400">Ma décision de juge</div>
            <button onclick="window.danseConfirmer()"
                    class="w-full bg-emerald-600 py-3 rounded-xl font-black text-sm text-white border-2 border-emerald-400 active:scale-95">
                ✅ Je confirme : ${echapper(libelle)}
            </button>
            <button onclick="window.danseBasculerAjustement()"
                    class="w-full bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">
                ✏️ J'ajuste le niveau
            </button>
            ${ajustementOuvert ? `
                <div class="bg-slate-800 border border-slate-600 rounded-xl p-2 space-y-2">
                    <label class="text-[10px] font-black text-slate-400 uppercase">Niveau retenu</label>
                    <select onchange="window.danseChoisirNiveau(this.value)"
                            class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white">
                        ${htmlOptionsContrats(valeur)}
                    </select>
                    ${htmlApercuContrat(liste.find(c => c.id === valeur) || annonce.contrat)}
                    <button onclick="window.danseEnregistrerAjustement()"
                            class="w-full bg-blue-600 py-3 rounded-xl font-black text-sm text-white active:scale-95">
                        📤 Enregistrer ce niveau
                    </button>
                </div>` : ''}
        </div>`;
}

function rendreCorpsGrille() {
    const el = document.getElementById('danse-corps');
    if (!el) return;
    const indicateurs = GRILLE_OBSERVATEUR.map(ind => htmlIndicateur(ind)).join('');
    el.innerHTML = `
        <div class="bg-slate-800 border-2 border-blue-500 rounded-2xl p-3 text-center">
            <div class="text-[10px] uppercase font-bold text-slate-400">Score de l'observation (indicatif)</div>
            <div id="danse-score-live" class="text-xs font-bold text-slate-300 mt-1">${htmlScoreLive()}</div>
        </div>
        <div class="space-y-2">${indicateurs}</div>
        ${htmlExigencesDeclaratives()}
        ${htmlConseils()}
        ${htmlDecisionJuge(annonceJuge)}
    `;
}

let tirageCible = null;
// Carte personnelle du danseur observé (index = position dans le groupe).
let carteCibleJuge = null;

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

    // Le juge part TOUJOURS du niveau annoncé par le danseur : il ne fait que
    // le confirmer ou l'ajuster (le score de la grille reste indicatif).
    annonceJuge = niveauAnnonce(codeCible);
    ajustementOuvert = false;
    niveauAjuste = '';

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-blue-400 uppercase text-sm">⚖️ Juge (<span class="whitespace-nowrap">${echapper(libelleCode(codeJuge))}</span>) → danseur (<span class="whitespace-nowrap">${echapper(libelleCode(codeCible))}</span>)</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        ${htmlAnnonceNiveau(annonceJuge)}
        ${htmlContrat(annonceJuge ? annonceJuge.contrat : null)}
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
    notes[indId] = Number(valeur);
    majBoutonsIndicateur(indId);
    rafraichirScoreLive();
};

window.danseExigence = function (id, coche) {
    declarees[id] = !!coche;
};

window.danseConseil = function (id) {
    conseilChoisi = id;
};

window.danseBasculerAjustement = function () {
    ajustementOuvert = !ajustementOuvert;
    if (!ajustementOuvert) niveauAjuste = '';
    rendreCorpsGrille();
};

window.danseChoisirNiveau = function (id) {
    niveauAjuste = String(id || '');
    rendreCorpsGrille();
};

window.danseConfirmer = function () { enregistrerEvaluation('confirmer'); };
window.danseEnregistrerAjustement = function () { enregistrerEvaluation('ajuster'); };

// ============================================================
// ENREGISTREMENT DE LA DÉCISION DU JUGE
// ============================================================
function observationRenseignee() {
    return Object.keys(notes || {}).length > 0;
}

/**
 * Le juge enregistre sa décision :
 *  - l'auto-évaluation de la séance est réécrite (`source: 'juge'`) avec le
 *    niveau retenu : c'est le niveau OFFICIEL du danseur ;
 *  - la tentative garde la trace de l'observation (grille + score, secondaires).
 * @param {'confirmer'|'ajuster'} decision
 */
async function enregistrerEvaluation(decision = 'confirmer') {
    const annonce = annonceJuge;
    if (!annonce) {
        alert("Aucun niveau à confirmer : la configuration n'est pas transmise.");
        return;
    }
    if (!observationRenseignee()) {
        alert('Coche au moins un indicateur avant de confirmer ou d’ajuster.');
        return;
    }

    const liste = contratsDanseur();
    const contratFinal = decision === 'ajuster'
        ? (liste.find(c => c.id === niveauAjuste) || annonce.contrat)
        : annonce.contrat;

    const seance = seanceCourante();
    const resultat = evaluerContratDanse(contratFinal, notes, declarees);
    const profil = profilDuGroupe(notes);
    const conseil = conseilChoisi || conseilPrioritaire(notes);
    const ancienne = derniereAutoeval(autoevals, codeCible);

    // 1) Niveau officiel : le juge réécrit l'auto-évaluation de la séance. Il
    //    conserve le niveau de groupe déclaré par l'élève (autre information).
    const entree = {
        moi: contratFinal.id,
        groupe: (ancienne && ancienne.groupe) || null,
        source: 'juge'
    };
    try {
        await setDanseAutoeval(classe, codeCible, seance, entree);
        majAutoevalLocale(codeCible, seance, entree);
    } catch (err) {
        console.error('[danse] Niveau non enregistré :', err);
        alert('❌ Enregistrement du niveau impossible. Vérifie la connexion.');
        return;
    }

    // 2) Trace de l'observation : historique du kiosk, Live, TV et exports.
    const payload = {
        code: String(codeCible),
        juge: String(codeJuge),
        contrat: contratFinal.id,
        contratAnnonce: annonce.contrat.id,
        decision,
        notes: { ...notes },
        exigences: { ...declarees },
        execution: resultat.execution,
        interpretation: resultat.interpretation,
        scoreParlant: resultat.scoreParlant,
        valide: resultat.valide,
        manques: resultat.manques.join(' | '),
        profil,
        conseil,
        passage: 1,
        seance,
        timestamp: Date.now(),
        valideParProf: config.validationProfRequise ? false : true,
        carte: carteCibleJuge || (tirageCible?.cartes || [])[0] || null,
        cartes: (tirageCible?.cartes || []).slice(),
        organisation: tirageCible?.organisation || null
    };
    try {
        await addDanseTentative(classe, payload);
        // Mise à jour optimiste (l'écouteur Firebase confirmera ensuite).
        tentatives[`local-${payload.timestamp}`] = payload;
    } catch (err) {
        console.error('[danse] Observation non enregistrée :', err);
        alert("⚠️ Le niveau est enregistré, mais l'observation (grille) ne l'est pas. Vérifie la connexion.");
    }

    afficherResultat(contratFinal, resultat, profil, conseil, decision, annonce, seance);
}

function afficherResultat(contrat, resultat, profil, conseil, decision, annonce, seance) {
    if (!container) return;
    ecranCourant = 'resultat';

    const valide = !!resultat.valide;
    const profilInfo = PROFILS.find(p => p.id === profil) || null;
    const conseilInfo = CONSEILS.find(c => c.id === conseil) || CONSEILS[0];
    const contratAnnonce = annonce ? (annonce.contrat || null) : null;
    const ajuste = decision === 'ajuster' && contratAnnonce && contratAnnonce.id !== contrat.id;
    const infoFinal = infoContrat(contrat, contratsDanseur());

    if (valide) {
        jouerFanfare();
        lancerFeuxArtifice({ duree: 1600, couleur: contrat.couleur });
    }

    const enteteDecision = contratAnnonce
        ? (ajuste
            ? `✏️ Niveau ajusté — le danseur annonçait ${echapper(libelleContrat(infoContrat(contratAnnonce, contratsDanseur())))}.`
            : `✅ Niveau confirmé — le danseur annonçait ${echapper(libelleContrat(infoContrat(contratAnnonce, contratsDanseur())))}.`)
        : '';

    const manquesHtml = (!valide && resultat.manques.length)
        ? `<div class="bg-amber-950 border border-amber-700 rounded-2xl p-3">
               <div class="text-xs font-black text-amber-400 uppercase mb-1">À retravailler</div>
               <ul class="text-[11px] text-amber-200 space-y-0.5">${resultat.manques.map(m => `<li>• ${echapper(m)}</li>`).join('')}</ul>
           </div>`
        : '';

    const verrou = config.validationProfRequise
        ? '<p class="text-[11px] font-bold text-amber-300 text-center">🔒 Le professeur peut entériner cette observation (verrou prof).</p>'
        : '<p class="text-[11px] font-bold text-emerald-300 text-center">🔓 Niveau enregistré : sa progression est à jour.</p>';

    container.innerHTML = `
        <div class="text-center space-y-1">
            <div class="text-6xl">🪞</div>
            <div class="text-xs font-black text-slate-400 uppercase">Niveau officiel — séance ${seance}</div>
        </div>
        <div class="rounded-2xl p-4 text-center font-black"
             style="background:${contrat.couleur}; color:${texteSurFond(contrat.couleur)}">
            <div class="text-4xl">${contrat.emoji || EMOJI_DANSEUR}</div>
            <div class="text-lg uppercase">${echapper(libelleContrat(infoFinal))} — ${echapper(contrat.titre || '')}</div>
        </div>
        ${enteteDecision ? `<p class="text-xs font-bold text-center ${ajuste ? 'text-blue-300' : 'text-emerald-300'}">${enteteDecision}</p>` : ''}
        <div class="bg-slate-900 border border-slate-700 rounded-2xl px-3 py-2 flex items-center justify-between">
            <span class="text-xs font-bold text-slate-400">Score de l'observation (indicatif)</span>
            <span class="text-sm font-black text-white">${resultat.scoreParlant}
                <span class="text-[10px] text-slate-500">(exé ${resultat.execution} · int ${resultat.interpretation})</span>
            </span>
        </div>
        ${verrou}
        ${manquesHtml}
        ${profilInfo ? `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-blue-400 uppercase">${profilInfo.emoji} Profil observé</div>
            <p class="text-sm font-black text-white">${echapper(profilInfo.titre)}</p>
            <p class="text-[11px] text-slate-400">${echapper(profilInfo.descriptif)}</p>
        </div>` : ''}
        ${conseilInfo ? `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <div class="text-xs font-black text-emerald-400 uppercase">🎯 Conseil à donner</div>
            <p class="text-xs text-slate-300 font-bold">${echapper(conseilInfo.label)}</p>
        </div>` : ''}
        <div class="grid grid-cols-2 gap-2">
            <button onclick="window.danseAutreDanseur()" class="bg-blue-600 py-3 rounded-2xl font-black text-xs text-white active:scale-95">⚖️ Juger un autre danseur</button>
            <button onclick="window.danseRoles()" class="bg-slate-700 py-3 rounded-2xl font-black text-xs text-white active:scale-95">← Rôles</button>
        </div>
    `;
}

window.danseAutreDanseur = function () {
    codeCible = '';
    notes = {};
    declarees = {};
    conseilChoisi = '';
    annonceJuge = null;
    ajustementOuvert = false;
    niveauAjuste = '';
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
                <li>Je regarde le passage sans parler ni aider.</li>
                <li>Je coche <span class="text-white font-bold">une seule case</span> par indicateur, une seule fois.</li>
                <li>Je compte à voix basse jusqu'à 4 pour vérifier la statue finale.</li>
                <li>Je choisis <span class="text-white font-bold">1 seule priorité</span> de conseil pour la séance suivante.</li>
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

// ============================================================
// ÉCRAN 7 — MUSIQUE : DÉPÔT D'UNE URL YOUTUBE
// ============================================================
// Le groupe colle l'URL d'une vidéo YouTube ; elle remonte sur l'iPad du
// professeur (branché sur l'enceinte Bluetooth). Aucune donnée nominative :
// seule l'URL (validée) et le label du groupe sont transmis.
function afficherMusique() {
    if (!container) return;
    ecranCourant = 'musique';

    const labelGroupe = String(groupeCourant?.label || '').trim() || 'Mon groupe';

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="font-black text-rose-400 uppercase text-sm">🎵 Une musique pour la séance</h2>
            <button onclick="window.danseRoles()" class="bg-slate-700 px-3 py-1.5 rounded-xl font-black text-xs text-white">← Rôles</button>
        </div>
        <div class="bg-slate-800 border-2 border-rose-500 rounded-2xl p-3 space-y-2">
            <p class="text-xs text-slate-300 font-bold">
                Colle ici l'URL d'une vidéo YouTube. Elle remontera sur l'iPad du professeur, branché sur l'enceinte.
            </p>
            <input id="danse-musique-url" type="url" inputmode="url" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                   onkeydown="if(event.key==='Enter'){event.preventDefault();window.danseEnvoyerMusique();}"
                   placeholder="https://youtube.com/watch?v=…"
                   class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-3 text-sm font-bold text-white placeholder:text-slate-500">
            <p id="danse-musique-retour" class="text-xs font-bold text-emerald-300 hidden"></p>
            <button onclick="window.danseEnvoyerMusique()"
                    class="w-full bg-rose-600 py-3 rounded-2xl font-black text-sm text-white border-2 border-rose-400 active:scale-95">
                📤 Envoyer au professeur
            </button>
            <p class="text-[10px] text-slate-500 font-bold text-center">👥 ${echapper(labelGroupe)}</p>
        </div>
    `;
}

window.danseEnvoyerMusique = async function () {
    const champ = document.getElementById('danse-musique-url');
    const retour = document.getElementById('danse-musique-retour');
    if (!champ || !retour) return;

    const url = normaliserUrlYoutube(champ.value);
    if (!url) {
        retour.textContent = '❌ URL YouTube non reconnue. Colle un lien « youtube.com/watch?v=… », « youtu.be/… » ou « Shorts ».';
        retour.classList.remove('hidden');
        return;
    }

    const groupe = String(groupeCourant?.label || '').trim();
    try {
        await addDanseMusique(classe, { url, groupe });
        champ.value = '';
        retour.textContent = '✅ Musique envoyée au professeur !';
    } catch (err) {
        console.error('[danse] Envoi de la musique impossible :', err);
        retour.textContent = '❌ Envoi impossible. Vérifie la connexion.';
    }
    retour.classList.remove('hidden');
};
