// tests/admin-tuiles.test.js
//
// Tests de la grille de tuiles de l'onglet Administration.
// Aucun DOM, aucun Firebase : le module reçoit son stockage en paramètre et
// n'importe Firebase que paresseusement (donc jamais sous `node --test`).
//
// Ce qui est réellement protégé ici :
//   - un appareil vierge affiche « à compléter » partout — sinon un
//     professeur croirait sa configuration faite ;
//   - l'uid de repli `DEFAULT` ne compte PAS comme un espace configuré ;
//   - une classe sans élève reste 🟡 (c'est le cas après un import raté) ;
//   - un stockage refusé (navigation privée) ne casse jamais la grille ;
//   - l'état du compte distingue anonyme / groupe / espace non ouvert.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CLE_CLASSES,
    CLE_VILLE,
    PREFIXE_ELEVES,
    TUILES,
    compterEleves,
    lireEtatConfiguration,
    etatIdentite,
    etatMeteo,
    etatEleves,
    etatCompte,
    iconeEtat,
    rendreTuileHtml
} from '../src/js/ui/admin/admin-tuiles.js';

// `firebase-config.js` la définit : la clé porte l'uid de l'espace.
const CLE_UID = 'eps_arena_profCode';

function fauxStockage(donnees = {}) {
    const table = { ...donnees };
    return {
        getItem(cle) {
            return Object.prototype.hasOwnProperty.call(table, cle) ? String(table[cle]) : null;
        },
        setItem(cle, valeur) { table[cle] = String(valeur); },
        removeItem(cle) { delete table[cle]; },
        get length() { return Object.keys(table).length; },
        key(index) { return Object.keys(table)[index] ?? null; }
    };
}

/** Un navigateur en navigation privée : toute lecture jette. */
function stockageRefuse() {
    return {
        getItem() { throw new Error('stockage bloqué'); },
        setItem() { throw new Error('stockage bloqué'); },
        removeItem() { throw new Error('stockage bloqué'); },
        length: 0,
        key() { return null; }
    };
}

function eleves(nombre) {
    return JSON.stringify(
        Array.from({ length: nombre }, (_, i) => ({ id: `e${i}`, nom: `NOM${i}` }))
    );
}

// ------------------------------------------------------------------
// FORME GÉNÉRALE
// ------------------------------------------------------------------
test('les cinq tuiles attendues, dans l’ordre d’affichage', () => {
    assert.deepEqual(
        TUILES.map(t => t.id),
        ['identite', 'compte', 'meteo', 'eleves', 'sync']
    );
    // Deux tuiles n'ont aucun état à surveiller : la synchronisation.
    assert.deepEqual(TUILES.map(t => t.icone).length, 5);
});

test('un appareil vierge n’a ni espace, ni classe, ni ville', () => {
    const config = lireEtatConfiguration(fauxStockage());
    assert.equal(config.espace, '');
    assert.equal(config.espaceRenseigne, false);
    assert.deepEqual(config.classes, []);
    assert.equal(config.nbClasses, 0);
    assert.equal(config.ville, '');
    assert.equal(config.eleves, 0);
    assert.equal(config.totalEleves, 0);
});

test('l’uid de repli DEFAULT ne compte pas comme un espace configuré', () => {
    const config = lireEtatConfiguration(fauxStockage({ [CLE_UID]: 'DEFAULT' }));
    assert.equal(config.espace, 'DEFAULT');
    assert.equal(config.espaceRenseigne, false);
    assert.equal(etatIdentite(config).etat, 'a-completer');
});

// ------------------------------------------------------------------
// IDENTITÉ & CLASSES
// ------------------------------------------------------------------
test('un uid et des classes donnent ✅, espaces retirés et casse conservée', () => {
    const config = lireEtatConfiguration(fauxStockage({
        [CLE_UID]: '  Xk3pQ9rTz4AbCdEf  ',
        [CLE_CLASSES]: JSON.stringify(['6eA', '6eB'])
    }));

    // Un uid Firebase distingue la casse : surtout ne pas la normaliser.
    assert.equal(config.espace, 'Xk3pQ9rTz4AbCdEf');
    assert.equal(config.espaceRenseigne, true);
    assert.equal(config.nbClasses, 2);

    const etat = etatIdentite(config);
    assert.equal(etat.etat, 'ok');
    assert.equal(etat.sousTitre, '2 classes');
});

