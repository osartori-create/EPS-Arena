// src/js/modules/acrosport/acrosport-core.js
// Logique métier PURE du module Acrosport (aucun accès Firebase, testable en console).
// - palierGroupe   : meilleur palier validé par un groupe (choix manuel du prof).
// - prochainPalier : palier suivant, purement indicatif (« objectif »).
// - couvertureRoles : INDICATEUR (non bloquant) de la rotation des rôles.
// Aucun barème chiffré : ni temps de tenue, ni touches au sol, ni durée.

import {
    etapesStructure,
    ROLES,
    RUBRIQUE_CRITERES,
    CRITERES_FIGURE,
    COULEURS_CROQUIS
} from './acrosport-config.js';

// Correspondance rôle -> champ de la figure.
export const CHAMP_ROLE = {
    porteur: 'porteurs',
    voltigeur: 'voltigeurs',
    joker: 'jokers'
};

// Évaluation de la maîtrise d'UNE figure (3 critères : montage / maintien /
// démontage), chacun noté avec un niveau prof (podium/bronze/argent/or) ou null.
// Remplie par le professeur, figure par figure.
export function evaluationFigureVide() {
    const e = {};
    CRITERES_FIGURE.forEach(c => { e[c.id] = null; });
    return e;
}

// Figure vide (une figure de l'enchaînement, avec ses rôles par membre).
// `couleur` = niveau de COMPLEXIFICATION auto-déclaré par le groupe (kiosk) :
// 'blanc' | 'vert' | 'bleu' | 'rouge' | 'noir' | null. Indicateur NON bloquant.
// `validation` = avis du professeur sur ce niveau déclaré :
//   'ok' (d'accord) | 'ko' (pas d'accord) | null (pas encore évalué).
// `evaluation` = grille de maîtrise de la figure (voir evaluationFigureVide).
// `croquis` = « schéma fil de fer » PROPRE à cette figure (jamais la photo).
export function figureVide(index = 0) {
    return {
        id: `f${index + 1}`,
        type: null,
        couleur: null,
        validation: null,
        evaluation: evaluationFigureVide(),
        porteurs: [],
        voltigeurs: [],
        jokers: [],
        croquis: croquisVide()
    };
}

// Notes libres pour chaque étape de la structure : composition de départ,
// (N-1) éléments de liaison et formation finale.
export function structureNotesVide(nbFigures = 1) {
    const notes = {};
    etapesStructure(nbFigures).forEach(s => { notes[s.id] = ''; });
    return notes;
}

// « Schéma fil de fer » tracé par le groupe par-dessus une photo : on ne
// conserve QUE des traits (coordonnées normalisées 0..1), jamais la photo.
// `largeur`/`hauteur` = taille de référence du canvas au moment du tracé.
export function croquisVide() {
    return { largeur: 0, hauteur: 0, traits: [] };
}

// Garde-fous : un tracé reste un petit JSON anodin (pas d'image, pas de base64).
export const CROQUIS_LIMITES = {
    traitsMax: 30,
    pointsParTraitMax: 300,
    pointsTotalMax: 1200
};

// Grille d'évaluation du professeur vide (7 critères, chacun sans niveau).
export function rubriqueVide() {
    const r = {};
    RUBRIQUE_CRITERES.forEach(c => { r[c.id] = null; });
    return r;
}

// Enchaînement vide (structure de saisie) avec N figures.
// `structure` reste présent (données historiques) mais n'est plus saisi ni
// utilisé : les temps de structure sont des notes libres informatives.
export function enchainementVide(nbFigures = 1) {
    const n = Math.max(1, Number(nbFigures) || 1);
    return {
        structure: [],
        structureNotes: structureNotesVide(n),
        figures: Array.from({ length: n }, (_, i) => figureVide(i))
    };
}

// Issue de la validation professeur d'un niveau déclaré : 'ok' | 'ko' | null.
// Rétro-compatibilité : l'ancien champ `niveauValide` (id de palier renseigné
// quand le prof était d'accord) devient 'ok'.
function validationFigure(fig) {
    const v = fig && fig.validation;
    if (v === 'ok' || v === 'ko') return v;
    if (v === true) return 'ok';
    if (v === false) return 'ko';
    return (fig && fig.niveauValide) ? 'ok' : null;
}

// Normalise un enchaînement (tolère le format Firebase : listes en objets,
// figures indexées par clés numériques). Renvoie toujours des tableaux.
export function normaliserEnchainement(enchainement) {
    const src = enchainement || {};
    const base = enchainementVide(1);
    const figures = figuresDe(src).map((f, i) => {
        const fig = (f && typeof f === 'object') ? f : {};
        return {
            ...figureVide(i),
            ...fig,
            // Rétro-compatibilité : ancien `niveauValide` -> `validation`.
            validation: validationFigure(fig),
            evaluation: { ...evaluationFigureVide(), ...(fig.evaluation || {}) },
            porteurs: listeDe(fig.porteurs).map(String),
            voltigeurs: listeDe(fig.voltigeurs).map(String),
            jokers: listeDe(fig.jokers).map(String),
            // Chaque figure porte SON schéma (toujours normalisé, jamais undefined).
            croquis: normaliserCroquis(fig.croquis)
        };
    });
    // Champs abandonnés (barème au temps) : jamais réémis, même s'ils traînent.
    figures.forEach(fig => {
        delete fig.tenue;
        delete fig.niveauValide;
    });
    if (!figures.length) figures.push(figureVide(0));

    // Purge des champs des anciens barèmes s'ils traînent dans des données déjà
    // enregistrées : ils ne sont plus lus ni affichés.
    const propre = { ...src };
    ['montages', 'demontages', 'renversementMontage', 'renversementDemontage', 'rotationCombinee',
        'touchesSol', 'dureeTotale']
        .forEach(k => { delete propre[k]; });
    // Ancien schéma global (avant les croquis par figure) : ignoré.
    delete propre.croquis;

    return {
        ...base,
        ...propre,
        structure: listeDe(src.structure),
        structureNotes: { ...structureNotesVide(figures.length), ...(src.structureNotes || {}) },
        figures
    };
}

