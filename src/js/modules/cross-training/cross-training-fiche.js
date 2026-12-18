// src/js/modules/cross-training/cross-training-fiche.js
// Fiche papier « à cases » du module Cross Training — FORMAT 3 ZONES.
//
// Une feuille A4 porte TROIS zones « athlète » IDENTIQUES (une par trio) :
// chaque zone est autonome — ses 4 marqueurs ArUco de coin, son numéro, ses
// 9 exercices × 4 niveaux. On scanne UNE zone à la fois : la tablette
// photographie la zone, les marqueurs donnent l'homographie (redressement,
// rotation, échelle), puis chaque case est échantillonnée en son centre.
//
// Principe : la fiche est GÉNÉRIQUE (aucun nom, aucun QR). L'athlète colorie
// entièrement au feutre noir :
//   - son numéro personnel : une case « dizaine » + une case « unité » ;
//   - pour chaque exercice réussi ce jour-là, le niveau atteint (N1..N4),
//     UNE seule case par ligne. Plusieurs lignes cochées = plusieurs
//     validations enregistrées d'un seul scan (la progression réelle valide
//     plusieurs mouvements par leçon).
// On ne scanne que l'activité de l'athlète : la zone ne porte pas de bloc
// « rôle » (Juge / Coach / Prépa se saisissent au pavé du kiosk).
//
// Correspondance « EXERCICE n = mouvement » : l'ordre des mouvements de la
// maquette (`mouvementsFiche(config)`), rappelé au tableau. Les libellés
// imprimés (option `libelles`) ne servent qu'à l'élève.
//
// Ce fichier ne touche ni au DOM ni à Firebase : tout est testable en Node.
//   - ZONE / MARQUEURS_ZONE / casesZone() : la géométrie d'UNE zone
//     (millimètres, origine en haut à gauche de la zone) — partagée par
//     l'imprimé ET par le décodeur ;
//   - genererFicheSvg() : l'imprimé (A4, 3 zones empilées) ;
//   - choisirQuadruplet() : quelle zone est cadrée (les 4 identifiants de
//     marqueurs sont répétés d'une zone à l'autre) ;
//   - lireFiche() : le décodage d'une image (ImageData) ;
//   - decrireFiche() : le récapitulatif lisible affiché avant d'enregistrer.

import { generateMarkerMatrix } from '../scan-camera/scan-camera-core.js';
import { NIVEAUX_CROSS, construireConfigContratsDefaut } from './cross-training-config.js';

// ============================================================
// GÉOMÉTRIE (millimètres, A4 portrait)
// ============================================================
export const FICHE = { largeur: 210, hauteur: 297 };

// La zone scannée : 210 × 96 mm, trois fois sur la hauteur de la page
// (3 × 96 + 2 × 4,5 = 297). Les marqueurs restent à 6 mm des bords de la
// feuille pour survivre à la marge non imprimable des imprimantes.
export const ZONE = Object.freeze({
    largeur: 210,
    hauteur: 96,
    ys: [0, 100.5, 201]
});
export const NB_ZONES = ZONE.ys.length;

// Marqueurs ArUco de calage (format js-aruco 7×7, cf. scan-camera-core.js),
// un par coin de la zone. MÊMES identifiants dans les trois zones : le
// décodeur choisit le quadruplet qui forme une zone cohérente (voir
// choisirQuadruplet). Le centre du marqueur est le point de correspondance :
// il est retrouvé par l'intersection des diagonales, exacte en perspective.
export const MARQUEUR_COTE = 16; // mm
export const MARQUEURS_ZONE = [
    { id: 405, coin: 'haut-gauche', x: 14, y: 14 },
    { id: 682, coin: 'haut-droit', x: 196, y: 14 },
    { id: 819, coin: 'bas-gauche', x: 14, y: 82 },
    { id: 204, coin: 'bas-droit', x: 196, y: 82 }
];

export const NB_CHIFFRES = 10;        // cases 0..9 pour les dizaines et les unités
export const NB_MOUVEMENTS_FICHE = 9; // les 9 mouvements du poster
export const NIVEAUX_FICHE = [1, 2, 3, 4];

