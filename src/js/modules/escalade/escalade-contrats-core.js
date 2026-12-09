// src/js/modules/escalade/escalade-contrats-core.js
// Logique métier pure du module « Contrats » escalade.
// - Score parlant : nombre composé de chiffres juxtaposés
//   (ex. 59 = 5 dégaines + 0 erreur ; 551 = 5 dégaines + cotation 5a).
// - Validation d'un contrat à partir de la saisie.
// Aucun accès Firebase : testable directement en console.

import { COTATION_LETTRES } from './escalade-contrats-config.js';

export function valeurLettre(lettre) {
    return COTATION_LETTRES[lettre] || 0;
}

// Score erreur = 9 - nb erreurs (0 erreur -> 9, 1 -> 8, ..., 9 -> 0).
export function scoreErreur(nbErreurs) {
    const n = Math.max(0, Math.min(9, parseInt(nbErreurs, 10) || 0));
    return 9 - n;
}

// Depuis V1.1 : un seul scoreur d'erreurs au kiosk -> un seul compteur (0..9).
export function nbErreursSaisie(saisie) {
    return Math.max(0, Math.min(9, parseInt(saisie.erreurs, 10) || 0));
}

/**
 * Compose le « score parlant » d'une épreuve à partir de la saisie.
 * @param {Object} saisie - { degaines, erreurs, cotationChiffre, cotationLettre }
 * @param {Object} epreuve - { type, ... }
 * @returns {number}
 */
export function composerScoreParlant(saisie, epreuve) {
    const degaines = parseInt(saisie.degaines, 10) || 0;
    const erreurs = nbErreursSaisie(saisie);
    const cotChiffre = parseInt(saisie.cotationChiffre, 10) || 0;
    const cotLettre = valeurLettre(saisie.cotationLettre);

    switch (epreuve.type) {
        case 'degaines':
            return degaines;
        case 'degaines-erreurs':
            return degaines * 10 + scoreErreur(erreurs);
        case 'degaines-cotation':
            return degaines * 100 + cotChiffre * 10 + cotLettre;
        case 'degaines-cotation-erreurs':
            return degaines * 1000 + cotChiffre * 100 + cotLettre * 10 + scoreErreur(erreurs);
        default:
            return degaines;
    }
}

/**
 * Évalue une épreuve d'un contrat grimpeur.
 * @returns {{ valide: boolean, scoreParlant: number }}
 */
// Cible « je cherche X » d'une épreuve : le score parlant à atteindre.
export function cibleEpreuve(epreuve, nbDegainesMax) {
    const sommet = epreuve.exigeSommet === false ? (epreuve.cibleDegaines || 0) : nbDegainesMax;
    const scoreErreurCible = 9 - (epreuve.erreursMax ?? 0);
    const cot = (epreuve.cotationChiffre || 0) * 10 + valeurLettre(epreuve.cotationLettre);

    switch (epreuve.type) {
        case 'degaines':
        case 'degaines-moyenne':
            return sommet;
        case 'degaines-erreurs':
            return sommet * 10 + scoreErreurCible;
        case 'degaines-cotation':
            return sommet * 100 + cot;
        case 'degaines-cotation-erreurs':
            return sommet * 1000 + cot * 10 + scoreErreurCible;
        default:
            return sommet;
    }
}

export function evaluerEpreuve(saisie, epreuve, nbDegainesMax, cumul) {
    // Épreuve « régularité » : moyenne des dégaines sur toutes les ascensions.
    if (epreuve.type === 'degaines-moyenne') {
        const totalDegaines = cumul?.totalDegaines ?? 0;
        const nbAscents = cumul?.nbAscents ?? 0;
        const moyenne = nbAscents > 0 ? totalDegaines / nbAscents : 0;
        const arrondi = Math.round(moyenne * 10) / 10;
        return { valide: arrondi >= cibleEpreuve(epreuve, nbDegainesMax), scoreParlant: arrondi };
    }

    const scoreParlant = composerScoreParlant(saisie, epreuve);
    return { valide: scoreParlant >= cibleEpreuve(epreuve, nbDegainesMax), scoreParlant };
}

/**
 * Score total d'une évaluation « échelle » (somme des notes 1-3).
 * Sert à l'affichage (fiche prof, Live) : depuis la règle « toutes les
 * compétences à 3 », la validation ne dépend plus de cette somme.
 */
