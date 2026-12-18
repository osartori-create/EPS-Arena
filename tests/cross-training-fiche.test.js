// tests/cross-training-fiche.test.js
// Tests de la fiche papier « à cases » du module « Cross Training » (format
// TROIS ZONES par page A4) :
//   - géométrie : cases d'une zone (numéro + 9 exercices × 4 niveaux),
//     aucun chevauchement (cases entre elles, marqueurs), 3 zones sur l'A4 ;
//   - sélection de la zone cadrée : identifiants de marqueurs répétés dans les
//     3 zones — une seule zone complète = lue, plusieurs zones = refus ;
//   - homographie : exactitude sur une identité et une perspective ;
//   - lecture d'images synthétiques : zone droite, quart de tour, perspective,
//     photo sombre, plusieurs lignes cochées d'un coup ;
//   - rejets explicites : ligne à deux cases, aucune ligne, numéro, cadrage,
//     exercice hors maquette ;
//   - imprimé SVG : A4, 3 zones, marqueurs, cases, libellés (ou « EX n ») ;
//   - bout en bout : marqueurs imprimés → js-aruco → lireFiche().

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { generateMarkerMatrix } from '../src/js/modules/scan-camera/scan-camera-core.js';
import {
    FICHE, ZONE, NB_ZONES, MARQUEURS_ZONE, MARQUEUR_COTE, NIVEAUX_FICHE,
    NB_MOUVEMENTS_FICHE, casesZone, mouvementsFiche, homographie,
    appliquerHomographie, centreDiagonales, homographieDepuisMarqueurs,
    choisirQuadruplet, lireFiche, decrireFiche, genererFicheSvg
} from '../src/js/modules/cross-training/cross-training-fiche.js';
import { construireConfigContratsDefaut } from '../src/js/modules/cross-training/cross-training-config.js';

const config = construireConfigContratsDefaut();
const cases = casesZone();
const parCle = new Map(cases.map(z => [`${z.groupe}:${z.index}`, z]));

// ============================================================
// OUTILS — IMAGES SYNTHÉTIQUES
// ============================================================
function imageVierge(largeur, hauteur, niveau = 255) {
    const data = new Uint8ClampedArray(largeur * hauteur * 4);
    data.fill(niveau);
    return { width: largeur, height: hauteur, data };
}

function noircirCarre(image, cx, cy, demi, niveau = 0) {
    for (let y = Math.max(0, Math.round(cy - demi)); y <= Math.min(image.height - 1, Math.round(cy + demi)); y++) {
        for (let x = Math.max(0, Math.round(cx - demi)); x <= Math.min(image.width - 1, Math.round(cx + demi)); x++) {
            const i = (y * image.width + x) * 4;
            image.data[i] = niveau;
            image.data[i + 1] = niveau;
            image.data[i + 2] = niveau;
        }
    }
}

// Les 4 coins d'un carré (comme js-aruco les rend autour d'un marqueur).
function coinsCarre(cx, cy, demi) {
    return [
        { x: cx - demi, y: cy - demi }, { x: cx + demi, y: cy - demi },
        { x: cx + demi, y: cy + demi }, { x: cx - demi, y: cy + demi }
    ];
}

// Marqueurs (centre + coins) d'une zone posée en y = dy (mm, page A4).
function marqueursZone(echelle, dy = 0) {
    return MARQUEURS_ZONE.map((m) => {
        const cx = m.x * echelle;
        const cy = (m.y + dy) * echelle;
        return {
            id: m.id,
            centre: { x: cx, y: cy },
            corners: coinsCarre(cx, cy, MARQUEUR_COTE * echelle / 2)
        };
    });
}

// La zone de référence : numéro 23 ; EX 1 → N2, EX 5 → N3, EX 9 → N1.
const INDEX_ZONE_23 = [
    { groupe: 'dizaine', index: 2 },
    { groupe: 'unite', index: 3 },
    { groupe: 'niveau', index: 0 * 4 + 1 }, // exercice 1, N2
    { groupe: 'niveau', index: 4 * 4 + 2 }, // exercice 5, N3
    { groupe: 'niveau', index: 8 * 4 + 0 }  // exercice 9, N1
];

