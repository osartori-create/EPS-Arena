// tests/groupe-identifiants.test.js
//
// Tests du module PUR qui porte les identifiants des comptes de groupe.
// Aucun réseau, aucun DOM : `node --test tests/` suffit.
//
// Ce qui est réellement protégé ici :
//   - un identifiant de groupe ne peut pas contenir de caractère de chemin
//     Firebase (sinon une écriture partirait dans un autre nœud) ;
//   - un lien de jumelage se relit à l'identique, y compris avec un mot de
//     passe contenant &, =, / ou + ;
//   - le texte AirDrop, recopié tel quel, redonne les mêmes identifiants.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    DOMAINE_GROUPE,
    creerGid,
    genererMotDePasse,
    deriverEmailGroupe,
    estEmailGroupe,
    normaliserRNE,
    normaliserCodeProf,
    normaliserEmail,
    encoderIdentifiants,
    construireLienJumelage,
    texteIdentifiantsGroupe,
    decoderIdentifiants,
    BASE_JUMELAGE_DEFAUT,
    CLE_BASE_JUMELAGE,
    PAGES_JUMELAGE,
    normaliserBaseJumelage,
    lireBaseJumelage,
    ecrireBaseJumelage
} from '../src/js/core/groupe-identifiants.js';

// ------------------------------------------------------------------
// GÉNÉRATION
// ------------------------------------------------------------------
test('creerGid produit un identifiant court, préfixé et sans caractère ambigu', () => {
    for (let i = 0; i < 200; i++) {
        const gid = creerGid();
        assert.match(gid, /^g[a-z2-9]{7}$/, `format inattendu : ${gid}`);
        assert.ok(!/[lo01]/.test(gid.slice(1)), `caractère ambigu dans ${gid}`);
    }
});

test('creerGid est déterministe avec un générateur injecté', () => {
    assert.equal(creerGid(() => 0), 'gaaaaaaa');
    assert.equal(creerGid(() => 0.999999), 'g9999999');
});

test('genererMotDePasse respecte la longueur minimale et l’alphabet', () => {
    assert.equal(genererMotDePasse().length, 14);
    assert.equal(genererMotDePasse(8).length, 8);
    // 4 demandé → ramené au plancher de 8 (Firebase exige 6).
    assert.equal(genererMotDePasse(4).length, 8);

    for (let i = 0; i < 100; i++) {
        const motDePasse = genererMotDePasse(20);
        assert.match(motDePasse, /^[A-Za-z2-9]{20}$/);
        assert.ok(!/[IO01]/.test(motDePasse), `caractère ambigu dans ${motDePasse}`);
    }
});

test('deriverEmailGroupe et estEmailGroupe restent cohérents', () => {
    assert.equal(deriverEmailGroupe('gabcdefg'), `gabcdefg@${DOMAINE_GROUPE}`);
    assert.equal(deriverEmailGroupe(' GABCDEFG '), `gabcdefg@${DOMAINE_GROUPE}`);
    assert.ok(estEmailGroupe('gabcdefg@gym.invalid'));
    assert.ok(estEmailGroupe('  GABCDEFG@GYM.INVALID '));
    assert.ok(!estEmailGroupe('prof@ac-strasbourg.fr'));
    assert.ok(!estEmailGroupe(''));
});

// ------------------------------------------------------------------
// NORMALISATION — ce qui protège les chemins Firebase
// ------------------------------------------------------------------
test('normaliserRNE ne garde que 8 caractères alphanumériques', () => {
    assert.equal(normaliserRNE(' 0680013v '), '0680013V');
    assert.equal(normaliserRNE('0680013V/../x'), '0680013VX'); // aucun séparateur de chemin
    assert.equal(normaliserRNE(null), '');
});

test('normaliserCodeProf supprime espaces, points et barres obliques', () => {
    assert.equal(normaliserCodeProf('dupont'), 'DUPONT');
    assert.equal(normaliserCodeProf('  dup ont/../x '), 'DUPONTX');
    assert.equal(normaliserCodeProf('a.b#c$d[e]'), 'ABCDE');
    assert.equal(normaliserCodeProf('a'.repeat(40)).length, 24);
});

test('normaliserEmail minuscule et supprime les espaces de bord', () => {
    assert.equal(normaliserEmail(' Prof.X@Ac-Strasbourg.FR '), 'prof.x@ac-strasbourg.fr');
    assert.equal(normaliserEmail(undefined), '');
});

