// tests/cross-training-chiffres-benchmark.test.js
// BANC D'ESSAI « ÉCRITURE MANUSCRITE RÉALISTE » de la lecture des chiffres REP.
//
// Pourquoi ce banc ? Les suites existantes dessinent les chiffres avec les
// MÊMES polylignes que les gabarits de secours : un tracé parfaitement net se
// reconnaît toujours, même avec une chaîne de lecture médiocre. Ici on ajoute
// ce qui caractérise une vraie écriture d'élève, à la résolution réelle du
// kiosk (canvas de 800 px pour 210 mm, soit 3,8 px/mm) :
//   - rotation ±12°, taille 0,75–1,15, translation ±1 mm, demi-épaisseur du
//     trait 0,30–0,75 mm, gigue des sommets ±0,04 ;
//   - un modèle gris imprimé sous le repassage de la bande de référence ;
//   - flou de mise à l'échelle puis bruit du capteur.
// Chaque bande porte 8 chiffres écrits (dizaines et unités des 4 lignes) et
// sa propre bande de référence (écriture du même élève, déformée elle aussi).
// Le banc mesure le taux de lecture exact et le taux de « doutes » : c'est le
// garde-fou qui doit rester vert à chaque réglage de GRILLE_ECRITE, de
// RATIO_ENCRE, de DISTANCE_MAX / MARGE_MIN ou du classement multi-gabarits.
//
// Mesures de référence (déterministes, graines fixes) :
//   - 82,5 % AVANT les améliorations (grille fixe à 20 points, un seul gabarit
//     par chiffre, seuil d'encre global) ;
//   - 93,8 % après l'étape 1 (grille adaptative), 98,8 % après l'étape 3
//     (multi-gabarits + transformée euclidienne exacte), puis 95,0 % au canvas
//     800 px et 100 % à la trame native après l'étape 4 (seuil local) ;
//   - 93,8 % sans bande de référence remplie (modèles imprimés seuls).

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ZONE, MARQUEURS_ZONE, MARQUEUR_COTE,
    casesZone, casesEcrites, lireFiche
} from '../src/js/modules/cross-training/cross-training-fiche.js';
import { TRACES_CHIFFRES } from '../src/js/modules/cross-training/cross-training-chiffres.js';
import { construireConfigContratsDefaut } from '../src/js/modules/cross-training/cross-training-config.js';

// Résolution du kiosk : le canvas d'analyse fait 800 px de large pour une
// bande de 210 mm → 3,81 px/mm (une case écrite de 10 mm = 38 px).
const PX_MM = 3.8;
const configEcrit = construireConfigContratsDefaut(); // reps: 'ecrit' par défaut

// ============================================================
// OUTILS — HASARD REJOUABLE, IMAGE, DESSIN AU FEUTRE
// ============================================================
// Générateur pseudo-aléatoire à graine (mulberry32) : le banc est déterministe
// d'une exécution à l'autre, donc son taux de réussite est stable.
function alea32(graine) {
    let a = graine >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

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

// Marqueurs (centre + coins) d'une bande « à plat » : echelle px/mm.
function marqueursZone(echelle) {
    return MARQUEURS_ZONE.map((m) => {
        const cx = m.x * echelle;
        const cy = m.y * echelle;
        const demi = MARQUEUR_COTE * echelle / 2;
        return {
            id: m.id,
            centre: { x: cx, y: cy },
            corners: [
                { x: cx - demi, y: cy - demi }, { x: cx + demi, y: cy - demi },
                { x: cx + demi, y: cy + demi }, { x: cx - demi, y: cy + demi }
            ]
        };
    });
}

// Flou boîte 3×3 : la mise à l'échelle vidéo → canvas du kiosk étale le trait.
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

// Bruit du capteur : ± amplitude sur le canal rouge (la lecture est en luminance).
function bruit(image, amplitude, rnd) {
    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            const i = (y * image.width + x) * 4;
            const n = (rnd() * 2 - 1) * amplitude;
            image.data[i] = Math.max(0, Math.min(255, image.data[i] + n));
        }
    }
    return image;
}