const ATTENDU_23 = [
    { mouvementId: 'jumping-jack', rang: 2 },
    { mouvementId: 'plank', rang: 3 },
    { mouvementId: 'burpees', rang: 1 }
];

const ECHELLE = 3; // px / mm pour les images « à plat »

// Zone « à plat » : une case cochée = un carré sombre au centre de la case.
// `papier` et `encre` simulent l'exposition de la photo (niveaux 0..255).
function zoneAPlat(casesCochees, { papier = 255, encre = 0, echelle = ECHELLE } = {}) {
    const image = imageVierge(Math.round(ZONE.largeur * echelle), Math.round(ZONE.hauteur * echelle), papier);
    (casesCochees || []).forEach(({ groupe, index }) => {
        const z = parCle.get(`${groupe}:${index}`);
        assert.ok(z, `case inconnue : ${groupe}:${index}`);
        noircirCarre(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.35, encre);
    });
    return { image, marqueurs: marqueursZone(echelle) };
}

// Quart de tour horaire de l'image : (x, y) → (hauteur - 1 - y, x).
function quartDeTour(image) {
    const largeur = image.height;
    const hauteur = image.width;
    const data = new Uint8ClampedArray(largeur * hauteur * 4);
    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            const si = (y * image.width + x) * 4;
            const di = (x * largeur + (image.height - 1 - y)) * 4;
            data[di] = image.data[si];
            data[di + 1] = image.data[si + 1];
            data[di + 2] = image.data[si + 2];
            data[di + 3] = 255;
        }
    }
    return {
        image: { width: largeur, height: hauteur, data },
        transformation: p => ({ x: image.height - 1 - p.y, y: p.x })
    };
}

// Zone photographiée de biais : la zone (0..210 × 0..96 mm) est projetée sur
// le quadrilatère `quad` ; chaque pixel de l'image est ramené dans la zone
// par l'homographie inverse. Les marqueurs reçoivent leurs coins projetés.
function zoneEnPerspective(casesCochees, quad, largeur, hauteur) {
    const coinsZone = [
        { x: 0, y: 0 }, { x: ZONE.largeur, y: 0 },
        { x: ZONE.largeur, y: ZONE.hauteur }, { x: 0, y: ZONE.hauteur }
    ];
    const versImage = homographie(coinsZone, quad);
    const versZone = homographie(quad, coinsZone);
    assert.ok(versImage && versZone, 'homographie de perspective invalide');

    const image = imageVierge(largeur, hauteur);
    const cochees = (casesCochees || []).map(({ groupe, index }) => parCle.get(`${groupe}:${index}`)).filter(Boolean);

    for (let y = 0; y < hauteur; y++) {
        for (let x = 0; x < largeur; x++) {
            const q = appliquerHomographie(versZone, { x, y });
            if (!q) continue;
            const dedans = cochees.some(z =>
                Math.abs(q.x - z.x) <= z.cote * 0.4 && Math.abs(q.y - z.y) <= z.cote * 0.4);
            if (!dedans) continue;
            const i = (y * largeur + x) * 4;
            image.data[i] = 0;
            image.data[i + 1] = 0;
            image.data[i + 2] = 0;
        }
    }

    const marqueurs = MARQUEURS_ZONE.map((m) => {
        const demi = MARQUEUR_COTE / 2;
        return {
            id: m.id,
            centre: appliquerHomographie(versImage, { x: m.x, y: m.y }),
            corners: coinsCarre(0, 0, demi).map(c => appliquerHomographie(versImage, { x: m.x + c.x, y: m.y + c.y }))
        };
    });
    return { image, marqueurs };
}

// ============================================================
// GÉOMÉTRIE
// ============================================================
test('une zone compte 56 cases : 20 du numéro et 9 exercices × 4 niveaux', () => {
    const compte = groupe => cases.filter(z => z.groupe === groupe).length;
    assert.equal(compte('dizaine'), 10);
    assert.equal(compte('unite'), 10);
    assert.equal(compte('niveau'), NB_MOUVEMENTS_FICHE * NIVEAUX_FICHE.length);
    assert.equal(cases.length, 10 + 10 + 9 * 4);
    assert.equal(cases.some(z => z.groupe === 'role' || z.groupe === 'mouvement'), false,
        'la zone scannée ne porte plus ni rôle ni case mouvement');

    // index = exercice * 4 + (niveau - 1)
    const parIndex = new Map(cases.filter(z => z.groupe === 'niveau').map(z => [z.index, z]));
    for (let m = 0; m < NB_MOUVEMENTS_FICHE; m++) {
        for (let k = 0; k < 4; k++) {
            const z = parIndex.get(m * 4 + k);
            assert.ok(z, `case niveau ${m * 4 + k} manquante`);
            assert.equal(z.mouvement, m);
            assert.equal(z.niveau, k + 1);
            assert.equal(z.valeur, 'N' + (k + 1));
        }
    }
});

