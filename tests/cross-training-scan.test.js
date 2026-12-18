// tests/cross-training-scan.test.js
// Tests des calculs purs du scan de la fiche (cross-training-scan.js) qui ne
// touchent ni au DOM ni à la caméra.
//
// La lecture des cases écrites se fait dans la trame NATIVE de la caméra
// (1280 × 960) pendant que la détection des marqueurs et le DESSIN restent
// sur l'image réduite (800 px). Il faut donc reporter l'homographie rendue
// par lireFiche() du repère de la sous-image native vers celui du canvas
// affiché — sans quoi le contour des cases se dessinerait à côté.

import test from 'node:test';
import assert from 'node:assert/strict';

import { homographieVersCanvas, alternativesRep } from '../src/js/modules/cross-training/cross-training-scan.js';
import { appliquerHomographie } from '../src/js/modules/cross-training/cross-training-fiche.js';

test('homographieVersCanvas : la trame native relue retombe pile sur le canvas affiché', () => {
    // Canvas affiché de 800 × 600 px pour une caméra 1280 × 960 : kx = ky = 1,6.
    const kx = 1.6;
    const ky = 1.6;
    // Sous-image native recopiée depuis (gauche = 100, haut = 40) px natifs.
    const native = { gauche: 100, haut: 40, kx, ky };

    // Vraie correspondance bande (mm) → canvas affiché : 4 px/mm, coin en (20, 10).
    const hCanvas = [4, 0, 20, 0, 4, 10, 0, 0, 1];
    // La même chose vue depuis la sous-image native :
    //   x_natif = x_canvas × kx − gauche ;  y_natif = y_canvas × ky − haut.
    const hNative = [
        4 * kx, 0, 20 * kx - native.gauche,
        0, 4 * ky, 10 * ky - native.haut,
        0, 0, 1
    ];

    const reporte = homographieVersCanvas(hNative, native);
    assert.equal(reporte.length, 8, 'huit coefficients (le 9e vaut 1)');
    [{ x: 0, y: 0 }, { x: 105, y: 74 }, { x: 210, y: 148.5 }, { x: 68.6, y: 132 }]
        .forEach((p) => {
            const attendu = appliquerHomographie(hCanvas, p);
            const obtenu = appliquerHomographie(reporte, p);
            assert.ok(Math.abs(obtenu.x - attendu.x) < 1e-9, `x(${p.x}, ${p.y}) : ${obtenu.x}`);
            assert.ok(Math.abs(obtenu.y - attendu.y) < 1e-9, `y(${p.x}, ${p.y}) : ${obtenu.y}`);
        });

    // Sans trame native : l'homographie est rendue telle quelle.
    assert.equal(homographieVersCanvas(null, native), null);
    assert.deepEqual(homographieVersCanvas(hCanvas, null), hCanvas);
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

