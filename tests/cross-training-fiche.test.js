// tests/cross-training-fiche.test.js
// Tests de la fiche papier « à cases » du module « Cross Training » (palier 1) :
//   - géométrie A4 : toutes les cases tiennent dans la feuille, aucun
//     chevauchement (cases entre elles et avec les marqueurs) ;
//   - homographie : exactitude sur une identité et une perspective ;
//   - lecture d'images synthétiques : fiche droite, fiche tournée d'un quart
//     de tour, fiche photographiée en perspective ;
//   - rejets explicites : marqueur manquant, deux cases dans un même groupe ;
//   - imprimé SVG : format A4, marqueurs ArUco, cases, libellés de la config.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { generateMarkerMatrix } from '../src/js/modules/scan-camera/scan-camera-core.js';
import {
    FICHE, MARQUEURS_FICHE, MARQUEUR_COTE, ROLES_FICHE, NIVEAUX_FICHE,
    NB_MOUVEMENTS_FICHE, zonesFiche, mouvementsFiche, homographie,
    appliquerHomographie, centreDiagonales, homographieDepuisMarqueurs,
    lireFiche, decrireFiche, genererFicheSvg
} from '../src/js/modules/cross-training/cross-training-fiche.js';
import { construireConfigContratsDefaut } from '../src/js/modules/cross-training/cross-training-config.js';

const config = construireConfigContratsDefaut();
const zones = zonesFiche();
const parCle = new Map(zones.map(z => [`${z.groupe}:${z.index}`, z]));

// ============================================================
// OUTILS — IMAGES SYNTHÉTIQUES
// ============================================================
const ECHELLE = 2; // px par mm sur l'image « à plat »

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

// Fiche « à plat » : une case cochée = un carré sombre au centre de la case.
// `papier` et `encre` simulent l'exposition de la photo (niveaux 0..255).
function ficheAPlat(cases, { papier = 255, encre = 0 } = {}) {
    const image = imageVierge(Math.round(FICHE.largeur * ECHELLE), Math.round(FICHE.hauteur * ECHELLE), papier);
    cases.forEach(({ groupe, index }) => {
        const z = parCle.get(`${groupe}:${index}`);
        assert.ok(z, `case inconnue : ${groupe}:${index}`);
        noircirCarre(image, z.x * ECHELLE, z.y * ECHELLE, z.cote * ECHELLE * 0.35, encre);
    });
    const marqueurs = MARQUEURS_FICHE.map(m => ({
        id: m.id,
        centre: { x: m.x * ECHELLE, y: m.y * ECHELLE }
    }));
    return { image, marqueurs };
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
    return { image: { width: largeur, height: hauteur, data }, transformation: p => ({ x: image.height - 1 - p.y, y: p.x }) };
}

// La fiche de référence : numéro 23, athlète, 3e mouvement (Air Squat), N2.
const FICHE_23 = [
    { groupe: 'dizaine', index: 2 },
    { groupe: 'unite', index: 3 },
    { groupe: 'role', index: 0 },
    { groupe: 'mouvement', index: 2 },
    { groupe: 'niveau', index: 1 }
];

// ============================================================
// GÉOMÉTRIE
// ============================================================
test('la fiche compte toutes ses cases : 20 du numéro, 3 rôles, 9 mouvements, 4 niveaux', () => {
    const compte = groupe => zones.filter(z => z.groupe === groupe).length;
    assert.equal(compte('dizaine'), 10);
    assert.equal(compte('unite'), 10);
    assert.equal(compte('role'), ROLES_FICHE.length);
    assert.equal(compte('mouvement'), NB_MOUVEMENTS_FICHE);
    assert.equal(compte('niveau'), NIVEAUX_FICHE.length);
    assert.equal(zones.length, 10 + 10 + 3 + 9 + 4);
});

