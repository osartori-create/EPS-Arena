// src/js/modules/cross-training/cross-training-verif.js
// Écran de VÉRIFICATION de la fiche papier lue par la caméra du kiosk élève :
// un CLONE de la fiche (numéro, temps du WOD, une ligne par exercice avec la
// couleur de son niveau) dont chaque chiffre est un TAMBOUR À TROIS ÉTAGES
// (valeur précédente / actuelle / suivante) : taper le voisin ou faire glisser
// verticalement corrige un chiffre mal lu, sur place.
//
// Le même écran sert de FICHE NUMÉRIQUE quand l'élève n'a pas de fiche papier :
// mode 'saisie' sur un résultat vierge (resultatVierge()), de la même forme que
// celui de lireFiche() — le numéro va de 1 à 99 (deux chiffres) et son tambour
// des dizaines s'arrête à 3 (0..39) sauf si le numéro affiché est plus grand
// (dizaineMaxNumero).
//
// Deux parties dans ce fichier :
//   1. le MODÈLE PUR, testable en Node sans DOM — le pas d'un tambour
//      (pasChiffre), la décomposition des REP (0..199, centaine bornée 0-1) et
//      du temps (« mmss », 0:00 = aucun temps), la vue de la fiche (vueFiche) et
//      les mutateurs qui réécrivent EN PLACE le résultat de lireFiche() : le
//      kiosk (enregistrerFiche) relit resultat.code, resultat.temps et
//      validations[i].{reps, rang, noRep} — corriger le résultat suffit ;
//   2. le DOM — creerFicheVerification({ zone, resultat, config, onChangement })
//      construit la fiche clonée dans `zone`. Les écouteurs (clic, clavier,
//      glissement) sont posés UNE FOIS sur le conteneur, stable d'un rendu à
//      l'autre, et chaque rendu rend le focus à la commande utilisée (data-cle).
//
// Aucun accès au DOM à l'import : importer ce module en Node (tests) ne touche
// ni à document ni à window.

import { NIVEAUX_CROSS, construireConfigContratsDefaut } from './cross-training-config.js';
import { decrireFiche, tempsFiche, exercicesLecon, NUMERO_MAX } from './cross-training-fiche.js';

// ============================================================
// TAMBOURS, REP ET TEMPS (calculs purs)
// ============================================================

const POIDS_REP = [100, 10, 1];
const CLES_REP = ['centaines', 'dizaines', 'unites'];
// Dizaine maximale ORDINAIRE du numéro personnel : 3 (0..39, les classes
// usuelles) — la dizaine des numéros 1..39. Au-delà de 39 le tambour s'élargit
// à la dizaine du numéro affiché (voir dizaineMaxNumero), sans jamais dépasser
// NUMERO_MAX (99 : deux chiffres, comme la fiche papier).
const DIZAINE_MAX = 3;

/**
 * Poids d'une position de chiffre dans un total de REP :
 * 0 = centaines (×100), 1 = dizaines (×10), 2 = unités (×1).
 * @param {number} position
 * @returns {number|null} null hors des trois positions
 */
export function poidsChiffre(position) {
    const p = Number(position);
    return Number.isInteger(p) && p >= 0 && p < POIDS_REP.length ? POIDS_REP[p] : null;
}

/**
 * Un cran de tambour : valeur + delta, en bouclant dans [min, max]
 * (9 + 1 → 0, 0 − 1 → 9). Une valeur absente ou illisible part de `min`.
 * @param {number} valeur
 * @param {number} delta
 * @param {number} [min=0]
 * @param {number} [max=9]
 * @returns {number}
 */
export function pasChiffre(valeur, delta, min = 0, max = 9) {
    const bas = Math.trunc(Number(min)) || 0;
    const haut = Number.isFinite(Number(max)) ? Math.trunc(Number(max)) : bas;
    const borneMax = haut >= bas ? haut : bas;
    const taille = borneMax - bas + 1;
    const pas = Math.trunc(Number(delta)) || 0;
    const brut = Number(valeur);
    const depart = Number.isFinite(brut) ? Math.trunc(brut) : bas;
    const rang = (((depart - bas + pas) % taille) + taille) % taille;
    return bas + rang;
}

/**
 * Dizaine maximale du tambour du numéro pour un numéro donné : 3 par défaut
 * (0..39, les classes usuelles), élargie à la dizaine du numéro quand il
 * dépasse 39 (45 → 4, 78 → 7, 99 → 9) : un numéro saisi au pavé au-delà de 30
 * (NUMERO_MAX = 99, deux chiffres) reste ainsi affichable et corrigeable au
 * tambour, sans ajouter de dizaines inutiles pour les numéros usuels. Un
 * numéro illisible retombe sur la borne ordinaire (3), un numéro au-delà de 99
 * est ramené à 99 (9).
 * @param {string|number} code - numéro personnel (« 32 », « 45 », 78…)
 * @returns {number} 3 pour 0..39, puis la dizaine du numéro jusqu'à 9
 */
export function dizaineMaxNumero(code) {
    const nombre = Math.min(NUMERO_MAX, Math.max(0, Math.trunc(Number(code)) || 0));
    return Math.max(DIZAINE_MAX, Math.floor(nombre / 10));
}

/**
 * Décompose un total de REP (0..199) en trois chiffres : centaines (0 ou 1),
 * dizaines, unités. Utile aussi en mode « cases à cocher » (sans lecture écrite).
 * @param {number} valeur
 * @returns {{centaines:number, dizaines:number, unites:number}}
 */
export function decomposerRep(valeur) {
    const v = Math.min(199, Math.max(0, Math.trunc(Number(valeur)) || 0));
    return {
        centaines: Math.floor(v / 100),
        dizaines: Math.floor(v / 10) % 10,
        unites: v % 10
    };
}

/**
 * Recompose un total de REP depuis ses trois chiffres (centaines 0-1 : le total
 * ne dépasse jamais 199, comme sur la fiche).
 * @param {{centaines?:number, dizaines?:number, unites?:number}} chiffres
 * @returns {number}
 */
