// tests/cross-training-chiffres.test.js
// Tests de la lecture des chiffres ÉCRITS À LA MAIN (champ REP de la fiche
// Cross Training) : tracés des modèles (0 barré, 7 barré, 1 à crochet),
// rastérisation, normalisation 16×16, distance de chamfer, classement parmi
// les gabarits (modèles imprimés = gabarits de secours) et seuils de doute.
//
// Pas de réseau pré-entraîné : c'est la bande de référence de l'élève qui
// fournit ses gabarits (voir cross-training-fiche.js) ; ici on vérifie le
// moteur de comparaison, qui doit être exact, symétrique et discriminant.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CHIFFRES, COTE_GRILLE, COTE_CONTENU, TRACES_CHIFFRES, DISTANCE_MAX, MARGE_MIN,
    grille, compterEncre, boiteEncre, normaliser, distanceTransformer, distanceChamfer,
    classer, lectureSure, rasteriserChiffre, gabaritsModeles, boiteTrace, traceSvgChiffre
} from '../src/js/modules/cross-training/cross-training-chiffres.js';

// Grille avec un rectangle plein d'encre.
function grillePleine(cote, x0, y0, largeur, hauteur) {
    const g = grille(cote);
    for (let y = y0; y < y0 + hauteur; y++) {
        for (let x = x0; x < x0 + largeur; x++) g.donnees[y * cote + x] = 1;
    }
    return g;
}

test('dix modèles de chiffres, tous tracés dans le repère 0..1', () => {
    assert.deepEqual([...CHIFFRES], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    CHIFFRES.forEach((chiffre) => {
        const traces = TRACES_CHIFFRES[chiffre];
        assert.ok(Array.isArray(traces) && traces.length >= 1, `chiffre ${chiffre} sans tracé`);
        traces.forEach((poly) => {
            assert.ok(poly.length >= 2, `chiffre ${chiffre} : polyligne trop courte`);
            poly.forEach(([x, y]) => {
                assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1,
                    `chiffre ${chiffre} : point (${x}, ${y}) hors du repère`);
            });
        });
        const boite = boiteTrace(chiffre);
        assert.ok(boite.largeur > 0.2 && boite.hauteur > 0.4, `chiffre ${chiffre} : tracé dégénéré`);
    });
});

test('conventions françaises : le 0 est barré, le 7 barré, le 1 à crochet', () => {
    // 7 : barre + jambage d'un seul trait, puis la barre transversale.
    assert.equal(TRACES_CHIFFRES[7].length, 2, '7 barré = barre + jambage, puis barre du milieu');
    const barre = TRACES_CHIFFRES[7][1];
    assert.equal(barre[0][1], barre[1][1], 'la barre du 7 est horizontale');
    assert.ok(barre[0][1] > 0.4 && barre[0][1] < 0.7, 'la barre du 7 est au milieu');
    // 0 : l'ovale + la barre oblique (Ø).
    assert.equal(TRACES_CHIFFRES[0].length, 2, '0 barré = ovale + barre');
    // 1 : le crochet part vers la gauche avant le jambage.
    const crochet = TRACES_CHIFFRES[1][0];
    assert.ok(crochet[0][0] < crochet[1][0], 'le 1 commence par un crochet à gauche');
    assert.ok(crochet[2][1] > crochet[1][1], 'le 1 finit par un jambage vers le bas');
});

test('rasteriserChiffre : dix modèles distincts, non vides', () => {
    const grilles = CHIFFRES.map(c => rasteriserChiffre(c));
    grilles.forEach((g, i) => {
        assert.equal(g.cote, 32);
        assert.ok(compterEncre(g) > 20, `modèle ${i} vide`);
    });
    // Deux à deux, les modèles diffèrent.
    for (let i = 0; i < grilles.length; i++) {
        for (let j = i + 1; j < grilles.length; j++) {
            assert.notEqual(distanceChamfer(grilles[i], grilles[j]), 0,
                `modèles ${i} et ${j} identiques`);
        }
    }
    assert.equal(rasteriserChiffre(42), null);
});

