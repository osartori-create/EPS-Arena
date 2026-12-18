// src/js/modules/cross-training/cross-training-core.js
// Logique métier pure du module « Cross Training » (aucun accès Firebase).
// - Progression « niveau » : niveau atteint par mouvement / rôle (comme gym).
// - Évaluation /20 : barèmes officiels (D1 Perf /6, D2 Comp /6, D3 Rôles /8).

import { NIVEAUX_CROSS, BAREME_REPS, BAREME_TEMPS, BAREME_NIVEAUX, BAREME_NOREP } from './cross-training-config.js';

export const RANG_MAX = NIVEAUX_CROSS.length; // 4

// Évaluations du numéro courant pour un contrat.
function evaluationsContrat(evs, contratId) {
    const out = [];
    Object.values(evs || {}).forEach(ev => {
        if (ev && ev.contrat === contratId) out.push(ev);
    });
    return out;
}

// Niveau atteint (0..4) = rang max des évaluations validées et non invalidées.
// 0 = rien ; 1 = N1 ; … ; 4 = N4.
export function niveauAtteint(evs, contratId) {
    let max = 0;
    evaluationsContrat(evs, contratId).forEach(ev => {
        if (ev.valide === false || ev.valideParProf === false) return;
        const rang = parseInt(ev.rang, 10);
        if (rang >= 1 && rang <= RANG_MAX && rang > max) max = rang;
    });
    return max;
}

// Rang du prochain niveau à viser (1..4), ou 4 si déjà au sommet.
export function rangSuivant(evs, contratId) {
    return Math.min(RANG_MAX, niveauAtteint(evs, contratId) + 1);
}

// Score de la chaîne : somme des rangs atteints sur tous les contrats.
export function scoreChaine(evs, contrats) {
    return (contrats || []).reduce((acc, c) => acc + niveauAtteint(evs, c && c.id), 0);
}

// Évaluation normalisée d'une progression « niveau » (athlète, juge, prépa).
// `reps`, `norep` et `temps` (format interne « mmss ») sont FACULTATIFS : la
// fiche papier « par leçon » les lit sur la même ligne que le niveau ; la
// saisie au pavé les laisse de côté (champs absents). `norep` garde
// l'orthographe de `evaluationWod` (clé persistée dans Firebase).
export function evaluationNiveau({ code, role, contrat, rang, seance, timestamp, reps, norep, temps }) {
    const rangNum = Math.min(RANG_MAX, Math.max(1, parseInt(rang, 10) || 1));
    const ev = {
        code: String(code || ''),
        role: String(role || ''),
        contrat: String(contrat || ''),
        niveau: 'n' + rangNum,
        rang: rangNum,
        valide: true,
        seance: parseInt(seance, 10) || 1,
        timestamp: timestamp || Date.now()
    };
    const mesure = (valeur) => (valeur !== undefined && valeur !== null && valeur !== ''
        ? Math.max(0, parseInt(valeur, 10) || 0)
        : null);
    const r = mesure(reps);
    if (r !== null) ev.reps = r;
    const n = mesure(norep);
    if (n !== null) ev.norep = n;
    const t = mesure(temps);
    if (t !== null) ev.temps = t;
    return ev;
}

// ============================================================
// ÉVALUATION /20 — BARÈMES
// ============================================================
// Note obtenue par seuil minimum (barème trié par `min` croissant).
function noteParSeuil(valeur, bareme) {
    const v = parseInt(valeur, 10) || 0;
    let note = 0;
    bareme.forEach(ligne => {
        if (v >= ligne.min) note = ligne.note;
    });
    return note;
}

// Note obtenue par plafond maximum (barème trié par `max` croissant).
function noteParMax(valeur, bareme) {
    const v = parseInt(valeur, 10) || 0;
    for (const ligne of bareme) {
        if (v <= ligne.max) return ligne.note;
    }
    return 0;
}

// Convertit un temps « mmss » en secondes (315 → 195 s).
export function tempsEnSecondes(mmss) {
    const v = parseInt(mmss, 10) || 0;
    return Math.floor(v / 100) * 60 + (v % 100);
}

export function notePerfReps(reps) {
    return noteParSeuil(reps, BAREME_REPS);
}

export function notePerfTemps(secondes) {
    const v = parseInt(secondes, 10) || 0;
    if (v <= 0) return 0; // temps non renseigné → 0 point
    return noteParMax(v, BAREME_TEMPS);
}

export function noteNiveaux(totalNiveaux) {
    return noteParSeuil(totalNiveaux, BAREME_NIVEAUX);
}

export function noteNoRep(totalNoRep) {
    return noteParSeuil(totalNoRep, BAREME_NOREP);
}

// Calcule la note /20 complète.
// `wod1Renseigne` : si le WOD 1 est absent, le NO REP ne doit pas donner
// 3 points gratuits (règle du fichier).
// @returns {{ D1:number, D2:number, D3:number, note:number }}
export function calculerNote({ reps, temps, totalNiveaux, noRep, juge, prepa, wod1Renseigne = true }) {
    const D1 = notePerfReps(reps) + notePerfTemps(tempsEnSecondes(temps));
    const D2 = noteNiveaux(totalNiveaux) + (wod1Renseigne ? noteNoRep(noRep) : 0);
    const D3 = (parseFloat(juge) || 0) + (parseFloat(prepa) || 0);
    const note = Math.round((D1 + D2 + D3) * 100) / 100;
    return { D1, D2, D3, note };
}

// Statut d'une fiche d'évaluation : Absent / Complet / Partiel.
export function statutEvaluation({ reps, temps, juge, prepa }) {
    const aReps = reps !== '' && reps !== null && reps !== undefined;
    const aTemps = temps !== '' && temps !== null && temps !== undefined;
    const aJuge = juge !== '' && juge !== null && juge !== undefined;
    const aPrepa = prepa !== '' && prepa !== null && prepa !== undefined;
    if (!aReps && !aTemps && !aJuge && !aPrepa) return 'Absent';
    if (aReps && aTemps && aJuge && aPrepa) return 'Complet';
    return 'Partiel';
}

// Évaluation normalisée du WOD (fiche d'évaluation /20).
export function evaluationWod({ code, mouvements, totalNiveaux, reps, norep, temps, juge, prepa, seance, timestamp }) {
    const note = calculerNote({ reps, temps, totalNiveaux, noRep: norep, juge, prepa });
    return {
        code: String(code || ''),
        role: 'evaluation',
        contrat: 'evaluation',
        mouvements: Array.isArray(mouvements) ? mouvements : [],
        totalNiveaux: parseInt(totalNiveaux, 10) || 0,
        reps: parseInt(reps, 10) || 0,
        norep: parseInt(norep, 10) || 0,
        temps: parseInt(temps, 10) || 0,
        juge: parseFloat(juge) || 0,
        prepa: parseFloat(prepa) || 0,
        D1: note.D1,
        D2: note.D2,
        D3: note.D3,
        note: note.note,
        statut: statutEvaluation({ reps, temps, juge, prepa }),
        valide: true,
        seance: parseInt(seance, 10) || 1,
        timestamp: timestamp || Date.now()
    };
}
