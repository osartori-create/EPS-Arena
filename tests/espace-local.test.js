// tests/espace-local.test.js
//
// Tests du module PUR qui réaligne l'espace adressé par un appareil sur
// celui du compte connecté.
//
// Ce qui est réellement protégé ici :
//   - un appareil qui a gardé l'ancien code prof est corrigé au chargement
//     (c'est le bug qui a rendu un module entier vide après la migration) ;
//   - une session anonyme (iPad élève) n'est JAMAIS redirigée ;
//   - l'uid reste sensible à la casse (sinon les écritures partiraient dans
//     un dossier fantôme) ;
//   - un stockage refusé ne provoque PAS de boucle de rechargement.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CLE_ALIGNEMENT,
    lireEspaceLocal,
    alignerEspaceLocal
} from '../src/js/core/espace-local.js';
import { CLE_UID } from '../src/js/config/firebase-config.js';

// ------------------------------------------------------------------
// DOUBLURES
// ------------------------------------------------------------------
function creerStockage(initial = {}) {
    const donnees = new Map(Object.entries(initial));
    return {
        donnees,
        getItem(cle) { return donnees.has(cle) ? donnees.get(cle) : null; },
        setItem(cle, valeur) { donnees.set(cle, String(valeur)); },
        removeItem(cle) { donnees.delete(cle); }
    };
}

function creerStockageQuiRefuseEcriture() {
    const stockage = creerStockage();
    stockage.setItem = () => { throw new Error('QuotaExceededError'); };
    return stockage;
}

/** Espion de rechargement : compte les appels. */
function creerRechargement() {
    const espion = () => { espion.appels += 1; };
    espion.appels = 0;
    return espion;
}

// ------------------------------------------------------------------
// LECTURE
// ------------------------------------------------------------------
test('lireEspaceLocal renvoie une valeur nettoyée, ou une chaîne vide', () => {
    assert.equal(lireEspaceLocal(creerStockage({ [CLE_UID]: '  2k1QoUt69pcK  ' })), '2k1QoUt69pcK');
    assert.equal(lireEspaceLocal(creerStockage()), '');
    assert.equal(lireEspaceLocal(null), '');
});

test('lireEspaceLocal ne lève jamais si le stockage est cassé', () => {
    const casse = { getItem() { throw new Error('SecurityError'); } };
    assert.equal(lireEspaceLocal(casse), '');
});

// ------------------------------------------------------------------
// RÉALIGNEMENT
// ------------------------------------------------------------------
test('un ancien code prof est remplacé par l’uid du compte, puis la page recharge', () => {
    const stockage = creerStockage({ [CLE_UID]: '1' });
    const memoire = creerStockage();
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('2k1QoUt69pcKRcM9CZq1Z2UYal72', { stockage, memoire, recharger });

    assert.equal(resultat.action, 'recharge');
    assert.equal(resultat.raison, 'espace-different');
    assert.equal(resultat.actuel, '1');
    assert.equal(stockage.getItem(CLE_UID), '2k1QoUt69pcKRcM9CZq1Z2UYal72');
    assert.equal(recharger.appels, 1);
    assert.equal(memoire.getItem(CLE_ALIGNEMENT), '2k1QoUt69pcKRcM9CZq1Z2UYal72');
});

test('un appareil vierge est aligné sans être signalé comme « différent »', () => {
    const stockage = creerStockage();
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('UidProprietaire1', {
        stockage, memoire: creerStockage(), recharger
    });

    assert.equal(resultat.action, 'recharge');
    assert.equal(resultat.raison, 'espace-absent');
    assert.equal(stockage.getItem(CLE_UID), 'UidProprietaire1');
    assert.equal(recharger.appels, 1);
});

test('un appareil déjà aligné n’est pas rechargé', () => {
    const stockage = creerStockage({ [CLE_UID]: 'UidProprietaire1' });
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('UidProprietaire1', {
        stockage, memoire: creerStockage(), recharger
    });

    assert.equal(resultat.action, 'aucune');
    assert.equal(resultat.raison, 'deja');
    assert.equal(recharger.appels, 0);
});

test('une session anonyme (iPad élève) ne déclenche rien', () => {
    const stockage = creerStockage({ [CLE_UID]: '1' });
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal(null, { stockage, memoire: creerStockage(), recharger });
    assert.equal(resultat.action, 'aucune');
    assert.equal(resultat.raison, 'aucun-espace');
    // La valeur de l'iPad (posée par ?owner=…) est intacte.
    assert.equal(stockage.getItem(CLE_UID), '1');
    assert.equal(recharger.appels, 0);

    assert.equal(alignerEspaceLocal('', { stockage, recharger }).action, 'aucune');
    assert.equal(alignerEspaceLocal('   ', { stockage, recharger }).action, 'aucune');
});

test('l’uid reste sensible à la casse', () => {
    const stockage = creerStockage({ [CLE_UID]: 'abc123XYZ' });
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('ABC123xyz', {
        stockage, memoire: creerStockage(), recharger
    });

    assert.equal(resultat.action, 'recharge');
    assert.equal(stockage.getItem(CLE_UID), 'ABC123xyz');
    assert.equal(recharger.appels, 1);
});


// ------------------------------------------------------------------
// ANTI-BOUCLE
// ------------------------------------------------------------------
test('une tentative déjà faite sans effet ne recharge pas une seconde fois', () => {
    // Cas réel : l'écriture réussit puis la valeur est réécrite (autre onglet),
    // ou la marque survit au rechargement sans que la clé ait tenu.
    const stockage = creerStockage({ [CLE_UID]: '1' });
    const memoire = creerStockage({ [CLE_ALIGNEMENT]: 'UidProprietaire1' });
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('UidProprietaire1', { stockage, memoire, recharger });

    assert.equal(resultat.action, 'bloque');
    assert.equal(resultat.raison, 'echec-ecriture');
    assert.equal(recharger.appels, 0);
});

test('la marque anti-boucle disparaît dès que l’appareil est aligné', () => {
    const memoire = creerStockage({ [CLE_ALIGNEMENT]: 'UidProprietaire1' });
    const stockage = creerStockage({ [CLE_UID]: 'UidProprietaire1' });

    alignerEspaceLocal('UidProprietaire1', { stockage, memoire, recharger: creerRechargement() });

    assert.equal(memoire.getItem(CLE_ALIGNEMENT), null);
});

test('un stockage qui refuse l’écriture est signalé, sans rechargement', () => {
    const recharger = creerRechargement();

    const resultat = alignerEspaceLocal('UidProprietaire1', {
        stockage: creerStockageQuiRefuseEcriture(),
        memoire: creerStockage(),
        recharger
    });

    assert.equal(resultat.action, 'bloque');
    assert.equal(resultat.raison, 'stockage-refuse');
    assert.equal(recharger.appels, 0);
});

test('un stockage absent est signalé, sans rechargement', () => {
    const resultat = alignerEspaceLocal('UidProprietaire1', {
        stockage: null, memoire: creerStockage(), recharger: creerRechargement()
    });

    assert.equal(resultat.action, 'bloque');
    assert.equal(resultat.raison, 'stockage-indisponible');
});