// ------------------------------------------------------------------
// TRANSPORT — lien de jumelage
// ------------------------------------------------------------------
test('encoderIdentifiants échappe les caractères réservés', () => {
    assert.equal(
        encoderIdentifiants({ email: 'gabcdefg@gym.invalid', motDePasse: 'A+b/c=d&e' }),
        'e=gabcdefg%40gym.invalid&p=A%2Bb%2Fc%3Dd%26e'
    );
});

test('le lien de jumelage place le secret dans le FRAGMENT', () => {
    const lien = construireLienJumelage({
        base: 'contrats-eleve.html',
        ownerUid: 'Xk3pQ9rTz4AbCdEf',
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A'
    });

    // L'uid du propriétaire en clair (paramètre non secret), mot de passe après #.
    assert.ok(lien.startsWith('contrats-eleve.html?owner=Xk3pQ9rTz4AbCdEf#e='), lien);
    assert.ok(lien.includes('#e='), 'le secret doit être dans le fragment');
    assert.ok(!lien.split('#')[0].includes('Xy7kP2mQ9rTz4A'), 'le mot de passe ne doit pas précéder le #');
});

test('l’uid n’est pas transformé en majuscules dans le lien', () => {
    const lien = construireLienJumelage({
        base: 'contrats-eleve.html',
        ownerUid: 'aBcDeF123',
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A'
    });
    assert.ok(lien.includes('owner=aBcDeF123'), lien);
});

test('un lien de jumelage se relit à l’identique', () => {
    const motDePasse = 'A+b/c=d&e%f';
    const lien = construireLienJumelage({
        base: 'https://exemple.fr/contrats-eleve.html?ancien=1#vieux',
        ownerUid: 'OwnerUid1',
        email: 'gabcdefg@gym.invalid',
        motDePasse
    });

    const relu = decoderIdentifiants(lien);
    assert.deepEqual(relu, { email: 'gabcdefg@gym.invalid', motDePasse });
});

test('une URL absolue avec query est acceptée', () => {
    const relu = decoderIdentifiants(
        'https://forge.apps.education.fr/eps/eps-arena/-/contrats-eleve.html?owner=OwnerUid1#e=gabcdefg%40gym.invalid&p=MotDePasse123'
    );
    assert.deepEqual(relu, { email: 'gabcdefg@gym.invalid', motDePasse: 'MotDePasse123' });
});

test('le fragment seul (sans URL) est accepté', () => {
    assert.deepEqual(
        decoderIdentifiants('#e=gabcdefg%40gym.invalid&p=Secret42'),
        { email: 'gabcdefg@gym.invalid', motDePasse: 'Secret42' }
    );
    assert.deepEqual(
        decoderIdentifiants('e=gabcdefg@gym.invalid&p=Secret42'),
        { email: 'gabcdefg@gym.invalid', motDePasse: 'Secret42' }
    );
});

// ------------------------------------------------------------------
// TRANSPORT — texte AirDrop
// ------------------------------------------------------------------
test('le texte AirDrop se relit à l’identique (avec lien)', () => {
    const groupe = {
        libelle: 'iPad 1 – 6eA',
        gid: 'gabcdefg',
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A',
        lien: 'contrats-eleve.html?owner=OwnerUid1#e=gabcdefg%40gym.invalid&p=Xy7kP2mQ9rTz4A'
    };
    const texte = texteIdentifiantsGroupe(groupe);

    assert.ok(texte.includes('gabcdefg@gym.invalid'));
    assert.ok(texte.includes('Xy7kP2mQ9rTz4A'));
    assert.deepEqual(decoderIdentifiants(texte), {
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A'
    });
});

test('le texte AirDrop se relit même sans lien (recopie manuelle)', () => {
    const texte = texteIdentifiantsGroupe({
        libelle: '',
        gid: 'gabcdefg',
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A'
    });
    assert.ok(!texte.includes('#e='));
    assert.deepEqual(decoderIdentifiants(texte), {
        email: 'gabcdefg@gym.invalid',
        motDePasse: 'Xy7kP2mQ9rTz4A'
    });
});

test('deux lignes recopiées à la main suffisent', () => {
    assert.deepEqual(
        decoderIdentifiants('gabcdefg@gym.invalid\nXy7kP2mQ9rTz4A'),
        { email: 'gabcdefg@gym.invalid', motDePasse: 'Xy7kP2mQ9rTz4A' }
    );
    assert.deepEqual(
        decoderIdentifiants('E-mail : gabcdefg@gym.invalid\nMot de passe : Xy7kP2mQ9rTz4A'),
        { email: 'gabcdefg@gym.invalid', motDePasse: 'Xy7kP2mQ9rTz4A' }
    );
    assert.deepEqual(
        decoderIdentifiants('gabcdefg@gym.invalid Xy7kP2mQ9rTz4A'),
        { email: 'gabcdefg@gym.invalid', motDePasse: 'Xy7kP2mQ9rTz4A' }
    );
});