test('les cases d’une zone tiennent dans la zone et ne se chevauchent ni entre elles ni avec les marqueurs', () => {
    const rects = cases.map(z => ({
        nom: `${z.groupe}:${z.index}`,
        x1: z.x - z.cote / 2, x2: z.x + z.cote / 2,
        y1: z.y - z.cote / 2, y2: z.y + z.cote / 2
    })).concat(MARQUEURS_ZONE.map(m => ({
        nom: `marqueur ${m.id}`,
        x1: m.x - MARQUEUR_COTE / 2, x2: m.x + MARQUEUR_COTE / 2,
        y1: m.y - MARQUEUR_COTE / 2, y2: m.y + MARQUEUR_COTE / 2
    })));

    rects.forEach(r => {
        assert.ok(r.x1 >= 0 && r.y1 >= 0, `${r.nom} sort de la zone (haut/gauche)`);
        assert.ok(r.x2 <= ZONE.largeur && r.y2 <= ZONE.hauteur, `${r.nom} sort de la zone (bas/droite)`);
    });

    for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            const seChevauchent = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
            assert.equal(seChevauchent, false, `${a.nom} chevauche ${b.nom}`);
        }
    }
});

test('la page A4 porte 3 zones empilées, sans chevauchement ni débordement', () => {
    assert.equal(NB_ZONES, 3);
    assert.equal(ZONE.ys.length, 3);
    ZONE.ys.forEach((y, i) => {
        assert.ok(y >= 0 && y + ZONE.hauteur <= FICHE.hauteur, `zone ${i + 1} hors de la page`);
        if (i > 0) assert.ok(ZONE.ys[i - 1] + ZONE.hauteur < y, `zone ${i + 1} chevauche la précédente`);
    });
    // Les marqueurs restent imprimables (marge des imprimantes ≈ 5 mm).
    const marges = [
        MARQUEURS_ZONE[0].y - MARQUEUR_COTE / 2,
        ZONE.hauteur - (MARQUEURS_ZONE[2].y + MARQUEUR_COTE / 2),
        MARQUEURS_ZONE[0].x - MARQUEUR_COTE / 2,
        ZONE.largeur - (MARQUEURS_ZONE[1].x + MARQUEUR_COTE / 2)
    ];
    marges.forEach(m => assert.ok(m >= 5, `marqueur trop près du bord (${m} mm)`));
});

test('les quatre marqueurs de la zone sont distincts et placés dans les coins', () => {
    const ids = MARQUEURS_ZONE.map(m => m.id);
    assert.equal(new Set(ids).size, 4);
    ids.forEach(id => assert.ok(Number.isInteger(id) && id >= 0 && id <= 1023));

    const [hg, hd, bg, bd] = MARQUEURS_ZONE;
    assert.ok(hg.x < ZONE.largeur / 2 && hg.y < ZONE.hauteur / 2, 'haut-gauche');
    assert.ok(hd.x > ZONE.largeur / 2 && hd.y < ZONE.hauteur / 2, 'haut-droit');
    assert.ok(bg.x < ZONE.largeur / 2 && bg.y > ZONE.hauteur / 2, 'bas-gauche');
    assert.ok(bd.x > ZONE.largeur / 2 && bd.y > ZONE.hauteur / 2, 'bas-droit');
});

test('les libellés des mouvements suivent l’ordre de la config', () => {
    const liste = mouvementsFiche(config);
    assert.deepEqual(liste.map(m => m.id), [
        'jumping-jack', 'mountain-climber', 'air-squat', 'lunges', 'plank',
        'superman', 'push-up', 'crunch', 'burpees'
    ]);
    assert.equal(mouvementsFiche({ roles: [{ id: 'athlete', contrats: [{ id: 'a' }] }] }).length, 1);
});