export function composerRep(chiffres = {}) {
    const borne = (v, max) => Math.min(max, Math.max(0, Math.trunc(Number(v)) || 0));
    return borne(chiffres.centaines, 1) * 100
        + borne(chiffres.dizaines, 9) * 10
        + borne(chiffres.unites, 9);
}

/**
 * Décompose un temps interne « mmss » (435 → 4:35) en minutes (0..9), dizaines
 * de secondes (0..5 sur la fiche) et unités de secondes.
 * @param {number|null} mmss
 * @returns {{minutes:number, dizaines:number, unites:number}|null} null si aucun temps
 */
export function decomposerTemps(mmss) {
    const v = Math.trunc(Number(mmss));
    if (!Number.isFinite(v) || v <= 0) return null;
    const entier = Math.min(999, v);
    const secondes = entier % 100;
    return {
        minutes: Math.floor(entier / 100) % 10,
        dizaines: Math.floor(secondes / 10),
        unites: secondes % 10
    };
}

/**
 * Recompose un temps « mmss » depuis ses trois chiffres ; 0:00 n'est pas un
 * temps (null), comme dans lireFiche().
 * @param {{minutes?:number, dizaines?:number, unites?:number}} chiffres
 * @returns {number|null}
 */
export function composerTemps(chiffres = {}) {
    const borne = (v, max) => Math.min(max, Math.max(0, Math.trunc(Number(v)) || 0));
    const valeur = borne(chiffres.minutes, 9) * 100
        + borne(chiffres.dizaines, 5) * 10
        + borne(chiffres.unites, 9);
    return valeur > 0 ? valeur : null;
}

// ============================================================
// SUGGESTIONS DE LECTURE (2e hypothèse d'un chiffre douteux)
// ============================================================
// Pour chaque chiffre écrit lu avec hésitation (`doute`), la deuxième
// hypothèse du classement remplace le chiffre à sa position (centaines,
// dizaines, unités) dans la valeur lue. Déplacé ici depuis
// cross-training-scan.js avec l'écran de vérification.
// Exportée pour les tests (calcul pur, sans DOM).
// @returns {Array<{valeur:number, doute:boolean}>} valeurs distinctes, au plus 3
export function alternativesRep(resultat, exercice, valeurLue) {
    const ecrit = resultat && resultat.ecrit;
    const ligne = ecrit && Array.isArray(ecrit.lignes) ? ecrit.lignes[exercice - 1] : null;
    const chiffres = ligne && Array.isArray(ligne.chiffres) ? ligne.chiffres : [];
    const poids = [100, 10, 1];
    const alternatives = [];
    chiffres.forEach((c) => {
        if (!c || c.vide || !c.doute) return;
        if (c.seconde === null || c.seconde === undefined || c.seconde === c.chiffre) return;
        const p = poids[c.position];
        if (!p) return;
        const actuel = Math.floor((Number(valeurLue) || 0) / p) % 10;
        const valeur = (Number(valeurLue) || 0) - actuel * p + c.seconde * p;
        if (valeur === valeurLue || valeur < 0 || valeur > 199) return;
        if (alternatives.some(a => a.valeur === valeur)) return;
        alternatives.push({ valeur, doute: true });
    });
    return alternatives.slice(0, 3);
}

// ============================================================
// MUTATEURS : réécrivent le résultat de lireFiche() EN PLACE
// ============================================================
// Le kiosk (cross-training-kiosk.js, enregistrerFiche) lit resultat.code,
// resultat.temps et validations[i].{reps, rang, noRep} : modifier ces champs
// suffit, aucune autre retouche n'est nécessaire. Les lectures d'origine
// restent dans resultat.coches (photo de la lecture) et resultat.ecrit.

const CHAMPS_TEMPS = { minutes: 9, dizaines: 5, unites: 9 };

function validationDe(resultat, index) {
    if (!resultat || !Array.isArray(resultat.validations)) return null;
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= resultat.validations.length) return null;
    return resultat.validations[i] || null;
}

/**
 * Fait tourner un chiffre du total de REP d'un exercice (delta = ±1 ou plus),
 * en bouclant : centaines 0-1, dizaines et unités 0-9.
 * @param {object} resultat - retour de lireFiche(), modifié en place
 * @param {number} index - rang de la validation dans resultat.validations
 * @param {number} position - 0 = centaines, 1 = dizaines, 2 = unités
 * @param {number} delta - nombre de crans (±)
 * @returns {number|null} le nouveau total, ou null si l'exercice / la position n'existe pas
 */
export function changerChiffreRep(resultat, index, position, delta) {
    const validation = validationDe(resultat, index);
    if (!validation || poidsChiffre(position) === null) return null;
    const p = Number(position);
    const cle = CLES_REP[p];
    const chiffres = decomposerRep(validation.reps);
    chiffres[cle] = pasChiffre(chiffres[cle], delta, 0, p === 0 ? 1 : 9);
    validation.reps = composerRep(chiffres);
    return validation.reps;
}

/**
 * Fixe le total de REP d'un exercice (suggestion « Peut-être » en un clic),
 * borné à 0..199.
 * @returns {number|null}
 */
export function fixerRep(resultat, index, valeur) {
    const validation = validationDe(resultat, index);
    if (!validation) return null;
    validation.reps = composerRep(decomposerRep(valeur));
    return validation.reps;
}

/**
 * Fait tourner un chiffre du NUMÉRO (position 0 = dizaine, 1 = unité). La
 * dizaine tourne sur 0..dizaineMaxNumero(numéro affiché) : 0-3 jusqu'à 39,
 * élargie à la dizaine du numéro au-delà (45 : 0-4, 78 : 0-7). Le numéro 00
 * reste atteignable au passage : c'est l'enregistrement qui le refuse
 * (controleSaisie pour la fiche numérique, le scan pour la fiche papier), et
 * 1..99 sont désormais tous valables (NUMERO_MAX = 99).
 *
 * Limite assumée du tambour : depuis un numéro ≥ 40, la dizaine ne peut que
 * redescendre ou repartir de 0 — un cran vers le bas ramène sous la dizaine
 * haute (78 → 68, la borne redescend à 6), un cran vers le haut depuis la
 * dizaine haute repasse à 0 (45 → 05, la borne redevient 3). Pour remonter
 * (32 → 45, 68 → 78), on repasse par le pavé du numéro ou par « ← Mes rôles ».
 * @returns {string|null} le nouveau numéro (« 5 », « 23 »…), ou null si absent
 */