// Positions dans la zone (mm). Les cases sont décrites par leur CENTRE.
//   - numéro : deux rangées de 10 cases (dizaine puis unité), chiffres 0..9
//     imprimés AU-DESSUS des colonnes (une seule fois pour les deux rangées) ;
//   - exercices : 2 colonnes (1..5 puis 6..9), chaque ligne = libellé + 4
//     cases N1..N4 alignées sous l'en-tête « N1 N2 N3 N4 ».
const G = Object.freeze({
    titreY: 10.5,
    numero: { x0: 69, pas: 8, cote: 6.5, yChiffres: 16, yDizaine: 21.4, yUnite: 29.4, etiquetteX: 63.5 },
    enteteNiveauxY: 35.8,
    rangees: {
        y0: 41, pas: 10.2, cote: 7.6, largeurLibelle: 32.5,
        colonnes: [
            { etiquetteX: 26, xCases: [63.5, 74.7, 85.9, 97.1], exercices: [0, 1, 2, 3, 4] },
            { etiquetteX: 106, xCases: [143.5, 154.7, 165.9, 177.1], exercices: [5, 6, 7, 8] }
        ]
    }
});

// Seuil de lecture : luminance moyenne (0..255) sous laquelle la case est
// considérée comme coloriée. C'est un PLAFOND : le seuil réel suit
// l'exposition de la photo (une case est cochée quand elle est nettement plus
// sombre que la médiane des cases, c'est-à-dire le papier — la plupart des
// cases restent vides). Une photo surexposée ou sombre ne fausse donc pas la
// lecture.
export const SEUIL_CASE = 150;
export const RATIO_PAPIER = 0.6; // une case est cochée sous 60 % du niveau du papier

// Part centrale de la case réellement échantillonnée (le filet imprimé et
// les débordements du feutre sont ainsi ignorés).
export const PART_ECHANTILLON = 0.45;

// Position (mm) de la case « niveau k de l'exercice m » dans la zone.
function positionCase(mouvement, niveauIdx) {
    for (const col of G.rangees.colonnes) {
        const rang = col.exercices.indexOf(mouvement);
        if (rang >= 0) return { x: col.xCases[niveauIdx], y: G.rangees.y0 + rang * G.rangees.pas };
    }
    return null;
}

/**
 * Toutes les cases d'UNE zone, dans l'ordre de lecture du décodeur.
 * @returns {Array<{groupe:string, index:number, valeur:number|string, x:number, y:number, cote:number}>}
 */
export function casesZone() {
    const cases = [];

    // Numéro : une case par chiffre (0..9), rangée des dizaines puis des unités.
    for (let i = 0; i < NB_CHIFFRES; i++) {
        const x = G.numero.x0 + i * G.numero.pas;
        cases.push({ groupe: 'dizaine', index: i, valeur: i, x, y: G.numero.yDizaine, cote: G.numero.cote });
        cases.push({ groupe: 'unite', index: i, valeur: i, x, y: G.numero.yUnite, cote: G.numero.cote });
    }

    // Niveaux : 9 exercices × 4 niveaux (index = exercice * 4 + niveau - 1).
    for (let m = 0; m < NB_MOUVEMENTS_FICHE; m++) {
        for (let k = 0; k < NIVEAUX_FICHE.length; k++) {
            const pos = positionCase(m, k);
            cases.push({
                groupe: 'niveau', index: m * NIVEAUX_FICHE.length + k,
                mouvement: m, niveau: NIVEAUX_FICHE[k], valeur: 'N' + NIVEAUX_FICHE[k],
                x: pos.x, y: pos.y, cote: G.rangees.cote
            });
        }
    }

    return cases;
}

/**
 * Les mouvements imprimés sur la fiche = les (9 premiers) contrats actifs de
 * l'athlète, dans l'ordre de la config. C'est CETTE liste qui traduit
 * l'index lu sur la fiche en identifiant de contrat (`air-squat`, …).
 * @param {object} [config]
 * @returns {Array<{id:string,label:string}>}
 */
export function mouvementsFiche(config) {
    const cfg = config || construireConfigContratsDefaut();
    const athlete = (cfg && Array.isArray(cfg.roles))
        ? cfg.roles.find(r => r && r.id === 'athlete')
        : null;
    const contrats = (athlete && Array.isArray(athlete.contrats)) ? athlete.contrats : [];
    return contrats.slice(0, NB_MOUVEMENTS_FICHE);
}