// Trace un chiffre « à la main » dans une case (repère mm de la bande) :
// polylignes du modèle, tournées, mises à l'échelle, décalées, un peu
// déformées, puis épaissies au feutre. Sans `alea` : tracé net du modèle
// imprimé (gris clair), comme sur la fiche sortie de l'imprimante.
function tracerManuel(image, chiffre, z, {
    alea = null,
    rayon = 0.5,           // demi-épaisseur du trait (mm)
    couleur = [0, 0, 0],
    contenu = 0.78,        // part du côté de la case occupée par le tracé
    angleMax = 12,         // rotation maximale (°)
    echelleMin = 0.75,
    echelleMax = 1.15,
    decalageMax = 1.0,     // translation maximale (mm)
    gigue = 0.04,          // perturbation des sommets (repère 0..1)
    pxMm = PX_MM           // résolution du rendu (px/mm)
} = {}) {
    const traces = TRACES_CHIFFRES[chiffre];
    if (!traces) return;
    const rnd = alea || (() => 0.5);
    const angle = alea ? ((rnd() * 2 - 1) * angleMax * Math.PI) / 180 : 0;
    const echelle = alea ? echelleMin + rnd() * (echelleMax - echelleMin) : 1;
    const dx = alea ? (rnd() * 2 - 1) * decalageMax : 0;
    const dy = alea ? (rnd() * 2 - 1) * decalageMax : 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const cote = z.cote * contenu * echelle;
    const poser = (xmm, ymm) => {
        const cx = Math.round(xmm * pxMm);
        const cy = Math.round(ymm * pxMm);
        const r = rayon * pxMm;
        for (let py = -Math.ceil(r); py <= Math.ceil(r); py++) {
            for (let px = -Math.ceil(r); px <= Math.ceil(r); px++) {
                if (px * px + py * py > r * r) continue;
                ecrirePixel(image, cx + px, cy + py, couleur);
            }
        }
    };
    const transformer = (x, y) => {
        const xr = x - 0.5;
        const yr = y - 0.5;
        return [
            z.x + (xr * cos - yr * sin) * cote + dx,
            z.y + (xr * sin + yr * cos) * cote + dy
        ];
    };
    traces.forEach((poly) => {
        // Gigue : chaque sommet se décale un peu (main qui tremble, lettres
        // irrégulières) — les points du tracé restent dans le repère 0..1.
        const points = poly.map(([x, y]) => {
            if (!alea || !gigue) return [x, y];
            return [
                Math.max(0, Math.min(1, x + (rnd() * 2 - 1) * gigue)),
                Math.max(0, Math.min(1, y + (rnd() * 2 - 1) * gigue))
            ];
        });
        for (let k = 0; k + 1 < points.length; k++) {
            const [ax, ay] = points[k];
            const [bx, by] = points[k + 1];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * cote / 0.25));
            for (let i = 0; i <= n; i++) {
                const t = i / n;
                const [px, py] = transformer(ax + (bx - ax) * t, ay + (by - ay) * t);
                poser(px, py);
            }
        }
    });
}


// Ombre en dégradé : le bas de la bande (bande de référence des chiffres)
// reçoit `part` de moins de lumière que le haut — élève ou tablette entre la
// lampe et la feuille. C'est ce qui dérègle un seuil d'encre pris en haut.
function ombrer(image, part) {
    if (!(part > 0)) return image;
    for (let y = 0; y < image.height; y++) {
        const k = 1 - part * (y / Math.max(1, image.height - 1));
        for (let x = 0; x < image.width; x++) {
            const i = (y * image.width + x) * 4;
            image.data[i] *= k;
            image.data[i + 1] *= k;
            image.data[i + 2] *= k;
        }
    }
    return image;
}