test('le sous-titre dit exactement ce qui manque', () => {
    const sansEspace = lireEtatConfiguration(fauxStockage({
        [CLE_CLASSES]: JSON.stringify(['6eA'])
    }));
    assert.deepEqual(etatIdentite(sansEspace), { etat: 'a-completer', sousTitre: 'espace non défini' });

    const sansClasse = lireEtatConfiguration(fauxStockage({ [CLE_UID]: 'uid123' }));
    assert.deepEqual(etatIdentite(sansClasse), { etat: 'a-completer', sousTitre: 'aucune classe' });

    assert.deepEqual(
        etatIdentite(lireEtatConfiguration(fauxStockage())),
        { etat: 'a-completer', sousTitre: 'espace et classes à définir' }
    );
});

test('une classe unique s’écrit au singulier', () => {
    const config = lireEtatConfiguration(fauxStockage({
        [CLE_UID]: 'uid123',
        [CLE_CLASSES]: JSON.stringify(['6eA'])
    }));
    assert.equal(etatIdentite(config).sousTitre, '1 classe');
});

test('une liste de classes illisible ne casse pas la tuile', () => {
    for (const brut of ['pas du json', '{"a":1}', 'null', '42']) {
        const config = lireEtatConfiguration(fauxStockage({ [CLE_CLASSES]: brut }));
        assert.deepEqual(config.classes, [], `brut refusé : ${brut}`);
        assert.equal(config.nbClasses, 0);
    }
});

test('les entrées vides d’une liste de classes sont ignorées', () => {
    const config = lireEtatConfiguration(fauxStockage({
        [CLE_CLASSES]: JSON.stringify(['6eA', '', '   ', null, '6eB'])
    }));
    assert.deepEqual(config.classes, ['6eA', '6eB']);
});

// ------------------------------------------------------------------
// ÉLÈVES
// ------------------------------------------------------------------
test('les élèves sont comptés par classe, et totalisés', () => {
    const stockage = fauxStockage({
        [CLE_CLASSES]: JSON.stringify(['6eA', '6eB']),
        [PREFIXE_ELEVES + '6eA']: eleves(3),
        [PREFIXE_ELEVES + '6eB']: eleves(2)
    });

    assert.equal(compterEleves(stockage, '6eA'), 3);
    assert.equal(compterEleves(stockage, ''), 0);
    assert.equal(compterEleves(stockage, 'inconnue'), 0);

    const config = lireEtatConfiguration(stockage, '6eA');
    assert.equal(config.classeActive, '6eA');
    assert.equal(config.eleves, 3);
    assert.equal(config.totalEleves, 5);
});

test('une valeur d’élèves illisible compte zéro', () => {
    const stockage = fauxStockage({ [PREFIXE_ELEVES + '6eA']: 'pas du json' });
    assert.equal(compterEleves(stockage, '6eA'), 0);
});

test('la tuile Élèves suit la classe choisie', () => {
    const stockage = fauxStockage({
        [CLE_CLASSES]: JSON.stringify(['6eA']),
        [PREFIXE_ELEVES + '6eA']: eleves(1)
    });

    // Classe choisie, un seul élève : ✅ et singulier.
    assert.deepEqual(
        etatEleves(lireEtatConfiguration(stockage, '6eA')),
        { etat: 'ok', sousTitre: '1 élève · 6eA' }
    );

    // Classe choisie mais vide : 🟡 — c'est le cas après un import raté.
    const vide = lireEtatConfiguration(fauxStockage({ [CLE_CLASSES]: JSON.stringify(['6eA']) }), '6eA');
    assert.deepEqual(etatEleves(vide), { etat: 'a-completer', sousTitre: 'aucun élève · 6eA' });
});

test('sans classe choisie, la tuile Élèves propose le geste et rappelle le total', () => {
    const stockage = fauxStockage({
        [CLE_CLASSES]: JSON.stringify(['6eA', '6eB']),
        [PREFIXE_ELEVES + '6eA']: eleves(3),
        [PREFIXE_ELEVES + '6eB']: eleves(2)
    });

    assert.deepEqual(
        etatEleves(lireEtatConfiguration(stockage, '')),
        { etat: 'a-completer', sousTitre: 'choisir une classe · 5 au total' }
    );

    assert.deepEqual(
        etatEleves(lireEtatConfiguration(fauxStockage(), '')),
        { etat: 'a-completer', sousTitre: 'choisir une classe' }
    );
});

// ------------------------------------------------------------------
// MÉTÉO
// ------------------------------------------------------------------
test('la météo n’est ✅ qu’avec une ville', () => {
    assert.deepEqual(
        etatMeteo(lireEtatConfiguration(fauxStockage())),
        { etat: 'a-completer', sousTitre: 'ville non renseignée' }
    );
    assert.deepEqual(
        etatMeteo(lireEtatConfiguration(fauxStockage({ [CLE_VILLE]: '  Ensisheim ' }))),
        { etat: 'ok', sousTitre: 'Ensisheim' }
    );
    // Une ville faite d'espaces vaut une ville absente.
    assert.equal(
        etatMeteo(lireEtatConfiguration(fauxStockage({ [CLE_VILLE]: '   ' }))).etat,
        'a-completer'
    );
});

