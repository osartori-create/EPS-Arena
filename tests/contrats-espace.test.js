// tests/contrats-espace.test.js
//
// Tests du module PUR qui décide de l'espace affiché par contrats.html.
//
// Ce qui est réellement protégé ici :
//   - un compte enseignant VERROUILLE l'espace sur son uid : le champ ne
//     peut plus désigner un autre dossier ;
//   - un compte de groupe pointe sur l'uid du professeur qui l'a délivré ;
//   - « CONTRATS » (démo) n'est JAMAIS présenté comme l'uid d'un compte
//     connecté — c'était le bug : les règles Firebase refusaient ensuite
//     chaque écriture, sans la moindre erreur visible ;
//   - un iPad non connecté garde son uid d'appareil, modifiable ;
//   - l'uid reste sensible à la casse.

import test from 'node:test';
import assert from 'node:assert/strict';

import { etatEspace, uidCourt, VALEUR_DEMO } from '../src/js/contrats/espace-prof.js';

const UID = '2k1QoUt69pcKRcM9CZq1Z2UYal72';

function identiteCompte(surcharge = {}) {
    return {
        uid: UID,
        email: 'prof@ac-strasbourg.fr',
        emailVerifie: true,
        estAnonyme: false,
        proprietaire: { email: 'prof@ac-strasbourg.fr' },
        grant: null,
        ownerUid: UID,
        ...surcharge
    };
}

function identiteGroupe(surcharge = {}) {
    return {
        uid: 'groupeUid0000000000000000000000',
        email: 'gabcdefg@gym.invalid',
        emailVerifie: false,
        estAnonyme: false,
        proprietaire: null,
        grant: { proprio: UID },
        ownerUid: UID,
        ...surcharge
    };
}

// ------------------------------------------------------------------
// COMPTE ENSEIGNANT : VERROUILLÉ SUR SON UID
// ------------------------------------------------------------------
test('un compte connecté verrouille le champ sur son uid', () => {
    const etat = etatEspace({ espaceLocal: 'CONTRATS', identite: identiteCompte() });

    assert.equal(etat.source, 'compte');
    assert.equal(etat.valeur, UID);
    assert.equal(etat.verrouille, true);
    assert.equal(etat.persister, false);
    assert.equal(etat.adresse, 'prof@ac-strasbourg.fr');
    assert.match(etat.libelle, /prof@ac-strasbourg\.fr/);
});

test('un compte connecté ne reçoit JAMAIS « CONTRATS » comme espace', () => {
    const etat = etatEspace({ espaceLocal: VALEUR_DEMO, identite: identiteCompte() });
    assert.notEqual(etat.valeur, VALEUR_DEMO);
    assert.equal(etat.valeur, UID);

    // Même quand la démo a été enregistrée par une visite précédente.
    const vierge = etatEspace({ espaceLocal: '', identite: identiteCompte() });
    assert.notEqual(vierge.valeur, VALEUR_DEMO);
    assert.equal(vierge.persister, false);
});

test('un compte sans fiche owners n’hérite pas non plus de la démo', () => {
    const etat = etatEspace({
        espaceLocal: VALEUR_DEMO,
        identite: identiteCompte({ proprietaire: null, ownerUid: null })
    });

    assert.equal(etat.source, 'aucun');
    assert.equal(etat.valeur, '');
    assert.equal(etat.verrouille, true);
    assert.equal(etat.persister, false);
    assert.match(etat.libelle, /introuvable/);
});

// ------------------------------------------------------------------
// COMPTE DE GROUPE : L'ESPACE DU PROPRIÉTAIRE
// ------------------------------------------------------------------
test('un compte de groupe pointe sur l’espace du propriétaire', () => {
    const etat = etatEspace({ espaceLocal: 'ancien-uid', identite: identiteGroupe() });

    assert.equal(etat.source, 'groupe');
    assert.equal(etat.valeur, UID);
    assert.equal(etat.verrouille, true);
    // Badge neutre : ni « compte de groupe » ni l'adresse `@gym.invalid` de
    // l'iPad ne doivent apparaître — ce cas rare reste invisible à l'écran.
    assert.doesNotMatch(etat.libelle, /compte de groupe/i);
    assert.doesNotMatch(etat.libelle, /gym\.invalid/);
    assert.match(etat.libelle, /connecté/);
});

// ------------------------------------------------------------------
// ANONYME : DÉMO OU ESPACE D'APPAREIL
// ------------------------------------------------------------------
test('un appareil vierge et anonyme travaille en démonstration', () => {
    const etat = etatEspace({ espaceLocal: '' });

    assert.equal(etat.source, 'demo');
    assert.equal(etat.valeur, VALEUR_DEMO);
    assert.equal(etat.verrouille, false);
    // Rien n'est encore enregistré : la page le fera (et c'est légitime,
    // une session anonyme a le droit d'écrire dans data/profs/CONTRATS).
    assert.equal(etat.persister, true);
});

test('un appareil anonyme déjà en démonstration n’écrit rien de plus', () => {
    const etat = etatEspace({ espaceLocal: VALEUR_DEMO });

    assert.equal(etat.source, 'demo');
    assert.equal(etat.persister, false);
});

test('un appareil anonyme jumelé garde son uid, modifiable', () => {
    const etat = etatEspace({ espaceLocal: '  aBcDeF123  ' });

    assert.equal(etat.source, 'appareil');
    assert.equal(etat.valeur, 'aBcDeF123');
    assert.equal(etat.verrouille, false);
    assert.equal(etat.persister, false);
});

test('une session anonyme (iPad élève) ne verrouille jamais le champ', () => {
    const etat = etatEspace({
        espaceLocal: 'CONTRATS',
        identite: { uid: 'anonyme123', email: '', estAnonyme: true, proprietaire: null, grant: null, ownerUid: null }
    });

    assert.equal(etat.source, 'demo');
    assert.equal(etat.verrouille, false);
});

// ------------------------------------------------------------------
// ROBUSTESSE
// ------------------------------------------------------------------
test('l’uid affiché reste sensible à la casse', () => {
    const etat = etatEspace({ espaceLocal: 'aBcDeF123' });
    assert.equal(etat.valeur, 'aBcDeF123');
    assert.notEqual(etat.valeur, 'abcdef123');
});

test('une lecture de session impossible laisse la page utilisable', () => {
    const etat = etatEspace({ espaceLocal: '', identite: null });
    assert.equal(etat.source, 'demo');
    assert.equal(etat.valeur, VALEUR_DEMO);

    const jumelle = etatEspace({ espaceLocal: UID, identite: undefined });
    assert.equal(jumelle.source, 'appareil');
    assert.equal(jumelle.valeur, UID);
});

test('la valeur de démonstration peut être changée (tests, autres modules)', () => {
    const etat = etatEspace({ espaceLocal: '', valeurDemo: 'DEMO' });
    assert.equal(etat.valeur, 'DEMO');
    assert.equal(etat.source, 'demo');
});

test('uidCourt ne fuit pas un uid complet et gère l’absence', () => {
    assert.equal(uidCourt(UID), '2k1QoUt6…');
    assert.equal(uidCourt(''), '—');
    assert.equal(uidCourt(null), '—');
});
