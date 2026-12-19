// tests/cross-training-verif.test.js
// Tests des calculs purs de l'écran de vérification de la fiche Cross Training
// (cross-training-verif.js) : pas des tambours, décomposition des REP et du
// temps, vue de la fiche clonée, mutateurs qui réécrivent le résultat de
// lireFiche() EN PLACE et suggestions « Peut-être ». Ni DOM ni caméra.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    poidsChiffre, pasChiffre, decomposerRep, composerRep, decomposerTemps, composerTemps,
    vueFiche, changerChiffreRep, fixerRep, changerNumero, changerTemps, changerNiveau,
    changerNoRep, alternativesRep
} from '../src/js/modules/cross-training/cross-training-verif.js';

// ============================================================
// TAMBOURS : PAS, REP, TEMPS
// ============================================================
test('poidsChiffre : centaines ×100, dizaines ×10, unités ×1, null ailleurs', () => {
    assert.equal(poidsChiffre(0), 100);
    assert.equal(poidsChiffre(1), 10);
    assert.equal(poidsChiffre(2), 1);
    assert.equal(poidsChiffre(3), null);
    assert.equal(poidsChiffre(-1), null);
    assert.equal(poidsChiffre('x'), null);
});

test('pasChiffre : boucle dans [min, max] et part du minimum pour une valeur absente', () => {
    assert.equal(pasChiffre(4, 1), 5);
    assert.equal(pasChiffre(9, 1), 0);          // unité : 9 → 0
    assert.equal(pasChiffre(0, -1), 9);         // unité : 0 → 9
    assert.equal(pasChiffre(1, 1, 0, 1), 0);    // centaine : 0-1 seulement
    assert.equal(pasChiffre(0, -1, 0, 1), 1);
    assert.equal(pasChiffre(5, 2, 0, 5), 1);    // dizaines de secondes : 0-5
    assert.equal(pasChiffre(4, 3, 0, 5), 1);
    assert.equal(pasChiffre(3, 0), 3);
    assert.equal(pasChiffre(null, 1), 1);       // valeur absente : départ à min
    assert.equal(pasChiffre(2, 10), 2);         // un tour complet revient au départ
    assert.equal(pasChiffre(2, -10), 2);
});

test('decomposerRep / composerRep : trois chiffres, centaines 0-1, total 0..199', () => {
    assert.deepEqual(decomposerRep(0), { centaines: 0, dizaines: 0, unites: 0 });
    assert.deepEqual(decomposerRep(45), { centaines: 0, dizaines: 4, unites: 5 });
    assert.deepEqual(decomposerRep(199), { centaines: 1, dizaines: 9, unites: 9 });
    assert.deepEqual(decomposerRep(250), { centaines: 1, dizaines: 9, unites: 9 }); // borné à 199
    assert.deepEqual(decomposerRep(-5), { centaines: 0, dizaines: 0, unites: 0 });

    assert.equal(composerRep({ centaines: 1, dizaines: 9, unites: 9 }), 199);
    assert.equal(composerRep({ dizaines: 4, unites: 5 }), 45);
    assert.equal(composerRep({ centaines: 9, dizaines: 4, unites: 5 }), 145); // centaine bornée à 1
    assert.equal(composerRep({}), 0);
    assert.equal(composerRep(), 0);
});

test('decomposerTemps / composerTemps : « mmss », 0:00 = aucun temps (null)', () => {
    assert.deepEqual(decomposerTemps(435), { minutes: 4, dizaines: 3, unites: 5 });
    assert.deepEqual(decomposerTemps(130), { minutes: 1, dizaines: 3, unites: 0 });
    assert.equal(decomposerTemps(0), null);
    assert.equal(decomposerTemps(null), null);
    assert.equal(decomposerTemps(undefined), null);

    assert.equal(composerTemps({ minutes: 4, dizaines: 3, unites: 5 }), 435);
    assert.equal(composerTemps({ minutes: 0, dizaines: 0, unites: 0 }), null); // 0:00 n'est pas un temps
    assert.equal(composerTemps({ minutes: 9, dizaines: 9, unites: 9 }), 959);  // dizaines de secondes 0-5
    assert.equal(composerTemps({}), null);
});