// ============================================================
// HOMOGRAPHIE (4 points de la zone → 4 points de l'image)
// ============================================================
// Résout un système linéaire n×n (pivot partiel). Retourne null si singulier.
function resoudre(A, b) {
    const n = b.length;
    const M = A.map((ligne, i) => ligne.concat([b[i]]));

    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
        }
        if (Math.abs(M[pivot][col]) < 1e-12) return null;
        [M[col], M[pivot]] = [M[pivot], M[col]];

        const diviseur = M[col][col];
        for (let c = col; c <= n; c++) M[col][c] /= diviseur;

        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const facteur = M[r][col];
            if (!facteur) continue;
            for (let c = col; c <= n; c++) M[r][c] -= facteur * M[col][c];
        }
    }

    return M.map(ligne => ligne[n]);
}

/**
 * Homographie qui envoie 4 points sur 4 points.
 *   x' = (h0 x + h1 y + h2) / (h6 x + h7 y + 1)
 *   y' = (h3 x + h4 y + h5) / (h6 x + h7 y + 1)
 * @param {Array<{x:number,y:number}>} depuis - 4 points de départ
 * @param {Array<{x:number,y:number}>} vers - 4 points d'arrivée
 * @returns {number[]|null} les 9 coefficients, ou null si dégénéré
 */
export function homographie(depuis, vers) {
    if (!Array.isArray(depuis) || !Array.isArray(vers) || depuis.length < 4 || vers.length < 4) return null;

    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
        const { x, y } = depuis[i] || {};
        const { x: u, y: v } = vers[i] || {};
        if (![x, y, u, v].every(Number.isFinite)) return null;
        A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
        A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }

    const h = resoudre(A, b);
    return h ? [...h, 1] : null;
}

/**
 * Applique une homographie à un point.
 * @param {number[]} h - coefficients renvoyés par homographie()
 * @param {{x:number,y:number}} point
 * @returns {{x:number,y:number}|null}
 */
export function appliquerHomographie(h, point) {
    if (!h || !point) return null;
    const w = h[6] * point.x + h[7] * point.y + 1;
    if (Math.abs(w) < 1e-12) return null;
    return {
        x: (h[0] * point.x + h[1] * point.y + h[2]) / w,
        y: (h[3] * point.x + h[4] * point.y + h[5]) / w
    };
}

/**
 * Centre d'un quadrilatère : intersection des diagonales. Contrairement à la
 * moyenne des 4 coins (faussée par la perspective), c'est EXACTEMENT l'image
 * du centre du carré imprimé, quel que soit l'angle de prise de vue.
 * @param {Array<{x:number,y:number}>} corners - les 4 coins (dans n'importe quel ordre cyclique)
 * @returns {{x:number,y:number}|null}
 */
export function centreDiagonales(corners) {
    if (!Array.isArray(corners) || corners.length < 4) return null;
    const [a, b, c, d] = corners;

    // Droite (a → c)
    const A1 = c.y - a.y;
    const B1 = a.x - c.x;
    const C1 = A1 * a.x + B1 * a.y;
    // Droite (b → d)
    const A2 = d.y - b.y;
    const B2 = b.x - d.x;
    const C2 = A2 * b.x + B2 * b.y;

    const det = A1 * B2 - A2 * B1;
    if (Math.abs(det) < 1e-9) {
        return { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
    }
    return {
        x: (B2 * C1 - B1 * C2) / det,
        y: (A1 * C2 - A2 * C1) / det
    };
}

// ============================================================
// QUELLE ZONE EST CADRÉE ? (mêmes 4 identifiants dans les 3 zones)
// ============================================================
function aireSignee(points) {
    let s = 0;
    for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
}

function surfaceQuad(points) {
    return Array.isArray(points) && points.length >= 3 ? Math.abs(aireSignee(points)) : 0;
}

// Quadrilatère CONVEXE : les quatre virages tournent dans le même sens.
function estConvexe(points) {
    let signe = 0;
    for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const c = points[(i + 2) % points.length];
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cross) < 1e-6) return false;
        const s = Math.sign(cross);
        if (signe === 0) signe = s;
        else if (s !== signe) return false;
    }
    return true;
}

// Point dans le quadrilatère convexe (bord inclus), à `tolerance` pixels près.
function dansQuad(p, quad, tolerance = 0) {
    const orientation = Math.sign(aireSignee(quad)) || 1;
    for (let i = 0; i < quad.length; i++) {
        const a = quad[i];
        const b = quad[(i + 1) % quad.length];
        const longueur = Math.hypot(b.x - a.x, b.y - a.y);
        if (!(longueur > 0)) return false;
        const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        if (orientation * cross < -tolerance * longueur) return false;
    }
    return true;
}