test('toutes les cases tiennent dans la feuille A4 et ne se chevauchent pas', () => {
    const rects = zones.map(z => ({
        nom: `${z.groupe}:${z.index}`,
        x1: z.x - z.cote / 2, x2: z.x + z.cote / 2,
        y1: z.y - z.cote / 2, y2: z.y + z.cote / 2
    })).concat(MARQUEURS_FICHE.map(m => ({
        nom: `marqueur ${m.id}`,
        x1: m.x - MARQUEUR_COTE / 2, x2: m.x + MARQUEUR_COTE / 2,
        y1: m.y - MARQUEUR_COTE / 2, y2: m.y + MARQUEUR_COTE / 2
    })));

    rects.forEach(r => {
        assert.ok(r.x1 >= 0 && r.y1 >= 0, `${r.nom} sort de la feuille (haut/gauche)`);
        assert.ok(r.x2 <= FICHE.largeur && r.y2 <= FICHE.hauteur, `${r.nom} sort de la feuille (bas/droite)`);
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

test('les quatre marqueurs de coin sont distincts et bien placés', () => {
    const ids = MARQUEURS_FICHE.map(m => m.id);
    assert.equal(new Set(ids).size, 4);
    ids.forEach(id => assert.ok(Number.isInteger(id) && id >= 0 && id <= 1023));

    const [hg, hd, bg, bd] = MARQUEURS_FICHE;
    assert.ok(hg.x < FICHE.largeur / 2 && hg.y < FICHE.hauteur / 2, 'haut-gauche');
    assert.ok(hd.x > FICHE.largeur / 2 && hd.y < FICHE.hauteur / 2, 'haut-droit');
    assert.ok(bg.x < FICHE.largeur / 2 && bg.y > FICHE.hauteur / 2, 'bas-gauche');
    assert.ok(bd.x > FICHE.largeur / 2 && bd.y > FICHE.hauteur / 2, 'bas-droit');
});

test('les libellés des mouvements suivent l’ordre de la config', () => {
    const liste = mouvementsFiche(config);
    assert.deepEqual(liste.map(m => m.id), [
        'jumping-jack', 'mountain-climber', 'air-squat', 'lunges', 'plank',
        'superman', 'push-up', 'crunch', 'burpees'
    ]);
    assert.equal(mouvementsFiche({ roles: [{ id: 'athlete', contrats: [{ id: 'a' }] }] }).length, 1);
});

// Fiche photographiée de biais : la feuille (0..210 × 0..297 mm) est projetée
// sur le quadrilatère `quad` ; chaque pixel de l'image est ramené dans la
// feuille par l'homographie inverse.
function ficheEnPerspective(cases, quad, largeur, hauteur) {
    const coinsFeuille = [
        { x: 0, y: 0 }, { x: FICHE.largeur, y: 0 },
        { x: FICHE.largeur, y: FICHE.hauteur }, { x: 0, y: FICHE.hauteur }
    ];
    const versImage = homographie(coinsFeuille, quad);
    const versFeuille = homographie(quad, coinsFeuille);
    assert.ok(versImage && versFeuille, 'homographie de perspective invalide');

    const image = imageVierge(largeur, hauteur);
    const cochees = cases.map(({ groupe, index }) => parCle.get(`${groupe}:${index}`)).filter(Boolean);

    for (let y = 0; y < hauteur; y++) {
        for (let x = 0; x < largeur; x++) {
            const q = appliquerHomographie(versFeuille, { x, y });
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

    const marqueurs = MARQUEURS_FICHE.map(m => ({
        id: m.id,
        centre: appliquerHomographie(versImage, { x: m.x, y: m.y })
    }));
    return { image, marqueurs };
}

// ============================================================
// HOMOGRAPHIE
// ============================================================
test('homographie : l’identité se comporte comme l’identité', () => {
    const points = [{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 210, y: 297 }, { x: 0, y: 297 }];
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

test('photo sombre (papier grisé) : le seuil suit l’exposition, aucune case lue de travers', () => {
    // Papier à 140 (sous l'ancien seuil absolu de 150 !), encre à 40 : avec un
    // seuil fixe, TOUTES les cases passeraient pour cochées. La médiane des
    // cases (le papier) ramène le seuil à 84 → seules les vraies coches passent.
    const { image, marqueurs } = ficheAPlat(FICHE_23, { papier: 140, encre: 40 });
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '23');
    assert.equal(r.role, 'athlete');
    assert.equal(r.mouvementId, 'air-squat');
    assert.equal(r.rang, 2);
    assert.equal(r.zones.filter(z => z.cochee).length, 5);
});

test('homographieDepuisMarqueurs accepte les coins bruts (corners) du détecteur', () => {
    const coins = (cx, cy) => [
        { x: cx - 10, y: cy - 10 }, { x: cx + 10, y: cy - 10 },
        { x: cx + 10, y: cy + 10 }, { x: cx - 10, y: cy + 10 }
    ];
    const marqueurs = MARQUEURS_FICHE.map(m => ({ id: m.id, corners: coins(m.x * 2, m.y * 2) }));
    const h = homographieDepuisMarqueurs(marqueurs);
    assert.ok(h);
    const q = appliquerHomographie(h, { x: MARQUEURS_FICHE[0].x, y: MARQUEURS_FICHE[0].y });
    assert.ok(Math.abs(q.x - MARQUEURS_FICHE[0].x * 2) < 1e-6);
    assert.ok(Math.abs(q.y - MARQUEURS_FICHE[0].y * 2) < 1e-6);
});

// ============================================================
// LECTURE D'UNE IMAGE
// ============================================================
test('lecture d’une fiche droite : numéro 23, athlète, Air Squat, N2', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '23');
    assert.equal(r.role, 'athlete');
    assert.equal(r.mouvementId, 'air-squat');
    assert.equal(r.rang, 2);
    assert.deepEqual(r.coches.dizaine, [2]);
    assert.deepEqual(r.coches.unite, [3]);
    assert.deepEqual(r.coches.niveau, [1]);
});

test('la même fiche tournée d’un quart de tour donne exactement le même résultat', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23);
    const { image: tournee, transformation } = quartDeTour(image);
    const marqueursTournes = marqueurs.map(m => ({ id: m.id, centre: transformation(m.centre) }));

    const r = lireFiche({ marqueurs: marqueursTournes, pixels: tournee, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '23');
    assert.equal(r.mouvementId, 'air-squat');
    assert.equal(r.rang, 2);
});

test('la fiche photographiée de biais (perspective) reste lisible', () => {
    const quad = [
        { x: 130, y: 40 }, { x: 830, y: 40 },
        { x: 960, y: 1040 }, { x: 20, y: 1040 }
    ];
    const { image, marqueurs } = ficheEnPerspective(FICHE_23, quad, 1000, 1100);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '23');
    assert.equal(r.role, 'athlete');
    assert.equal(r.mouvementId, 'air-squat');
    assert.equal(r.rang, 2);
});

test('un juge n’a pas de mouvement à cocher', () => {
    const { image, marqueurs } = ficheAPlat([
        { groupe: 'dizaine', index: 0 },
        { groupe: 'unite', index: 7 },
        { groupe: 'role', index: 1 },
        { groupe: 'niveau', index: 3 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '7');
    assert.equal(r.role, 'juge');
    assert.equal(r.mouvementId, null);
    assert.equal(r.rang, 4);
});

test('aucune case cochée dans une colonne du numéro : refus explicite', () => {
    const { image, marqueurs } = ficheAPlat([
        { groupe: 'dizaine', index: 2 },
        { groupe: 'role', index: 0 },
        { groupe: 'mouvement', index: 2 },
        { groupe: 'niveau', index: 1 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('deux rôles cochés : refus explicite (jamais d’enregistrement silencieux)', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23.concat([{ groupe: 'role', index: 2 }]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'role');
});

test('athlète sans mouvement coché : refus explicite', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23.filter(c => c.groupe !== 'mouvement'));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'mouvement');
});

test('deux niveaux cochés : refus explicite', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23.concat([{ groupe: 'niveau', index: 3 }]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'niveau');
});

test('un marqueur manquant (cadrage incomplet) : refus « cadrage »', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23);
    const r = lireFiche({ marqueurs: marqueurs.slice(0, 3), pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'cadrage');
});

test('le numéro 00 est refusé (aucun élève n’a le numéro 0)', () => {
    const { image, marqueurs } = ficheAPlat([
        { groupe: 'dizaine', index: 0 },
        { groupe: 'unite', index: 0 },
        { groupe: 'role', index: 0 },
        { groupe: 'mouvement', index: 2 },
        { groupe: 'niveau', index: 1 }
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('decrireFiche : récapitulatif lisible affiché avant d’enregistrer', () => {
    const { image, marqueurs } = ficheAPlat(FICHE_23);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.deepEqual(decrireFiche(r, config), {
        code: '23',
        role: 'ATHLÈTE',
        mouvement: 'Air Squat',
        niveau: 'N2'
    });
    assert.equal(decrireFiche({ ok: false, motif: 'role' }, config), null);
});

// ============================================================
// IMPRIMÉ
// ============================================================
test('genererFicheSvg : A4 exact, marqueurs, cases et libellés de la config', () => {
    const svg = genererFicheSvg({ config });

    assert.match(svg, /^<svg[^>]+width="210mm" height="297mm"/);
    assert.match(svg, /viewBox="0 0 210 297"/);
    assert.ok(svg.endsWith('</svg>'));

    // Les quatre marqueurs ArUco (un groupe <g> par marqueur).
    assert.equal((svg.match(/<g fill="#000000">/g) || []).length, MARQUEURS_FICHE.length);

    // Une case imprimée par zone (filet fin, sans fond).
    assert.equal((svg.match(/fill="none" stroke="#000000" stroke-width="0.5"/g) || []).length, zones.length);

    // Libellés structurants, rôles, niveaux et mouvements issus de la config.
    ['MON NUMÉRO', 'DIZAINE', 'UNITÉ', 'MON RÔLE', 'MON MOUVEMENT', 'MON NIVEAU ATTEINT',
        'ATHLÈTE', 'JUGE &amp; COACH', 'PRÉPA WARM-UP', 'N1', 'N2', 'N3', 'N4']
        .forEach(txt => assert.ok(svg.includes(txt), `libellé manquant : ${txt}`));

    mouvementsFiche(config).forEach((m, i) => {
        assert.ok(svg.includes(`${i + 1}. ${m.label.replace(/&/g, '&amp;')}`), `mouvement ${i + 1} absent`);
    });
});

test('genererFicheSvg échappe les libellés (pas d’injection dans l’imprimé)', () => {
    const cfg = construireConfigContratsDefaut();
    cfg.roles.find(r => r.id === 'athlete').contrats[0].label = 'Squat <script>';
    const svg = genererFicheSvg({ config: cfg });
    assert.ok(svg.includes('1. Squat &lt;script&gt;'));
    assert.equal(svg.includes('<script>'), false);
});


// ============================================================
// BOUT EN BOUT : IMPRIMÉ → DÉTECTEUR ArUco → LECTURE DE LA FICHE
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

// Fiche « imprimée » : marqueurs ArUco cellule par cellule (comme le SVG) et
// cases cochées, sur une grille de 2,4 px/mm.
function imageImprimee(cases) {
    const E = 2.4;
    const largeur = Math.round(FICHE.largeur * E);
    const hauteur = Math.round(FICHE.hauteur * E);
    const image = imageVierge(largeur, hauteur);

    const cellule = 8; // px par cellule d'un marqueur (7 cellules = 56 px ≈ 23 mm)
    MARQUEURS_FICHE.forEach(m => {
        const matrice = generateMarkerMatrix(m.id);
        const x0 = Math.round(m.x * E - (7 * cellule) / 2);
        const y0 = Math.round(m.y * E - (7 * cellule) / 2);
        for (let r = 0; r < 7; r++) {
            for (let c = 0; c < 7; c++) {
                if (matrice[r][c] !== 0) continue;
                for (let y = 0; y < cellule; y++) {
                    for (let x = 0; x < cellule; x++) {
                        const i = ((y0 + r * cellule + y) * largeur + (x0 + c * cellule + x)) * 4;
                        image.data[i] = 0;
                        image.data[i + 1] = 0;
                        image.data[i + 2] = 0;
                    }
                }
            }
        }
    });

    cases.forEach(({ groupe, index }) => {
        const z = parCle.get(`${groupe}:${index}`);
        noircirCarre(image, z.x * E, z.y * E, z.cote * E * 0.4);
    });

    return image;
}

test('bout en bout : les marqueurs imprimés sont décodés par js-aruco, puis la fiche est lue', () => {
    const image = imageImprimee(FICHE_23);
    const detectes = new AR.Detector().detect(image);

    // Array.from : les tableaux du contexte vm n'ont pas le prototype du test.
    const ids = Array.from(detectes, m => m.id).sort((a, b) => a - b);
    assert.deepEqual(ids, MARQUEURS_FICHE.map(m => m.id).sort((a, b) => a - b));

    const r = lireFiche({ marqueurs: detectes, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '23');
    assert.equal(r.role, 'athlete');
    assert.equal(r.mouvementId, 'air-squat');
    assert.equal(r.rang, 2);
});

test('bout en bout : un juge (sans mouvement coché) passe aussi par le détecteur', () => {
    const image = imageImprimee([
        { groupe: 'dizaine', index: 1 },
        { groupe: 'unite', index: 5 },
        { groupe: 'role', index: 2 },
        { groupe: 'niveau', index: 2 }
    ]);
    const detectes = new AR.Detector().detect(image);
    const r = lireFiche({ marqueurs: detectes, pixels: image, config });
    assert.equal(r.ok, true);
    assert.equal(r.code, '15');
    assert.equal(r.role, 'preparateur');
    assert.equal(r.mouvementId, null);
    assert.equal(r.rang, 3);
});