// ============================================================
// UNE BANDE ÉCRITE « COMME EN SALLE »
// ============================================================
// `chiffres` = 4 lignes × 3 positions (centaines null = case vide).
// `repassage = false` : la bande de référence n'est PAS repassée au feutre
// (modèles gris seuls) — cas réel de l'élève qui oublie de la remplir.
function construireBande(graine, chiffres, { ombre = 0, pxMm = PX_MM, repassage = true } = {}) {
    const largeur = Math.round(ZONE.largeur * pxMm);
    const hauteur = Math.round(ZONE.hauteur * pxMm);
    const image = imageVierge(largeur, hauteur);
    const rnd = alea32(graine);

    // Coches : numéro 23, niveau N2 sur les 4 lignes (lignes remplies).
    const cochees = casesZone(configEcrit);
    const trouver = (groupe, valeur, ligne) => cochees.find(z => z.groupe === groupe
        && z.valeur === valeur && (ligne === undefined || z.ligne === ligne));
    [trouver('dizaine', 2), trouver('unite', 3)].forEach((z) => {
        colorierCarre(image, z.x * pxMm, z.y * pxMm, z.cote * pxMm * 0.35);
    });
    for (let ligne = 0; ligne < 4; ligne++) {
        const z = trouver('niveau', 2, ligne);
        colorierCarre(image, z.x * pxMm, z.y * pxMm, z.cote * pxMm * 0.35);
    }

    const ecrites = casesEcrites(configEcrit);
    const caseE = (groupe, cle) => ecrites.find(c => c.groupe === groupe
        && (groupe === 'reference' ? c.valeur === cle : c.ligne === cle[0] && c.position === cle[1]));

    // Bande de référence : le modèle gris imprimé, repassé au feutre par
    // l'élève (même écriture que ses REP, déformation plus contenue car il
    // suit le modèle).
    for (let d = 0; d < 10; d++) {
        const z = caseE('reference', d);
        tracerManuel(image, d, z, { contenu: 0.72, rayon: 0.25, couleur: [190, 190, 190], pxMm });
        if (!repassage) continue;
        tracerManuel(image, d, z, {
            alea: rnd, pxMm,
            rayon: 0.35 + rnd() * 0.30,
            angleMax: 8, echelleMin: 0.85, echelleMax: 1.10, decalageMax: 0.7, gigue: 0.02
        });
    }

    // Cases REP : trois chiffres par ligne, écrits librement.
    chiffres.forEach((chiffresLigne, ligne) => {
        chiffresLigne.forEach((d, position) => {
            if (d === null || d === undefined) return;
            tracerManuel(image, d, caseE('reps-ecrit', [ligne, position]), {
                alea: rnd, pxMm,
                rayon: 0.30 + rnd() * 0.45,
                angleMax: 12, echelleMin: 0.75, echelleMax: 1.15, decalageMax: 1.0, gigue: 0.04
            });
        });
    });

    if (ombre) ombrer(image, ombre);
    flou3x3(image);
    bruit(image, 9, rnd);
    return { image, marqueurs: marqueursZone(pxMm) };
}

// Une série de bandes : chaque chiffre 0..9 est vu le même nombre de fois
// (dizaines et unités des 4 lignes = 8 chiffres par bande).
function serie(nbImages) {
    return Array.from({ length: nbImages }, (_, k) => [
        [null, (k * 8) % 10, (k * 8 + 1) % 10],
        [null, (k * 8 + 2) % 10, (k * 8 + 3) % 10],
        [null, (k * 8 + 4) % 10, (k * 8 + 5) % 10],
        [null, (k * 8 + 6) % 10, (k * 8 + 7) % 10]
    ]);
}


// ============================================================
// LE BANC
// ============================================================
// Mesure le taux de lecture exacte à une résolution donnée (px/mm). Une bande
// sur deux est photographiée avec une ombre en dégradé (haut clair, bas plus
// sombre : 32 % de lumière en moins en bas).
function mesurerBanc(pxMm, { repassage = true } = {}) {
    const NB_IMAGES = 10; // 10 bandes × 8 chiffres = 80 lectures, chaque chiffre 8 fois
    const resultat = { total: 0, justes: 0, doutes: 0, confusions: new Map(), lectures: [] };
    serie(NB_IMAGES).forEach((chiffres, k) => {
        const graine = 101 + k * 7919;
        const { image, marqueurs } = construireBande(graine, chiffres, {
            ombre: k % 2 ? 0.32 : 0, pxMm, repassage
        });
        const r = lireFiche({ marqueurs, pixels: image, config: configEcrit });
        assert.equal(r.ok, true, `bande ${k + 1} à ${pxMm} px/mm : lecture refusée (${r.motif})`);
        chiffres.forEach((chiffresLigne, ligne) => {
            const lue = r.ecrit.lignes[ligne];
            assert.ok(lue, `bande ${k + 1} ligne ${ligne + 1} : aucun chiffre lu`);
            [1, 2].forEach((position) => {
                const attendu = chiffresLigne[position];
                const lu = lue.chiffres[position];
                const juste = lu.chiffre === attendu;
                resultat.total += 1;
                if (juste) resultat.justes += 1;
                else {
                    const cle = `${attendu} → ${lu.chiffre === null ? '?' : lu.chiffre}`;
                    resultat.confusions.set(cle, (resultat.confusions.get(cle) || 0) + 1);
                }
                if (lu.doute) resultat.doutes += 1;
                resultat.lectures.push({
                    juste, doute: lu.doute,
                    distance: lu.distance, marge: lu.marge
                });
            });
        });
    });
    return resultat;
}