export function changerNumero(resultat, position, delta) {
    if (!resultat) return null;
    const code = String(resultat.code === null || resultat.code === undefined ? '' : resultat.code)
        .padStart(2, '0');
    const chiffres = [Number(code[0]) || 0, Number(code[1]) || 0];
    const p = Number(position) === 0 ? 0 : 1;
    chiffres[p] = pasChiffre(chiffres[p], delta, 0, p === 0 ? dizaineMaxNumero(resultat.code) : 9);
    resultat.code = String(chiffres[0] * 10 + chiffres[1]);
    return resultat.code;
}

/**
 * Fait tourner un chiffre du TEMPS du WOD (minutes 0-9, dizaines de secondes
 * 0-5, unités 0-9). 0:00 efface le temps (null), comme à la lecture.
 * @returns {number|null} le nouveau temps « mmss », ou null (aucun temps)
 */
export function changerTemps(resultat, champ, delta) {
    if (!resultat) return null;
    if (!Object.prototype.hasOwnProperty.call(CHAMPS_TEMPS, champ)) return null;
    const chiffres = decomposerTemps(resultat.temps) || { minutes: 0, dizaines: 0, unites: 0 };
    chiffres[champ] = pasChiffre(chiffres[champ], delta, 0, CHAMPS_TEMPS[champ]);
    resultat.temps = composerTemps(chiffres);
    return resultat.temps;
}

/**
 * Change le niveau d'un exercice (pastilles N1..N4), borné à 1..4.
 * @returns {number|null} le niveau retenu
 */
export function changerNiveau(resultat, index, rang) {
    const validation = validationDe(resultat, index);
    if (!validation) return null;
    const r = Math.min(4, Math.max(1, Math.trunc(Number(rang)) || 1));
    validation.rang = r;
    return r;
}

/**
 * Fait tourner le total de NO REP d'un exercice (0..9, comme la fiche).
 * @returns {number|null}
 */
export function changerNoRep(resultat, index, delta) {
    const validation = validationDe(resultat, index);
    if (!validation) return null;
    validation.noRep = pasChiffre(validation.noRep, delta, 0, 9);
    return validation.noRep;
}

// ============================================================
// VUE DE LA FICHE (pure) : ce que l'écran cloné affiche
// ============================================================
// Couleur du badge d'une ligne SANS niveau : fiche numérique encore à remplir
// (rang 0, voir resultatVierge()).
const COULEUR_VIDE = '#94a3b8';

function chiffreDe(valeur, position) {
    const chiffres = decomposerRep(valeur);
    return chiffres[CLES_REP[position]] || 0;
}

/**
 * Vue de la fiche lue (ou de la fiche numérique en cours de saisie), pour
 * l'écran cloné : numéro, temps et une ligne par exercice (couleur du niveau,
 * REP en trois chiffres avec leur doute de lecture, NO REP, suggestions).
 * Recalculée après chaque correction.
 *
 * Chaque ligne porte `choisie` : false quand le niveau n'est pas encore choisi
 * (rang 0 — fiche NUMÉRIQUE seulement, aucune lecture ne produit rang 0) ; son
 * `niveau` est alors vide et sa `couleur` neutre (COULEUR_VIDE) : le badge
 * affiche « EX n · à remplir ».
 *
 * Chaque chiffre porte : `chiffre` (valeur actuelle), `lu` (chiffre lu sur la
 * fiche), `doute` (lecture hésitante), `seconde` (2e hypothèse de lecture) et
 * `modifie` (l'élève a corrigé ce chiffre). Un chiffre douteux NON corrigé
 * s'affiche en orange ; une ligne ou un chiffre corrigés passent en indigo.
 * `modifie` d'une ligne compare au résultat de la lecture (`resultat.coches`),
 * dans les deux modes (REP écrits et cases à cocher).
 *
 * @param {object} resultat - retour de lireFiche() ou resultatVierge(), corrigé ou non
 * @param {object} [config]
 * @returns {object|null} null si la lecture n'est pas valide
 */