// ============================================================
// HOMOGRAPHIE
// ============================================================
test('homographie : l’identité se comporte comme l’identité', () => {
    const points = [{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 210, y: 96 }, { x: 0, y: 96 }];
    const h = homographie(points, points);
    assert.ok(h);
    const essaye = { x: 123.4, y: 56.7 };
    const q = appliquerHomographie(h, essaye);
    assert.ok(Math.abs(q.x - essaye.x) < 1e-6 && Math.abs(q.y - essaye.y) < 1e-6);
});

test('centreDiagonales : en perspective, l’intersection des diagonales est le vrai centre', () => {
    // Carré vu en trapèze (haut rétréci), coins : (1,0) (3,0) (4,4) (0,4).
    const corners = [{ x: 1, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    const c = centreDiagonales(corners);
    // Diagonales (1,0)→(4,4) et (3,0)→(0,4) : elles se croisent en (2, 4/3).
    assert.ok(Math.abs(c.x - 2) < 1e-9, `x = ${c.x}`);
    assert.ok(Math.abs(c.y - 4 / 3) < 1e-9, `y = ${c.y}`);
    // La moyenne des 4 coins donnerait (2, 2) : faussée par la perspective.
    assert.ok(Math.abs(c.y - 2) > 0.5);
});

test('homographieDepuisMarqueurs accepte les coins bruts (corners) du détecteur', () => {
    const marqueurs = marqueursZone(2);
    const h = homographieDepuisMarqueurs(marqueurs);
    assert.ok(h);
    const q = appliquerHomographie(h, { x: MARQUEURS_ZONE[0].x, y: MARQUEURS_ZONE[0].y });
    assert.ok(Math.abs(q.x - MARQUEURS_ZONE[0].x * 2) < 1e-6);
    assert.ok(Math.abs(q.y - MARQUEURS_ZONE[0].y * 2) < 1e-6);
});

// ============================================================
// SÉLECTION DE LA ZONE CADRÉE (identifiants répétés dans les 3 zones)
// ============================================================
test('une seule zone visible : le quadruplet de marqueurs est retenu tel quel', () => {
    const choix = choisirQuadruplet(marqueursZone(ECHELLE));
    assert.ok(choix);
    assert.equal(choix.candidats, 1);
    const q = appliquerHomographie(choix.h, { x: ZONE.largeur / 2, y: ZONE.hauteur / 2 });
    assert.ok(Math.abs(q.x - ZONE.largeur / 2 * ECHELLE) < 1e-6);
    assert.ok(Math.abs(q.y - ZONE.hauteur / 2 * ECHELLE) < 1e-6);
});

test('trois zones entières visibles : lecture refusée (« plusieurs »), candidats ≥ 3', () => {
    // La page entière est dans l'image : les 12 marqueurs ont les mêmes
    // identifiants que s'il n'y avait qu'une zone.
    const marqueurs = [0, 1, 2].flatMap(k => marqueursZone(ECHELLE, ZONE.ys[k]));
    const choix = choisirQuadruplet(marqueurs);
    assert.ok(choix);
    assert.ok(choix.candidats >= 3, `candidats = ${choix.candidats}`);

    const { image } = zoneAPlat(INDEX_ZONE_23);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'plusieurs');
});

test('une zone cadrée avec les marqueurs du haut de la zone voisine reste lisible', () => {
    // Zone 1 complète + les deux marqueurs HAUT de la zone 2 visibles en bas
    // du cadre : aucun autre quadruplet cohérent ne doit être trouvé.
    const zone2Haut = marqueursZone(ECHELLE, ZONE.ys[1])
        .filter(m => m.id === MARQUEURS_ZONE[0].id || m.id === MARQUEURS_ZONE[1].id);
    const marqueurs = marqueursZone(ECHELLE).concat(zone2Haut);

    const { image } = zoneAPlat(INDEX_ZONE_23);
    const hauteur = Math.round((ZONE.ys[1] + MARQUEURS_ZONE[0].y + MARQUEUR_COTE / 2) * ECHELLE);
    const grande = imageVierge(image.width, hauteur);
    grande.data.set(image.data);

    const r = lireFiche({ marqueurs, pixels: grande, config });
    assert.equal(r.ok, true, `motif inattendu : ${r.motif}`);
    assert.equal(r.candidats, 1);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, ATTENDU_23);
});

