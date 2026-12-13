// tests/session-contrats.test.js
//
// Tests du module PUR qui porte le jeton et le lien de session de classe.
// Aucun réseau, aucun DOM : `node --test` suffit.
//
// Ce qui est réellement protégé ici :
//   - un jeton de session ne peut pas contenir de caractère de chemin
//     Firebase ni de caractère ambigu (l/I/1, O/o/0) ;
//   - un `?s=` tordu est ignoré, jamais transformé en chemin ;
//   - le lien de session ne transporte QUE le jeton (ni uid, ni classe) ;
//   - une session terminée ou expirée n'est plus « active », ce qui est
//     exactement la condition de verrouillage du kiosk.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    PREFIXE_SESSION,
    LONGUEUR_JETON,
    DUREE_SESSION_MS,
    CLE_SESSION_KIOSK,
    BASE_SESSION_DEFAUT,
    creerTokenSession,
    estTokenSessionValide,
    normaliserTokenSession,
    construireLienSession,
    estSessionExpiree,
    estSessionActive,
    etatSession,
    texteLienSession
} from '../src/js/contrats/session-contrats.js';

const JETON = 'sabcdefghijkmnpqrstuv'; // 20 caractères, alphabet valide

function session(surcharge = {}) {
    return {
        proprio: 'uidProf',
        espace: 'uidProf',
        classe: '306',
        active: true,
        createdAt: 1_700_000_000_000,
        expireAt: 1_700_000_000_000 + DUREE_SESSION_MS,
        ...surcharge
    };
}

// ------------------------------------------------------------------
// JETON
// ------------------------------------------------------------------
test('creerTokenSession produit un jeton préfixé, long et sans caractère ambigu', () => {
    for (let i = 0; i < 200; i++) {
        const jeton = creerTokenSession();
        assert.equal(jeton.length, LONGUEUR_JETON + PREFIXE_SESSION.length);
        assert.ok(jeton.startsWith(PREFIXE_SESSION), jeton);
        assert.ok(!/[lo01IO]/.test(jeton.slice(1)), `caractère ambigu dans ${jeton}`);
    }
});

test('creerTokenSession est déterministe avec un générateur injecté', () => {
    assert.equal(creerTokenSession(() => 0), 'saaaaaaaaaaaaaaaaaaaa');
    // 0.999999 → dernier symbole de l'alphabet.
    assert.equal(creerTokenSession(() => 0.999999), `s${'9'.repeat(LONGUEUR_JETON)}`);
});

test('deux jetons consécutifs diffèrent (aucun état partagé)', () => {
    assert.notEqual(creerTokenSession(), creerTokenSession());
});

test('estTokenSessionValide refuse tout ce qui n’a pas exactement la bonne forme', () => {
    assert.equal(estTokenSessionValide(JETON), true);

    // Longueur
    assert.equal(estTokenSessionValide(JETON.slice(0, -1)), false);
    assert.equal(estTokenSessionValide(`${JETON}a`), false);
    assert.equal(estTokenSessionValide(''), false);

    // Préfixe
    assert.equal(estTokenSessionValide(`x${JETON.slice(1)}`), false);
    assert.equal(estTokenSessionValide(JETON.toUpperCase()), false);

    // Caractères ambigus et séparateurs de chemin Firebase
    assert.equal(estTokenSessionValide('s00000000000000000000'), false);
    assert.equal(estTokenSessionValide('sllllllllllllllllllll'), false);
    assert.equal(estTokenSessionValide('sOOOOOOOOOOOOOOOOOOOO'), false);
    assert.equal(estTokenSessionValide('s11111111111111111111'), false);
    assert.equal(estTokenSessionValide('s............/......'), false);
    assert.equal(estTokenSessionValide('s.........#.........'), false);

    // Types inattendus
    assert.equal(estTokenSessionValide(null), false);
    assert.equal(estTokenSessionValide(undefined), false);
    assert.equal(estTokenSessionValide(42), false);
    assert.equal(estTokenSessionValide({}), false);
});

test('normaliserTokenSession nettoie les espaces et ignore le reste', () => {
    assert.equal(normaliserTokenSession(`  ${JETON}  `), JETON);
    assert.equal(normaliserTokenSession(null), '');
    assert.equal(normaliserTokenSession('n’importe quoi'), '');
    assert.equal(normaliserTokenSession('x'.repeat(21)), '');
});

// ------------------------------------------------------------------
// LIEN
// ------------------------------------------------------------------
test('le lien de session ne transporte que le jeton', () => {
    const lien = construireLienSession({ token: JETON });

    assert.equal(lien, `${BASE_SESSION_DEFAUT}?s=${JETON}`);
    assert.ok(!lien.includes('owner='), 'aucun uid dans le lien');
    assert.ok(!lien.includes('classe='), 'aucune classe dans le lien');
    assert.ok(!lien.includes('#'), 'aucun secret dans le fragment');
});