export function vueFiche(resultat, config) {
    const cfg = config || construireConfigContratsDefaut();
    const description = decrireFiche(resultat, cfg);
    if (!description) return null;

    const validations = Array.isArray(resultat.validations) ? resultat.validations : [];
    const ecrit = resultat.ecrit || null;
    const lignesEcrites = ecrit && Array.isArray(ecrit.lignes) ? ecrit.lignes : [];
    const lignesLues = resultat.coches && Array.isArray(resultat.coches.lignes)
        ? resultat.coches.lignes
        : [];
    const doutes = Array.isArray(description.doutes) ? description.doutes : [];
    const code = String(resultat.code === null || resultat.code === undefined ? '' : resultat.code)
        .padStart(2, '0');

    const lignes = description.lignes.map((ligne) => {
        const index = validations.findIndex(v => v && v.mouvementId === ligne.mouvementId);
        const ligneFiche = Math.max(0, (Number(ligne.exercice) || 1) - 1);
        const lue = lignesLues[ligneFiche] || null;
        const ecrite = lignesEcrites[ligneFiche] || null;
        const chiffresEcrits = ecrite && Array.isArray(ecrite.chiffres) ? ecrite.chiffres : [];

        const reps = Number(ligne.reps) || 0;
        const chiffres = [0, 1, 2].map((position) => {
            const c = chiffresEcrits.find(x => x && Number(x.position) === position) || null;
            const actuel = chiffreDe(reps, position);
            const lu = c ? (Number.isInteger(c.chiffre) ? c.chiffre : 0) : actuel;
            return {
                position,
                chiffre: actuel,
                lu,
                doute: !!(c && c.doute && !c.vide),
                seconde: c && c.seconde !== null && c.seconde !== undefined ? c.seconde : null,
                modifie: c !== null && actuel !== lu
            };
        });

        // rang 0 = niveau pas encore choisi (fiche numérique à remplir) ; une
        // lecture ne produit jamais 0 (lireFiche() refuse une ligne qui porte
        // des mesures sans niveau).
        const rang = Math.min(4, Math.max(0, Math.trunc(Number(ligne.rang)) || 0));
        const niveau = NIVEAUX_CROSS.find(n => n.rang === rang) || null;
        const choisie = rang >= 1;
        const noRep = Number(ligne.noRep) || 0;
        const modifie = !!lue && (
            (Number(lue.reps) || 0) !== reps
            || (Number(lue.noRep) || 0) !== noRep
            || (Number(lue.niveau) || 0) !== rang
        );
        return {
            index,
            exercice: ligne.exercice,
            mouvementId: ligne.mouvementId,
            libelle: ligne.mouvement || '',
            rang,
            choisie,
            niveau: choisie ? (niveau ? niveau.label : `N${rang}`) : '',
            couleur: choisie ? (niveau ? niveau.couleur : '#475569') : COULEUR_VIDE,
            reps,
            noRep,
            modifie,
            chiffres,
            alternatives: ecrit ? alternativesRep(resultat, ligne.exercice, reps) : [],
            // Doutes de lecture qui portent encore : la ligne a au moins un
            // chiffre douteux que l'élève n'a pas corrigé.
            aVerifier: chiffres.some(c => c.doute && !c.modifie),
            // Doutes rédigés par lireFiche() pour CETTE ligne (« EX n … »).
            doutes: doutes.filter(d => String(d).startsWith(`EX ${ligne.exercice} `))
        };
    });

    const temps = tempsFiche(cfg) ? decomposerTemps(resultat.temps) : null;
    return {
        code: description.code,
        numero: {
            code,
            dizaine: Number(code[0]) || 0,
            unite: Number(code[1]) || 0,
            dizaineMax: dizaineMaxNumero(code)
        },
        temps: tempsFiche(cfg) ? (temps || { minutes: 0, dizaines: 0, unites: 0 }) : null,
        tempsRenseigne: !!temps,
        lignes,
        doutes,
        alertes: lignes.filter(l => l.aVerifier).reduce((acc, l) => acc.concat(l.doutes), []),
        modeEcrit: !!ecrit
    };
}

// ============================================================
// FICHE NUMÉRIQUE : SAISIE SANS FICHE PAPIER (pure)
// ============================================================
// Quand l'élève n'a pas de fiche papier, le kiosk fabrique un résultat VIERGE
// de la même forme que celui de lireFiche() : la fiche clonée, ses tambours et
// enregistrerFiche() s'appliquent tels quels. Un exercice sans niveau (rang 0)
// est un exercice NON RÉALISÉ : il s'ignore à l'enregistrement, tandis qu'une
// ligne qui porte des REP ou des NO REP sans niveau est refusée — la règle
// même de lireFiche() pour la fiche papier.

/**
 * Résultat « vierge » de la fiche numérique : le numéro personnel saisi,
 * aucun temps, aucune mesure, une ligne (rang 0) par exercice de la leçon.
 * @param {string|number} code - numéro personnel saisi (1..NUMERO_MAX)
 * @param {object} [config]
 * @returns {object} résultat de la forme de lireFiche() ({ ok: true, … })
 */
export function resultatVierge(code, config) {
    const cfg = config || construireConfigContratsDefaut();
    const nombre = parseInt(code, 10) || 0;
    return {
        ok: true,
        code: String(nombre),
        temps: null,
        ecrit: null,
        validations: exercicesLecon(cfg).map(m => ({
            mouvementId: m.id, rang: 0, reps: 0, noRep: 0
        })),
        coches: { lignes: null }
    };
}

/**
 * Pastille de niveau en mode SAISIE : toucher le niveau déjà choisi l'efface
 * (l'exercice n'a finalement pas été réalisé, rang 0), toucher un autre niveau
 * le remplace. Borné à N1..N4, comme changerNiveau().
 * @param {object} resultat - fiche numérique, modifiée en place
 * @param {number} index - rang de la ligne dans resultat.validations
 * @param {number} rang - niveau touché (1..4)
 * @returns {number|null} le niveau retenu (0 = aucun), ou null si la ligne n'existe pas
 */
export function basculerNiveau(resultat, index, rang) {
    const validation = validationDe(resultat, index);
    if (!validation) return null;
    const r = Math.min(4, Math.max(1, Math.trunc(Number(rang)) || 1));
    validation.rang = (Math.trunc(Number(validation.rang)) || 0) === r ? 0 : r;
    return validation.rang;
}

/**
 * Les lignes de la fiche qui portent un niveau : ce sont les seules qui
 * partent à l'enregistrement (une ligne sans niveau = exercice non réalisé).
 * @param {object} resultat
 * @returns {Array<object>} validations avec rang ≥ 1
 */
export function validationsChoisies(resultat) {
    const liste = (resultat && Array.isArray(resultat.validations)) ? resultat.validations : [];
    return liste.filter(v => v && (Math.trunc(Number(v.rang)) || 0) >= 1);
}

/**
 * Contrôle d'enregistrement de la fiche numérique, avec les règles de
 * lireFiche() : numéro de 1 à NUMERO_MAX, ligne vierge (ni niveau, ni mesure)
 * ignorée, ligne avec des REP ou des NO REP mais sans niveau refusée, et au
 * moins un exercice réalisé.
 * @param {object} resultat - fiche numérique (resultatVierge(), corrigée)
 * @returns {{ok:true}
 *          |{ok:false, motif:'numero', code:number}
 *          |{ok:false, motif:'niveau', exercice:number}
 *          |{ok:false, motif:'aucune'}}
 */