// ============================================================
// LECTURE D'UNE IMAGE
// ============================================================
test('lecture d’une zone droite : numéro 23 et trois niveaux validés d’un coup', () => {
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, ATTENDU_23);
    assert.deepEqual(r.coches.dizaine, [2]);
    assert.deepEqual(r.coches.unite, [3]);
    assert.deepEqual(r.coches.niveau, [1, 18, 32]);
    assert.equal(r.cases.filter(c => c.cochee).length, 5);
});

test('photo sombre (papier grisé) : le seuil suit l’exposition, aucune case lue de travers', () => {
    // Papier à 140 (sous un seuil absolu de 150 !), encre à 40 : avec un seuil
    // fixe, TOUTES les cases passeraient pour cochées. La médiane des cases
    // (le papier) ramène le seuil à 84 → seules les vraies coches passent.
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23, { papier: 140, encre: 40 });
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, ATTENDU_23);
    assert.equal(r.cases.filter(c => c.cochee).length, 5);
});

test('la même zone tournée d’un quart de tour donne exactement le même résultat', () => {
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23);
    const { image: tournee, transformation } = quartDeTour(image);
    const marqueursTournes = marqueurs.map(m => ({
        id: m.id,
        corners: m.corners.map(c => transformation(c))
    }));

    const r = lireFiche({ marqueurs: marqueursTournes, pixels: tournee, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, ATTENDU_23);
});

test('la zone photographiée de biais (perspective) reste lisible', () => {
    const quad = [
        { x: 120, y: 110 }, { x: 880, y: 70 },
        { x: 960, y: 430 }, { x: 40, y: 470 }
    ];
    const { image, marqueurs } = zoneEnPerspective(INDEX_ZONE_23, quad, 1000, 560);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, ATTENDU_23);
});

test('deux cases cochées sur la même ligne : refus « ligne » avec le numéro de l’exercice', () => {
    // EX 1 : N2 (déjà cochée) + N4 → deux cases dans la même ligne.
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23.concat([{ groupe: 'niveau', index: 0 * 4 + 3 }]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'ligne');
    assert.equal(r.ligne, 1);
});