test('avec l’adresse de la page professeur, le lien devient absolu (QR scannable)', () => {
    const lien = construireLienSession({
        token: JETON,
        urlCourante: 'https://forge.apps.education.fr/eps/eps-arena/-/contrats.html'
    });

    assert.equal(
        lien,
        `https://forge.apps.education.fr/eps/eps-arena/-/contrats-eleve.html?s=${JETON}`
    );
});

test('une base avec query ou ancre est nettoyée avant d’ajouter le jeton', () => {
    const lien = construireLienSession({
        base: 'contrats-eleve.html?owner=ancien#e=x',
        token: JETON,
        urlCourante: 'https://exemple.fr/contrats.html'
    });

    assert.equal(lien, `https://exemple.fr/contrats-eleve.html?s=${JETON}`);
});

test('une base hors du site retombe sur la page par défaut', () => {
    const lien = construireLienSession({ base: 'https://exemple.fr/piege.html', token: JETON });
    assert.equal(lien, `${BASE_SESSION_DEFAUT}?s=${JETON}`);
});

test('sans jeton valide, le lien est la page seule (jamais de ?s= vide)', () => {
    assert.equal(construireLienSession({ token: '' }), BASE_SESSION_DEFAUT);
    assert.equal(construireLienSession({ token: 'faux' }), BASE_SESSION_DEFAUT);
    assert.equal(construireLienSession(), BASE_SESSION_DEFAUT);
});


// ------------------------------------------------------------------
// ÉTAT DE LA SESSION (condition de verrouillage du kiosk)
// ------------------------------------------------------------------
test('une session ouverte et non expirée est active', () => {
    const maintenant = 1_700_000_000_000 + 1000;
    assert.equal(estSessionActive(session(), maintenant), true);
    assert.equal(estSessionExpiree(session(), maintenant), false);

    const etat = etatSession(session(), maintenant);
    assert.equal(etat.existe, true);
    assert.equal(etat.active, true);
    assert.equal(etat.terminee, false);
    assert.equal(etat.classe, '306');
    assert.equal(etat.espace, 'uidProf');
    assert.equal(etat.libelle, 'active · 306');
});

test('une session terminée n’est plus active, même sans date d’expiration', () => {
    const terminee = session({ active: false, closedAt: 1_700_000_500_000 });
    // On se place AVANT l'échéance : seule la fermeture compte ici.
    const maintenant = 1_700_000_001_000;
    assert.equal(estSessionActive(terminee, maintenant), false);

    const etat = etatSession(terminee, maintenant);
    assert.equal(etat.terminee, true);
    assert.equal(etat.expiree, false);
    assert.equal(etat.libelle, 'terminée · 306');
});

test('une session expirée est fermée même si le drapeau active est resté à true', () => {
    const vieille = session();
    const apres = vieille.expireAt + 1;

    assert.equal(estSessionExpiree(vieille, apres), true);
    assert.equal(estSessionActive(vieille, apres), false);
    assert.equal(etatSession(vieille, apres).libelle, 'expirée · 306');
});

test('la borne d’expiration est inclusive : à l’instant pile, la session est fermée', () => {
    const s = session();
    assert.equal(estSessionExpiree(s, s.expireAt - 1), false);
    assert.equal(estSessionExpiree(s, s.expireAt), true);
});

test('une session sans date d’expiration ne s’arrête pas d’elle-même', () => {
    const sansEcheance = session({ expireAt: undefined });
    assert.equal(estSessionExpiree(sansEcheance, Date.now()), false);
    assert.equal(estSessionActive(sansEcheance, Date.now()), true);
});

test('null, vide ou illisible : la session est réputée fermée', () => {
    for (const valeur of [null, undefined, {}, 0, 'texte']) {
        assert.equal(estSessionActive(valeur), false, `valeur acceptée à tort : ${String(valeur)}`);
    }

    const etat = etatSession(null);
    assert.equal(etat.existe, false);
    assert.equal(etat.active, false);
    assert.equal(etat.libelle, 'aucune session');
});

test('une session d’une autre forme reste lisible sans exploser', () => {
    const etat = etatSession({ active: true, expireAt: 'pas-un-nombre' });
    assert.equal(etat.active, true);
    assert.equal(etat.classe, '');
    assert.equal(etat.libelle, 'active');
});

// ------------------------------------------------------------------
// TEXTE À TRANSMETTRE
// ------------------------------------------------------------------
test('le texte de session nomme la classe et contient le lien', () => {
    const lien = construireLienSession({ token: JETON });
    const texte = texteLienSession({ classe: '306', lien });

    assert.ok(texte.includes('classe 306'));
    assert.ok(texte.includes(lien));
    assert.ok(texte.includes('fermer'));
});

test('le texte reste utile sans classe ni lien', () => {
    const texte = texteLienSession();
    assert.ok(texte.startsWith('EPS-Arena — session'));
    assert.ok(!texte.includes('undefined'));
});

test('la clé de stockage de l’iPad est stable (les kiosks déployés la lisent)', () => {
    assert.equal(CLE_SESSION_KIOSK, 'eps_arena_contrats_session');
});

