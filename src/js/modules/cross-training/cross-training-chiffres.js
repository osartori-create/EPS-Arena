// src/js/modules/cross-training/cross-training-chiffres.js
// Lecture des CHIFFRES ÉCRITS À LA MAIN (champ REP de la fiche papier du Cross
// Training) — 100 % JavaScript, AUCUN modèle à télécharger.
//
// Pourquoi pas un réseau de neurones ? Il faudrait un fichier de poids issu
// d'un entraînement Python (PyTorch/Keras) que le dépôt n'a pas. On s'appuie
// donc sur ce que chaque fiche porte déjà :
//   - la BANDE DE RÉFÉRENCE (dix cases où l'élève écrit lui-même 0..9 en
//     repassant les modèles gris) : ses propres tracés, son propre stylo —
//     les meilleurs gabarits possibles pour son écriture ;
//   - à défaut (case vide ou ratée), les MODÈLES IMPRIMÉS de la fiche, définis
//     ici en polylignes (mêmes tracés que ceux dessinés par le SVG).
//
// La comparaison est une DISTANCE DE CHAMFER symétrique sur une grille 16×16 :
// chaque tracé est recadré sur sa boîte d'encre puis mis à l'échelle (contenu
// 12 cases). La distance mesure l'écart moyen au trait le plus proche dans les
// deux sens (transformée de distance euclidienne exacte) — robuste aux
// différences d'épaisseur de feutre et aux petits décalages. Plusieurs gabarits
// peuvent porter le même chiffre (écriture de l'élève + modèle imprimé) : le
// classement garde la meilleure distance par chiffre, et la MARGE entre le
// meilleur et le deuxième chiffre DISTINCT dit si la lecture est sûre ou à
// faire vérifier par l'élève.
//
// Conventions françaises des modèles : 0 barré (Ø), 7 barré, 1 à crochet.
// Ce fichier ne touche ni au DOM ni à l'image : tout est testable en Node.

export const CHIFFRES = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

export const COTE_GRILLE = 16;   // côté de la grille normalisée (cases)
export const COTE_CONTENU = 12;  // côté de la boîte d'encre dans la grille
export const EPAISSEUR_MODELE = 0.07; // demi-épaisseur du trait des modèles (repère 0..1)

// Seuils de doute, recalés sur le banc d'essai « écriture manuscrite réaliste »
// (tests/cross-training-chiffres-benchmark.test.js, 3,8 px/mm, 10 bandes) :
//   - distance des lectures justes : médiane 0,09 ; p90 0,17 ; max 0,39
//     (0,32 au plus sans bande de référence remplie — modèles seuls) ;
//   - 3,2 auparavant : jamais atteinte, le message « tracé peu lisible » ne
//     sortait jamais. À 1,2, tout tracé lisible garde une marge de ×3 ;
//   - marge : min 0,02 ; p10 0,20 ; médiane 0,50 → 0,14 signale ~1 chiffre
//     sur 10 « à vérifier » (écran de confirmation, pavé numérique).
export const DISTANCE_MAX = 1.2; // au-delà : le tracé ne ressemble à aucun chiffre
export const MARGE_MIN = 0.14;   // en dessous : deux chiffres se disputent la lecture

// ============================================================
// TRACÉS DES MODÈLES (repère 0..1, y vers le bas)
// ============================================================
// Points d'une ellipse refermée (le dernier point rejoint le premier).
function ellipse(cx, cy, rx, ry, n = 16) {
    const points = [];
    for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        points.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return points;
}