export function scoreEchelle(notes, contrat) {
    return (contrat.competences || []).reduce((acc, c) => acc + (notes[c.id] || 0), 0);
}

// Note exigée sur CHAQUE compétence d'un contrat « échelle ».
// 3 = « Sans hésitation ». Un contrat sans compétence ne peut pas être validé.
export const NOTE_MAITRISE = 3;

function noteCompetence(notes, id) {
    return parseInt(notes?.[id], 10) || 0;
}

/**
 * Compétences encore à maîtriser (note < 3), dans l'ordre du contrat.
 * @returns {string[]} libellés des compétences à retravailler
 */
export function competencesAValider(notes, contrat) {
    return (contrat.competences || [])
        .filter(c => noteCompetence(notes, c.id) < NOTE_MAITRISE)
        .map(c => c.label);
}

/**
 * Valide une saisie « échelle » (notes 1-3 par compétence) contre un contrat.
 * Règle : TOUTES les compétences du contrat doivent être notées 3.
 */
export function validerContratEchelle(notes, contrat) {
    const competences = contrat.competences || [];
    if (!competences.length) return false;
    return competences.every(c => noteCompetence(notes, c.id) >= NOTE_MAITRISE);
}

/**
 * Valide un contrat quel que soit son mode.
 * @returns {{ valide: boolean, score: number, scoreParlant: number|null }}
 */
export function evaluerContrat(saisie, contrat, nbDegainesMax, cumul) {
    if (contrat.mode === 'grimpeur') {
        const epreuves = (contrat.epreuves || []).map(ep => evaluerEpreuve(saisie, ep, nbDegainesMax, cumul));
        const scoreParlant = epreuves.length ? epreuves[0].scoreParlant : null;
        return {
            valide: epreuves.length > 0 && epreuves.every(e => e.valide),
            score: scoreParlant,
            scoreParlant,
            epreuves
        };
    }

    const notes = saisie.notes || {};
    return {
        valide: validerContratEchelle(notes, contrat),
        score: scoreEchelle(notes, contrat),
        scoreParlant: null,
        // Compétences à retravailler : sert au kiosk pour dire à l'élève quoi
        // améliorer (et au Live/prof pour expliquer un refus).
        competencesAValider: competencesAValider(notes, contrat)
    };
}

/**
 * Une évaluation compte-t-elle pour la progression ?
 * Règle unique du module (kiosk, prof, Live, TV) :
 *  - une auto-évaluation RÉUSSIE compte immédiatement (le prof n'a rien à
 *    faire : `valideParProf` absent) ;
 *  - seule une invalidation explicite du professeur la retire
 *    (`valideParProf: false`) : le niveau ne compte plus, l'élève doit le
 *    refaire ;
 *  - une évaluation non réussie ne compte jamais.
 * @param {Object} evaluation
 * @returns {boolean}
 */
export function evaluationCompte(evaluation) {
    return !!evaluation && !!evaluation.valide && evaluation.valideParProf !== false;
}

/**
 * Détermine le badge atteint (dernier contrat validé) d'un élève pour un rôle,
 * à partir des évaluations déjà filtrées (élève + rôle).
 * @param {Array} evaluations - [{ contrat, valide, valideParProf, timestamp }]
 * @param {Array} contrats - contrats du rôle (ordre croissant de difficulté)
 * @returns {{ contrat:Object, numero:number, suffixe:string, couleur:string, label:string }|null}
 */
export function contratAtteint(evaluations, contrats) {
    const valides = (evaluations || []).filter(evaluationCompte);
    if (!valides.length) return null;
    const dernier = valides.reduce((a, b) => (((b.timestamp || 0) > (a.timestamp || 0)) ? b : a));
    const contrat = (contrats || []).find(c => c.id === dernier.contrat);
    if (!contrat) return null;
    const memeCouleur = (contrats || []).filter(c => c.label === contrat.label);
    const numero = memeCouleur.findIndex(c => c.id === contrat.id) + 1;
    const suffixe = memeCouleur.length > 1 ? ` N°${numero}` : '';
    return { contrat, numero, suffixe, couleur: contrat.couleur || '#64748b', label: contrat.label };
}

