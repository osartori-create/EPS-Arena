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

import { homographieVersCanvas } from '../src/js/modules/cross-training/cross-training-scan.js';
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

// Les suggestions « Peut-être » (alternativesRep) ont suivi l'écran de
// vérification dans cross-training-verif.js : leurs tests vivent dans
// tests/cross-training-verif.test.js.