// Les 4 coins (mm, repère de la zone) du carré imprimé d'un marqueur.
function coinsMarqueur(m) {
    const demi = MARQUEUR_COTE / 2;
    return [
        { x: m.x - demi, y: m.y - demi }, { x: m.x + demi, y: m.y - demi },
        { x: m.x + demi, y: m.y + demi }, { x: m.x - demi, y: m.y + demi }
    ];
}

// Cohérence de TAILLE : l'homographie prédit, pour chaque marqueur choisi, la
// surface de son carré de 16 mm vu par la caméra. Elle doit correspondre à la
// surface réellement détectée (à ~±35 % près). C'est ce qui élimine les
// quadruplets « bricolés » avec des marqueurs pris dans deux zones voisines :
// leur homographie étire ou écrase les marqueurs (rapport ≈ 0,5 ou ≈ 1,7).
// Les marqueurs sans coins (appel direct avec le seul centre) ne sont pas
// contrôlables : on les laisse passer.
function tailleCoherente(h, refs, coinsModele) {
    for (let i = 0; i < refs.length; i++) {
        const ref = refs[i];
        if (!ref.corners) continue;
        const predits = coinsModele[i].map(p => appliquerHomographie(h, p));
        if (predits.some(p => !p)) return false;
        const attendue = surfaceQuad(predits);
        const reelle = surfaceQuad(ref.corners);
        if (!(reelle > 0)) return false;
        const rapport = attendue / reelle;
        if (rapport < 0.6 || rapport > 1.5) return false;
    }
    return true;
}

/**
 * Choisit le quadruplet de marqueurs qui forme UNE ZONE cohérente.
 *
 * Les quatre identifiants (405 / 682 / 819 / 204) existent dans chacune des
 * trois zones : avec plusieurs zones visibles, plusieurs quadruplets sont
 * possibles. On ne garde que les quadruplets :
 *   - convexes et de SENS DIRECT (haut-gauche → haut-droit → bas-droit →
 *     bas-gauche : une caméra ne fabrique pas d'image en miroir) ;
 *   - « vides » : aucun autre marqueur de la fiche à l'intérieur (les
 *     quadruplets mélangeant deux zones voisines en contiennent toujours) ;
 *   - cohérents en taille (voir tailleCoherente).
 * `candidats` compte les quadruplets valables : au-delà de 1, plusieurs zones
 * entières sont visibles et la lecture est refusée (on scanne une zone à la
 * fois).
 *
 * @param {Array<{id:number, centre?:{x:number,y:number}, corners?:Array}>} marqueurs
 * @returns {{h:number[], aire:number, centres:{tl:object,tr:object,bg:object,bd:object}, candidats:number}|null}
 */
export function choisirQuadruplet(marqueurs) {
    const parId = new Map(MARQUEURS_ZONE.map(m => [m.id, []]));
    const tous = [];
    (marqueurs || []).forEach((m) => {
        if (!m) return;
        const id = Number(m.id);
        if (!parId.has(id)) return;
        const corners = Array.isArray(m.corners) && m.corners.length >= 4 ? m.corners.slice(0, 4) : null;
        const centre = m.centre || (corners ? centreDiagonales(corners) : null);
        if (!centre || !Number.isFinite(centre.x) || !Number.isFinite(centre.y)) return;
        const ref = { id, centre: { x: centre.x, y: centre.y }, corners };
        parId.get(id).push(ref);
        tous.push(ref);
    });
    if (MARQUEURS_ZONE.some(m => parId.get(m.id).length === 0)) return null;

    const coinsModele = MARQUEURS_ZONE.map(coinsMarqueur);
    const depuis = MARQUEURS_ZONE.map(m => ({ x: m.x, y: m.y }));
    const [tl, tr, bg, bd] = MARQUEURS_ZONE.map(m => parId.get(m.id));

    let meilleur = null;
    let candidats = 0;

    for (const a of tl) for (const b of tr) for (const c of bg) for (const d of bd) {
        // Ordre cyclique du quadrilatère : haut-gauche, haut-droit, bas-droit, bas-gauche.
        const quad = [a.centre, b.centre, d.centre, c.centre];
        if (!estConvexe(quad)) continue;
        // Une caméra ne fabrique pas d'image en miroir : le sens du
        // quadrilatère est celui du modèle (sens horaire en repère écran).
        if (aireSignee(quad) <= 0) continue;

        const choisis = new Set([a, b, c, d]);
        if (tous.some(ref => !choisis.has(ref) && dansQuad(ref.centre, quad, 1))) continue;

        // L'homographie est construite sur les CENTRES, dans l'ordre du modèle.
        const h = homographie(depuis, [a.centre, b.centre, c.centre, d.centre]);
        if (!h) continue;
        if (!tailleCoherente(h, [a, b, c, d], coinsModele)) continue;

        candidats += 1;
        const aire = Math.abs(aireSignee(quad));
        if (!meilleur || aire < meilleur.aire) {
            meilleur = {
                h, aire,
                centres: { tl: a.centre, tr: b.centre, bg: c.centre, bd: d.centre }
            };
        }
    }

    if (!meilleur) return null;
    return { ...meilleur, candidats };
}