// ============================================================
// VUE DE LA FICHE CLONÉE
// ============================================================
function configEssai(reps = 'ecrit', temps = true) {
    return {
        fiche: { exercices: ['air-squat', 'plank', 'lunges'], temps, reps },
        roles: [{
            id: 'athlete',
            contrats: [
                { id: 'air-squat', label: 'Air Squat' },
                { id: 'plank', label: 'Plank' },
                { id: 'lunges', label: 'Lunges' }
            ]
        }]
    };
}

// Fiche « REP écrits » telle que la rend lireFiche() : le chiffre des dizaines
// de l'EX 1 est douteux (4 ou 9 ?), la ligne 2 n'a pas d'encre, l'EX 3 porte 100.
function resultatEcrit() {
    return {
        ok: true,
        code: '23',
        temps: 435,
        validations: [
            { mouvementId: 'air-squat', rang: 3, reps: 45, noRep: 2 },
            { mouvementId: 'plank', rang: 1, reps: 12, noRep: 0 },
            { mouvementId: 'lunges', rang: 2, reps: 100, noRep: 1 }
        ],
        coches: {
            dizaine: 2, unite: 3, temps: 435,
            lignes: [
                { niveau: 3, reps: 45, noRep: 2 },
                { niveau: 1, reps: 12, noRep: 0 },
                { niveau: 2, reps: 100, noRep: 1 }
            ]
        },
        ecrit: {
            doutes: ['EX 1 dizaines : 4 ou 9 ?'],
            lignes: [
                {
                    reps: 45, doutes: ['EX 1 dizaines : 4 ou 9 ?'], encre: true,
                    chiffres: [
                        { position: 0, vide: true, chiffre: null, doute: false, seconde: null },
                        { position: 1, vide: false, chiffre: 4, doute: true, seconde: 9 },
                        { position: 2, vide: false, chiffre: 5, doute: false, seconde: 6 }
                    ]
                },
                null,
                {
                    reps: 100, doutes: [], encre: true,
                    chiffres: [
                        { position: 0, vide: false, chiffre: 1, doute: false, seconde: 0 },
                        { position: 1, vide: true, chiffre: null, doute: false, seconde: null },
                        { position: 2, vide: true, chiffre: null, doute: false, seconde: null }
                    ]
                }
            ]
        }
    };
}

test('vueFiche (REP écrits) : numéro, temps, lignes colorées et doutes de lecture', () => {
    const vue = vueFiche(resultatEcrit(), configEssai());
    assert.ok(vue);
    assert.deepEqual(vue.numero, { code: '23', dizaine: 2, unite: 3 });
    assert.deepEqual(vue.temps, { minutes: 4, dizaines: 3, unites: 5 });
    assert.equal(vue.tempsRenseigne, true);
    assert.equal(vue.modeEcrit, true);
    assert.equal(vue.lignes.length, 3);

    const ex1 = vue.lignes[0];
    assert.equal(ex1.index, 0);
    assert.equal(ex1.exercice, 1);
    assert.equal(ex1.libelle, 'Air Squat');
    assert.equal(ex1.niveau, 'N3');
    assert.equal(ex1.couleur, '#ef4444');           // N3 = rouge (NIVEAUX_CROSS)
    assert.equal(ex1.rang, 3);
    assert.equal(ex1.reps, 45);
    assert.equal(ex1.noRep, 2);
    assert.equal(ex1.modifie, false);
    assert.equal(ex1.aVerifier, true);
    assert.deepEqual(ex1.chiffres.map(c => c.chiffre), [0, 4, 5]);
    assert.deepEqual(ex1.chiffres.map(c => c.doute), [false, true, false]);
    assert.equal(ex1.chiffres[1].seconde, 9);
    assert.deepEqual(ex1.alternatives, [{ valeur: 95, doute: true }]);
    assert.deepEqual(ex1.doutes, ['EX 1 dizaines : 4 ou 9 ?']);

    const ex2 = vue.lignes[1];
    assert.equal(ex2.niveau, 'N1');
    assert.equal(ex2.couleur, '#22c55e');
    assert.equal(ex2.aVerifier, false);
    assert.deepEqual(ex2.alternatives, []);         // ligne sans encre : rien à suggérer
    assert.deepEqual(ex2.chiffres.map(c => c.chiffre), [0, 1, 2]);

    const ex3 = vue.lignes[2];
    assert.equal(ex3.niveau, 'N2');
    assert.equal(ex3.couleur, '#3b82f6');
    assert.deepEqual(ex3.chiffres.map(c => c.lu), [1, 0, 0]); // case vide lue 0

    assert.deepEqual(vue.alertes, ['EX 1 dizaines : 4 ou 9 ?']);
    assert.deepEqual(vue.doutes, ['EX 1 dizaines : 4 ou 9 ?']);
});