// Une liste de polylignes par chiffre. Elles servent DEUX fois : dessinées au
// trait gris clair par l'imprimé (cross-training-fiche.js) et rastérisées ici
// pour servir de gabarits de secours.
export const TRACES_CHIFFRES = Object.freeze({
    // 0 barré (Ø)
    0: Object.freeze([
        Object.freeze(ellipse(0.5, 0.5, 0.28, 0.40)),
        Object.freeze([[0.74, 0.12], [0.26, 0.88]])
    ]),
    // 1 à crochet
    1: Object.freeze([
        Object.freeze([[0.34, 0.30], [0.56, 0.10], [0.56, 0.90]])
    ]),
    2: Object.freeze([
        Object.freeze([[0.20, 0.30], [0.24, 0.18], [0.36, 0.09], [0.52, 0.08], [0.68, 0.12],
            [0.78, 0.24], [0.78, 0.36], [0.68, 0.50], [0.50, 0.64], [0.32, 0.78],
            [0.20, 0.90], [0.84, 0.90]])
    ]),
    3: Object.freeze([
        Object.freeze([[0.22, 0.14], [0.40, 0.08], [0.60, 0.08], [0.74, 0.16], [0.78, 0.28],
            [0.72, 0.40], [0.56, 0.48], [0.42, 0.50]]),
        Object.freeze([[0.42, 0.50], [0.60, 0.52], [0.76, 0.60], [0.80, 0.74], [0.74, 0.86],
            [0.58, 0.92], [0.38, 0.92], [0.20, 0.84]])
    ]),
    4: Object.freeze([
        Object.freeze([[0.64, 0.10], [0.18, 0.62], [0.86, 0.62]]),
        Object.freeze([[0.64, 0.10], [0.64, 0.92]])
    ]),
    5: Object.freeze([
        Object.freeze([[0.78, 0.10], [0.30, 0.10], [0.26, 0.44], [0.44, 0.38], [0.64, 0.40],
            [0.78, 0.52], [0.80, 0.68], [0.72, 0.84], [0.54, 0.92], [0.36, 0.92], [0.20, 0.84]])
    ]),
    6: Object.freeze([
        Object.freeze([[0.68, 0.12], [0.50, 0.16], [0.34, 0.30], [0.24, 0.50], [0.26, 0.62]]),
        Object.freeze(ellipse(0.52, 0.68, 0.26, 0.24, 14))
    ]),
    // 7 barré
    7: Object.freeze([
        Object.freeze([[0.18, 0.10], [0.82, 0.10], [0.46, 0.92]]),
        Object.freeze([[0.30, 0.56], [0.72, 0.56]])
    ]),
    8: Object.freeze([
        Object.freeze(ellipse(0.5, 0.29, 0.22, 0.21, 14)),
        Object.freeze(ellipse(0.5, 0.70, 0.27, 0.22, 14))
    ]),
    9: Object.freeze([
        Object.freeze(ellipse(0.48, 0.31, 0.26, 0.22, 14)),
        Object.freeze([[0.74, 0.31], [0.70, 0.60], [0.56, 0.82], [0.38, 0.92]])
    ])
});

// ============================================================
// GRILLES (bitmap binaire) ET NORMALISATION
// ============================================================
/**
 * Grille binaire vide (1 = encre).
 * @param {number} cote
 * @returns {{cote:number, donnees:Uint8Array}}
 */
export function grille(cote) {
    return { cote, donnees: new Uint8Array(cote * cote) };
}

/** Nombre de cases encrées d'une grille. */
export function compterEncre(g) {
    let n = 0;
    for (let i = 0; i < g.donnees.length; i++) if (g.donnees[i]) n += 1;
    return n;
}

/**
 * Boîte englobante de l'encre (inclusive), ou null si la grille est vide.
 * @returns {{x0:number, x1:number, y0:number, y1:number, largeur:number, hauteur:number}|null}
 */
export function boiteEncre(g) {
    let x0 = g.cote;
    let y0 = g.cote;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < g.cote; y++) {
        for (let x = 0; x < g.cote; x++) {
            if (!g.donnees[y * g.cote + x]) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
    }
    if (x1 < 0) return null;
    return { x0, x1, y0, y1, largeur: x1 - x0 + 1, hauteur: y1 - y0 + 1 };
}

/**
 * Recadre la boîte d'encre et la met à l'échelle dans une grille `cote`×`cote`
 * (contenu `contenu` cases au plus, proportions gardées, centré). Chaque case
 * de destination hérite d'une case de source encrée si son empreinte en
 * contient une (pas de trait perdu à la réduction).
 * @param {{cote:number, donnees:Uint8Array}} g
 * @param {number} [cote]
 * @param {number} [contenu]
 * @returns {{cote:number, donnees:Uint8Array}|null} null si g est vide
 */