export function controleSaisie(resultat) {
    const code = parseInt(resultat && resultat.code, 10) || 0;
    if (code < 1 || code > NUMERO_MAX) return { ok: false, motif: 'numero', code };
    const validations = (resultat && Array.isArray(resultat.validations)) ? resultat.validations : [];
    for (let i = 0; i < validations.length; i++) {
        const v = validations[i] || {};
        if ((Math.trunc(Number(v.rang)) || 0) >= 1) continue;
        if ((Number(v.reps) || 0) > 0 || (Number(v.noRep) || 0) > 0) {
            return { ok: false, motif: 'niveau', exercice: i + 1 };
        }
    }
    if (validationsChoisies(resultat).length === 0) return { ok: false, motif: 'aucune' };
    return { ok: true };
}

/**
 * Réaligne la fiche numérique sur les exercices de la leçon quand le
 * professeur change la sélection en cours de route : un mouvement conservé
 * garde sa saisie, un nouveau arrive vierge (rang 0), un retiré disparaît.
 * @param {object} resultat - fiche numérique, modifiée en place
 * @param {object} [config]
 * @returns {object|null} le même résultat
 */
export function rafraichirSaisie(resultat, config) {
    if (!resultat) return null;
    const cfg = config || construireConfigContratsDefaut();
    const anciennes = Array.isArray(resultat.validations) ? resultat.validations : [];
    resultat.validations = exercicesLecon(cfg).map((m) => {
        const avant = anciennes.find(v => v && v.mouvementId === m.id);
        return avant || { mouvementId: m.id, rang: 0, reps: 0, noRep: 0 };
    });
    return resultat;
}

// ============================================================
// DOM : LA FICHE CLONÉE ET SES TAMBOURS
// ============================================================

// Palette de l'écran : neutre, lecture hésitante (orange — mêmes teintes que
// le dessin des cases écrites et l'ancien bandeau de doutes), chiffre corrigé
// (indigo). Les couleurs de NIVEAU viennent de NIVEAUX_CROSS (config.js).
const PALETTE = {
    encre: '#0f172a',
    doux: '#64748b',
    trait: '#cbd5e1',
    douteFond: '#fff7ed',
    douteTrait: '#fb923c',
    douteEncre: '#9a3412',
    modifFond: '#eef2ff',
    modifTrait: '#6366f1',
    modifEncre: '#3730a3',
    voisin: '#f1f5f9'
};

// Glissement vertical (px) qui fait tourner un tambour d'un cran.
const PAS_GLISSEMENT = 18;
const NOMS_POSITIONS = ['Centaines', 'Dizaines', 'Unités'];

function noeud(tag, style, texte) {
    const n = document.createElement(tag);
    if (style) n.setAttribute('style', style);
    if (texte !== undefined && texte !== null && texte !== '') n.textContent = String(texte);
    return n;
}

/**
 * Un tambour à trois étages : valeur précédente (haut, bouton), valeur
 * actuelle (grande, focusable et glissable) et valeur suivante (bas, bouton).
 * Taper un voisin fait tourner d'un cran ; faire glisser verticalement le
 * chiffre du milieu en fait autant (vers le haut = valeur suivante). Les
 * écouteurs sont sur le conteneur (voir creerFicheVerification) : `data-pas`
 * porte le delta du bouton, `data-tambour` la clé de la mutation, `data-cle`
 * l'identité à retrouver pour rendre le focus après un rendu.
 *
 * @param {object} args
 * @param {string} args.cle - identité stable du tambour
 * @param {number} args.valeur - chiffre affiché
 * @param {number} args.min
 * @param {number} args.max
 * @param {string} args.libelle - nom accessible (aria-label)
 * @param {boolean} [args.doute] - lecture hésitante non corrigée (orange)
 * @param {boolean} [args.modifie] - chiffre corrigé par l'élève (indigo)
 * @returns {HTMLDivElement}
 */
function tambour({ cle, valeur, min, max, libelle, doute = false, modifie = false }) {
    const precedent = pasChiffre(valeur, -1, min, max);
    const suivant = pasChiffre(valeur, 1, min, max);

    let fond = '#ffffff';
    let trait = PALETTE.trait;
    let encre = PALETTE.encre;
    if (modifie) {
        fond = PALETTE.modifFond;
        trait = PALETTE.modifTrait;
        encre = PALETTE.modifEncre;
    } else if (doute) {
        fond = PALETTE.douteFond;
        trait = PALETTE.douteTrait;
        encre = PALETTE.douteEncre;
    }

    const boite = noeud('div', 'display:flex;flex-direction:column;align-items:center;gap:2px;user-select:none');

    // Le bouton voisin montre la valeur qu'il posera en l'actionnant.
    const voisin = (chiffre, pas) => {
        const bouton = noeud('button',
            `min-width:3rem;padding:2px 8px;border:none;border-radius:10px;background:${PALETTE.voisin};`
            + `color:${PALETTE.doux};font-weight:900;font-size:15px;line-height:1.15;cursor:pointer`,
            chiffre);
        bouton.type = 'button';
        bouton.setAttribute('data-pas', String(pas));
        bouton.setAttribute('data-tambour', cle);
        bouton.setAttribute('data-cle', `${cle}|${pas > 0 ? 'plus' : 'moins'}`);
        bouton.setAttribute('aria-label', `${chiffre} — ${libelle}`);
        return bouton;
    };

    const courant = noeud('div',
        `min-width:3rem;padding:8px 10px;border-radius:14px;background:${fond};border:2px solid ${trait};`
        + `color:${encre};font-weight:900;font-size:30px;line-height:1;text-align:center;`
        + 'touch-action:none;cursor:ns-resize',
        valeur);
    courant.setAttribute('role', 'spinbutton');
    courant.setAttribute('tabindex', '0');
    courant.setAttribute('data-tambour', cle);
    courant.setAttribute('data-glisser', cle);
    courant.setAttribute('data-cle', cle);
    courant.setAttribute('aria-label', libelle);
    courant.setAttribute('aria-valuemin', String(min));
    courant.setAttribute('aria-valuemax', String(max));
    courant.setAttribute('aria-valuenow', String(valeur));
    courant.setAttribute('aria-valuetext', String(valeur));

    boite.appendChild(voisin(precedent, -1));
    boite.appendChild(courant);
    boite.appendChild(voisin(suivant, 1));
    return boite;
}