test('vueFiche (cases à cocher) : chiffres décomposés du total, ni doute ni suggestion', () => {
    const resultat = {
        ok: true, code: '5', temps: null,
        validations: [{ mouvementId: 'air-squat', rang: 4, reps: 199, noRep: 9 }],
        coches: { dizaine: 0, unite: 5, temps: null, lignes: [{ niveau: 4, reps: 199, noRep: 9 }] },
        ecrit: null
    };
    const config = {
        fiche: { exercices: ['air-squat'], temps: true, reps: 'cases' },
        roles: [{ id: 'athlete', contrats: [{ id: 'air-squat', label: 'Air Squat' }] }]
    };
    const vue = vueFiche(resultat, config);
    assert.equal(vue.modeEcrit, false);
    assert.deepEqual(vue.numero, { code: '05', dizaine: 0, unite: 5 });
    assert.equal(vue.tempsRenseigne, false);
    assert.deepEqual(vue.temps, { minutes: 0, dizaines: 0, unites: 0 });

    const ex1 = vue.lignes[0];
    assert.equal(ex1.niveau, 'N4');
    assert.equal(ex1.couleur, '#111827');
    assert.deepEqual(ex1.chiffres.map(c => c.chiffre), [1, 9, 9]);
    assert.deepEqual(ex1.chiffres.map(c => c.doute), [false, false, false]);
    assert.deepEqual(ex1.alternatives, []);
    assert.equal(ex1.aVerifier, false);
    assert.equal(ex1.modifie, false);

    // Fiche sans temps : pas de tambours de temps dans la vue.
    const sansTemps = vueFiche(resultat, { ...config, fiche: { ...config.fiche, temps: false } });
    assert.equal(sansTemps.temps, null);

    // Lecture invalide : pas de vue.
    assert.equal(vueFiche(null, config), null);
    assert.equal(vueFiche({ ok: false, motif: 'cadrage' }, config), null);
});

// ============================================================
// MUTATEURS : le résultat de lireFiche() est réécrit EN PLACE
// ============================================================
test('changerChiffreRep : un chiffre de REP tourne, valeur bornée 0..199', () => {
    const r = resultatEcrit();
    assert.equal(changerChiffreRep(r, 0, 2, 1), 46);      // unités 5 → 6
    assert.equal(r.validations[0].reps, 46);              // écrit en place
    assert.equal(changerChiffreRep(r, 0, 2, -6), 40);     // unités 6 → 0 (boucle 0-9)
    assert.equal(changerChiffreRep(r, 0, 1, -5), 90);     // dizaines 4 → 9
    assert.equal(changerChiffreRep(r, 0, 0, 1), 190);     // centaines 0 → 1
    assert.equal(changerChiffreRep(r, 0, 0, 1), 90);      // centaines 1 → 0 (boucle 0-1)
    assert.equal(changerChiffreRep(r, 9, 2, 1), null);    // exercice inexistant
    assert.equal(changerChiffreRep(r, 0, 3, 1), null);    // position inexistante
    assert.equal(changerChiffreRep(null, 0, 2, 1), null);
});