export function normaliser(g, cote = COTE_GRILLE, contenu = COTE_CONTENU) {
    const boite = boiteEncre(g);
    if (!boite) return null;
    const bw = boite.largeur;
    const bh = boite.hauteur;
    const echelle = contenu / Math.max(bw, bh);
    const dx = (cote - bw * echelle) / 2;
    const dy = (cote - bh * echelle) / 2;
    const sortie = grille(cote);

    for (let j = 0; j < cote; j++) {
        const sy0 = Math.floor((j - dy) / echelle);
        const sy1 = Math.ceil((j - dy + 1) / echelle) - 1;
        if (sy1 < 0 || sy0 > bh - 1) continue;
        for (let i = 0; i < cote; i++) {
            const sx0 = Math.floor((i - dx) / echelle);
            const sx1 = Math.ceil((i - dx + 1) / echelle) - 1;
            if (sx1 < 0 || sx0 > bw - 1) continue;
            const xa = Math.max(0, sx0);
            const xb = Math.min(bw - 1, sx1);
            const ya = Math.max(0, sy0);
            const yb = Math.min(bh - 1, sy1);
            let marque = false;
            for (let y = ya; y <= yb && !marque; y++) {
                const ligne = (y + boite.y0) * g.cote + boite.x0;
                for (let x = xa; x <= xb; x++) {
                    if (g.donnees[ligne + x]) { marque = true; break; }
                }
            }
            if (marque) sortie.donnees[j * cote + i] = 1;
        }
    }
    return sortie;
}

// ============================================================
// TRANSFORMÉE DE DISTANCE (EUCLIDIENNE EXACTE)
// ============================================================
// Transformée 1D : enveloppe inférieure des paraboles
//   d(q) = min_p (q − p)² + f(p)
// (Felzenszwalb & Huttenlocher, « Distance Transforms of Sampled Functions »).
// `v` et `z` sont des tampons de travail (sommets et bornes de l'enveloppe).
function transformee1d(f, n, d, v, z) {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
        const fq = f[q] + q * q;
        let s = (fq - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) {
            k -= 1;
            s = (fq - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        }
        k += 1;
        v[k] = q;
        z[k] = s;
        z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k += 1;
        const p = v[k];
        d[q] = (q - p) * (q - p) + f[p];
    }
}

/**
 * Transformée de distance EUCLIDIENNE exacte : pour chaque case, distance (en
 * cases) au point d'encre le plus proche ; 0 sur l'encre. Deux passes de
 * transformée 1D — par colonne, puis par ligne — sur les distances au carré.
 * (L'ancien chamfer 3-4 surestimait les diagonales de ~5–8 % et n'était pas
 * une vraie distance : deux tracés de même forme mais orientés différemment
 * n'étaient pas comparés à la même aune.)
 * @param {{cote:number, donnees:Uint8Array}} g
 * @returns {Float32Array} distances euclidiennes (cases)
 */
export function distanceTransformer(g) {
    const { cote, donnees } = g;
    const n = cote;
    const INF = 1e9;
    const carre = new Float64Array(n * n);
    for (let i = 0; i < carre.length; i++) carre[i] = donnees[i] ? 0 : INF;

    const f = new Float64Array(n);
    const d = new Float64Array(n);
    const v = new Int32Array(n);
    const z = new Float64Array(n + 1);

    // 1re passe : chaque colonne (distance verticale)
    for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) f[y] = carre[y * n + x];
        transformee1d(f, n, d, v, z);
        for (let y = 0; y < n; y++) carre[y * n + x] = d[y];
    }
    // 2e passe : chaque ligne (distance horizontale ajoutée au carré)
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) f[x] = carre[y * n + x];
        transformee1d(f, n, d, v, z);
        for (let x = 0; x < n; x++) carre[y * n + x] = d[x];
    }

    const dt = new Float32Array(n * n);
    for (let i = 0; i < dt.length; i++) dt[i] = Math.sqrt(carre[i]);
    return dt;
}