// Normalise une liste potentiellement issue de Firebase (objet à clés
// numériques) en tableau.
function listeDe(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return Object.values(v);
    return [];
}

// Coordonnée bornée à [0, 1] (tolère les valeurs Firebase en chaîne).
function borne01(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(1, Math.max(0, n));
}

function couleurCroquis(v) {
    const s = String(v || '');
    return /^#[0-9a-f]{6}$/i.test(s) ? s : COULEURS_CROQUIS[0].couleur;
}

// Normalise un « schéma fil de fer » issu du kiosk ou de Firebase :
// - traits/points acceptés en tableaux ou en objets à clés numériques,
// - coordonnées bornées à [0, 1],
// - nombre de traits/points plafonné (JSON léger, jamais d'image),
// - un trait de moins de 2 points est ignoré (simple appui).
export function normaliserCroquis(croquis) {
    const src = (croquis && typeof croquis === 'object') ? croquis : {};
    const traits = [];
    let total = 0;

    listeDe(src.traits).forEach(t => {
        if (traits.length >= CROQUIS_LIMITES.traitsMax) return;
        const points = [];
        listeDe(t && t.points).forEach(p => {
            if (total >= CROQUIS_LIMITES.pointsTotalMax) return;
            if (points.length >= CROQUIS_LIMITES.pointsParTraitMax) return;
            const px = Array.isArray(p) ? p[0] : (p && (p.x ?? p[0]));
            const py = Array.isArray(p) ? p[1] : (p && (p.y ?? p[1]));
            points.push([borne01(px), borne01(py)]);
            total += 1;
        });
        if (points.length < 2) return;
        traits.push({ couleur: couleurCroquis(t && t.couleur), points });
    });

    return {
        largeur: Math.max(0, Number(src.largeur) || 0),
        hauteur: Math.max(0, Number(src.hauteur) || 0),
        traits
    };
}

// Liste des figures d'un enchaînement (tolère l'ancien format mono-figure et
// les objets renvoyés par Firebase).
export function figuresDe(enchainement) {
    return listeDe(enchainement?.figures);
}

/**
 * Couverture des rôles par élève — INDICATEUR VISUEL, JAMAIS BLOQUANT.
 * Chaque élève devrait être vu au moins une fois Porteur, Voltigeur et Joker
 * sur l'ensemble des figures de l'enchaînement.
 * @param {{membres:Array<{code:string}>}|string[]} groupe
 * @param {Object} enchainement
 * @returns {{ parCode:Object, complet:boolean, manquants:string[], codes:string[] }}
 */
export function couvertureRoles(groupe, enchainement) {
    const codes = Array.isArray(groupe)
        ? groupe.map(c => String(c))
        : listeDe(groupe && groupe.membres)
            .map(m => (m && m.code != null ? String(m.code) : null))
            .filter(Boolean);

    const parCode = {};
    codes.forEach(code => {
        parCode[code] = { porteur: 0, voltigeur: 0, joker: 0 };
    });

    figuresDe(enchainement).forEach(fig => {
        ROLES.forEach(role => {
            const champ = CHAMP_ROLE[role.id] || `${role.id}s`;
            listeDe(fig?.[champ]).forEach(c => {
                const code = String(c);
                if (!parCode[code]) parCode[code] = { porteur: 0, voltigeur: 0, joker: 0 };
                parCode[code][role.id] += 1;
            });
        });
    });

    const tous = Object.keys(parCode);
    const manquants = tous.filter(code => {
        const r = parCode[code];
        return !(r.porteur > 0 && r.voltigeur > 0 && r.joker > 0);
    });

    return {
        parCode,
        complet: tous.length > 0 && manquants.length === 0,
        manquants,
        codes: tous
    };
}

export function indexPalier(paliers, id) {
    return (paliers || []).findIndex(p => p.id === id);
}

export function palierParId(paliers, id) {
    return (paliers || []).find(p => p.id === id) || null;
}

/**
 * Meilleur palier validé par un groupe (le plus haut ; à égalité, le plus récent).
 * @param {Array} performances - [{ palier, valide, timestamp }]
 * @param {Array} paliers
 * @returns {Object|null} palier
 */
export function palierGroupe(performances, paliers) {
    const liste = paliers || [];
    let best = null;
    let bestIdx = -1;
    let bestTs = -1;

    (performances || []).forEach(p => {
        if (!p || !p.valide || !p.palier) return;
        const idx = indexPalier(liste, p.palier);
        if (idx < 0) return;
        const ts = Number(p.timestamp) || 0;
        if (idx > bestIdx || (idx === bestIdx && ts > bestTs)) {
            bestIdx = idx;
            bestTs = ts;
            best = liste[idx];
        }
    });

    return best;
}

// Palier suivant (ou premier palier si aucun n'est encore validé).
export function prochainPalier(paliers, currentTierId) {
    const liste = paliers || [];
    if (!currentTierId) return liste[0] || null;
    const idx = indexPalier(liste, currentTierId);
    if (idx < 0) return liste[0] || null;
    return liste[idx + 1] || null;
}