/**
 * Homographie zone (mm) → image (px) pour la zone cadrée.
 * @param {Array} marqueurs - marqueurs ArUco détectés (centres ou coins)
 * @returns {number[]|null}
 */
export function homographieDepuisMarqueurs(marqueurs) {
    const choix = choisirQuadruplet(marqueurs);
    return choix ? choix.h : null;
}

// ============================================================
// LECTURE D'UNE IMAGE (ImageData : { width, height, data })
// ============================================================
function luminance(pixels, x, y) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (!(px >= 0 && py >= 0 && px < pixels.width && py < pixels.height)) return 255;
    const i = (py * pixels.width + px) * 4;
    const d = pixels.data;
    return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
}

// Luminance moyenne de la partie centrale d'une case : 9 points répartis en
// grille, tous situés DANS le filet imprimé.
function luminositeCase(zone, h, pixels) {
    const demi = zone.cote * PART_ECHANTILLON / 2;
    let somme = 0;
    let n = 0;
    for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
            const q = appliquerHomographie(h, { x: zone.x + dx * demi, y: zone.y + dy * demi });
            if (!q) return 255;
            somme += luminance(pixels, q.x, q.y);
            n++;
        }
    }
    return n ? somme / n : 255;
}

function mediane(valeurs) {
    const tri = valeurs.slice().sort((a, b) => a - b);
    const milieu = Math.floor(tri.length / 2);
    return tri.length % 2 ? tri[milieu] : (tri[milieu - 1] + tri[milieu]) / 2;
}

/**
 * Lit UNE zone de la fiche dans une image.
 *
 * Règles :
 *   - une seule zone entière doit être visible (sinon « plusieurs » ou
 *     « cadrage ») ;
 *   - exactement une case dizaine et une case unité, numéro ≠ 00 ;
 *   - pour chaque exercice : zéro ou UNE case niveau (deux cases dans la même
 *     ligne = refus explicite « ligne ») ;
 *   - au moins une ligne cochée (« aucune » sinon).
 * Chaque ligne cochée donne une validation `{ mouvementId, rang }`.
 *
 * @param {object} args
 * @param {Array<{id:number, centre?:{x:number,y:number}, corners?:Array}>} args.marqueurs - marqueurs ArUco détectés (px image)
 * @param {{width:number,height:number,data:ArrayLike<number>}} args.pixels - l'image analysée (ImageData)
 * @param {object} [args.config] - config du module (pour l'ordre des mouvements)
 * @returns {{ok:true, code:string, validations:Array<{mouvementId:string,rang:number}>, h:number[], cases:Array, coches:object, candidats:number}
 *          |{ok:false, motif:string, h?:number[], cases?:Array, coches?:object, ligne?:number, candidats?:number}}
 */