// Quantile d'une liste de nombres (p dans [0, 1]).
function quantile(valeurs, p) {
    if (!valeurs.length) return NaN;
    const tri = valeurs.slice().sort((a, b) => a - b);
    const i = Math.min(tri.length - 1, Math.max(0, Math.round(p * (tri.length - 1))));
    return tri[i];
}

function diagnostiquer(t, mesure, libelle) {
    const { total, justes, doutes, confusions, lectures } = mesure;
    const taux = justes / total;
    t.diagnostic(`${libelle} — lecture exacte : ${justes}/${total} (${(taux * 100).toFixed(1)} %)`);
    t.diagnostic(`${libelle} — doutes signalés : ${doutes}/${total} (${((doutes / total) * 100).toFixed(1)} %)`);
    if (confusions.size) {
        const pires = [...confusions].sort((a, b) => b[1] - a[1])
            .map(([cle, n]) => `${cle} (${n})`).join(', ');
        t.diagnostic(`${libelle} — confusions : ${pires}`);
    }
    // Distribution des distances et marges : sert à RECALER DISTANCE_MAX et
    // MARGE_MIN sur une écriture réaliste (et à le vérifier à chaque réglage).
    const ok = lectures.filter(l => l.juste && Number.isFinite(l.distance));
    const ko = lectures.filter(l => !l.juste && Number.isFinite(l.distance));
    const fmt = (x) => Number.isFinite(x) ? x.toFixed(2) : '—';
    t.diagnostic(`${libelle} — distance des lectures justes : médiane ${fmt(quantile(ok.map(l => l.distance), 0.5))}`
        + `, p90 ${fmt(quantile(ok.map(l => l.distance), 0.9))}, max ${fmt(quantile(ok.map(l => l.distance), 1))}`
        + ` · lectures fausses : ${ko.length ? `min ${fmt(quantile(ko.map(l => l.distance), 0))}` : 'aucune'}`);
    t.diagnostic(`${libelle} — marge des lectures justes : min ${fmt(quantile(ok.map(l => l.marge), 0))}`
        + `, p10 ${fmt(quantile(ok.map(l => l.marge), 0.1))}, médiane ${fmt(quantile(ok.map(l => l.marge), 0.5))}`);
    return taux;
}

test('banc d’essai : chiffres manuscrits réalistes lus à la résolution du kiosk (3,8 px/mm)', (t) => {
    const taux = diagnostiquer(t, mesurerBanc(PX_MM), 'canvas 800 px');
    // Garde-fou : le taux mesuré au banc d'essai ne doit pas retomber.
    // Mesuré : 95,0 % (76/80) après les étapes 1 à 4 — la chaîne n'était
    // qu'à 82,5 % avant (l'ancien grille fixe à 20 points).
    assert.ok(taux >= 0.85, `lecture exacte en baisse : ${(taux * 100).toFixed(1)} % (< 85 %)`);
});

test('banc d’essai : la trame NATIVE de la caméra (6,1 px/mm) fait au moins aussi bien', (t) => {
    const taux = diagnostiquer(t, mesurerBanc(6.1), 'trame native 1280 px');
    // Mesuré : 100 % (80/80) ; c'est la résolution de production (étape 2).
    assert.ok(taux >= 0.85, `lecture exacte en baisse : ${(taux * 100).toFixed(1)} % (< 85 %)`);
});

test('banc d’essai : bande de référence NON remplie — les modèles imprimés prennent le relais', (t) => {
    // L'élève a oublié de repasser ses chiffres 0..9 : seuls les modèles
    // imprimés restent comme gabarits. C'est le cas où la distance au gabarit
    // est la plus grande : DISTANCE_MAX doit rester au-dessus.
    // Mesuré : 93,8 % (75/80), contre 91,3 % avant l'étape 3.
    const taux = diagnostiquer(t, mesurerBanc(PX_MM, { repassage: false }), 'sans référence');
    assert.ok(taux >= 0.85, `lecture exacte en baisse : ${(taux * 100).toFixed(1)} % (< 85 %)`);
});

