// tests/cross-training-fiche.test.js
// Tests de la fiche papier « à cases » du module « Cross Training » (format
// FICHE PAR LEÇON : DEUX bandes par page A4, une par athlète) :
//   - géométrie : cases d'une bande (numéro + temps + une ligne par exercice),
//     aucun chevauchement (cases entre elles, marqueurs), 2 bandes sur l'A4 ;
//   - exercices de la leçon : `config.fiche.exercices` (2 à 4), champ temps ;
//   - sélection de la bande cadrée : identifiants de marqueurs répétés dans les
//     2 bandes — une seule bande complète = lue, deux bandes = refus ;
//   - homographie : exactitude sur une identité et une perspective ;
//   - lecture d'images synthétiques : bande droite, quart de tour, perspective,
//     photo sombre, encodages REP / NO REP / temps, case pleine OU croix,
//     feutre rouge foncé (rouge pâle ignoré) ;
//   - rejets explicites : deux cases dans une colonne, niveau manquant, aucune
//     ligne, numéro, temps, cadrage ;
//   - imprimé SVG : A4, 2 bandes, marqueurs, cases, libellés (ou « EX n ») ;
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
    NB_CHIFFRES, NB_CENTAINES, NB_DIZAINES_SEC, NB_EXERCICES_FICHE,
    casesZone, exercicesLecon, tempsFiche, homographie, appliquerHomographie,
    centreDiagonales, homographieDepuisMarqueurs, choisirQuadruplet, lireFiche,
    decrireFiche, genererFicheSvg, formaterTemps,
    REP_ECRITES, BANDE_REFERENCE, GRIS_CADRE, repsEcrits, casesEcrites,
    signatureLecture, coteEchantillon, GRILLE_ECRITE_MIN, GRILLE_ECRITE_MAX,
    diagnosticEcrit
} from '../src/js/modules/cross-training/cross-training-fiche.js';
import { TRACES_CHIFFRES } from '../src/js/modules/cross-training/cross-training-chiffres.js';
import { construireConfigContratsDefaut } from '../src/js/modules/cross-training/cross-training-config.js';

// Suite historique : REP À COCHER (centaines, dizaines, unités). Le défaut de
// la fiche est désormais « REP écrits à la main » — sa suite est plus bas.
const config = construireConfigContratsDefaut();
config.fiche.reps = 'cases';
const LISTE = exercicesLecon(config);
const cases = casesZone(config);

// Une case de la bande par (groupe, valeur, ligne).
function caseDe(groupe, valeur, ligne) {
    const z = cases.find(c => c.groupe === groupe && c.valeur === valeur
        && (ligne === undefined || c.ligne === ligne));
    assert.ok(z, `case inconnue : ${groupe}:${valeur}${ligne !== undefined ? ' ligne ' + ligne : ''}`);
    return z;
}

// Le cas de référence : numéro 23, temps 4:35 ; EX 1 jumping-jack N2 45 reps
// 3 NO REP ; EX 2 (mountain-climber) vide ; EX 3 air-squat N3 120 reps ;
// EX 4 lunges N4 199 reps 9 NO REP.
const MARQUES_REF = [
    ['dizaine', 2], ['unite', 3],
    ['minute', 4], ['seconde-dizaine', 3], ['seconde-unite', 5],
    ['niveau', 2, 0], ['reps-centaine', 0, 0], ['reps-dizaine', 4, 0], ['reps-unite', 5, 0], ['norep', 3, 0],
    ['niveau', 3, 2], ['reps-centaine', 1, 2], ['reps-dizaine', 2, 2], ['reps-unite', 0, 2],
    ['niveau', 4, 3], ['reps-centaine', 1, 3], ['reps-dizaine', 9, 3], ['reps-unite', 9, 3], ['norep', 9, 3]
];

const VALIDATIONS_REF = [
    { mouvementId: 'jumping-jack', rang: 2, reps: 45, noRep: 3 },
    { mouvementId: 'air-squat', rang: 3, reps: 120, noRep: 0 },
    { mouvementId: 'lunges', rang: 4, reps: 199, noRep: 9 }
];

const ECHELLE = 3; // px / mm pour les images « à plat »

// ============================================================
// OUTILS — IMAGES SYNTHÉTIQUES
// ============================================================
function imageVierge(largeur, hauteur, niveau = 255) {
    const data = new Uint8ClampedArray(largeur * hauteur * 4);
    data.fill(niveau);
    return { width: largeur, height: hauteur, data };
}

function ecrirePixel(image, x, y, couleur) {
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
    const i = (y * image.width + x) * 4;
    image.data[i] = couleur[0];
    image.data[i + 1] = couleur[1];
    image.data[i + 2] = couleur[2];
}

// Case entièrement coloriée (carré plein au centre de la case).
function colorierCarre(image, cx, cy, demi, couleur = [0, 0, 0]) {
    for (let y = Math.round(cy - demi); y <= Math.round(cy + demi); y++) {
        for (let x = Math.round(cx - demi); x <= Math.round(cx + demi); x++) {
            ecrirePixel(image, x, y, couleur);
        }
    }
}

// Croix au feutre : deux traits de largeur 2 × demiTrait (ce que font les élèves).
function tracerCroix(image, cx, cy, demi, demiTrait, couleur = [0, 0, 0]) {
    for (let d = -Math.round(demi); d <= Math.round(demi); d++) {
        for (let t = -Math.round(demiTrait); t <= Math.round(demiTrait); t++) {
            ecrirePixel(image, Math.round(cx + d), Math.round(cy + t), couleur);
            ecrirePixel(image, Math.round(cx + t), Math.round(cy + d), couleur);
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

// Marqueurs (centre + coins) d'une bande posée en y = dy (mm, page A4).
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

// Bande « à plat » : chaque marque est coloriée au centre de sa case — carré
// plein par défaut, ou croix (style: 'croix'). `papier` et `encre` simulent
// l'exposition de la photo (l'encre peut être du feutre rouge).
function zoneAPlat(marques, { papier = 255, encre = [0, 0, 0], echelle = ECHELLE, style = 'carre' } = {}) {
    const image = imageVierge(Math.round(ZONE.largeur * echelle), Math.round(ZONE.hauteur * echelle), papier);
    (marques || []).forEach(([groupe, valeur, ligne]) => {
        const z = caseDe(groupe, valeur, ligne);
        if (style === 'croix') {
            tracerCroix(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.42, 0.5 * echelle, encre);
        } else {
            colorierCarre(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.35, encre);
        }
    });
    return { image, marqueurs: marqueursZone(echelle) };
}

// Flou boîte 3×3 sur la luminance : imite la mise à l'échelle vidéo → canvas du
// kiosk (1280 px → 800 px), qui étale le filet imprimé d'un pixel environ.
function flou3x3(image) {
    const src = new Float32Array(image.width * image.height);
    for (let i = 0; i < src.length; i++) src[i] = image.data[i * 4];
    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            let s = 0;
            let n = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const yy = y + dy;
                    const xx = x + dx;
                    if (yy < 0 || yy >= image.height || xx < 0 || xx >= image.width) continue;
                    s += src[yy * image.width + xx];
                    n += 1;
                }
            }
            const i = (y * image.width + x) * 4;
            image.data[i] = s / n;
            image.data[i + 1] = s / n;
            image.data[i + 2] = s / n;
        }
    }
    return image;
}