export function lireFiche({ marqueurs, pixels, config } = {}) {
    const choix = choisirQuadruplet(marqueurs);
    if (!choix) return { ok: false, motif: 'cadrage' };
    const h = choix.h;
    if (!pixels || !pixels.data) return { ok: false, motif: 'cadrage', h, candidats: choix.candidats };

    const base = casesZone();
    const luminances = base.map(z => luminositeCase(z, h, pixels));
    // Niveau du papier = médiane des cases (la grande majorité sont vides).
    const seuil = Math.min(SEUIL_CASE, mediane(luminances) * RATIO_PAPIER);
    const cases = base.map((z, i) => ({ ...z, cochee: luminances[i] < seuil }));
    const coches = groupe => cases.filter(z => z.groupe === groupe && z.cochee).map(z => z.index);
    const tot = { dizaine: coches('dizaine'), unite: coches('unite'), niveau: coches('niveau') };
    const echec = (motif, extra = {}) => ({
        ok: false, motif, ...extra, h, cases, coches: tot, candidats: choix.candidats
    });

    if (choix.candidats > 1) return echec('plusieurs');

    if (tot.dizaine.length !== 1 || tot.unite.length !== 1) return echec('numero');
    const code = String(tot.dizaine[0] * 10 + tot.unite[0]);
    if (code === '0') return echec('numero');

    const liste = mouvementsFiche(config || construireConfigContratsDefaut());
    const validations = [];
    for (let m = 0; m < NB_MOUVEMENTS_FICHE; m++) {
        const dansLigne = tot.niveau.filter(k => Math.floor(k / NIVEAUX_FICHE.length) === m);
        if (dansLigne.length > 1) return echec('ligne', { ligne: m + 1 });
        if (dansLigne.length === 0) continue;
        const mouvement = liste[m];
        if (!mouvement) return echec('mouvement', { ligne: m + 1 });
        validations.push({
            mouvementId: mouvement.id,
            rang: NIVEAUX_FICHE[dansLigne[0] % NIVEAUX_FICHE.length]
        });
    }
    if (validations.length === 0) return echec('aucune');

    return { ok: true, code, validations, h, cases, coches: tot, candidats: choix.candidats };
}

/**
 * Récapitulatif lisible d'une zone lue (affiché avant d'enregistrer).
 * @param {object} resultat - retour de lireFiche()
 * @param {object} [config]
 * @returns {{code:string, nombre:number, lignes:Array<{exercice:number, mouvementId:string, mouvement:string, rang:number, niveau:string, texte:string}>, resume:string}|null}
 */
export function decrireFiche(resultat, config) {
    if (!resultat || !resultat.ok) return null;
    const mouvements = mouvementsFiche(config || construireConfigContratsDefaut());
    const lignes = (resultat.validations || []).map((v) => {
        const idx = mouvements.findIndex(m => m.id === v.mouvementId);
        const mouvement = idx >= 0 ? mouvements[idx] : null;
        const niveau = NIVEAUX_CROSS.find(n => n.rang === v.rang);
        const label = niveau ? niveau.label : ('N' + v.rang);
        return {
            exercice: idx + 1,
            mouvementId: v.mouvementId,
            mouvement: mouvement ? mouvement.label : '',
            rang: v.rang,
            niveau: label,
            texte: `EX ${idx + 1} ${label}`
        };
    });
    return {
        code: resultat.code,
        nombre: lignes.length,
        lignes,
        resume: `${lignes.length} niveau${lignes.length > 1 ? 'x' : ''} : `
            + lignes.map(l => l.texte).join(' · ')
    };
}

// ============================================================
// IMPRIMÉ — SVG A4 (210 × 297 mm), TROIS ZONES EMPILÉES
// ============================================================
function echapperSvg(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function nombre(v) { return Number(v).toFixed(2); }

/**
 * Un marqueur ArUco (7×7 cellules) : mêmes matrices que le détecteur
 * js-aruco, via scan-camera-core.js. Les cellules noires sont posées sur le
 * fond blanc de la feuille (zone claire autour = « quiet zone »).
 */
function marqueurSvg(m) {
    const matrice = generateMarkerMatrix(m.id);
    const pas = MARQUEUR_COTE / 7;
    const x0 = m.x - MARQUEUR_COTE / 2;
    const y0 = m.y - MARQUEUR_COTE / 2;
    let cases = '';
    for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
            if (matrice[r][c] === 0) {
                cases += `<rect x="${nombre(x0 + c * pas)}" y="${nombre(y0 + r * pas)}"`
                    + ` width="${nombre(pas)}" height="${nombre(pas)}"/>`;
            }
        }
    }
    return `<g fill="#000000">${cases}</g>`;
}

function ligneTexte(x, y, contenu, { taille = 3.2, gras = false, ancre = 'start' } = {}) {
    return `<text x="${nombre(x)}" y="${nombre(y)}" font-size="${taille}"`
        + `${gras ? ' font-weight="bold"' : ''} text-anchor="${ancre}">${echapperSvg(contenu)}</text>`;
}