test('normaliser : recadre la boîte d’encre, la met à l’échelle (12 cases) et la centre', () => {
    // petit carré dans un coin d'une grille 24×24
    const g = grillePleine(24, 1, 1, 3, 6);
    const n = normaliser(g);
    assert.equal(n.cote, COTE_GRILLE);
    const boite = boiteEncre(n);
    assert.equal(boite.hauteur, COTE_CONTENU, 'la plus grande dimension vaut 12 cases');
    assert.equal(boite.largeur, 6, 'les proportions sont gardées (3/6 × 12 = 6)');
    // centré : mêmes marges à gauche et à droite, en haut et en bas
    assert.equal(boite.x0, COTE_GRILLE - 1 - boite.x1);
    assert.equal(boite.y0, COTE_GRILLE - 1 - boite.y1);

    // Un tracé plus grand mais de mêmes proportions donne la même grille.
    const grand = grillePleine(40, 30, 2, 4, 8);
    assert.deepEqual([...normaliser(grand).donnees], [...n.donnees]);

    // Grille vide : rien à normaliser.
    assert.equal(normaliser(grille(24)), null);
});

test('distanceChamfer : nulle entre tracés identiques, symétrique, Infinity si vide', () => {
    const a = normaliser(rasteriserChiffre(1));
    const b = normaliser(rasteriserChiffre(7));
    const c = normaliser(rasteriserChiffre(6));

    assert.equal(distanceChamfer(a, a), 0);
    assert.ok(distanceChamfer(a, b) > 0);
    assert.equal(distanceChamfer(a, b), distanceChamfer(b, a), 'la distance est symétrique');
    assert.ok(distanceChamfer(a, c) > distanceChamfer(a, a));
    assert.equal(distanceChamfer(a, grille(COTE_GRILLE)), Infinity);

    // La transformée de distance vaut 0 sur l'encre et croît en s'éloignant.
    const dt = distanceTransformer(a);
    for (let i = 0; i < a.donnees.length; i++) {
        if (a.donnees[i]) assert.equal(dt[i], 0);
        else assert.ok(dt[i] > 0);
    }
});

test('classer : chaque modèle imprimé se reconnaît, marge franche, filtre respecté', () => {
    const modeles = gabaritsModeles();
    assert.equal(modeles.length, 10);
    assert.equal(gabaritsModeles(), modeles, 'les gabarits de secours sont calculés une fois');
    modeles.forEach((m) => {
        const r = classer(m.grille, modeles);
        assert.equal(r.chiffre, m.chiffre, `modèle ${m.chiffre} mal classé`);
        assert.equal(r.distance, 0);
        assert.ok(r.marge >= MARGE_MIN);
        assert.equal(lectureSure(r), true);
        assert.equal(r.scores.length, 10);
    });

    // Filtre : les centaines ne peuvent être que 0 ou 1.
    const r7 = classer(modeles[7].grille, modeles, [0, 1]);
    assert.ok([0, 1].includes(r7.chiffre));
    assert.ok(r7.scores.every(s => s.chiffre === 0 || s.chiffre === 1));

    assert.equal(classer(null, modeles), null);
    assert.equal(classer(modeles[0].grille, []), null);
});

test('lectureSure : un tracé loin de tout gabarit ou disputé n’est pas « sûr »', () => {
    const modeles = gabaritsModeles();
    assert.equal(lectureSure(null), false);

    const loin = classer(modeles[0].grille, modeles);
    assert.equal(lectureSure(loin), true);

    // Seuil de distance : au-delà de DISTANCE_MAX, ce n'est plus un chiffre.
    assert.equal(lectureSure({ distance: DISTANCE_MAX, marge: 1 }), true);
    assert.equal(lectureSure({ distance: DISTANCE_MAX + 0.01, marge: 1 }), false);
    // Seuil de marge : deux hypothèses trop proches.
    assert.equal(lectureSure({ distance: 0.1, marge: MARGE_MIN }), true);
    assert.equal(lectureSure({ distance: 0.1, marge: MARGE_MIN - 0.01 }), false);

    // Un trait isolé (pas un chiffre) : le meilleur gabarit est loin → doute.
    const trait = normaliser(grillePleine(16, 6, 2, 3, 12));
    const r = classer(trait, modeles);
    assert.ok(r !== null);
    assert.ok(r.distance > distanceChamfer(normaliser(rasteriserChiffre(1)), modeles[1].grille),
        'un trait épais doit être plus loin du 1 que le 1 lui-même');
});