test('fixerRep : une suggestion fixe le total, borné à 0..199', () => {
    const r = resultatEcrit();
    assert.equal(fixerRep(r, 0, 95), 95);
    assert.equal(r.validations[0].reps, 95);
    assert.equal(fixerRep(r, 0, 250), 199);
    assert.equal(fixerRep(r, 0, -4), 0);
    assert.equal(fixerRep(r, 5, 10), null);
});

test('changerNumero : dizaine et unité tournent, 00 reste atteignable au passage', () => {
    const r = resultatEcrit();
    assert.equal(changerNumero(r, 1, 1), '24');
    assert.equal(changerNumero(r, 1, 6), '20');           // 4 + 6 → 0
    assert.equal(changerNumero(r, 0, -3), '90');          // dizaine 2 → 9
    assert.equal(changerNumero(r, 0, 1), '0');            // 90 → dizaine 0 → 00
    assert.equal(r.code, '0');
    assert.equal(changerNumero(r, 1, 5), '5');            // 00 → unité 5 → 05
    assert.equal(changerNumero(null, 1, 1), null);
});

test('changerTemps : minutes, dizaines (0-5) et unités tournent ; 0:00 efface le temps', () => {
    const r = resultatEcrit();
    assert.equal(changerTemps(r, 'unites', 1), 436);
    assert.equal(changerTemps(r, 'unites', 4), 430);      // 6 + 4 → 0 (boucle 0-9)
    assert.equal(changerTemps(r, 'dizaines', 3), 400);    // 3 + 3 → 0 (boucle 0-5)
    assert.equal(changerTemps(r, 'minutes', -4), null);   // 4 → 0 : 0:00 = aucun temps
    assert.equal(r.temps, null);
    assert.equal(changerTemps(r, 'dizaines', 1), 10);     // premier temps écrit : 0:10
    assert.equal(changerTemps(r, 'secondes', 1), null);   // champ inconnu : inchangé
    assert.equal(r.temps, 10);
    assert.equal(changerTemps(null, 'minutes', 1), null);
});

test('changerNiveau et changerNoRep : bornés (1..4 et 0..9)', () => {
    const r = resultatEcrit();
    assert.equal(changerNiveau(r, 0, 4), 4);
    assert.equal(r.validations[0].rang, 4);
    assert.equal(changerNiveau(r, 0, 9), 4);
    assert.equal(changerNiveau(r, 0, 0), 1);
    assert.equal(changerNiveau(r, 9, 2), null);

    assert.equal(changerNoRep(r, 0, 1), 3);
    assert.equal(r.validations[0].noRep, 3);
    assert.equal(changerNoRep(r, 0, 7), 0);               // 3 + 7 → 10 → 0 (boucle 0-9)
    assert.equal(changerNoRep(r, 0, -1), 9);
    assert.equal(changerNoRep(r, 9, 1), null);
});