// Coupe un libellé trop long pour la place disponible (largeur en mm).
// Estimation grossière Arial gras : ~0,58 em par caractère.
function tronquer(texte, largeurMm, taille) {
    const max = Math.max(1, Math.floor(largeurMm / (0.58 * taille)));
    const t = String(texte ?? '');
    if (t.length <= max) return t;
    if (max <= 1) return '…';
    return t.slice(0, max - 1).trimEnd() + '…';
}

// Le contenu d'UNE zone (coordonnées locales 0..210 × 0..96).
function zoneSvg({ mouvements, libelles }) {
    const boites = casesZone().map(z =>
        `<rect x="${nombre(z.x - z.cote / 2)}" y="${nombre(z.y - z.cote / 2)}"`
        + ` width="${z.cote}" height="${z.cote}" fill="none" stroke="#000000" stroke-width="0.45"/>`
    ).join('');

    const textes = [];
    // Titre + consigne (entre les deux marqueurs du haut).
    textes.push(ligneTexte(26, G.titreY, 'CROSS TRAINING · FICHE ATHLÈTE', { taille: 3.1, gras: true }));
    textes.push(ligneTexte(184, G.titreY, 'Feutre noir : 1 case max par exercice', { taille: 2.3, ancre: 'end' }));

    // Numéro : chiffres au-dessus des colonnes, étiquette des deux rangées.
    textes.push(ligneTexte(26, G.numero.yChiffres, 'MON NUMÉRO', { taille: 2.4, gras: true }));
    for (let i = 0; i < NB_CHIFFRES; i++) {
        textes.push(ligneTexte(G.numero.x0 + i * G.numero.pas, G.numero.yChiffres, i,
            { taille: 2.3, ancre: 'middle' }));
    }
    textes.push(ligneTexte(G.numero.etiquetteX, G.numero.yDizaine + 0.9, 'DIZAINE',
        { taille: 2.4, gras: true, ancre: 'end' }));
    textes.push(ligneTexte(G.numero.etiquetteX, G.numero.yUnite + 0.9, 'UNITÉ',
        { taille: 2.4, gras: true, ancre: 'end' }));

    // Colonnes d'exercices : en-tête N1..N4, libellé de chaque ligne.
    G.rangees.colonnes.forEach((col) => {
        col.xCases.forEach((x, k) => {
            textes.push(ligneTexte(x, G.enteteNiveauxY, 'N' + NIVEAUX_FICHE[k],
                { taille: 2.3, gras: true, ancre: 'middle' }));
        });
        col.exercices.forEach((m, rang) => {
            const y = G.rangees.y0 + rang * G.rangees.pas;
            const mouvement = mouvements[m];
            const brut = libelles
                ? `${m + 1}. ${mouvement ? mouvement.label : '—'}`
                : `EX ${m + 1}`;
            textes.push(ligneTexte(col.etiquetteX, y + 0.9,
                tronquer(brut, G.rangees.largeurLibelle, 2.5), { taille: 2.5, gras: true }));
        });
    });

    return MARQUEURS_ZONE.map(marqueurSvg).join('') + boites + textes.join('');
}

/**
 * Construit l'imprimé de la fiche : un SVG autonome, au format A4 exact
 * (210 × 297 mm), en noir sur blanc (aucun gris : seuillage robuste).
 * La page porte TROIS zones identiques (une par trio) ; recto/verso = deux
 * pages, soit six zones.
 * L'index des exercices suit l'ordre de la config : l'index lu sur la fiche
 * correspond donc toujours au même contrat.
 * @param {{config?:object, libelles?:boolean}} [options] - libelles=false : n'imprime que « EX 1 … EX 9 »
 * @returns {string} balise <svg>…</svg>
 */
export function genererFicheSvg({ config, libelles = true } = {}) {
    const contenu = zoneSvg({ mouvements: mouvementsFiche(config), libelles });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${FICHE.largeur}mm" height="${FICHE.hauteur}mm"`
        + ` viewBox="0 0 ${FICHE.largeur} ${FICHE.hauteur}" font-family="Arial, Helvetica, sans-serif" fill="#000000">`
        + `<rect width="${FICHE.largeur}" height="${FICHE.hauteur}" fill="#ffffff"/>`
        + ZONE.ys.map(y => `<g transform="translate(0 ${nombre(y)})">${contenu}</g>`).join('')
        + '</svg>';
}