// Bande « imprimée » réaliste : tous les filets noirs (0,45 mm) sont dessinés
// autour des cases comme sur la feuille sortie de l'imprimante, et les marques
// sont coloriées. `decalage` (mm) décale l'impression par rapport aux marqueurs
// ArUco — ce que produit un décalage d'impression ou une petite erreur
// d'homographie du détecteur.
function bandeFilets({ marques = MARQUES_REF, decalage = 0.5, flou = true } = {}) {
    const image = imageVierge(Math.round(ZONE.largeur * ECHELLE), Math.round(ZONE.hauteur * ECHELLE));
    const peindre = (x0, y0, x1, y1) => {
        for (let y = Math.round(y0); y <= Math.round(y1); y++) {
            for (let x = Math.round(x0); x <= Math.round(x1); x++) ecrirePixel(image, x, y, [0, 0, 0]);
        }
    };
    const e = 0.45 * ECHELLE;
    cases.forEach((z) => {
        const x0 = (z.x - z.cote / 2 + decalage) * ECHELLE;
        const y0 = (z.y - z.cote / 2 + decalage) * ECHELLE;
        const x1 = (z.x + z.cote / 2 + decalage) * ECHELLE;
        const y1 = (z.y + z.cote / 2 + decalage) * ECHELLE;
        peindre(x0 - e / 2, y0 - e / 2, x1 + e / 2, y0 + e / 2);
        peindre(x0 - e / 2, y1 - e / 2, x1 + e / 2, y1 + e / 2);
        peindre(x0 - e / 2, y0 - e / 2, x0 + e / 2, y1 + e / 2);
        peindre(x1 - e / 2, y0 - e / 2, x1 + e / 2, y1 + e / 2);
    });
    (marques || []).forEach(([groupe, valeur, ligne]) => {
        const z = caseDe(groupe, valeur, ligne);
        colorierCarre(image, (z.x + decalage) * ECHELLE, (z.y + decalage) * ECHELLE, z.cote * ECHELLE * 0.35);
    });
    if (flou) flou3x3(image);
    return { image, marqueurs: marqueursZone(ECHELLE) };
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

// Bande photographiée de biais : la bande (0..210 × 0..148,5 mm) est projetée
// sur le quadrilatère `quad` ; chaque pixel de l'image est ramené dans la
// bande par l'homographie inverse. Les marqueurs reçoivent leurs coins projetés.
function zoneEnPerspective(marques, quad, largeur, hauteur) {
    const coinsZone = [
        { x: 0, y: 0 }, { x: ZONE.largeur, y: 0 },
        { x: ZONE.largeur, y: ZONE.hauteur }, { x: 0, y: ZONE.hauteur }
    ];
    const versImage = homographie(coinsZone, quad);
    const versZone = homographie(quad, coinsZone);
    assert.ok(versImage && versZone, 'homographie de perspective invalide');

    const image = imageVierge(largeur, hauteur);
    const cochees = (marques || []).map(([groupe, valeur, ligne]) => caseDe(groupe, valeur, ligne));

    for (let y = 0; y < hauteur; y++) {
        for (let x = 0; x < largeur; x++) {
            const q = appliquerHomographie(versZone, { x, y });
            if (!q) continue;
            const dedans = cochees.some(z =>
                Math.abs(q.x - z.x) <= z.cote * 0.4 && Math.abs(q.y - z.y) <= z.cote * 0.4);
            if (!dedans) continue;
            ecrirePixel(image, x, y, [0, 0, 0]);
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
test('une bande compte 190 cases : 20 du numéro, 26 du temps et 4 exercices × 36', () => {
    const deGroupe = (groupe, ligne) => cases.filter(z => z.groupe === groupe
        && (ligne === undefined || z.ligne === ligne));
    const compte = (groupe, ligne) => deGroupe(groupe, ligne).length;
    const valeurs = (groupe, ligne) => deGroupe(groupe, ligne).map(z => z.valeur);

    assert.equal(compte('dizaine'), NB_CHIFFRES);
    assert.equal(compte('unite'), NB_CHIFFRES);
    assert.equal(compte('minute'), NB_CHIFFRES);
    assert.equal(compte('seconde-dizaine'), NB_DIZAINES_SEC);
    assert.equal(compte('seconde-unite'), NB_CHIFFRES);
    assert.equal(compte('reps-centaine'), NB_CENTAINES * LISTE.length);

    assert.equal(cases.length, 20 + 26 + LISTE.length * 36);
    assert.equal(cases.length, 190, '4 exercices par défaut : 190 cases');
    assert.equal(new Set(cases.map(z => z.index)).size, cases.length, 'chaque case a un index unique');

    for (let ligne = 0; ligne < LISTE.length; ligne++) {
        assert.equal(compte('niveau', ligne), NIVEAUX_FICHE.length);
        assert.equal(compte('reps-centaine', ligne), NB_CENTAINES);
        assert.equal(compte('reps-dizaine', ligne), NB_CHIFFRES);
        assert.equal(compte('reps-unite', ligne), NB_CHIFFRES);
        assert.equal(compte('norep', ligne), NB_CHIFFRES);
        assert.deepEqual(valeurs('niveau', ligne), [1, 2, 3, 4]);
        assert.deepEqual(valeurs('reps-centaine', ligne), [0, 1]);
        assert.deepEqual(valeurs('reps-dizaine', ligne), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        assert.deepEqual(valeurs('reps-unite', ligne), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        assert.deepEqual(valeurs('norep', ligne), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
    assert.deepEqual(valeurs('seconde-dizaine'), [0, 1, 2, 3, 4, 5]);

    // Plus aucune case « rôle » ni « mouvement » : la leçon porte ses exercices.
    assert.equal(cases.some(z => z.groupe === 'role' || z.groupe === 'mouvement'), false);
});

test('les cases d’une bande tiennent dans la bande et ne se chevauchent ni entre elles ni avec les marqueurs', () => {
    const rects = cases.map(z => ({
        nom: `${z.groupe}:${z.valeur}${z.ligne !== undefined ? '/' + z.ligne : ''}`,
        x1: z.x - z.cote / 2, x2: z.x + z.cote / 2,
        y1: z.y - z.cote / 2, y2: z.y + z.cote / 2
    })).concat(MARQUEURS_ZONE.map(m => ({
        nom: `marqueur ${m.id}`,
        x1: m.x - MARQUEUR_COTE / 2, x2: m.x + MARQUEUR_COTE / 2,
        y1: m.y - MARQUEUR_COTE / 2, y2: m.y + MARQUEUR_COTE / 2
    })));

    rects.forEach(r => {
        assert.ok(r.x1 >= 0 && r.y1 >= 0, `${r.nom} sort de la bande (haut/gauche)`);
        assert.ok(r.x2 <= ZONE.largeur && r.y2 <= ZONE.hauteur, `${r.nom} sort de la bande (bas/droite)`);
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

test('la page A4 porte 2 bandes empilées (la feuille se coupe en deux), sans débordement', () => {
    assert.equal(NB_ZONES, 2);
    assert.equal(ZONE.ys.length, 2);
    assert.equal(ZONE.hauteur * NB_ZONES, FICHE.hauteur, '2 × 148,5 = 297 mm');
    ZONE.ys.forEach((y, i) => {
        assert.ok(y >= 0 && y + ZONE.hauteur <= FICHE.hauteur, `bande ${i + 1} hors de la page`);
        if (i > 0) assert.ok(ZONE.ys[i - 1] + ZONE.hauteur <= y, `bande ${i + 1} chevauche la précédente`);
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

test('les quatre marqueurs de la bande sont distincts et placés dans les coins', () => {
    const ids = MARQUEURS_ZONE.map(m => m.id);
    assert.equal(new Set(ids).size, 4);
    ids.forEach(id => assert.ok(Number.isInteger(id) && id >= 0 && id <= 1023));

    const [hg, hd, bg, bd] = MARQUEURS_ZONE;
    assert.ok(hg.x < ZONE.largeur / 2 && hg.y < ZONE.hauteur / 2, 'haut-gauche');
    assert.ok(hd.x > ZONE.largeur / 2 && hd.y < ZONE.hauteur / 2, 'haut-droit');
    assert.ok(bg.x < ZONE.largeur / 2 && bg.y > ZONE.hauteur / 2, 'bas-gauche');
    assert.ok(bd.x > ZONE.largeur / 2 && bd.y > ZONE.hauteur / 2, 'bas-droit');
});

// ============================================================
// EXERCICES DE LA LEÇON (config.fiche)
// ============================================================
test('les exercices de la fiche suivent config.fiche.exercices (2 à 4, ordre donné)', () => {
    assert.deepEqual(LISTE.map(m => m.id),
        ['jumping-jack', 'mountain-climber', 'air-squat', 'lunges']);

    const cfg = construireConfigContratsDefaut();
    cfg.fiche.exercices = ['plank', 'air-squat'];
    assert.deepEqual(exercicesLecon(cfg).map(m => m.id), ['plank', 'air-squat']);

    // Id inconnu écarté ; au-delà de 4, on s'arrête à 4.
    cfg.fiche.exercices = ['plank', 'inexistant', 'burpees', 'crunch', 'push-up', 'superman'];
    assert.deepEqual(exercicesLecon(cfg).map(m => m.id), ['plank', 'burpees', 'crunch', 'push-up']);
    assert.equal(exercicesLecon(cfg).length, NB_EXERCICES_FICHE);

    // Sélection vide ou absente : les 4 premiers mouvements de l'athlète.
    cfg.fiche.exercices = [];
    assert.equal(exercicesLecon(cfg).length, 4);
    const sansFiche = construireConfigContratsDefaut();
    delete sansFiche.fiche;
    assert.equal(exercicesLecon(sansFiche).length, 4);
});

test('le champ temps suit config.fiche.temps (imprimé par défaut)', () => {
    assert.equal(tempsFiche(config), true);
    const cfg = construireConfigContratsDefaut();
    cfg.fiche.reps = 'cases';
    cfg.fiche.temps = false;
    assert.equal(tempsFiche(cfg), false);
    assert.equal(casesZone(cfg).some(z => z.groupe === 'minute' || z.groupe === 'seconde-dizaine'
        || z.groupe === 'seconde-unite'), false);
    assert.equal(casesZone(cfg).length, 20 + 4 * 36);
});

test('une leçon de 2 exercices : 2 lignes de cases, même géométrie que la ligne 0 de référence', () => {
    const cfg = construireConfigContratsDefaut();
    cfg.fiche.reps = 'cases';
    cfg.fiche.exercices = ['plank', 'burpees'];
    const sesCases = casesZone(cfg);
    assert.equal(sesCases.filter(z => z.ligne !== undefined).length, 2 * 36);
    assert.equal(sesCases.length, 20 + 26 + 2 * 36);
    const ligne0 = sesCases.find(z => z.groupe === 'niveau' && z.ligne === 0);
    const ligne0Ref = caseDe('niveau', 1, 0);
    assert.equal(ligne0.x, ligne0Ref.x);
    assert.equal(ligne0.y, ligne0Ref.y);
});

test('formaterTemps : « mmss » → « m:ss » (0 et vide restent vides)', () => {
    assert.equal(formaterTemps(435), '4:35');
    assert.equal(formaterTemps(400), '4:00');
    assert.equal(formaterTemps(35), '0:35');
    assert.equal(formaterTemps(959), '9:59');
    assert.equal(formaterTemps(0), '');
    assert.equal(formaterTemps(null), '');
});

// ============================================================
// HOMOGRAPHIE
// ============================================================
test('homographie : l’identité se comporte comme l’identité', () => {
    const points = [{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 210, y: 148.5 }, { x: 0, y: 148.5 }];
    const h = homographie(points, points);
    assert.ok(h);
    const essaye = { x: 123.4, y: 76.5 };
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
// SÉLECTION DE LA BANDE CADRÉE (identifiants répétés dans les 2 bandes)
// ============================================================
test('une seule bande visible : le quadruplet de marqueurs est retenu tel quel', () => {
    const choix = choisirQuadruplet(marqueursZone(ECHELLE));
    assert.ok(choix);
    assert.equal(choix.candidats, 1);
    const q = appliquerHomographie(choix.h, { x: ZONE.largeur / 2, y: ZONE.hauteur / 2 });
    assert.ok(Math.abs(q.x - ZONE.largeur / 2 * ECHELLE) < 1e-6);
    assert.ok(Math.abs(q.y - ZONE.hauteur / 2 * ECHELLE) < 1e-6);
});

test('les deux bandes entières visibles : lecture refusée (« plusieurs »), candidats ≥ 2', () => {
    // La page entière est dans l'image : les 8 marqueurs ont les mêmes
    // identifiants que s'il n'y avait qu'une bande.
    const marqueurs = [0, 1].flatMap(k => marqueursZone(ECHELLE, ZONE.ys[k]));
    const choix = choisirQuadruplet(marqueurs);
    assert.ok(choix);
    assert.ok(choix.candidats >= 2, `candidats = ${choix.candidats}`);

    const { image } = zoneAPlat(MARQUES_REF);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'plusieurs');
});

test('une bande cadrée avec les marqueurs du haut de la bande voisine reste lisible', () => {
    // Bande 1 complète + les deux marqueurs HAUT de la bande 2 visibles en bas
    // du cadre : aucun autre quadruplet cohérent ne doit être trouvé.
    const bande2Haut = marqueursZone(ECHELLE, ZONE.ys[1])
        .filter(m => m.id === MARQUEURS_ZONE[0].id || m.id === MARQUEURS_ZONE[1].id);
    const marqueurs = marqueursZone(ECHELLE).concat(bande2Haut);

    const { image } = zoneAPlat(MARQUES_REF);
    const hauteur = Math.round((ZONE.ys[1] + MARQUEURS_ZONE[0].y + MARQUEUR_COTE / 2) * ECHELLE);
    const grande = imageVierge(image.width, hauteur);
    grande.data.set(image.data);

    const r = lireFiche({ marqueurs, pixels: grande, config });
    assert.equal(r.ok, true, `motif inattendu : ${r.motif}`);
    assert.equal(r.candidats, 1);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

// ============================================================
// LECTURE D'UNE IMAGE
// ============================================================
test('lecture d’une bande droite : numéro 23, temps 4:35, trois exercices mesurés d’un coup', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
    assert.deepEqual(r.coches.lignes, [
        { niveau: 2, reps: 45, noRep: 3 },
        null,
        { niveau: 3, reps: 120, noRep: 0 },
        { niveau: 4, reps: 199, noRep: 9 }
    ]);
    assert.equal(r.cases.filter(c => c.cochee).length, MARQUES_REF.length);
});

test('une simple CROIX au feutre est lue comme une case coloriée', () => {
    // Cas réel : les élèves font une croix, pas un carré plein.
    const { image, marqueurs } = zoneAPlat(MARQUES_REF, { style: 'croix' });
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
    assert.equal(r.cases.filter(c => c.cochee).length, MARQUES_REF.length);
});

test('feutre rouge foncé accepté, rouge pâle ignoré (lecture en luminance)', () => {
    const rouge = zoneAPlat(MARQUES_REF, { encre: [255, 0, 0] });
    const r = lireFiche({ marqueurs: rouge.marqueurs, pixels: rouge.image, config });
    assert.equal(r.ok, true, `rouge foncé : motif ${r.motif}`);
    assert.equal(r.code, '23');
    assert.deepEqual(r.validations, VALIDATIONS_REF);

    const pale = zoneAPlat(MARQUES_REF, { encre: [255, 150, 150] });
    const r2 = lireFiche({ marqueurs: pale.marqueurs, pixels: pale.image, config });
    assert.equal(r2.ok, false, 'un rouge pâle ne doit pas être compté comme coché');
    assert.equal(r2.motif, 'numero');
});

test('photo sombre (papier grisé) : le seuil suit l’exposition, aucune case lue de travers', () => {
    // Papier à 140 (sous un seuil absolu de 150 !), encre à 40 : la médiane
    // des cases (le papier) ramène le seuil à 84 → seules les vraies coches passent.
    const { image, marqueurs } = zoneAPlat(MARQUES_REF, { papier: 140, encre: [40, 40, 40] });
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
    assert.equal(r.cases.filter(c => c.cochee).length, MARQUES_REF.length);
});

test('la même bande tournée d’un quart de tour donne exactement le même résultat', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    const { image: tournee, transformation } = quartDeTour(image);
    const marqueursTournes = marqueurs.map(m => ({
        id: m.id,
        corners: m.corners.map(c => transformation(c))
    }));

    const r = lireFiche({ marqueurs: marqueursTournes, pixels: tournee, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('la bande photographiée de biais (perspective) reste lisible', () => {
    const quad = [
        { x: 110, y: 90 }, { x: 830, y: 60 },
        { x: 900, y: 540 }, { x: 40, y: 580 }
    ];
    const { image, marqueurs } = zoneEnPerspective(MARQUES_REF, quad, 960, 640);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('une trace isolée dans une case ne la coche pas (fraction de points sombres)', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    // Un point de feutre (1 mm) dans un coin de la case N1 de la 1re ligne.
    const z = caseDe('niveau', 1, 0);
    colorierCarre(image, (z.x + 1.6) * ECHELLE, (z.y + 1.6) * ECHELLE, 0.5 * ECHELLE);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.cases.filter(c => c.cochee).length, MARQUES_REF.length);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('filets imprimés + léger décalage : aucune case vide n’est lue cochée', () => {
    // Faux vert intermittent observé sur le kiosk : avec l'ancien échantillon
    // central (0,72), le filet imprimé noir de 0,45 mm entrait dans la zone lue
    // dès 0,4 mm de décalage d'impression/homographie (80 cases vides lues
    // cochées). À 0,52, la marge au filet est de ~0,98 mm : seules les cases
    // réellement coloriées sont cochées, et le code reste lisible.
    [0, 0.3, 0.6].forEach((decalage) => {
        const { image, marqueurs } = bandeFilets({ decalage });
        const r = lireFiche({ marqueurs, pixels: image, config });
        assert.equal(r.ok, true, `décalage ${decalage} mm : motif ${r.motif}`);
        assert.equal(r.code, '23');
        assert.equal(r.temps, 435);
        assert.deepEqual(r.validations, VALIDATIONS_REF);
        const cochees = r.cases.filter(c => c.cochee);
        assert.equal(cochees.length, MARQUES_REF.length,
            `décalage ${decalage} mm : ${cochees.length} cases cochées au lieu de ${MARQUES_REF.length}`);
    });
});

// ============================================================
// REJETS EXPLICITES
// ============================================================
test('deux cases de niveau sur la même ligne : refus « ligne » (champ niveau)', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF.concat([['niveau', 1, 0]]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'ligne');
    assert.equal(r.ligne, 1);
    assert.equal(r.champ, 'niveau');
});

test('deux chiffres dans la même colonne de répétitions : refus « ligne » (champ reps)', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF.concat([['reps-dizaine', 7, 0]]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'ligne');
    assert.equal(r.ligne, 1);
    assert.equal(r.champ, 'reps');
});

test('deux cases de NO REP sur la même ligne : refus « ligne » (champ norep)', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF.concat([['norep', 5, 0]]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'ligne');
    assert.equal(r.ligne, 1);
    assert.equal(r.champ, 'norep');
});

test('une ligne remplie sans niveau : refus « niveau » avec le numéro de l’exercice', () => {
    const sansNiveau = MARQUES_REF.filter(m => !(m[0] === 'niveau' && m[2] === 2));
    const { image, marqueurs } = zoneAPlat(sansNiveau);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'niveau');
    assert.equal(r.ligne, 3);
});

test('aucune ligne remplie : refus « aucune »', () => {
    const { image, marqueurs } = zoneAPlat([
        ['dizaine', 2], ['unite', 3],
        ['minute', 4], ['seconde-dizaine', 3], ['seconde-unite', 5]
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'aucune');
});

test('aucune case cochée dans une rangée du numéro : refus explicite "numero"', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF.filter(m => m[0] !== 'unite'));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('le numéro 00 est refusé (aucun élève n’a le numéro 0)', () => {
    const { image, marqueurs } = zoneAPlat([
        ['dizaine', 0], ['unite', 0], ['niveau', 1, 0]
    ]);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'numero');
});

test('deux cases sur la même rangée de temps : refus « temps »', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF.concat([['minute', 3]]));
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'temps');
});

test('temps non colorié : la fiche est lue sans temps', () => {
    const sansTemps = MARQUES_REF.filter(m => !['minute', 'seconde-dizaine', 'seconde-unite'].includes(m[0]));
    const { image, marqueurs } = zoneAPlat(sansTemps);
    const r = lireFiche({ marqueurs, pixels: image, config });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.temps, null);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('leçon sans champ temps : les cases de temps ne sont pas lues', () => {
    const cfg = construireConfigContratsDefaut();
    cfg.fiche.reps = 'cases';
    cfg.fiche.temps = false;
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    const r = lireFiche({ marqueurs, pixels: image, config: cfg });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.temps, null);
    assert.equal(r.cases.some(z => z.groupe === 'minute'), false);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('un marqueur manquant (cadrage incomplet) : refus « cadrage »', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    const r = lireFiche({ marqueurs: marqueurs.slice(0, 3), pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'cadrage');
});

test('decrireFiche : récapitulatif lisible (« EX 1 N2 · 45 reps · 3 NO REP … · 4:35 »)', () => {
    const { image, marqueurs } = zoneAPlat(MARQUES_REF);
    const r = lireFiche({ marqueurs, pixels: image, config });
    const d = decrireFiche(r, config);
    assert.equal(d.code, '23');
    assert.equal(d.nombre, 3);
    assert.equal(d.temps, 435);
    assert.equal(d.tempsTexte, '4:35');
    assert.deepEqual(d.lignes.map(l => l.texte), [
        'EX 1 N2 · 45 reps · 3 NO REP',
        'EX 3 N3 · 120 reps · 0 NO REP',
        'EX 4 N4 · 199 reps · 9 NO REP'
    ]);
    assert.equal(d.resume,
        'EX 1 N2 · 45 reps · 3 NO REP · EX 3 N3 · 120 reps · 0 NO REP'
        + ' · EX 4 N4 · 199 reps · 9 NO REP · 4:35');
    assert.deepEqual(d.lignes.map(l => l.mouvement), ['Jumping Jack', 'Air Squat', 'Lunges']);
    assert.deepEqual(d.lignes.map(l => l.exercice), [1, 3, 4]);
    assert.deepEqual(d.lignes.map(l => l.reps), [45, 120, 199]);
    assert.deepEqual(d.lignes.map(l => l.noRep), [3, 0, 9]);
    assert.equal(decrireFiche({ ok: false, motif: 'ligne' }, config), null);

    // Singulier sur 1 répétition, et pas de temps lu.
    const seule = zoneAPlat([['dizaine', 1], ['unite', 2], ['niveau', 1, 0], ['reps-unite', 1, 0]]);
    const r1 = lireFiche({ marqueurs: seule.marqueurs, pixels: seule.image, config });
    const d1 = decrireFiche(r1, config);
    assert.equal(d1.resume, 'EX 1 N1 · 1 rep · 0 NO REP');
    assert.equal(d1.temps, null);
    assert.equal(d1.tempsTexte, '');
});

// ============================================================
// IMPRIMÉ
// ============================================================
test('genererFicheSvg : A4 exact, 2 bandes, marqueurs, cases et libellés de la config', () => {
    const svg = genererFicheSvg({ config });

    assert.match(svg, /^<svg[^>]+width="210mm" height="297mm"/);
    assert.match(svg, /viewBox="0 0 210 297"/);
    assert.ok(svg.endsWith('</svg>'));

    // Deux bandes traduites (une <g> par bande, à son ordonnée sur la page).
    ZONE.ys.forEach(y => {
        assert.ok(svg.includes(`<g transform="translate(0 ${y.toFixed(2)})">`), `bande à y=${y} absente`);
    });

    // 4 marqueurs ArUco par bande.
    assert.equal((svg.match(/<g fill="#000000">/g) || []).length, MARQUEURS_ZONE.length * NB_ZONES);

    // Une case imprimée par case de bande (190 × 2).
    assert.equal((svg.match(/fill="none" stroke="#000000" stroke-width="0.45"/g) || []).length,
        cases.length * NB_ZONES);

    // Libellés structurants, présents dans chaque bande.
    ['CROSS TRAINING · SÉQUENCE 1', 'MON NUMÉRO', 'MON TEMPS', 'DIZAINE', 'UNITÉ',
        'MINUTES', 'SEC. DIZ.', 'SEC. UNIT.', 'NIVEAU', 'EXERCICE', 'NO REP (0 à 9)']
        .forEach(txt => assert.equal(svg.split(txt).length - 1, NB_ZONES, `libellé ${txt}`));

    // Chaque exercice de la leçon est imprimé dans chaque bande.
    LISTE.forEach((m, i) => {
        const ligne = `${i + 1}. ${m.label}`;
        assert.equal(svg.split(ligne).length - 1, NB_ZONES, `exercice ${i + 1} absent`);
    });

    // En-têtes de niveaux : une par ligne d'exercice et par bande.
    ['>N1<', '>N2<', '>N3<', '>N4<'].forEach(txt => {
        assert.equal(svg.split(txt).length - 1, LISTE.length * NB_ZONES, `en-tête ${txt}`);
    });
});

test('genererFicheSvg sans libellés : « EX 1 … EX 4 » seulement', () => {
    const svg = genererFicheSvg({ config, libelles: false });
    assert.equal(svg.includes('Jumping Jack'), false);
    assert.equal(svg.split('>EX 1<').length - 1, NB_ZONES);
    assert.equal(svg.split('>EX 4<').length - 1, NB_ZONES);
    assert.equal(svg.includes('>EX 5<'), false);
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

test('genererFicheSvg : leçon de 2 exercices sans temps → ni bloc temps ni cases de temps', () => {
    const cfg = construireConfigContratsDefaut();
    cfg.fiche.temps = false;
    cfg.fiche.exercices = ['plank', 'burpees'];
    const svg = genererFicheSvg({ config: cfg });
    assert.equal(svg.includes('MON TEMPS'), false);
    assert.equal(svg.split('>2. Burpees<').length - 1, NB_ZONES);
    assert.equal(svg.includes('>EX 3<'), false);
    assert.equal((svg.match(/stroke-width="0.45"/g) || []).length, casesZone(cfg).length * NB_ZONES);
});

// ============================================================
// BOUT EN BOUT : IMPRIMÉ → DÉTECTEUR ArUco → LECTURE DE LA BANDE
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

// Marqueurs « imprimés » : cellules ArUco remplies comme le fait le SVG, et
// cases coloriées comme le ferait l'athlète.
// `bandes` : indices des bandes de la page (0..1) dont on dessine les marqueurs.
function imageImprimee(marques, { echelle = 4, bandes = [0], page = false } = {}) {
    const largeur = Math.round(ZONE.largeur * echelle);
    const hauteur = Math.round((page ? FICHE.hauteur : ZONE.hauteur) * echelle);
    const image = imageVierge(largeur, hauteur);

    bandes.forEach((k) => {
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
                        for (let x = xa; x < xb; x++) ecrirePixel(image, x, y, [0, 0, 0]);
                    }
                }
            }
        });
    });

    if (!page) {
        (marques || []).forEach(([groupe, valeur, ligne]) => {
            const z = caseDe(groupe, valeur, ligne);
            colorierCarre(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.4);
        });
    }
    return image;
}

test('bout en bout : les marqueurs imprimés sont décodés par js-aruco, puis la bande est lue', () => {
    // 4 px/mm : tirage net ; 3 px/mm ≈ l'image réelle du kiosk (640 px de
    // large pour une bande de 210 mm → marqueurs de 48 px, cases de 15 px).
    [4, 3].forEach((echelle) => {
        const image = imageImprimee(MARQUES_REF, { echelle });
        const detectes = new AR.Detector().detect(image);

        // Array.from : les tableaux du contexte vm n'ont pas le prototype du test.
        const ids = Array.from(detectes, m => m.id).sort((a, b) => a - b);
        assert.deepEqual(ids, MARQUEURS_ZONE.map(m => m.id).sort((a, b) => a - b),
            `marqueurs non détectés à ${echelle} px/mm`);

        const r = lireFiche({ marqueurs: detectes, pixels: image, config });
        assert.equal(r.ok, true, `motif à ${echelle} px/mm : ${r.motif}`);
        assert.equal(r.code, '23');
        assert.equal(r.temps, 435);
        assert.deepEqual(r.validations, VALIDATIONS_REF);
    });
});

test('bout en bout : la page imprimée (2 bandes = 8 marqueurs) est détectée puis refusée comme ambiguë', () => {
    const image = imageImprimee(null, { echelle: 3, bandes: [0, 1], page: true });
    const detectes = Array.from(new AR.Detector().detect(image));

    // Les 8 marqueurs de la page (4 identifiants × 2 bandes) sont vus.
    const parId = id => detectes.filter(m => m.id === id).length;
    MARQUEURS_ZONE.forEach((m) => {
        assert.equal(parId(m.id), NB_ZONES, `marqueur ${m.id} : 2 exemplaires attendus`);
    });

    const r = lireFiche({ marqueurs: detectes, pixels: image, config });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'plusieurs');
});

// ============================================================
// REP ÉCRITS À LA MAIN (DÉFAUT) : 3 CASES PAR LIGNE + BANDE DE RÉFÉRENCE
// ============================================================
// La fiche par défaut passe le champ REP à l'écriture manuscrite : trois
// cases de 10 mm par exercice (centaines, dizaines, unités) et, en bas de
// bande, dix cases de référence où l'élève repasse les modèles gris 0..9.
// Cadres et modèles sont en gris clair (GRIS_CADRE) : au seuillage d'encre
// (RATIO_ENCRE), seule l'encre sombre de l'élève est lue (feutre, stylo, crayon).
const configEcrit = construireConfigContratsDefaut(); // reps: 'ecrit' par défaut
const CASES_ECRITES = casesEcrites(configEcrit);
const CASES_COCHEES = casesZone(configEcrit);

function caseEcrit(groupe, cle) {
    const z = CASES_ECRITES.find(c => c.groupe === groupe
        && (groupe === 'reference' ? c.valeur === cle : c.ligne === cle[0] && c.position === cle[1]));
    assert.ok(z, `case écrite inconnue : ${groupe} ${JSON.stringify(cle)}`);
    return z;
}

function caseCochee(groupe, valeur, ligne) {
    const z = CASES_COCHEES.find(c => c.groupe === groupe && c.valeur === valeur
        && (ligne === undefined || c.ligne === ligne));
    assert.ok(z, `case à cocher inconnue : ${groupe}:${valeur}`);
    return z;
}

// Écrit un chiffre « au feutre » dans une case écrite : les polylignes du
// modèle, épaissies (rayon en mm), à 78 % du côté de la case. `couleur` sert à
// simuler le gris clair de l'imprimé (modèle non repassé) ou un feutre choisi.
function tracerChiffre(image, chiffre, z, { couleur = [0, 0, 0], echelle = ECHELLE, rayon = 0.55 } = {}) {
    const traces = TRACES_CHIFFRES[chiffre];
    const cote = z.cote * 0.78;
    const poser = (xmm, ymm) => {
        const cx = Math.round(xmm * echelle);
        const cy = Math.round(ymm * echelle);
        const r = rayon * echelle;
        for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
            for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
                if (dx * dx + dy * dy > r * r) continue;
                ecrirePixel(image, cx + dx, cy + dy, couleur);
            }
        }
    };
    traces.forEach((poly) => {
        for (let k = 0; k + 1 < poly.length; k++) {
            const [ax, ay] = poly[k];
            const [bx, by] = poly[k + 1];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * cote / 0.3));
            for (let i = 0; i <= n; i++) {
                const t = i / n;
                poser(z.x + ((ax + (bx - ax) * t) - 0.5) * cote,
                    z.y + ((ay + (by - ay) * t) - 0.5) * cote);
            }
        }
    });
}

// Le cas de référence en mode écrit : mêmes coches que MARQUES_REF (numéro 23,
// temps 4:35, niveaux et NO REP) ; les REP sont ÉCRITS : 45, (ligne vide),
// 120, 199. Par défaut les dix chiffres 0..9 sont écrits dans la bande de
// référence ; `grise` les laisse en modèle gris seul (non repassé).
const COCHES_ECRIT = [
    ['dizaine', 2], ['unite', 3],
    ['minute', 4], ['seconde-dizaine', 3], ['seconde-unite', 5],
    ['niveau', 2, 0], ['norep', 3, 0],
    ['niveau', 3, 2],
    ['niveau', 4, 3], ['norep', 9, 3]
];
const REPS_ECRITES_REF = { 0: [null, 4, 5], 2: [1, 2, 0], 3: [1, 9, 9] };

function zoneEcrit({ coches = COCHES_ECRIT, reps = REPS_ECRITES_REF,
    reference = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], grise = [], encre = [0, 0, 0],
    echelle = ECHELLE } = {}) {
    const image = imageVierge(Math.round(ZONE.largeur * echelle), Math.round(ZONE.hauteur * echelle));
    coches.forEach(([groupe, valeur, ligne]) => {
        const z = caseCochee(groupe, valeur, ligne);
        colorierCarre(image, z.x * echelle, z.y * echelle, z.cote * echelle * 0.35, encre);
    });
    reference.forEach((chiffre) => {
        tracerChiffre(image, chiffre, caseEcrit('reference', chiffre), { couleur: encre, echelle });
    });
    grise.forEach((chiffre) => {
        tracerChiffre(image, chiffre, caseEcrit('reference', chiffre), { couleur: [190, 190, 190], echelle });
    });
    Object.entries(reps).forEach(([ligne, chiffres]) => {
        chiffres.forEach((chiffre, position) => {
            if (chiffre === null || chiffre === undefined) return;
            tracerChiffre(image, chiffre, caseEcrit('reps-ecrit', [Number(ligne), position]),
                { couleur: encre, echelle });
        });
    });
    return { image, marqueurs: marqueursZone(echelle) };
}

test('REP écrits : géométrie — 3 cases de 10 mm par ligne + bande de référence de 10 cases', () => {
    assert.equal(repsEcrits(configEcrit), true, 'le mode « écrit » est le défaut');
    assert.equal(repsEcrits(config), false, 'le mode « cases » reste disponible');

    // Plus aucune case REP à cocher : 20 (numéro) + 26 (temps) + 4 × 14 (niveau + NO REP).
    assert.equal(CASES_COCHEES.length, 20 + 26 + 4 * 14);
    assert.equal(CASES_COCHEES.some(z => String(z.groupe).startsWith('reps-')), false);
    assert.equal(casesZone(config).length, 190, 'le mode « cases » garde ses 190 cases');
    assert.equal(casesEcrites(config).length, 0, 'mode « cases » : aucune case écrite');

    // 3 cases par exercice de la leçon, puis les dix chiffres de référence.
    const reps = CASES_ECRITES.filter(z => z.groupe === 'reps-ecrit');
    const reference = CASES_ECRITES.filter(z => z.groupe === 'reference');
    assert.equal(reps.length, LISTE.length * 3);
    assert.equal(reference.length, BANDE_REFERENCE.nb);
    assert.deepEqual(reference.map(z => z.valeur), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    reps.forEach((z) => {
        assert.equal(z.cote, REP_ECRITES.cote);
        assert.ok(z.cote >= 8 && z.cote <= 10, 'case « peigne » de 8 à 10 mm');
        assert.ok([0, 1, 2].includes(z.position));
    });
    reference.forEach((z) => assert.equal(z.cote, BANDE_REFERENCE.cote));

    // Le mode écrit ne dépend pas du nombre d'exercices de la leçon.
    const cfg2 = construireConfigContratsDefaut();
    cfg2.fiche.exercices = ['plank', 'burpees'];
    assert.equal(casesEcrites(cfg2).filter(z => z.groupe === 'reps-ecrit').length, 2 * 3);
});

test('REP écrits : toutes les cases (cochées + écrites) tiennent dans la bande sans se chevaucher', () => {
    const rects = CASES_COCHEES.concat(CASES_ECRITES).map(z => ({
        nom: `${z.groupe}:${z.valeur ?? z.position}${z.ligne !== undefined ? '/' + z.ligne : ''}`,
        x1: z.x - z.cote / 2, x2: z.x + z.cote / 2,
        y1: z.y - z.cote / 2, y2: z.y + z.cote / 2
    })).concat(MARQUEURS_ZONE.map(m => ({
        nom: `marqueur ${m.id}`,
        x1: m.x - MARQUEUR_COTE / 2, x2: m.x + MARQUEUR_COTE / 2,
        y1: m.y - MARQUEUR_COTE / 2, y2: m.y + MARQUEUR_COTE / 2
    })));

    rects.forEach(r => {
        assert.ok(r.x1 >= 0 && r.y1 >= 0, `${r.nom} sort de la bande (haut/gauche)`);
        assert.ok(r.x2 <= ZONE.largeur && r.y2 <= ZONE.hauteur, `${r.nom} sort de la bande (bas/droite)`);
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

test('lecture REP écrites : la bande de référence de l’élève sert de gabarits, mesures lues', () => {
    const { image, marqueurs } = zoneEcrit();
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.equal(r.code, '23');
    assert.equal(r.temps, 435);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
    assert.deepEqual(r.ecrit.reference.prises, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(r.ecrit.reference.manquantes, []);
    assert.deepEqual(r.ecrit.doutes, [], 'aucun doute : les chiffres sont ceux de l’élève');

    // Les trois chiffres reconnus de chaque ligne (null = case centaines vide).
    assert.deepEqual(r.ecrit.lignes[0].chiffres.map(c => c.chiffre), [null, 4, 5]);
    assert.deepEqual(r.ecrit.lignes[1], null, 'ligne laissée vide = exercice non réalisé');
    assert.deepEqual(r.ecrit.lignes[2].chiffres.map(c => c.chiffre), [1, 2, 0]);
    assert.deepEqual(r.ecrit.lignes[3].chiffres.map(c => c.chiffre), [1, 9, 9]);
    assert.deepEqual(r.coches.lignes.map(l => (l ? l.reps : null)), [45, null, 120, 199]);

    // Le mode « cases » ne rend aucun détail d'écriture.
    const cases = zoneAPlat(MARQUES_REF);
    const r2 = lireFiche({ marqueurs: cases.marqueurs, pixels: cases.image, config });
    assert.equal(r2.ok, true);
    assert.equal(r2.ecrit, null);
});

test('sans bande de référence écrite, les modèles imprimés prennent le relais', () => {
    const { image, marqueurs } = zoneEcrit({ reference: [] });
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.deepEqual(r.ecrit.reference.prises, []);
    assert.deepEqual(r.ecrit.reference.manquantes, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(r.validations, VALIDATIONS_REF);

    // Bande partielle : seuls les chiffres manquants viennent des modèles.
    const partielle = zoneEcrit({ reference: [1, 4, 5, 9] });
    const r2 = lireFiche({ marqueurs: partielle.marqueurs, pixels: partielle.image, config: configEcrit });
    assert.equal(r2.ok, true, `motif : ${r2.motif}`);
    assert.deepEqual(r2.ecrit.reference.prises, [1, 4, 5, 9]);
    assert.deepEqual(r2.ecrit.reference.manquantes, [0, 2, 3, 6, 7, 8]);
    assert.deepEqual(r2.validations, VALIDATIONS_REF);
});

test('gris clair ignoré : cadre et modèles non repassés ne comptent pas comme encre', () => {
    // Bande de référence laissée en modèles gris (aucun repassage au feutre).
    const { image, marqueurs } = zoneEcrit({ reference: [], grise: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.deepEqual(r.ecrit.reference.prises, [], 'un modèle gris n’est pas un chiffre écrit');
    assert.deepEqual(r.validations, VALIDATIONS_REF);
});

test('écriture au crayon (gris 120) lue comme le feutre, sans confondre le gris clair imprimé', () => {
    // Repère RATIO_ENCRE = 0,55 : le crayon (120 sur papier 255, soit 47 %)
    // passe ; le gris clair imprimé (190, soit 75 %) non — c'est la marge qui
    // manquait à 0,45, où le crayon n'était jamais lu.
    const { image, marqueurs } = zoneEcrit({ encre: [120, 120, 120] });
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.deepEqual(r.ecrit.reference.prises, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(r.validations, VALIDATIONS_REF);
    assert.deepEqual(r.ecrit.doutes, []);
});

test('une centaine écrite 2 est ramenée à 0/1 et signalée « centaine impossible »', () => {
    const { image, marqueurs } = zoneEcrit({
        reps: { 0: [2, 4, 5], 2: [1, 2, 0], 3: [1, 9, 9] }
    });
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);

    // Seuls 0 et 1 sont possibles pour les centaines (REP ≤ 199).
    const centaine = r.ecrit.lignes[0].chiffres[0];
    assert.ok([0, 1].includes(centaine.chiffre), `centaine retenue : ${centaine.chiffre}`);
    assert.equal(centaine.doute, true);
    assert.ok(r.ecrit.doutes.some(d => d.includes('EX 1') && d.includes('centaine impossible')),
        `doutes : ${JSON.stringify(r.ecrit.doutes)}`);

    // La valeur reste dans les bornes et les autres chiffres sont intacts.
    assert.ok([45, 145].includes(r.validations[0].reps));
    assert.equal(r.validations[1].reps, 120);
    assert.equal(r.validations[2].reps, 199);

    // Les doutes remontent au récapitulatif de l'écran de vérification.
    const d = decrireFiche(r, configEcrit);
    assert.deepEqual(d.doutes, r.ecrit.doutes);
    assert.equal(d.lignes[0].reps, r.validations[0].reps);
});

test('ligne sans niveau mais avec des chiffres écrits : refus « niveau », comme en mode cases', () => {
    const coches = COCHES_ECRIT.filter(m => !(m[0] === 'niveau' && m[2] === 2));
    const { image, marqueurs } = zoneEcrit({ coches });
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, false);
    assert.equal(r.motif, 'niveau');
    assert.equal(r.ligne, 3);
});

test('imprimé REP écrits : cadres et modèles en GRIS CLAIR, plus de cases REP noires', () => {
    const svg = genererFicheSvg({ config: configEcrit });

    // Cases à cocher noires : celles de casesZone (20 + 26 + 4 × 14), par bande.
    assert.equal((svg.match(/fill="none" stroke="#000000" stroke-width="0.45"/g) || []).length,
        CASES_COCHEES.length * NB_ZONES);
    // Cadres gris des cases écrites : 3 par ligne + les 10 cases de référence.
    assert.equal((svg.match(new RegExp(`stroke="${GRIS_CADRE}" stroke-width="0.35"`, 'g')) || []).length,
        CASES_ECRITES.length * NB_ZONES);
    // Modèles gris : un tracé 0..9 par case de référence, dans chaque bande.
    assert.equal((svg.match(new RegExp(`stroke="${GRIS_CADRE}" stroke-width="0.5"`, 'g')) || []).length,
        BANDE_REFERENCE.nb * NB_ZONES);

    // Libellés propres au mode écrit.
    ['REP ÉCRITS (C · D · U)', 'REP au feutre noir', 'MES CHIFFRES'].forEach((txt) => {
        assert.equal(svg.split(txt).length - 1, NB_ZONES, `libellé ${txt}`);
    });
    ['CENT.', 'DIZ.', 'UNIT.'].forEach((txt) => {
        assert.equal(svg.split(`>${txt}<`).length - 1, LISTE.length * NB_ZONES, `libellé ${txt}`);
    });
    // La bande de référence est numérotée 0..9 sous les cases, dans chaque bande.
    const chiffres = svg.split(`y="${BANDE_REFERENCE.chiffreY.toFixed(2)}"`);
    assert.equal(chiffres.length - 1, BANDE_REFERENCE.nb * NB_ZONES);

    // Plus de colonnes « REP (centaines · dizaines · unités) » à cocher.
    assert.equal(svg.includes('REP (centaines · dizaines · unités)'), false);

    // Le mode « cases » garde son imprimé d'origine (aucun cadre gris).
    const svgCases = genererFicheSvg({ config });
    assert.equal(svgCases.includes(GRIS_CADRE), false);
    assert.ok(svgCases.includes('REP (centaines · dizaines · unités)'));
});

test('signatureLecture : stable malgré un chiffre écrit différent, change avec la structure', () => {
    const lire = (options) => {
        const { image, marqueurs } = zoneEcrit(options);
        return lireFiche({ marqueurs, pixels: image, config: configEcrit });
    };
    const base = lire({ reps: REPS_ECRITES_REF });
    // Même fiche, mais un autre chiffre écrit dans la case des dizaines de l'EX 1
    // (4 → 9) : la valeur des chiffres n'entre pas dans la signature.
    const autreChiffre = lire({ reps: { ...REPS_ECRITES_REF, 0: [null, 9, 5] } });
    assert.equal(base.ok, true, `motif : ${base.motif}`);
    assert.equal(autreChiffre.ok, true, `motif : ${autreChiffre.motif}`);
    assert.notEqual(base.validations[0].reps, autreChiffre.validations[0].reps,
        'la valeur lue a bien changé');
    assert.equal(signatureLecture(base), signatureLecture(autreChiffre));
    assert.equal(signatureLecture(base),
        '23|435|jumping-jack:2:.XX:3|air-squat:3:XXX:0|lunges:4:XXX:9');

    // Une structure différente (ici un NO REP de 8 au lieu de 9) change la signature.
    const coches = COCHES_ECRIT.map(([groupe, valeur, ligne]) =>
        (groupe === 'norep' && valeur === 9 ? ['norep', 8, ligne] : [groupe, valeur, ligne]));
    const autreStructure = lire({ coches });
    assert.equal(autreStructure.ok, true, `motif : ${autreStructure.motif}`);
    assert.notEqual(signatureLecture(autreStructure), signatureLecture(base));

    // Lecture refusée ou absente : aucune signature.
    assert.equal(signatureLecture({ ok: false, motif: 'ligne' }), '');
    assert.equal(signatureLecture(null), '');
});











// ============================================================
// GRILLE D'ÉCHANTILLONNAGE ADAPTATIVE DES CASES ÉCRITES
// ============================================================
test('coteEchantillon : ~1 point par pixel de la case, borné à 20–56', () => {
    // Homographie d'une bande « à plat » : mm → px par une simple échelle.
    const echelle = (pxParMm) => [pxParMm, 0, 0, 0, pxParMm, 0, 0, 0, 1];
    const zone = { x: 50, y: 50, cote: 10 };

    // 3,8 px/mm (canvas 800 px du kiosk) : case de 38 px → 0,84 × 38 + 1 = 33.
    assert.equal(coteEchantillon(zone, echelle(3.8)), 33);
    // 6,1 px/mm (image native 1280) : case de 61 px → 52.
    assert.equal(coteEchantillon(zone, echelle(6.1)), 52);
    // Case minuscule (image 640 px, bande lointaine) : plancher.
    assert.equal(coteEchantillon(zone, echelle(1)), GRILLE_ECRITE_MIN);
    // Case énorme (photo rapprochée) : plafond.
    assert.equal(coteEchantillon(zone, echelle(12)), GRILLE_ECRITE_MAX);
    // Homographie inutilisable : plancher, jamais de plantage.
    assert.equal(coteEchantillon(zone, null), GRILLE_ECRITE_MIN);
});

test('résolutions différentes, même lecture : case de 30 px (3 px/mm) comme de 61 px (6,1 px/mm)', () => {
    [3, 6.1].forEach((echelle) => {
        const { image, marqueurs } = zoneEcrit({ echelle });
        const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
        assert.equal(r.ok, true, `${echelle} px/mm : motif ${r.motif}`);
        assert.deepEqual(r.validations, VALIDATIONS_REF);
        assert.deepEqual(r.ecrit.doutes, [], `${echelle} px/mm : doutes inattendus`);
    });
});


// ============================================================
// SEUIL D'ENCRE LOCAL À CHAQUE CASE ÉCRITE
// ============================================================
// Éclairement en dégradé : `haut` en haut de l'image, `bas` en bas.
function assombrir(image, haut, bas) {
    for (let y = 0; y < image.height; y++) {
        const k = haut + (bas - haut) * (y / Math.max(1, image.height - 1));
        for (let x = 0; x < image.width; x++) {
            const i = (y * image.width + x) * 4;
            image.data[i] *= k;
            image.data[i + 1] *= k;
            image.data[i + 2] *= k;
        }
    }
    return image;
}

test('ombre forte en bas de bande : le seuil LOCAL garde les modèles gris hors de l’encre', () => {
    // Bande de référence laissée en modèles gris (aucun repassage au feutre),
    // et le bas de la bande reçoit 45 % de lumière en moins. Un seuil d'encre
    // GLOBAL (médiane des cases à cocher, en haut de la bande : ~230 × 0,55
    // ≈ 126) tombait AU-DESSUS du gris imprimé dans l'ombre (~114) : les
    // modèles non repassés passaient pour de l'encre et devenaient gabarits.
    // Le seuil local (90e centile de la case) suit l'éclairage de la case.
    const { image, marqueurs } = zoneEcrit({
        reference: [], grise: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    });
    assombrir(image, 1, 0.55);
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    assert.deepEqual(r.ecrit.reference.prises, [], 'aucun modèle gris compté comme écrit');
    assert.deepEqual(r.ecrit.reference.manquantes, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(r.validations, VALIDATIONS_REF, 'les REP au feutre restent lus');
    assert.deepEqual(r.ecrit.doutes, []);
});

test('poussières isolées dans une case vide : aucun chiffre n’y est lu', () => {
    // 25 points de 1 px espacés dans la case des centaines (vide) de l'EX 1 :
    // sans le nettoyage des points isolés, ils suffisaient à dépasser le
    // minimum d'encre (2 % de la grille) et la case passait pour écrite.
    const { image, marqueurs } = zoneEcrit();
    const z = caseEcrit('reps-ecrit', [0, 0]);
    let poses = 0;
    for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
            const x = Math.round((z.x + i * 1.7) * ECHELLE);
            const y = Math.round((z.y + j * 1.7) * ECHELLE);
            ecrirePixel(image, x, y, [0, 0, 0]);
            poses += 1;
        }
    }
    assert.equal(poses, 25);
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
    assert.equal(r.ok, true, `motif : ${r.motif}`);
    const centaine = r.ecrit.lignes[0].chiffres[0];
    assert.equal(centaine.vide, true, 'une case couverte de poussière reste vide');
    assert.deepEqual(r.validations, VALIDATIONS_REF, 'les autres chiffres restent justes');
});


// ============================================================
// DIAGNOSTIC OPT-IN DES CHIFFRES ÉCRITS (fixtures réelles)
// ============================================================
test('diagnosticEcrit : grilles 16×16 et valeurs corrigées, sans image ni numéro d’athlète', () => {
    const { image, marqueurs } = zoneEcrit();
    const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });

    const releve = diagnosticEcrit(r, configEcrit);
    assert.ok(releve, 'un relevé pour une fiche lue');
    assert.equal(releve.version, 1);
    assert.ok(!Number.isNaN(Date.parse(releve.date)), 'horodatage ISO');
    assert.deepEqual(releve.reference.prises, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(releve.reference.manquantes, []);

    // La ligne 2 (index 1) est vide : elle ne figure pas dans le relevé.
    assert.deepEqual(releve.lignes.map(l => l.ligne), [1, 3, 4]);
    assert.deepEqual(releve.lignes.map(l => l.valeur), [45, 120, 199]);

    // Chaque chiffre lu porte sa grille binaire normalisée : 16 lignes de 16.
    const premiere = releve.lignes[0];
    assert.equal(premiere.chiffres.length, 3);
    assert.equal(premiere.chiffres[0].vide, true);
    assert.equal(premiere.chiffres[0].grille, null);
    assert.equal(premiere.chiffres[1].chiffre, 4);
    assert.equal(premiere.chiffres[2].chiffre, 5);
    [1, 2].forEach((p) => {
        const rangees = premiere.chiffres[p].grille.split('/');
        assert.equal(rangees.length, 16, `chiffre ${p} : 16 lignes`);
        rangees.forEach((rangee) => assert.match(rangee, /^[01]{16}$/, `chiffre ${p} : ligne binaire`));
        assert.ok(rangees.join('').includes('1'), `chiffre ${p} : grille non vide`);
        assert.equal(typeof premiere.chiffres[p].distance, 'number');
        assert.equal(typeof premiere.chiffres[p].marge, 'number');
    });

    // La correction de l'élève (écran de vérification) apparaît dans `corrige` ;
    // la valeur brute lue reste dans `valeur`.
    r.validations[0].reps = 43;
    const apres = diagnosticEcrit(r, configEcrit);
    assert.equal(apres.lignes[0].valeur, 45);
    assert.equal(apres.lignes[0].corrige, 43);
    assert.equal(apres.lignes[1].corrige, 120);

    // Aucune image, aucun numéro d'athlète : rien que des tracés de chiffres.
    const texte = JSON.stringify(releve);
    assert.equal(texte.includes('data:image'), false);
    assert.equal(texte.includes('"code"'), false);

    // Rien à exporter pour une fiche refusée ou en mode « cases à cocher ».
    assert.equal(diagnosticEcrit({ ok: false, motif: 'ligne' }, configEcrit), null);
    assert.equal(diagnosticEcrit(null, configEcrit), null);
    const cochees = zoneAPlat(MARQUES_REF);
    const rc = lireFiche({ marqueurs: cochees.marqueurs, pixels: cochees.image, config });
    assert.equal(rc.ok, true);
    assert.equal(diagnosticEcrit(rc, config), null, 'mode « cases » : pas de chiffres écrits');
});