test('vueFiche après correction : chiffre corrigé en indigo, doute éteint, ligne modifiée', () => {
    const r = resultatEcrit();
    // L'élève change la dizaine douteuse (4 → 9) : 45 devient 95.
    assert.equal(changerChiffreRep(r, 0, 1, 5), 95);
    const vue = vueFiche(r, configEssai());
    const ex1 = vue.lignes[0];
    assert.equal(ex1.reps, 95);
    assert.equal(ex1.modifie, true);                      // ≠ valeur lue (resultat.coches)
    assert.equal(ex1.aVerifier, false);                   // plus de doute en attente
    assert.equal(ex1.chiffres[1].modifie, true);
    assert.equal(ex1.chiffres[1].chiffre, 9);
    assert.equal(ex1.chiffres[1].lu, 4);
    assert.deepEqual(ex1.alternatives, []);               // 95 est déjà la 2e hypothèse
    assert.deepEqual(vue.alertes, []);                    // bandeau éteint

    // Corriger un autre chiffre ne touche pas au doute de la dizaine.
    const r2 = resultatEcrit();
    changerChiffreRep(r2, 0, 2, 1);                       // unités 5 → 6 : 46
    const ex1bis = vueFiche(r2, configEssai()).lignes[0];
    assert.equal(ex1bis.reps, 46);
    assert.equal(ex1bis.modifie, true);
    assert.equal(ex1bis.aVerifier, true);                 // dizaine 4 toujours douteuse
    assert.equal(ex1bis.chiffres[1].modifie, false);
    assert.equal(ex1bis.chiffres[2].modifie, true);

    // Un niveau changé aux pastilles marque la ligne modifiée et recolore son badge.
    const r3 = resultatEcrit();
    changerNiveau(r3, 1, 2);
    const ex2 = vueFiche(r3, configEssai()).lignes[1];
    assert.equal(ex2.modifie, true);
    assert.equal(ex2.niveau, 'N2');
    assert.equal(ex2.couleur, '#3b82f6');
});

// ============================================================
// SUGGESTIONS DE L'ÉCRAN DE VÉRIFICATION (2e hypothèse de lecture)
// ============================================================
test('alternativesRep : la deuxième hypothèse d’un chiffre douteux remplace ce chiffre dans la valeur', () => {
    const resultat = {
        ecrit: {
            lignes: [
                {
                    chiffres: [
                        { position: 0, vide: true, chiffre: null, doute: false, seconde: null },
                        { position: 1, vide: false, chiffre: 4, doute: true, seconde: 9 },
                        { position: 2, vide: false, chiffre: 5, doute: false, seconde: 6 }
                    ]
                },
                null, // ligne laissée vide : aucun chiffre lu
                {
                    chiffres: [
                        { position: 0, vide: true, chiffre: null, doute: false, seconde: null },
                        { position: 1, vide: false, chiffre: 1, doute: true, seconde: 7 },
                        { position: 2, vide: false, chiffre: 0, doute: true, seconde: 6 }
                    ]
                }
            ]
        }
    };

    // EX 1 : seul le chiffre des dizaines (4) est douteux → 95.
    assert.deepEqual(alternativesRep(resultat, 1, 45), [{ valeur: 95, doute: true }]);
    // EX 2 : ligne vide → rien à suggérer.
    assert.deepEqual(alternativesRep(resultat, 2, 0), []);
    // EX 3 : dizaines ET unités douteuses → un clic pour chaque.
    assert.deepEqual(alternativesRep(resultat, 3, 10), [
        { valeur: 70, doute: true },
        { valeur: 16, doute: true }
    ]);

    // La valeur suggérée ne dépasse jamais 199 (centaine bornée à 0/1), et une
    // seconde hypothèse identique au chiffre lu n'est pas proposée.
    const centaine = {
        ecrit: {
            lignes: [{
                chiffres: [
                    { position: 0, vide: false, chiffre: 1, doute: true, seconde: 0 },
                    { position: 1, vide: false, chiffre: 9, doute: true, seconde: 9 },
                    { position: 2, vide: false, chiffre: 9, doute: true, seconde: 9 }
                ]
            }]
        }
    };
    assert.deepEqual(alternativesRep(centaine, 1, 199), [{ valeur: 99, doute: true }]);
    // Chiffre illisible (chiffre null, seconde null) : rien à proposer.
    assert.deepEqual(alternativesRep({
        ecrit: { lignes: [{ chiffres: [{ position: 1, vide: false, chiffre: null, doute: true, seconde: null }] }] }
    }, 1, 45), []);
    // Résultat sans écriture (mode « cases à cocher ») ou absent.
    assert.deepEqual(alternativesRep({ ecrit: null }, 1, 45), []);
    assert.deepEqual(alternativesRep(null, 1, 45), []);
});