/**
 * Distance de chamfer symétrique entre deux grilles de même côté : moyenne des
 * distances euclidiennes (distanceTransformer) des points d'encre de chaque
 * tracé au tracé le plus proche de l'autre.
 * 0 = tracés identiques ; ~1-2 = même chiffre écrit autrement ; ≥ 3 = autre
 * chiffre ou tracé illisible. Infinity si l'une des grilles est vide.
 * @param {{cote:number, donnees:Uint8Array}} a
 * @param {{cote:number, donnees:Uint8Array}} b
 * @param {Float32Array} [dtA] - transformées déjà calculées (cache)
 * @param {Float32Array} [dtB]
 * @returns {number}
 */
export function distanceChamfer(a, b, dtA, dtB) {
    if (!a || !b || a.cote !== b.cote) return Infinity;
    const ta = dtA || distanceTransformer(a);
    const tb = dtB || distanceTransformer(b);
    let na = 0;
    let nb = 0;
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < a.donnees.length; i++) {
        if (a.donnees[i]) { na += 1; sa += tb[i]; }
        if (b.donnees[i]) { nb += 1; sb += ta[i]; }
    }
    if (!na || !nb) return Infinity;
    return (sa / na + sb / nb) / 2;
}

// ============================================================
// CLASSEMENT D'UN TRACÉ PARMI DES GABARITS
// ============================================================
/**
 * Classe une grille normalisée parmi des gabarits `{ chiffre, grille }`.
 *
 * Plusieurs gabarits peuvent porter le MÊME chiffre : la grille de référence
 * écrite par l'élève et le modèle imprimé (voir gabaritsFiche). Le classement
 * retient, pour chaque chiffre, la MEILLEURE des distances — un tracé de
 * référence raté ne plombe donc plus son chiffre — puis la `marge` est
 * l'écart relatif entre le meilleur et le deuxième chiffre DISTINCT (1 = une
 * seule réponse possible, 0 = égalité parfaite entre deux chiffres).
 * @param {{cote:number, donnees:Uint8Array}} g
 * @param {Array<{chiffre:number, grille:{cote:number,donnees:Uint8Array}, dt?:Float32Array}>} gabarits
 * @param {number[]} [filtre] - chiffres autorisés (ex. [0, 1] pour les centaines)
 * @returns {{chiffre:number, distance:number, marge:number, scores:Array<{chiffre:number, distance:number}>}|null}
 */
export function classer(g, gabarits, filtre = null) {
    if (!g) return null;
    const dtG = distanceTransformer(g);
    /** @type {Map<number, number>} meilleure distance par chiffre */
    const meilleures = new Map();
    (gabarits || []).forEach((gab) => {
        if (!gab || !gab.grille) return;
        if (filtre && !filtre.includes(gab.chiffre)) return;
        if (!gab.dt) gab.dt = distanceTransformer(gab.grille);
        const d = distanceChamfer(g, gab.grille, dtG, gab.dt);
        if (!Number.isFinite(d)) return;
        const deja = meilleures.get(gab.chiffre);
        if (deja === undefined || d < deja) meilleures.set(gab.chiffre, d);
    });
    if (!meilleures.size) return null;
    const scores = [...meilleures]
        .map(([chiffre, distance]) => ({ chiffre, distance }))
        .sort((x, y) => x.distance - y.distance);
    const meilleur = scores[0];
    const second = scores[1] || null;
    const marge = second
        ? (second.distance - meilleur.distance) / Math.max(second.distance, 1e-6)
        : 1;
    return { chiffre: meilleur.chiffre, distance: meilleur.distance, marge, scores };
}

/**
 * Vrai si la lecture est sûre (assez proche d'un gabarit ET détachée du
 * suivant). Sinon : « à vérifier » par l'élève.
 * @param {object} lecture - retour de classer()
 * @returns {boolean}
 */
export function lectureSure(lecture) {
    return !!lecture && lecture.distance <= DISTANCE_MAX && lecture.marge >= MARGE_MIN;
}