test('un modèle tracé PLUS ÉPAIS (feutre) reste reconnu', () => {
    const modeles = gabaritsModeles();
    CHIFFRES.forEach((chiffre) => {
        const epais = normaliser(rasteriserChiffre(chiffre, 32, 0.10));
        const r = classer(epais, modeles);
        assert.equal(r.chiffre, chiffre, `chiffre ${chiffre} épais mal classé (${r.chiffre})`);
    });
});

test('distanceTransformer : distances euclidiennes exactes (pas de biais diagonal)', () => {
    const g = grille(16);
    g.donnees[0] = 1; // encre en (0, 0)
    const dt = distanceTransformer(g);
    assert.equal(dt[0], 0);
    // (3, 4) : distance 5 pile — un chamfer 3-4 donnerait 3·√2 + 1 ≈ 5,24.
    assert.ok(Math.abs(dt[4 * 16 + 3] - 5) < 1e-5, `d(3, 4) = ${dt[4 * 16 + 3]}`);
    // (5, 5) : 5·√2 ; (0, 7) : 7.
    assert.ok(Math.abs(dt[5 * 16 + 5] - Math.SQRT2 * 5) < 1e-5);
    assert.ok(Math.abs(dt[7 * 16] - 7) < 1e-5);
});

test('classer : deux gabarits du même chiffre — le meilleur gagne, la marge reste entre chiffres DISTINCTS', () => {
    const modeles = gabaritsModeles();
    const huit = normaliser(rasteriserChiffre(8));
    // Pour le 8 : son modèle ET une « référence élève » ratée (un trait isolé).
    // Un repassage raté dans la bande de référence ne doit plus couler le 8.
    const traitRate = normaliser(grillePleine(16, 6, 2, 3, 12));
    const gabarits = modeles
        .filter(m => m.chiffre !== 8)
        .map(m => ({ ...m }))
        .concat([
            { chiffre: 8, grille: huit },
            { chiffre: 8, grille: traitRate }
        ]);

    const r = classer(huit, gabarits);
    assert.equal(r.chiffre, 8, 'le modèle fidèle doit l’emporter sur la référence ratée');
    assert.equal(r.distance, 0);
    assert.equal(r.scores.length, 10, 'un score par chiffre, pas un par gabarit');
    assert.equal(new Set(r.scores.map(s => s.chiffre)).size, 10);
    assert.ok(r.marge > 0, `marge : ${r.marge}`);
    assert.equal(lectureSure(r), true);
});

test('traceSvgChiffre : tracé gris centré, vide pour un chiffre inconnu', () => {
    const svg = traceSvgChiffre(7, { cx: 50, cy: 20, contenu: 8 });
    assert.match(svg, /^<path d="M [\d.\- ]+ L /);
    assert.match(svg, /fill="none" stroke="#bebebe"/);
    assert.match(svg, /stroke-linecap="round"/);
    // Centré sur (50, 20) : la boîte des coordonnées est à ±4 mm autour.
    const d = svg.match(/d="([^"]+)"/)[1];
    const coords = d.match(/-?\d+\.\d+/g).map(Number);
    const xs = coords.filter((_, i) => i % 2 === 0);
    const ys = coords.filter((_, i) => i % 2 === 1);
    assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 50) < 0.05);
    assert.ok(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - 20) < 0.05);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 8.01);
    assert.ok(Math.max(...ys) - Math.min(...ys) <= 8.01);
    assert.equal(traceSvgChiffre(42, { cx: 0, cy: 0 }), '');
});

