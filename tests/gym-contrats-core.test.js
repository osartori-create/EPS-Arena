// tests/gym-contrats-core.test.js
// Tests du cœur PUR du module « Gym – Contrats » : aucune dépendance Firebase.
//
// Ce qui est protégé ici :
//   - le niveau atteint = rang max des évaluations NON invalidées ;
//   - une invalidation du professeur retire le niveau ;
//   - le déblocage 'libre' laisse toutes les figures accessibles ;
//   - le déblocage 'vert' n'ouvre la figure N qu'avec le Vert sur N-1 ;
//   - le déblocage 'noir' exige les 4 niveaux sur N-1 ;
//   - `evaluationGymnaste` borne le rang entre 1 et 4.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    niveauAtteint,
    figureValide,
    rangSuivant,
    figureDebloquee,
    scoreChaine,
    evaluationGymnaste,
    RANG_MAX
} from '../src/js/modules/gym/gym-contrats-core.js';

const FIGURES = [
    { id: 'roulade_avt' },
    { id: 'roulade_arr' },
    { id: 'sauter' },
    { id: 'sauter_tourner' },
    { id: 'roue' },
    { id: 'equilibre' }
];

function ev(code, figure, rang, surcharge = {}) {
    return { id: `${figure}-${rang}`, code, role: 'gymnaste', figure, rang, valide: true, ...surcharge };
}

test('niveauAtteint = rang max des évaluations non invalidées', () => {
    const evs = {
        a: ev('12', 'roulade_avt', 1),
        b: ev('12', 'roulade_avt', 3),
        c: ev('12', 'roulade_avt', 2)
    };
    assert.equal(niveauAtteint(evs, 'roulade_avt'), 3);
    assert.equal(niveauAtteint(evs, 'sauter'), 0);
});

test('une invalidation du professeur retire le niveau atteint', () => {
    const evs = {
        a: ev('12', 'roulade_avt', 4, { valideParProf: false }),
        b: ev('12', 'roulade_avt', 2)
    };
    assert.equal(niveauAtteint(evs, 'roulade_avt'), 2);
});

test('une évaluation sans valideParProf compte immédiatement', () => {
    const evs = { a: ev('12', 'roue', 4) };
    assert.equal(figureValide(evs, 'roue'), true);
    assert.equal(rangSuivant(evs, 'roue'), RANG_MAX); // déjà au sommet
});

test('figureValide exige au moins le Vert', () => {
    const evs = { a: ev('12', 'sauter', 1) };
    assert.equal(figureValide(evs, 'sauter'), true);
    assert.equal(figureValide(evs, 'equilibre'), false);
});

test('rangSuivant propose le niveau au-dessus du meilleur atteint', () => {
    const evs = { a: ev('12', 'roulade_arr', 1) };
    assert.equal(rangSuivant(evs, 'roulade_arr'), 2);
    assert.equal(rangSuivant(evs, 'roulade_avt'), 1); // rien encore : Vert
});

test('déblocage « libre » : toutes les figures sont accessibles', () => {
    const evs = {};
    FIGURES.forEach((f, i) => {
        assert.equal(figureDebloquee(evs, FIGURES, i, 'libre'), true);
    });
});

test('déblocage « vert » : seul la 1re figure s’ouvre sans rien', () => {
    const evs = {};
    assert.equal(figureDebloquee(evs, FIGURES, 0, 'vert'), true);
    assert.equal(figureDebloquee(evs, FIGURES, 1, 'vert'), false);
});

test('déblocage « vert » : le Vert sur N-1 ouvre la figure N', () => {
    const evs = { a: ev('12', 'roulade_avt', 1) };
    assert.equal(figureDebloquee(evs, FIGURES, 1, 'vert'), true);
    assert.equal(figureDebloquee(evs, FIGURES, 2, 'vert'), false); // roulade_arr rien
});

test('déblocage « noir » : il faut les 4 niveaux sur la figure précédente', () => {
    const partiel = { a: ev('12', 'roulade_avt', 3) };
    assert.equal(figureDebloquee(partiel, FIGURES, 1, 'noir'), false);

    const complet = {
        a: ev('12', 'roulade_avt', 1),
        b: ev('12', 'roulade_avt', 2),
        c: ev('12', 'roulade_avt', 3),
        d: ev('12', 'roulade_avt', 4)
    };
    assert.equal(figureDebloquee(complet, FIGURES, 1, 'noir'), true);
});

test('scoreChaine = somme des rangs atteints (max 24)', () => {
    const evs = {
        a: ev('12', 'roulade_avt', 4),
        b: ev('12', 'roulade_arr', 2),
        c: ev('12', 'sauter', 1)
    };
    assert.equal(scoreChaine(evs, FIGURES), 7);
});

test('evaluationGymnaste borne le rang entre 1 et 4 et remplit les champs', () => {
    const e = evaluationGymnaste({ code: '12', figure: 'roue', rang: 9, seance: 2 });
    assert.equal(e.rang, RANG_MAX);
    assert.equal(e.niveau, 'noir');
    assert.equal(e.role, 'gymnaste');
    assert.equal(e.seance, 2);

    const bas = evaluationGymnaste({ code: '12', figure: 'roue', rang: -2 });
    assert.equal(bas.rang, 1);
    assert.equal(bas.niveau, 'vert');
});