// ============================================================
// MODÈLES IMPRIMÉS → GABARITS DE SECOURS
// ============================================================
function distanceSegment(px, py, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const longueur2 = vx * vx + vy * vy;
    let t = longueur2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / longueur2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Rastérise le tracé d'un modèle dans une grille `cote`×`cote`.
 * @param {number} chiffre
 * @param {number} [cote]
 * @param {number} [epaisseur] - demi-épaisseur du trait (repère 0..1)
 * @returns {{cote:number, donnees:Uint8Array}|null}
 */
export function rasteriserChiffre(chiffre, cote = 32, epaisseur = EPAISSEUR_MODELE) {
    const traces = TRACES_CHIFFRES[chiffre];
    if (!traces) return null;
    const g = grille(cote);
    for (let j = 0; j < cote; j++) {
        for (let i = 0; i < cote; i++) {
            const x = (i + 0.5) / cote;
            const y = (j + 0.5) / cote;
            let d = Infinity;
            for (const poly of traces) {
                for (let k = 0; k + 1 < poly.length; k++) {
                    const a = poly[k];
                    const b = poly[k + 1];
                    d = Math.min(d, distanceSegment(x, y, a[0], a[1], b[0], b[1]));
                }
                if (d <= epaisseur) break;
            }
            if (d <= epaisseur) g.donnees[j * cote + i] = 1;
        }
    }
    return g;
}

let modeles = null;

/**
 * Les dix gabarits de secours (les modèles imprimés, normalisés 16×16 comme
 * un tracé manuscrit). Calculés une fois puis réutilisés.
 * @returns {Array<{chiffre:number, grille:{cote:number,donnees:Uint8Array}, dt:Float32Array}>}
 */
export function gabaritsModeles() {
    if (modeles) return modeles;
    modeles = CHIFFRES.map((chiffre) => {
        const g = normaliser(rasteriserChiffre(chiffre), COTE_GRILLE, COTE_CONTENU);
        return { chiffre, grille: g, dt: distanceTransformer(g) };
    });
    return modeles;
}

// ============================================================
// DESSIN DES MODÈLES (SVG de l'imprimé)
// ============================================================
/**
 * Boîte englobante des tracés d'un chiffre (repère 0..1).
 * @param {number} chiffre
 * @returns {{x0:number, x1:number, y0:number, y1:number, largeur:number, hauteur:number}|null}
 */
export function boiteTrace(chiffre) {
    const traces = TRACES_CHIFFRES[chiffre];
    if (!traces) return null;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    traces.forEach((poly) => {
        poly.forEach(([x, y]) => {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        });
    });
    return { x0, x1, y0, y1, largeur: x1 - x0, hauteur: y1 - y0 };
}

/**
 * Élément SVG du modèle d'un chiffre : tracé centré sur (cx, cy), dont la
 * plus grande dimension vaut `contenu` millimètres — le même tracé que celui
 * rastérisé pour les gabarits de secours, donc strictement conforme.
 * @param {number} chiffre
 * @param {{cx:number, cy:number, contenu?:number, couleur?:string, trait?:number}} options
 * @returns {string} balise <path>…</path> (chaîne vide si chiffre inconnu)
 */
export function traceSvgChiffre(chiffre, { cx, cy, contenu = 7.2, couleur = '#bebebe', trait = 0.5 }) {
    const traces = TRACES_CHIFFRES[chiffre];
    const boite = boiteTrace(chiffre);
    if (!traces || !boite) return '';
    const echelle = contenu / Math.max(boite.largeur, boite.hauteur, 1e-6);
    const ox = cx - (boite.x0 + boite.largeur / 2) * echelle;
    const oy = cy - (boite.y0 + boite.hauteur / 2) * echelle;
    const point = ([x, y]) => `${(ox + x * echelle).toFixed(2)} ${(oy + y * echelle).toFixed(2)}`;
    const d = traces
        .map(poly => 'M ' + poly.map(point).join(' L '))
        .join(' ');
    return `<path d="${d}" fill="none" stroke="${couleur}" stroke-width="${trait}"`
        + ' stroke-linecap="round" stroke-linejoin="round"/>';
}