// ------------------------------------------------------------------
// COMPTE ENSEIGNANT
// ------------------------------------------------------------------
test('compte : anonyme, groupe (rendu anonyme), espace non ouvert, propriétaire', () => {
    assert.deepEqual(etatCompte(null), { etat: 'a-completer', sousTitre: 'état inconnu' });

    assert.deepEqual(
        etatCompte({ estAnonyme: true, email: '', proprietaire: null, grant: null }),
        { etat: 'a-completer', sousTitre: 'non connecté' }
    );

    // Compte de groupe (cas historique) : rendu comme un navigateur neuf —
    // plus aucun jargon technique dans le sous-titre.
    assert.deepEqual(
        etatCompte({ estAnonyme: false, email: 'gabcdefg@gym.invalid', proprietaire: null, grant: { proprio: 'uid123' } }),
        { etat: 'a-completer', sousTitre: 'non connecté' }
    );

    assert.deepEqual(
        etatCompte({ estAnonyme: false, email: 'prof@ac-strasbourg.fr', proprietaire: null, grant: null }),
        { etat: 'a-completer', sousTitre: 'espace non ouvert' }
    );

    // Propriétaire vérifié : ✅, l'adresse est le sous-titre.
    assert.deepEqual(
        etatCompte({
            estAnonyme: false, email: 'prof@ac-strasbourg.fr', emailVerifie: true,
            proprietaire: { uid: 'uid123' }, grant: null
        }),
        { etat: 'ok', sousTitre: 'prof@ac-strasbourg.fr' }
    );
});

test('une adresse non vérifiée reste ✅, mais le dit', () => {
    const etat = etatCompte({
        estAnonyme: false, email: 'prof@ac-strasbourg.fr', emailVerifie: false,
        proprietaire: { uid: 'uid123' }, grant: null
    });
    assert.equal(etat.etat, 'ok');
    assert.equal(etat.sousTitre, 'prof@ac-strasbourg.fr · adresse à vérifier');
});

// ------------------------------------------------------------------
// ROBUSTESSE ET BADGES
// ------------------------------------------------------------------
test('un stockage refusé ne fait jamais échouer la lecture', () => {
    const config = lireEtatConfiguration(stockageRefuse());
    assert.equal(config.espace, '');
    assert.deepEqual(config.classes, []);
    assert.equal(config.ville, '');
    assert.equal(config.totalEleves, 0);
    assert.equal(etatIdentite(config).etat, 'a-completer');
});

test('un stockage absent (cookies bloqués) est traité comme vide', () => {
    const config = lireEtatConfiguration(null, '6eA');
    assert.equal(config.nbClasses, 0);
    assert.equal(etatEleves(config).etat, 'a-completer');
});

// ------------------------------------------------------------------
// GABARIT HTML
// ------------------------------------------------------------------
test('le gabarit porte l’identifiant, le badge et l’état d’ouverture', () => {
    const html = rendreTuileHtml({ id: 'meteo', icone: '🌦️', titre: 'Météo' }, 'ok', 'Ensisheim');

    assert.ok(html.includes('data-tuile="meteo"'), html);
    assert.ok(html.includes('data-badge'), html);
    assert.ok(html.includes('✅'), html);
    assert.ok(html.includes('data-sous-titre'), html);
    assert.ok(html.includes('Ensisheim'), html);
    assert.ok(html.includes('aria-expanded="false"'), html);

    const ouvert = rendreTuileHtml({ id: 'meteo', icone: '🌦️', titre: 'Météo' }, 'ok', 'Ensisheim', true);
    assert.ok(ouvert.includes('aria-expanded="true"'), ouvert);
});

test('le sous-titre (ville saisie librement) est échappé', () => {
    const html = rendreTuileHtml(
        { id: 'meteo', icone: '🌦️', titre: 'Météo' },
        'ok',
        '<img src=x onerror="alert(1)">'
    );

    // Aucune balise ne doit sortir du texte : le sous-titre vient du stockage.
    assert.ok(!html.includes('<img'), html);
    assert.ok(html.includes('&lt;img'), html);
    assert.ok(!html.includes('"alert(1)"'), html);
});

test('iconeEtat : ✅ / 🟡 / ⬜, et repli sur ⬜', () => {
    assert.equal(iconeEtat('ok'), '✅');
    assert.equal(iconeEtat('a-completer'), '🟡');
    assert.equal(iconeEtat('outil'), '⬜');
    assert.equal(iconeEtat(undefined), '⬜');
    assert.equal(iconeEtat('n’importe quoi'), '⬜');
});
