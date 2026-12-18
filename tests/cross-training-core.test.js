// tests/cross-training-core.test.js
// Tests du cœur PUR du module « Cross Training » : progression « niveau » et
// évaluation /20 (barèmes officiels). Aucune dépendance Firebase.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    niveauAtteint, rangSuivant, scoreChaine, evaluationNiveau, RANG_MAX,
    tempsEnSecondes, notePerfReps, notePerfTemps, noteNiveaux, noteNoRep,
    calculerNote, statutEvaluation, evaluationWod
} from '../src/js/modules/cross-training/cross-training-core.js';

function ev(code, contrat, rang, surcharge = {}) {
    return { id: `${contrat}-${rang}`, code, role: 'athlete', contrat, rang, valide: true, ...surcharge };
}

test('niveauAtteint = rang max des évaluations validées et non invalidées', () => {
    const evs = { a: ev('12', 'air-squat', 1), b: ev('12', 'air-squat', 3), c: ev('12', 'air-squat', 2) };
    assert.equal(niveauAtteint(evs, 'air-squat'), 3);
    assert.equal(niveauAtteint(evs, 'jumping-jack'), 0);
});

test('une invalidation du professeur retire le niveau', () => {
    const evs = { a: ev('12', 'air-squat', 3, { valideParProf: false }), b: ev('12', 'air-squat', 1) };
    assert.equal(niveauAtteint(evs, 'air-squat'), 1);
});

test('rangSuivant propose le niveau au-dessus du meilleur atteint', () => {
    const evs = { a: ev('12', 'air-squat', 2) };
    assert.equal(rangSuivant(evs, 'air-squat'), 3);
    assert.equal(rangSuivant(evs, 'jumping-jack'), 1);
});

test('scoreChaine = somme des rangs atteints', () => {
    const evs = { a: ev('12', 'jumping-jack', 3), b: ev('12', 'air-squat', 1) };
    assert.equal(scoreChaine(evs, [{ id: 'jumping-jack' }, { id: 'air-squat' }]), 4);
});

test('evaluationNiveau borne le rang entre 1 et 4 et valide = true', () => {
    const e = evaluationNiveau({ code: '12', role: 'juge', contrat: 'juge', rang: 5 });
    assert.equal(e.rang, RANG_MAX);
    assert.equal(e.niveau, 'n4');
    assert.equal(e.valide, true);
});

test('evaluationNiveau porte les mesures de la fiche (reps, norep, temps) quand elles sont fournies', () => {
    const e = evaluationNiveau({
        code: '23', role: 'athlete', contrat: 'air-squat', rang: 2,
        reps: 45, norep: 3, temps: 435
    });
    assert.equal(e.rang, 2);
    assert.equal(e.reps, 45);
    assert.equal(e.norep, 3);
    assert.equal(e.temps, 435);

    // Saisie au pavé (pas de mesures) : les champs restent absents, la forme
    // d'origine est inchangée ; une valeur vide ou nulle est ignorée.
    const sans = evaluationNiveau({ code: '23', role: 'athlete', contrat: 'air-squat', rang: 2, temps: null });
    assert.equal('reps' in sans, false);
    assert.equal('norep' in sans, false);
    assert.equal('temps' in sans, false);
});

test('tempsEnSecondes convertit mmss en secondes', () => {
    assert.equal(tempsEnSecondes(315), 195);
    assert.equal(tempsEnSecondes(130), 90);
});

test('notePerfReps suit le barème (219 → 0, 220 → 0.5, 420 → 3)', () => {
    assert.equal(notePerfReps(219), 0);
    assert.equal(notePerfReps(220), 0.5);
    assert.equal(notePerfReps(420), 3);
});

test('notePerfTemps suit le barème (135 → 3, 150 → 2.75, 300 → 0)', () => {
    assert.equal(notePerfTemps(135), 3);
    assert.equal(notePerfTemps(150), 2.75);
    assert.equal(notePerfTemps(300), 0);
});

test('noteNiveaux et noteNoRep suivent leurs barèmes', () => {
    assert.equal(noteNiveaux(16), 3);
    assert.equal(noteNiveaux(4), 0.5);
    assert.equal(noteNoRep(0), 3);
    assert.equal(noteNoRep(11), 0);
});

test('calculerNote : D1 + D2 + D3 = note /20 (cas max)', () => {
    const r = calculerNote({ reps: 420, temps: 130, totalNiveaux: 16, noRep: 0, juge: 4, prepa: 4 });
    assert.equal(r.D1, 6);
    assert.equal(r.D2, 6);
    assert.equal(r.D3, 8);
    assert.equal(r.note, 20);
});

test('calculerNote : WOD 1 absent → le NO REP ne donne pas 3 pts gratuits', () => {
    const r = calculerNote({ reps: 0, temps: 0, totalNiveaux: 0, noRep: 0, juge: 3, prepa: 3, wod1Renseigne: false });
    assert.equal(r.D2, 0);
    assert.equal(r.note, 6);
});

test('statutEvaluation : Absent / Complet / Partiel', () => {
    assert.equal(statutEvaluation({ reps: '', temps: '', juge: '', prepa: '' }), 'Absent');
    assert.equal(statutEvaluation({ reps: 250, temps: 156, juge: 3, prepa: 3 }), 'Complet');
    assert.equal(statutEvaluation({ reps: 250, temps: '', juge: 3, prepa: '' }), 'Partiel');
});

test('evaluationWod calcule note, statut et rôle', () => {
    const e = evaluationWod({ code: '12', mouvements: [], totalNiveaux: 16, reps: 420, norep: 0, temps: 130, juge: 4, prepa: 4 });
    assert.equal(e.note, 20);
    assert.equal(e.role, 'evaluation');
    assert.equal(e.statut, 'Complet');
});
