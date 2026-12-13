// src/js/modules/gym/gym-contrats-core.js
// Logique pure du module « Gym – Contrats » (aucun accès Firebase, testable).
//
// Convention : `evs` désigne les évaluations DU NUMÉRO COURANT, sous forme
// d'objet `{ [idEvaluation]: ev }` ou de tableau — les deux sont acceptés
// (`Object.values`). Chaque évaluation `ev` porte au minimum :
//   { figure, rang (1..4), valideParProf (true|false|absent) }.

import { NIVEAUX_GYM, DEBLOCAGE_DEFAUT } from './gym-contrats-config.js';

export const RANG_MAX = NIVEAUX_GYM.length; // 4

// Évaluations du numéro courant pour une figure donnée.
export function evaluationsFigure(evs, figureId) {
    const out = [];
    Object.values(evs || {}).forEach(ev => {
        if (ev && ev.figure === figureId) out.push(ev);
    });
    return out;
}

// Niveau atteint (0..4) = rang max des évaluations NON invalidées par le prof.
// 0 = rien ; 1 = Vert ; … ; 4 = Noir.
export function niveauAtteint(evs, figureId) {
    let max = 0;
    evaluationsFigure(evs, figureId).forEach(ev => {
        if (ev.valideParProf === false) return;
        const rang = parseInt(ev.rang, 10);
        if (rang >= 1 && rang <= RANG_MAX && rang > max) max = rang;
    });
    return max;
}

// La figure est-elle « validée » (au moins le Vert atteint) ?
export function figureValide(evs, figureId) {
    return niveauAtteint(evs, figureId) >= 1;
}

// Rang du prochain niveau à viser (1..4), ou 4 si déjà au sommet.
export function rangSuivant(evs, figureId) {
    return Math.min(RANG_MAX, niveauAtteint(evs, figureId) + 1);
}

// La figure `index` est-elle accessible ? Dépend du mode de déblocage :
//   · 'libre' : toujours ;
//   · 'vert'  : au moins le Vert sur la figure précédente ;
//   · 'noir'  : le Noir (4/4) sur la figure précédente.
// La première figure (index 0) est toujours accessible.
export function figureDebloquee(evs, figures, index, deblocage) {
    const mode = deblocage || DEBLOCAGE_DEFAUT;
    if (mode === 'libre' || index <= 0) return true;
    const precedente = figures && figures[index - 1];
    if (!precedente) return true;
    const atteint = niveauAtteint(evs, precedente.id);
    if (mode === 'noir') return atteint >= RANG_MAX;
    // 'vert' (et tout mode inconnu) : un seul niveau suffit.
    return atteint >= 1;
}

// Score de la chaîne : somme des rangs atteints (max = 6 × 4 = 24).
export function scoreChaine(evs, figures) {
    return (figures || []).reduce((acc, f) => acc + niveauAtteint(evs, f && f.id), 0);
}

// Construit une évaluation normalisée (sans son identifiant d'idempotence,
// ajouté par le kiosk via `creerIdEvaluation`).
export function evaluationGymnaste({ code, figure, rang, seance, timestamp }) {
    const rangNum = Math.min(RANG_MAX, Math.max(1, parseInt(rang, 10) || 1));
    const niveau = NIVEAUX_GYM.find(n => n.rang === rangNum);
    return {
        code: String(code || ''),
        role: 'gymnaste',
        figure: String(figure || ''),
        niveau: niveau ? niveau.id : 'vert',
        rang: rangNum,
        valide: true,
        seance: parseInt(seance, 10) || 1,
        timestamp: timestamp || Date.now()
    };
}