// ------------------------------------------------------------------
// REJETS
// ------------------------------------------------------------------
test('un texte sans identifiants est refusé', () => {
    assert.equal(decoderIdentifiants(''), null);
    assert.equal(decoderIdentifiants('   '), null);
    assert.equal(decoderIdentifiants(null), null);
    assert.equal(decoderIdentifiants(42), null);
    assert.equal(decoderIdentifiants('bonjour tout le monde'), null);
    assert.equal(decoderIdentifiants('gabcdefg@gym.invalid'), null); // e-mail seul
    assert.equal(decoderIdentifiants('e=gabcdefg@gym.invalid'), null); // mot de passe absent
});

// ------------------------------------------------------------------
// PAGE OUVERTE PAR LE LIEN DE JUMELAGE
// ------------------------------------------------------------------
function fauxStockage(donnees = {}) {
    const table = { ...donnees };
    return {
        table,
        getItem(cle) { return Object.prototype.hasOwnProperty.call(table, cle) ? String(table[cle]) : null; },
        setItem(cle, valeur) { table[cle] = String(valeur); },
        removeItem(cle) { delete table[cle]; }
    };
}

test('la page par défaut reste contrats-eleve.html', () => {
    assert.equal(BASE_JUMELAGE_DEFAUT, 'contrats-eleve.html');
    assert.equal(PAGES_JUMELAGE[0].valeur, BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage(''), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage(null), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage('   '), BASE_JUMELAGE_DEFAUT);
});

test('une page locale est acceptée, nettoyée de sa query et de son ancre', () => {
    assert.equal(normaliserBaseJumelage('eleve.html'), 'eleve.html');
    assert.equal(normaliserBaseJumelage('  eleve.html  '), 'eleve.html');
    assert.equal(normaliserBaseJumelage('eleve.html?owner=x#e=y'), 'eleve.html');
    assert.equal(normaliserBaseJumelage('contrats-veilleur.html'), 'contrats-veilleur.html');
});

test('une cible hors du site est refusée : le mot de passe y serait envoyé', () => {
    // Le secret du groupe voyage dans le lien : aucune sortie de domaine.
    assert.equal(normaliserBaseJumelage('https://exemple.fr/eleve.html'), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage('//exemple.fr/eleve.html'), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage('javascript:alert.html'), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage('pas-une-page'), BASE_JUMELAGE_DEFAUT);
    assert.equal(normaliserBaseJumelage('eleve.php'), BASE_JUMELAGE_DEFAUT);
});

test('la page choisie est mémorisée, et le défaut efface la clé', () => {
    const stockage = fauxStockage();
    assert.equal(lireBaseJumelage(stockage), BASE_JUMELAGE_DEFAUT);

    assert.equal(ecrireBaseJumelage('eleve.html', stockage), 'eleve.html');
    assert.equal(stockage.getItem(CLE_BASE_JUMELAGE), 'eleve.html');
    assert.equal(lireBaseJumelage(stockage), 'eleve.html');

    // Revenir au défaut retire la clé : rien d'inutile ne reste stocké.
    assert.equal(ecrireBaseJumelage(BASE_JUMELAGE_DEFAUT, stockage), BASE_JUMELAGE_DEFAUT);
    assert.equal(stockage.getItem(CLE_BASE_JUMELAGE), null);
});

test('un stockage absent ou cassé retombe sur le défaut, sans lever', () => {
    assert.equal(lireBaseJumelage(null), BASE_JUMELAGE_DEFAUT);
    assert.equal(ecrireBaseJumelage('eleve.html', null), 'eleve.html');

    const casse = {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
        removeItem() { throw new Error('SecurityError'); }
    };
    assert.equal(lireBaseJumelage(casse), BASE_JUMELAGE_DEFAUT);
    assert.equal(ecrireBaseJumelage('eleve.html', casse), 'eleve.html');
});

test('une base mémorisée invalide ne peut pas détourner un lien', () => {
    const stockage = fauxStockage({ [CLE_BASE_JUMELAGE]: 'https://exemple.fr/x.html' });
    assert.equal(lireBaseJumelage(stockage), BASE_JUMELAGE_DEFAUT);
});

