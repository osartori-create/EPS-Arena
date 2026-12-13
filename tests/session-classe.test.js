// tests/session-classe.test.js
//
// Tests des invariants AJOUTÉS en généralisant la session de classe à
// toutes les activités (maitre.html → eleve.html). Le cœur du module est
// déjà couvert par tests/session-contrats.test.js ; on protège ici les
// trois choses qui casseraient silencieusement une séance :
//   1. les deux kiosks ne doivent PAS partager la même clé de stockage
//      (même origine ⇒ même localStorage) ;
//   2. la base par défaut doit rester `contrats-eleve.html` (compatibilité
//      des QR déjà imprimés et du tutoriel Contrats) ;
//   3. le re-export `contrats/session-contrats.js` doit exposer exactement
//      les mêmes fonctions — sinon la page Contrats casserait à l'import.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CLE_SESSION_KIOSK,
    CLE_SESSION_KIOSK_GENERIQUE,
    BASE_SESSION_DEFAUT,
    BASE_SESSION_GENERIQUE,
    construireLienSession,
    creerTokenSession,
    normaliserTokenSession
} from '../src/js/core/session-classe.js';

import * as contrats from '../src/js/contrats/session-contrats.js';

const JETON = 'sabcdefghijkmnpqrstuv';

test('les deux kiosks ne partagent pas la même clé de stockage', () => {
    // Même origine, même localStorage : une clé commune ferait repartir
    // eleve.html sur le jeton d'une séance Contrats (et inversement).
    assert.notEqual(CLE_SESSION_KIOSK_GENERIQUE, CLE_SESSION_KIOSK);
    assert.equal(CLE_SESSION_KIOSK, 'eps_arena_contrats_session');
    assert.equal(CLE_SESSION_KIOSK_GENERIQUE, 'eps_arena_session_kiosk');
});

test('la base par défaut reste le kiosk Contrats (QR déjà imprimés)', () => {
    assert.equal(BASE_SESSION_DEFAUT, 'contrats-eleve.html');
    assert.equal(construireLienSession({ token: JETON }), `${BASE_SESSION_DEFAUT}?s=${JETON}`);
});

test('le kiosk générique produit un lien vers eleve.html', () => {
    assert.equal(BASE_SESSION_GENERIQUE, 'eleve.html');
    assert.equal(
        construireLienSession({ base: BASE_SESSION_GENERIQUE, token: JETON }),
        `eleve.html?s=${JETON}`
    );
});

test('le lien générique ne transporte toujours que le jeton', () => {
    const lien = construireLienSession({
        base: BASE_SESSION_GENERIQUE,
        token: JETON,
        urlCourante: 'https://exemple.fr/maitre.html'
    });

    assert.equal(lien, `https://exemple.fr/eleve.html?s=${JETON}`);
    assert.ok(!lien.includes('owner='));
    assert.ok(!lien.includes('classe='));
    assert.ok(!lien.includes('#'));
});

test('une base hors du site ne peut pas détourner le QR générique', () => {
    const lien = construireLienSession({ base: 'https://ailleurs.fr/piege.html', token: JETON });
    assert.equal(lien, `${BASE_SESSION_DEFAUT}?s=${JETON}`);
});

test('contrats/session-contrats.js réexporte le module générique', () => {
    assert.equal(contrats.CLE_SESSION_KIOSK, CLE_SESSION_KIOSK);
    assert.equal(contrats.BASE_SESSION_DEFAUT, BASE_SESSION_DEFAUT);
    assert.equal(typeof contrats.creerTokenSession, 'function');
    assert.equal(typeof contrats.lireSessionFirebase, 'undefined'); // reste dans session-firebase.js
    // Même implémentation, pas une copie : un jeton créé par l'un est
    // reconnu par l'autre.
    const jeton = contrats.creerTokenSession(() => 0);
    assert.equal(normaliserTokenSession(jeton), jeton);
    assert.equal(contrats.normaliserTokenSession(jeton), jeton);
    assert.equal(jeton, creerTokenSession(() => 0));
});