function etiquetteGroupe(texte) {
    return noeud('span',
        `color:${PALETTE.doux};font-weight:900;font-size:11px;text-transform:uppercase;`
        + 'letter-spacing:0.04em;min-width:3.4rem',
        texte);
}

/**
 * Une ligne d'exercice de la fiche clonée : badge « EX n · N3 » à la couleur du
 * niveau, pastilles N1..N4, trois tambours REP (centaines, dizaines, unités),
 * un tambour NO REP, et les suggestions « Peut-être » des chiffres douteux.
 * La ligne corrigée porte un liseré indigo ; un chiffre douteux non corrigé
 * est orange, un chiffre corrigé indigo.
 */
function ligneExercice(ligne) {
    const bloc = noeud('div',
        'border-top:1px solid #e2e8f0;padding:10px 0 6px;text-align:left;'
        + `border-left:4px solid ${ligne.modifie ? PALETTE.modifTrait : 'transparent'};padding-left:8px`);

    const entete = noeud('div', 'display:flex;align-items:center;gap:8px;flex-wrap:wrap');
    entete.appendChild(noeud('span',
        `background:${ligne.couleur};color:#ffffff;border-radius:10px;padding:2px 10px;`
        + 'font-weight:900;font-size:13px;letter-spacing:0.02em',
        `EX ${ligne.exercice} · ${ligne.niveau || 'à remplir'}`));
    if (ligne.libelle) {
        entete.appendChild(noeud('span', `color:${PALETTE.encre};font-weight:900;font-size:14px`, ligne.libelle));
    }
    if (ligne.modifie) {
        entete.appendChild(noeud('span', `color:${PALETTE.modifEncre};font-weight:900;font-size:11px`, '✎ corrigé'));
    }
    bloc.appendChild(entete);

    // Pastilles de niveau, dans les couleurs de NIVEAUX_CROSS.
    const pastilles = noeud('div', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px');
    pastilles.appendChild(etiquetteGroupe('Niveau'));
    NIVEAUX_CROSS.forEach((n) => {
        const actif = n.rang === ligne.rang;
        const pastille = noeud('button',
            `min-width:2.6rem;padding:6px 10px;border-radius:12px;font-weight:900;font-size:14px;cursor:pointer;`
            + (actif
                ? `background:${n.couleur};color:#ffffff;border:2px solid ${n.couleur}`
                : `background:#ffffff;color:${n.couleur};border:2px solid ${n.couleur}`),
            n.label);
        pastille.type = 'button';
        pastille.setAttribute('data-niveau', String(n.rang));
        pastille.setAttribute('data-index', String(ligne.index));
        pastille.setAttribute('data-cle', `niveau-${ligne.index}-${n.rang}`);
        pastille.setAttribute('aria-pressed', actif ? 'true' : 'false');
        pastille.setAttribute('aria-label', `Niveau ${n.label} pour l’exercice ${ligne.exercice}`);
        pastilles.appendChild(pastille);
    });
    bloc.appendChild(pastilles);

    // REP (centaines, dizaines, unités) et NO REP : des tambours.
    const mesures = noeud('div', 'display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-top:10px');

    const groupeRep = noeud('div', 'display:flex;align-items:flex-end;gap:4px');
    groupeRep.appendChild(noeud('span',
        `color:${PALETTE.doux};font-weight:900;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;`
        + 'min-width:2.4rem;padding-bottom:14px', 'REP'));
    ligne.chiffres.forEach((c) => {
        groupeRep.appendChild(tambour({
            cle: `rep-${ligne.index}-${c.position}`,
            valeur: c.chiffre,
            min: 0,
            max: c.position === 0 ? 1 : 9,
            libelle: `${NOMS_POSITIONS[c.position]} des REP de l’exercice ${ligne.exercice}`,
            doute: c.doute && !c.modifie,
            modifie: c.modifie
        }));
    });
    mesures.appendChild(groupeRep);

    const groupeNoRep = noeud('div', 'display:flex;align-items:flex-end;gap:4px');
    groupeNoRep.appendChild(noeud('span',
        `color:${PALETTE.doux};font-weight:900;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;`
        + 'min-width:2.4rem;padding-bottom:14px', 'NO REP'));
    groupeNoRep.appendChild(tambour({
        cle: `norep-${ligne.index}`,
        valeur: ligne.noRep,
        min: 0,
        max: 9,
        libelle: `NO REP de l’exercice ${ligne.exercice}`
    }));
    mesures.appendChild(groupeNoRep);
    bloc.appendChild(mesures);

    // Suggestions : la DEUXIÈME hypothèse de lecture de chaque chiffre douteux,
    // en un clic — les tambours restent disponibles pour corriger autrement.
    if (ligne.alternatives.length) {
        const zoneAlt = noeud('div',
            'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:10px;'
            + `font-size:12px;font-weight:900;color:${PALETTE.douteEncre}`);
        zoneAlt.appendChild(noeud('span', '', 'Peut-être :'));
        ligne.alternatives.forEach(({ valeur }) => {
            const choix = noeud('button',
                'border-radius:10px;padding:4px 12px;font-weight:900;font-size:15px;cursor:pointer;'
                + `background:${PALETTE.douteFond};color:${PALETTE.douteEncre};border:2px solid #fdba74`,
                valeur);
            choix.type = 'button';
            choix.title = `Utiliser ${valeur} au lieu de ${ligne.reps}`;
            choix.setAttribute('data-rep', String(valeur));
            choix.setAttribute('data-index', String(ligne.index));
            choix.setAttribute('data-cle', `alt-${ligne.index}-${valeur}`);
            zoneAlt.appendChild(choix);
        });
        bloc.appendChild(zoneAlt);
    }
    return bloc;
}

/**
 * Le haut de la fiche : le NUMÉRO (deux tambours, dizaine puis unité) et, si
 * la fiche l'imprime, le TEMPS du WOD (minutes : dizaines, unités).
 * La dizaine du numéro tourne sur 0..vue.numero.dizaineMax (dizaineMaxNumero :
 * 0-3 jusqu'à 39, élargie à la dizaine du numéro au-delà).
 */
function enteteFiche(vue, mode) {
    const haut = noeud('div',
        'display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;text-align:left');

    const zoneNumero = noeud('div', 'display:flex;flex-direction:column;gap:6px');
    zoneNumero.appendChild(noeud('p',
        `margin:0;color:${PALETTE.doux};font-size:11px;font-weight:900;text-transform:uppercase;`
        + 'letter-spacing:0.04em',
        'Mon numéro'));
    const tamboursNumero = noeud('div', 'display:flex;align-items:flex-end;gap:4px');
    tamboursNumero.appendChild(tambour({
        cle: 'numero-0', valeur: vue.numero.dizaine, min: 0, max: vue.numero.dizaineMax, libelle: 'Dizaine du numéro'
    }));
    tamboursNumero.appendChild(tambour({
        cle: 'numero-1', valeur: vue.numero.unite, min: 0, max: 9, libelle: 'Unité du numéro'
    }));
    zoneNumero.appendChild(tamboursNumero);
    haut.appendChild(zoneNumero);

    if (vue.temps) {
        const zoneTemps = noeud('div', 'display:flex;flex-direction:column;gap:6px');
        zoneTemps.appendChild(noeud('p',
            `margin:0;color:${PALETTE.doux};font-size:11px;font-weight:900;text-transform:uppercase;`
            + 'letter-spacing:0.04em',
            vue.tempsRenseigne
                ? 'Temps du WOD'
                : (mode === 'saisie' ? 'Temps du WOD (0:00 = pas de temps)' : 'Temps du WOD — non lu')));
        const tamboursTemps = noeud('div', 'display:flex;align-items:flex-end;gap:4px');
        tamboursTemps.appendChild(tambour({
            cle: 'temps-minutes', valeur: vue.temps.minutes, min: 0, max: 9, libelle: 'Minutes du temps'
        }));
        tamboursTemps.appendChild(noeud('span',
            `padding-bottom:12px;color:${PALETTE.encre};font-weight:900;font-size:26px;line-height:1`, ':'));
        tamboursTemps.appendChild(tambour({
            cle: 'temps-dizaines', valeur: vue.temps.dizaines, min: 0, max: 5,
            libelle: 'Dizaines de secondes du temps'
        }));
        tamboursTemps.appendChild(tambour({
            cle: 'temps-unites', valeur: vue.temps.unites, min: 0, max: 9, libelle: 'Unités de secondes du temps'
        }));
        zoneTemps.appendChild(tamboursTemps);
        haut.appendChild(zoneTemps);
    }
    return haut;
}

function construire(vue, mode) {
    const saisie = mode === 'saisie';
    const section = noeud('div', 'text-align:left;color:#0f172a');
    section.appendChild(noeud('p',
        'margin:0 0 12px;color:#64748b;font-size:11px;font-weight:900;text-transform:uppercase;'
        + 'letter-spacing:0.04em;text-align:center',
        saisie ? 'Ma fiche — activité en cours' : 'Fiche lue — vérifie avant d’enregistrer'));
    section.appendChild(enteteFiche(vue, mode));

    if (vue.alertes.length) {
        section.appendChild(noeud('p',
            `margin:10px 0 0;padding:8px 10px;border-radius:12px;background:${PALETTE.douteFond};`
            + `color:${PALETTE.douteEncre};font-size:12px;font-weight:800`,
            '⚠ À vérifier : ' + vue.alertes.join(' · ')));
    }
    section.appendChild(noeud('p',
        'margin:10px 0 0;color:#64748b;font-size:11px;font-weight:800',
        saisie
            ? 'Touche ton niveau, puis tes REP et NO REP : tape la valeur au-dessus ou en dessous d’un chiffre, ou fais glisser verticalement.'
            : 'Chaque chiffre se corrige : tape la valeur au-dessus ou en dessous, ou fais glisser verticalement.'));

    vue.lignes.forEach((ligne) => section.appendChild(ligneExercice(ligne)));
    return section;
}

function ecouter(zone, type, gestionnaire) {
    zone.addEventListener(type, gestionnaire);
    zone.__ctVerifEcouteurs.push([type, gestionnaire]);
}

/**
 * Construit l'écran de vérification cloné de la fiche dans `zone` et le tient à
 * jour : chaque geste (clic sur un voisin, glissement vertical, flèches du
 * clavier, pastille de niveau, suggestion « Peut-être ») réécrit `resultat` et
 * redessine la fiche, en rendant le focus à la commande utilisée.
 *
 * Deux modes :
 *   - 'verif' (défaut) : la fiche PAPIER lue par la caméra, titre « Fiche lue —
 *     vérifie avant d’enregistrer », les pastilles posent toujours un niveau
 *     (changerNiveau) ;
 *   - 'saisie' : la fiche NUMÉRIQUE du kiosk sans papier (resultatVierge()),
 *     titre « Ma fiche — activité en cours », ligne sans niveau = badge
 *     « EX n · à remplir » et pastille active que l'on retouche pour l'effacer
 *     (basculerNiveau, rang 0).
 *
 * @param {object} args
 * @param {HTMLElement} args.zone - conteneur (carte de vérification de scan.js, ou fiche du kiosk)
 * @param {object} args.resultat - retour de lireFiche() ou resultatVierge(), corrigé EN PLACE
 * @param {object} [args.config]
 * @param {(vue:object)=>void} [args.onChangement] - appelé après chaque correction
 * @param {'verif'|'saisie'} [args.mode='verif']
 * @returns {{rendre:()=>void}|null}
 */
export function creerFicheVerification({ zone, resultat, config = null, onChangement = null, mode = 'verif' } = {}) {
    if (!zone || !resultat) return null;

    // Un seul jeu d'écouteurs par conteneur : un nouveau scan remplace ceux du
    // précédent (le conteneur survit à « Reprendre la photo »).
    if (Array.isArray(zone.__ctVerifEcouteurs)) {
        zone.__ctVerifEcouteurs.forEach(([type, gestionnaire]) => zone.removeEventListener(type, gestionnaire));
    }
    zone.__ctVerifEcouteurs = [];

    let glissement = null; // { cle, depart, pas, pointeur }

    function rendre() {
        const vue = vueFiche(resultat, config);
        if (!vue) { zone.textContent = ''; return; }
        const actif = document.activeElement;
        const cle = actif && typeof zone.contains === 'function' && zone.contains(actif)
            ? actif.getAttribute('data-cle')
            : null;
        zone.textContent = '';
        zone.appendChild(construire(vue, mode));
        if (cle) {
            const cible = zone.querySelector(`[data-cle="${cle}"]`);
            if (cible && typeof cible.focus === 'function') cible.focus();
        }
    }

    function changer(mutation) {
        mutation();
        rendre();
        if (typeof onChangement === 'function') {
            const vue = vueFiche(resultat, config);
            if (vue) onChangement(vue);
        }
    }

    // data-tambour : numero-0/1, temps-*, rep-<index>-<position>, norep-<index>.
    function appliquerPas(cle, pas) {
        if (!cle || !pas) return;
        let m = /^numero-([01])$/.exec(cle);
        if (m) { changer(() => changerNumero(resultat, Number(m[1]), pas)); return; }
        m = /^temps-(minutes|dizaines|unites)$/.exec(cle);
        if (m) { changer(() => changerTemps(resultat, m[1], pas)); return; }
        m = /^rep-(\d+)-([0-2])$/.exec(cle);
        if (m) { changer(() => changerChiffreRep(resultat, Number(m[1]), Number(m[2]), pas)); return; }
        m = /^norep-(\d+)$/.exec(cle);
        if (m) changer(() => changerNoRep(resultat, Number(m[1]), pas));
    }

    ecouter(zone, 'click', (evenement) => {
        const cible = evenement.target && evenement.target.closest ? evenement.target : null;
        if (!cible) return;
        const voisin = cible.closest('[data-pas]');
        if (voisin) {
            appliquerPas(voisin.getAttribute('data-tambour'), Number(voisin.getAttribute('data-pas')));
            return;
        }
        const pastille = cible.closest('[data-niveau]');
        if (pastille) {
            const index = Number(pastille.getAttribute('data-index'));
            const rang = Number(pastille.getAttribute('data-niveau'));
            // En saisie (fiche numérique), retoucher le niveau actif l'efface :
            // l'exercice n'a finalement pas été réalisé.
            changer(() => (mode === 'saisie'
                ? basculerNiveau(resultat, index, rang)
                : changerNiveau(resultat, index, rang)));
            return;
        }
        const suggestion = cible.closest('[data-rep]');
        if (suggestion) {
            const index = Number(suggestion.getAttribute('data-index'));
            const valeur = Number(suggestion.getAttribute('data-rep'));
            changer(() => fixerRep(resultat, index, valeur));
        }
    });

    // Clavier : le chiffre au milieu d'un tambour est un « spinbutton » (↑ / ↓).
    ecouter(zone, 'keydown', (evenement) => {
        const cible = evenement.target;
        if (!cible || typeof cible.getAttribute !== 'function' || !cible.getAttribute('data-glisser')) return;
        if (evenement.key !== 'ArrowUp' && evenement.key !== 'ArrowDown') return;
        evenement.preventDefault();
        appliquerPas(cible.getAttribute('data-tambour'), evenement.key === 'ArrowUp' ? 1 : -1);
    });

    // Glissement vertical : chaque PAS_GLISSEMENT parcouru fait un cran (vers
    // le haut = valeur suivante). Les écouteurs sont sur le conteneur : le
    // rendu peut remplacer les nœuds sous le doigt sans couper le geste.
    ecouter(zone, 'pointerdown', (evenement) => {
        const poignee = evenement.target && evenement.target.closest
            ? evenement.target.closest('[data-glisser]')
            : null;
        if (!poignee) return;
        if (evenement.button !== undefined && evenement.button !== 0) return;
        glissement = {
            cle: poignee.getAttribute('data-tambour'),
            depart: evenement.clientY,
            pas: 0,
            pointeur: evenement.pointerId
        };
        if (typeof poignee.focus === 'function') poignee.focus();
    });

    ecouter(zone, 'pointermove', (evenement) => {
        if (!glissement) return;
        if (glissement.pointeur !== undefined && evenement.pointerId !== glissement.pointeur) return;
        // Souris / stylet qui survolent sans bouton enfoncé : le geste est fini
        // (relâchement hors du conteneur).
        if (evenement.buttons === 0 && evenement.pointerType !== 'touch') { glissement = null; return; }
        const total = Math.trunc((glissement.depart - evenement.clientY) / PAS_GLISSEMENT);
        while (glissement.pas < total) {
            glissement.pas += 1;
            appliquerPas(glissement.cle, 1);
        }
        while (glissement.pas > total) {
            glissement.pas -= 1;
            appliquerPas(glissement.cle, -1);
        }
    });

    const finGlissement = (evenement) => {
        if (!glissement) return;
        if (glissement.pointeur !== undefined && evenement.pointerId !== undefined
            && evenement.pointerId !== glissement.pointeur) return;
        glissement = null;
    };
    ecouter(zone, 'pointerup', finGlissement);
    ecouter(zone, 'pointercancel', finGlissement);
    ecouter(zone, 'pointerleave', finGlissement);

    rendre();
    return { rendre };
}