test('aucune ligne cochée : refus « aucune »', () => {
    const { image, marqueurs } = zoneAPlat([
        { groupe: 'dizaine', index: 2 },
        { groupe: 'unite', index: 3 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'aucune');
});

test('aucune case cochée dans une rangée du numéro : refus explicite "numero"', () => {
    const { image, marqueurs } = zoneAPlat([
        { groupe: 'dizaine', index: 2 },
        { groupe: 'niveau', index: 1 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('le numéro 00 est refusé (aucun élève n’a le numéro 0)', () => {
    const { image, marqueurs } = zoneAPlat([
        { groupe: 'dizaine', index: 0 },
        { groupe: 'unite', index: 0 },
        { groupe: 'niveau', index: 1 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('un marqueur manquant (cadrage incomplet) : refus « cadrage »', () => {
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23);
    const r = lireFiche({ marqueurs: marqueurs.slice(0, 3), pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'cadrage');
});

test('exercice coché hors maquette (moins de 9 mouvements dans la config) : refus « mouvement »', () => {
    const cfg = construireConfigContratsDefaut();
    const athlete = cfg.roles.find(r => r.id === 'athlete');
    athlete.contrats = athlete.contrats.slice(0, 4); // EX 5 n'existe plus
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23);
    const r = lireFiche({ marqueurs, pixels: image, config: cfg });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'mouvement');
    assert.equal(r.ligne, 5);
});

test('decrireFiche : récapitulatif lisible (« 3 niveaux : EX 1 N2 · EX 5 N3 · EX 9 N1 »)', () => {
    const { image, marqueurs } = zoneAPlat(INDEX_ZONE_23);
    const r = lireFiche({ marqueurs, pixels: image, config });
    const d = decrireFiche(r, config);
    assert.equal(d.code, '23');
    assert.equal(d.nombre, 3);
    assert.equal(d.resume, '3 niveaux : EX 1 N2 · EX 5 N3 · EX 9 N1');
    assert.deepEqual(d.lignes.map(l => l.texte), ['EX 1 N2', 'EX 5 N3', 'EX 9 N1']);
    assert.deepEqual(d.lignes.map(l => l.mouvement), ['Jumping Jack', 'Plank', 'Burpees']);
    assert.deepEqual(d.lignes.map(l => l.exercice), [1, 5, 9]);
    assert.equal(decrireFiche({ ok: false, motif: 'ligne' }, config), null);

    // Une seule validation : singulier.
    const seule = zoneAPlat([
        { groupe: 'dizaine', index: 1 },
        { groupe: 'unite', index: 2 },
        { groupe: 'niveau', index: 2 * 4 + 0 }
    ]);
    const r1 = lireFiche({ marqueurs: seule.marqueurs, pixels: seule.image, config });
    assert.equal(decrireFiche(r1, config).resume, '1 niveau : EX 3 N1');
});

// ============================================================
// IMPRIMÉ
// ============================================================
test('genererFicheSvg : A4 exact, 3 zones, marqueurs, cases et libellés de la config', () => {
    const svg = genererFicheSvg({ config });

    assert.match(svg, /^<svg[^>]+width="210mm" height="297mm"/);
    assert.match(svg, /viewBox="0 0 210 297"/);
    assert.ok(svg.endsWith('</svg>'));

    // Trois zones traduites (une <g> par zone, à son ordonnée sur la page).
    ZONE.ys.forEach(y => {
        assert.ok(svg.includes(`<g transform="translate(0 ${y.toFixed(2)})">`), `zone à y=${y} absente`);
    });

    // 4 marqueurs ArUco par zone.
    assert.equal((svg.match(/<g fill="#000000">/g) || []).length, MARQUEURS_ZONE.length * NB_ZONES);

    // Une case imprimée par case de zone (56 × 3).
    assert.equal((svg.match(/fill="none" stroke="#000000" stroke-width="0.45"/g) || []).length,
        cases.length * NB_ZONES);

    // Libellés structurants, présents dans chaque zone.
    ['CROSS TRAINING · FICHE ATHLÈTE', 'MON NUMÉRO', 'DIZAINE', 'UNITÉ']
        .forEach(txt => assert.equal(svg.split(txt).length - 1, NB_ZONES, `libellé ${txt}`));

    // Chaque mouvement est imprimé dans chaque zone.
    mouvementsFiche(config).forEach((m, i) => {
        const ligne = `${i + 1}. ${m.label.replace(/&/g, '&amp;')}`;
        assert.equal(svg.split(ligne).length - 1, NB_ZONES, `mouvement ${i + 1} absent`);
    });

    // En-têtes de niveaux : 2 colonnes d'exercices × 3 zones.
    ['>N1<', '>N2<', '>N3<', '>N4<'].forEach(txt => {
        assert.equal(svg.split(txt).length - 1, 2 * NB_ZONES, `en-tête ${txt}`);
    });
});

test('genererFicheSvg sans libellés : « EX 1 … EX 9 » seulement', () => {
    const svg = genererFicheSvg({ config, libelles: false });
    assert.equal(svg.includes('Jumping Jack'), false);
    assert.equal(svg.split('>EX 1<').length - 1, NB_ZONES);
    assert.equal(svg.split('>EX 9<').length - 1, NB_ZONES);
});

test('genererFicheSvg échappe et tronque les libellés (pas d’injection, pas de débordement)', () => {
    const cfg = construireConfigContratsDefaut();
    cfg.roles.find(r => r.id === 'athlete').contrats[0].label = 'Squat <script> ' + 'x'.repeat(80);
    const svg = genererFicheSvg({ config: cfg });
    assert.ok(svg.includes('1. Squat &lt;script&gt;'));
    assert.equal(svg.includes('<script>'), false);
    assert.ok(svg.includes('…'), 'les libellés trop longs doivent être coupés');
    assert.equal(svg.includes('x'.repeat(30)), false);
});

// ============================================================
// BOUT EN BOUT : IMPRIMÉ → DÉTECTEUR ArUco → LECTURE DE LA ZONE
// ============================================================
// Charge les VRAIES bibliothèques du navigateur (libs/cv.js + libs/aruco.js,
// scripts classiques) dans un contexte Node : ce test prouve que les marqueurs
// dessinés par genererFicheSvg sont bien décodés par le détecteur du kiosk.
const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const contexteAr = vm.createContext({ Math, console });
const AR = vm.runInContext(
    '(function(){'
    + fs.readFileSync(path.join(RACINE, 'libs', 'cv.js'), 'utf8') + '\n'
    + fs.readFileSync(path.join(RACINE, 'libs', 'aruco.js'), 'utf8')
    + '; return AR; })()',
    contexteAr
);

// Marqueurs « imprimés » : cellules ArUco remplies comme le fait le SVG.
// `zones` : indices des zones de la page (0..2) dont on dessine les marqueurs.
function imageImprimee(casesCochees, { echelle = 4, zones = [0], page = false } = {}) {
    const largeur = Math.round(ZONE.largeur * echelle);
    const hauteur = Math.round((page ? FICHE.hauteur : ZONE.hauteur) * echelle);
    const image = imageVierge(largeur, hauteur);

    zones.forEach((k) => {
        const dy = page ? ZONE.ys[k] : 0;
        MARQUEURS_ZONE.forEach((m) => {
            const matrice = generateMarkerMatrix(m.id);
            const cote = MARQUEUR_COTE * echelle;
            const pas = cote / 7;
            const x0 = m.x * echelle - cote / 2;
            const y0 = (m.y + dy) * echelle - cote / 2;
            for (let r = 0; r < 7; r++) {
                for (let c = 0; c < 7; c++) {
                    if (matrice[r][c] !== 0) continue;
                    const xa = Math.round(x0 + c * pas);
                    const xb = Math.round(x0 + (c + 1) * pas);
                    const ya = Math.round(y0 + r * pas);
                    const yb = Math.round(y0 + (r + 1) * pas);
                    for (let y = ya; y < yb; y++) {
                        for (let x = xa; x < xb; x++) {
                            if (x < 0 || y < 0 || x >= largeur || y >= hauteur) continue;
                            const i = (y * largeur + x) * 4;
                            image.data[i] = 0;
                            image.data[i + 1] = 0;
                            image.data[i + 2] = 0;
                        }
                    }
                }
            }
        });
    });

    if (!page) {
        (casesCochees || []).forEach(({ groupe, index }) => {
            const z = parCle.get(`${groupe}:${index}`);
            noircirCarre(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.4);
        });
    }
    return image;
}

test('bout en bout : les marqueurs imprimés sont décodés par js-aruco, puis la zone est lue', () => {
    // 4 px/mm : tirage net ; 3 px/mm ≈ l'image réelle du kiosk (640 px de
    // large pour une zone de 210 mm → marqueurs de 48 px, cases de 23 px).
    [4, 3].forEach((echelle) => {
        const image = imageImprimee(INDEX_ZONE_23, { echelle });
        const detectes = new AR.Detector().detect(image);

        // Array.from : les tableaux du contexte vm n'ont pas le prototype du test.
        const ids = Array.from(detectes, m => m.id).sort((a, b) => a - b);
        assert.deepEqual(ids, MARQUEURS_ZONE.map(m => m.id).sort((a, b) => a - b),
            `marqueurs non détectés à ${echelle} px/mm`);

        const r = lireFiche({ marqueurs: detectes, pixels: image, config });
        assert.equal(r.ok, true, `motif à ${echelle} px/mm : ${r.motif}`);
        assert.equal(r.code, '23');
        assert.deepEqual(r.validations, ATTENDU_23);
    });
});

test('bout en bout : la page imprimée (3 zones = 12 marqueurs) est détectée puis refusée comme ambiguë', () => {
    const image = imageImprimee(null, { echelle: 3, zones: [0, 1, 2], page: true });
    const detectes = Array.from(new AR.Detector().detect(image));

    // Les 12 marqueurs de la page (4 identifiants × 3 zones) sont vus.
    const parId = id => detectes.filter(m => m.id === id).length;
    MARQUEURS_ZONE.forEach((m) => {
        assert.equal(parId(m.id), NB_ZONES, `marqueur ${m.id} : 3 exemplaires attendus`);
    });

    const r = lireFiche({ marqueurs: detectes, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'plusieurs');
});
