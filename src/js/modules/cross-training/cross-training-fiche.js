// src/js/modules/cross-training/cross-training-fiche.js
// Fiche papier « à cases » du module Cross Training — FICHE PAR LEÇON.
//
// Une feuille A4 porte DEUX bandes « athlète » IDENTIQUES (210 × 148,5 mm) :
// la feuille se coupe au milieu, chaque demi-feuille va à un athlète. Chaque
// bande est autonome — ses 4 marqueurs ArUco de coin, son numéro, son temps
// et une ligne par exercice de la leçon (2 à 4 exercices choisis par le
// professeur dans l'onglet Config).
//
// Principe : la fiche est GÉNÉRIQUE (aucun nom, aucun QR). L'athlète colorie
// UNE case par colonne — au feutre, case entièrement coloriée ou simple croix,
// noir ou rouge foncé :
//   - son numéro personnel : une case « dizaine » + une case « unité » ;
//   - le temps du WOD (si le professeur l'a activé) : minutes, dizaines puis
//     unités de secondes (format interne « mmss », ex. 435 = 4:35) ;
//   - pour chaque exercice de la leçon : le niveau atteint (N1..N4) et le
//     total de NO REP (0..9) ;
//   - le total de répétitions (0..199) : soit à COCHER (centaines 0-1,
//     dizaines, unités — `config.fiche.reps = 'cases'`), soit ÉCRIT À LA MAIN
//     (défaut, `reps = 'ecrit'`) dans TROIS cases de 10 mm — centaines (0 ou
//     1), dizaines, unités — précédées d'une BANDE DE RÉFÉRENCE de dix cases
//     où l'élève repasse les modèles gris 0..9 (voir cross-training-chiffres.js).
//     En mode écrit, l'élève NOIRCIT les cases au feutre noir ; cadres et
//     modèles sont imprimés en gris clair et disparaissent au seuillage.
// Une ligne laissée vide = exercice non réalisé (elle est ignorée) ; une ligne
// remplie donne une validation { mouvementId, rang, reps, noRep }.
//
// Correspondance « ligne n = exercice » : l'ordre de `exercicesLecon(config)`
// (les exercices retenus pour la leçon dans l'onglet Config, 2 à 4). Les
// libellés imprimés (option `libelles`) ne servent qu'à l'élève.
//
// Ce fichier ne touche ni au DOM ni à Firebase : tout est testable en Node.
//   - ZONE / MARQUEURS_ZONE / casesZone(config) : la géométrie d'UNE bande
//     (millimètres, origine en haut à gauche de la bande) — partagée par
//     l'imprimé ET par le décodeur ; casesEcrites(config) : les cases REP
//     manuscrites et la bande de référence ;
//   - genererFicheSvg() : l'imprimé (A4, 2 bandes empilées) ;
//   - choisirQuadruplet() : quelle bande est cadrée (les 4 identifiants de
//     marqueurs sont répétés d'une bande à l'autre) ;
//   - lireFiche() : le décodage d'une image (ImageData) ;
//   - decrireFiche() : le récapitulatif lisible affiché avant d'enregistrer.

import { generateMarkerMatrix } from '../scan-camera/scan-camera-core.js';
import {
    NIVEAUX_CROSS, NB_EXERCICES_FICHE, construireConfigContratsDefaut
} from './cross-training-config.js';
import {
    CHIFFRES, COTE_GRILLE, DISTANCE_MAX, grille, compterEncre, normaliser, classer, gabaritsModeles,
    lectureSure, traceSvgChiffre
} from './cross-training-chiffres.js';

export { NB_EXERCICES_FICHE };

// ============================================================
// GÉOMÉTRIE (millimètres, A4 portrait)
// ============================================================
export const FICHE = { largeur: 210, hauteur: 297 };

// La bande scannée : 210 × 148,5 mm, deux par page (2 × 148,5 = 297). La
// feuille se coupe au milieu : une bande = un athlète. Les marqueurs restent
// à 6 mm des bords pour survivre à la marge non imprimable des imprimantes.
export const ZONE = Object.freeze({
    largeur: 210,
    hauteur: 148.5,
    ys: [0, 148.5]
});
export const NB_ZONES = ZONE.ys.length;

// Marqueurs ArUco de calage (format js-aruco 7×7, cf. scan-camera-core.js),
// un par coin de la bande. MÊMES identifiants dans les deux bandes : le
// décodeur choisit le quadruplet qui forme une bande cohérente (voir
// choisirQuadruplet). Le centre du marqueur est le point de correspondance :
// il est retrouvé par l'intersection des diagonales, exacte en perspective.
export const MARQUEUR_COTE = 16; // mm
export const MARQUEURS_ZONE = [
    { id: 405, coin: 'haut-gauche', x: 14, y: 14 },
    { id: 682, coin: 'haut-droit', x: 196, y: 14 },
    { id: 819, coin: 'bas-gauche', x: 14, y: 134.5 },
    { id: 204, coin: 'bas-droit', x: 196, y: 134.5 }
];

export const NB_CHIFFRES = 10;      // cases 0..9 (numéro, dizaines, unités)
// Numéro personnel sur DEUX CHIFFRES : de 1 à 99 — le pavé du kiosk comme la
// fiche papier (dix colonnes 0..9 pour la dizaine et pour l'unité) acceptent
// les deux chiffres ; sans plafond de classe, un numéro 32 ou 45 reste valable.
// Sur la fiche NUMÉRIQUE (tambours de cross-training-verif.js), le tambour des
// dizaines reste borné à 3 par défaut (0..39, les classes usuelles) et ne
// s'élargit que si le numéro affiché dépasse 39 : voir dizaineMaxNumero().
export const NUMERO_MAX = 99;
export const NIVEAUX_FICHE = [1, 2, 3, 4];
export const NB_CENTAINES = 2;      // REP 0..199 : la centaine vaut 0 ou 1
export const NB_DIZAINES_SEC = 6;   // secondes : les dizaines vont de 0 à 5
// Positions dans la bande (mm). Les cases sont décrites par leur CENTRE.
//   - bloc du haut : à gauche le NUMÉRO (2 rangées de 10 colonnes), à droite
//     le TEMPS (3 rangées : minutes, dizaines puis unités de secondes) ; les
//     chiffres 0..9 sont imprimés une fois au-dessus des colonnes ;
//   - bloc des exercices : une ligne par exercice (2 rangées de cases) —
//     niveau N1..N4, REP (centaines 0-1, dizaines puis unités) et NO REP.
const G = Object.freeze({
    cote: 5,             // côté d'une case (mm)
    pasX: 5.8,           // entraxe des colonnes de chiffres
    pasY: 7.2,           // entraxe des rangées du bloc du haut
    titreY: 11,          // titre de la bande (entre les deux marqueurs du haut)
    consigneY: 17.8,
    haut: {
        yChiffres: 27.5, // ligne des chiffres imprimés au-dessus des colonnes
        y0: 31.6,        // première rangée de cases
        numero: { x0: 44, etiquetteX: 39.5 },
        temps: { x0: 132, etiquetteX: 127 }
    },
    legendeY: 52.5,      // légende posée au-dessus des lignes d'exercice
    lignes: { y0: 55.8, pas: 17.4, libelleX: 8, largeurLibelle: 30 },
    rangee1: 3.4,        // 1re rangée de cases d'une ligne (sous ses chiffres)
    rangee2: 11.9,       // 2e rangée : unités des REP
    chiffres2: 8.4,      // chiffres de la 2e rangée, sous la 1re rangée
    x: {
        niveau: [42.5, 48.3, 54.1, 59.9],
        centaines: [68, 73.8],
        dizaines: 81.3,
        norep: 141
    }
});

function yLigne(ligne) {
    return G.lignes.y0 + ligne * G.lignes.pas;
}

/**
 * Les exercices imprimés sur la fiche = ceux retenus pour la leçon
 * (`config.fiche.exercices`), dans l'ordre de cette sélection (l'onglet Config
 * la range dans l'ordre de la maquette), 4 au plus. Sans sélection valide
 * (config d'avant la fiche par leçon), les 4 premiers mouvements de l'athlète.
 * @param {object} [config]
 * @returns {Array<{id:string,label:string}>}
 */
export function exercicesLecon(config) {
    const cfg = config || construireConfigContratsDefaut();
    const athlete = (cfg && Array.isArray(cfg.roles))
        ? cfg.roles.find(r => r && r.id === 'athlete')
        : null;
    const contrats = (athlete && Array.isArray(athlete.contrats)) ? athlete.contrats : [];
    const ids = (cfg && cfg.fiche && Array.isArray(cfg.fiche.exercices)) ? cfg.fiche.exercices : [];
    const choisis = ids
        .map(id => contrats.find(c => c && c.id === id))
        .filter(Boolean)
        .slice(0, NB_EXERCICES_FICHE);
    if (choisis.length) return choisis;
    return contrats.slice(0, NB_EXERCICES_FICHE);
}

/**
 * Le champ « temps » (minutes + secondes) est-il imprimé sur la fiche ?
 * Activé par défaut ; le professeur peut le retirer dans l'onglet Config.
 * @param {object} [config]
 * @returns {boolean}
 */
export function tempsFiche(config) {
    const cfg = config || construireConfigContratsDefaut();
    return !(cfg && cfg.fiche && cfg.fiche.temps === false);
}

// ============================================================
// REP ÉCRITS À LA MAIN (défaut) — GÉOMÉTRIE DES CASES MANUSCRITES
// ============================================================
// Trois cases de 10 mm par exercice (centaines, dizaines, unités) et, en bas
// de bande, une BANDE DE RÉFÉRENCE de dix cases où l'élève écrit lui-même
// 0..9 en repassant les modèles gris : ces dix tracés sont ses gabarits de
// lecture (cross-training-chiffres.js). Cadres et modèles sont imprimés en
// gris clair — ils disparaissent au seuillage d'encre ; l'élève noircit.
export const REP_ECRITES = Object.freeze({
    cote: 10,                  // côté d'une case (mm)
    x: Object.freeze([68.6, 82.4, 96.2]), // centres : centaines, dizaines, unités
    decalY: 9.2,               // centre vertical d'une case sous le haut de ligne
    etiquetteY: 2.6            // libellé (CENT. · DIZ. · UNIT.) au-dessus
});

export const BANDE_REFERENCE = Object.freeze({
    cote: 10,
    nb: 10,
    x0: 57.3,                  // centre de la case du 0
    pas: 10.6,                 // entraxe des dix cases (52,3 → 157,7 mm)
    y: 132,                    // centre vertical (sous la 4e ligne, entre les marqueurs du bas)
    titreY: 125.1,
    chiffreY: 140.6,
    contenuModele: 7.2         // taille du modèle gris imprimé dans la case
});

export const GRIS_CADRE = '#bebebe'; // imprimé qui doit disparaître au seuillage

// Seuillage des cases ÉCRITES : l'encre est sous 55 % du niveau du papier ; le
// gris clair des cadres et des modèles (≈ 75 % du papier) reste au-dessus, même
// flouté par la mise à l'échelle de l'image (mesuré : 0 point d'encre sur un
// modèle gris jusqu'à 0,65). 0,55 lit le feutre noir, le stylo bleu fin et le
// crayon foncé (≥ 21 points d'encre mesurés) là où 0,45 perdait le stylo fin
// (9 points → case vide) et tout le crayon.
// (Les cases à cocher gardent RATIO_PAPIER = 0,6 : le rouge foncé y est admis.)
export const RATIO_ENCRE = 0.55;
export const PART_ECHANTILLON_ECRIT = 0.84; // part centrale de la case échantillonnée
// Résolution de l'échantillonnage : la case est lue à ~1 point par pixel
// (coteEchantillon), bornée ci-dessous. Le 20 fixe d'avant sous-échantillonnait
// une case de 38 px (1 point tous les 1,6 px) : un trait de stylo de 1–2 px se
// fragmentait en pointillés et la distance de chamfer perdait le chiffre. Une
// case de 61 px (image native 1280) passe ainsi à 52 points, puis la
// normalisation 16×16 ramène tous les tracés à la même taille.
export const GRILLE_ECRITE_MIN = 20;   // plancher (case lointaine, image 640 px)
export const GRILLE_ECRITE_MAX = 56;   // plafond (case de 61 px : 1 point par pixel)
export const PART_ENCRE_MIN = 0.02;    // part minimale de points encrés = case non vide
// 2 % de la grille : 8 points sur 20×20 (l'ancien MIN_ENCRE), 36 sur 42×42 —
// un chiffre au trait fin en pose toujours ≥ 4 %, une tache de poussière non.

/**
 * Le champ REP est-il ÉCRIT À LA MAIN (trois cases manuscrites + bande de
 * référence) ? Vrai par défaut ; `config.fiche.reps = 'cases'` rétablit les
 * cases à cocher (centaines, dizaines, unités).
 * @param {object} [config]
 * @returns {boolean}
 */
export function repsEcrits(config) {
    const cfg = config || construireConfigContratsDefaut();
    return !(cfg && cfg.fiche && cfg.fiche.reps === 'cases');
}

/**
 * Les cases ÉCRITES d'une bande : trois cases REP par exercice de la leçon
 * puis les dix cases de la bande de référence. Vide si `reps = 'cases'`.
 * @param {object} [config]
 * @returns {Array<{groupe:string, ligne?:number, position?:number, valeur?:number, x:number, y:number, cote:number}>}
 */
export function casesEcrites(config) {
    const cfg = config || construireConfigContratsDefaut();
    if (!repsEcrits(cfg)) return [];
    const cases = [];
    exercicesLecon(cfg).forEach((_, ligne) => {
        REP_ECRITES.x.forEach((x, position) => {
            cases.push({
                groupe: 'reps-ecrit', ligne, position,
                x, y: yLigne(ligne) + REP_ECRITES.decalY, cote: REP_ECRITES.cote
            });
        });
    });
    for (let i = 0; i < BANDE_REFERENCE.nb; i++) {
        cases.push({
            groupe: 'reference', valeur: i,
            x: BANDE_REFERENCE.x0 + i * BANDE_REFERENCE.pas,
            y: BANDE_REFERENCE.y, cote: BANDE_REFERENCE.cote
        });
    }
    return cases;
}

/**
 * Toutes les cases d'UNE bande, dans l'ordre de lecture du décodeur.
 * @param {object} [config] - config du module (exercices de la leçon, temps)
 * @returns {Array<{index:number, groupe:string, valeur:number|string, ligne?:number, x:number, y:number, cote:number}>}
 */
export function casesZone(config) {
    const cfg = config || construireConfigContratsDefaut();
    const cases = [];
    const ajouter = (cas) => { cases.push({ index: cases.length, ...cas }); };

    // Numéro : une case par chiffre (0..9), rangée des dizaines puis des unités.
    for (let i = 0; i < NB_CHIFFRES; i++) {
        const x = G.haut.numero.x0 + i * G.pasX;
        ajouter({ groupe: 'dizaine', valeur: i, x, y: G.haut.y0, cote: G.cote });
        ajouter({ groupe: 'unite', valeur: i, x, y: G.haut.y0 + G.pasY, cote: G.cote });
    }

    // Temps : minutes, dizaines de secondes (0..5) puis unités de secondes.
    if (tempsFiche(cfg)) {
        for (let i = 0; i < NB_CHIFFRES; i++) {
            const x = G.haut.temps.x0 + i * G.pasX;
            ajouter({ groupe: 'minute', valeur: i, x, y: G.haut.y0, cote: G.cote });
            ajouter({ groupe: 'seconde-unite', valeur: i, x, y: G.haut.y0 + 2 * G.pasY, cote: G.cote });
        }
        for (let i = 0; i < NB_DIZAINES_SEC; i++) {
            ajouter({
                groupe: 'seconde-dizaine', valeur: i,
                x: G.haut.temps.x0 + i * G.pasX, y: G.haut.y0 + G.pasY, cote: G.cote
            });
        }
    }

    // Une ligne par exercice de la leçon : niveau et NO REP (cases à cocher),
    // puis les REP à cocher — sauf en mode « écrit » où les trois cases
    // manuscrites vivent dans casesEcrites().
    const ecrit = repsEcrits(cfg);
    exercicesLecon(cfg).forEach((_, ligne) => {
        const y = yLigne(ligne);
        NIVEAUX_FICHE.forEach((rang, k) => {
            ajouter({ groupe: 'niveau', ligne, valeur: rang, x: G.x.niveau[k], y: y + G.rangee1, cote: G.cote });
        });
        for (let i = 0; i < NB_CHIFFRES; i++) {
            ajouter({ groupe: 'norep', ligne, valeur: i, x: G.x.norep + i * G.pasX, y: y + G.rangee1, cote: G.cote });
        }
        if (ecrit) return;
        for (let i = 0; i < NB_CENTAINES; i++) {
            ajouter({ groupe: 'reps-centaine', ligne, valeur: i, x: G.x.centaines[i], y: y + G.rangee1, cote: G.cote });
        }
        for (let i = 0; i < NB_CHIFFRES; i++) {
            const x = G.x.dizaines + i * G.pasX;
            ajouter({ groupe: 'reps-dizaine', ligne, valeur: i, x, y: y + G.rangee1, cote: G.cote });
            ajouter({ groupe: 'reps-unite', ligne, valeur: i, x, y: y + G.rangee2, cote: G.cote });
        }
    });

    return cases;
}

// ============================================================
// HOMOGRAPHIE (4 points de la bande → 4 points de l'image)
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
// QUELLE BANDE EST CADRÉE ? (mêmes 4 identifiants dans les 2 bandes)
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

// Les 4 coins (mm, repère de la bande) du carré imprimé d'un marqueur.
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
// quadruplets « bricolés » avec des marqueurs pris dans deux bandes voisines :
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
 * Choisit le quadruplet de marqueurs qui forme UNE BANDE cohérente.
 *
 * Les quatre identifiants (405 / 682 / 819 / 204) existent dans chacune des
 * deux bandes : avec la feuille entière visible, plusieurs quadruplets sont
 * possibles. On ne garde que les quadruplets :
 *   - convexes et de SENS DIRECT (haut-gauche → haut-droit → bas-droit →
 *     bas-gauche : une caméra ne fabrique pas d'image en miroir) ;
 *   - « vides » : aucun autre marqueur de la fiche à l'intérieur (les
 *     quadruplets mélangeant deux bandes voisines en contiennent toujours) ;
 *   - cohérents en taille (voir tailleCoherente).
 * `candidats` compte les quadruplets valables : au-delà de 1, les deux bandes
 * entières sont visibles et la lecture est refusée (on scanne une bande à la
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
 * Homographie bande (mm) → image (px) pour la bande cadrée.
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
// Une case est lue par FRACTION de points sombres, pas par une moyenne :
//   - une case entièrement coloriée au feutre donne ~100 % ;
//   - une simple CROIX (deux traits) donne ~30-45 % — elle est acceptée,
//     c'est ce que font la plupart des élèves ;
//   - une case vide donne 0 % (son filet imprimé est en dehors de la part
//     échantillonnée).
// Un point est « sombre » quand sa luminance passe sous RATIO_PAPIER fois le
// niveau du papier : le rouge foncé (255,0,0 → luminance 76) est sombre, le
// rouge pâle (255,150,150 → 181) non. Le seuil suit l'exposition de la photo
// (papier grisé en salle) : le niveau du papier est la médiane des cases.
export const RATIO_PAPIER = 0.6;   // sombre sous 60 % du niveau du papier
export const SEUIL_CASE = 150;     // plafond absolu du seuil (photos claires)
// Part centrale échantillonnée : 0,52, soit 2,6 mm sur une case de 5 mm. Le
// filet imprimé (0,45 mm, demi-épaisseur 0,225 mm) laisse ainsi 0,975 mm de
// marge : même avec un décalage d'impression ou d'homographie de 0,6 mm et le
// flou de la mise à l'échelle — mesurés en synthèse à 3 et 3,8 px/mm — aucune
// case vide ne touche le filet. À 0,72, 80 cases vides passaient pour cochées
// dès 0,4 mm de décalage. Une croix d'élève reste à ≈ 0,39 de points sombres,
// bien au-dessus de FRACTION_MIN.
export const PART_ECHANTILLON = 0.52;
export const GRILLE = 7;           // 7 × 7 points par case
export const FRACTION_MIN = 0.22;  // au moins 22 % de points sombres = cochée

function luminance(pixels, x, y) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (!(px >= 0 && py >= 0 && px < pixels.width && py < pixels.height)) return 255;
    const i = (py * pixels.width + px) * 4;
    const d = pixels.data;
    return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
}

// Les GRILLE×GRILLE luminances de la partie centrale d'une case (le filet
// imprimé et les débordements du feutre sont ainsi ignorés).
function luminancesCase(zone, h, pixels) {
    const demi = zone.cote * PART_ECHANTILLON / 2;
    const valeurs = [];
    for (let iy = 0; iy < GRILLE; iy++) {
        const fy = GRILLE > 1 ? (iy / (GRILLE - 1) - 0.5) * 2 : 0;
        for (let ix = 0; ix < GRILLE; ix++) {
            const fx = GRILLE > 1 ? (ix / (GRILLE - 1) - 0.5) * 2 : 0;
            const x = zone.x + fx * demi;
            const y = zone.y + fy * demi;
            const w = h[6] * x + h[7] * y + 1;
            if (Math.abs(w) < 1e-12) { valeurs.push(255); continue; }
            valeurs.push(luminance(
                pixels,
                (h[0] * x + h[1] * y + h[2]) / w,
                (h[3] * x + h[4] * y + h[5]) / w
            ));
        }
    }
    return valeurs;
}

function mediane(valeurs) {
    const tri = valeurs.slice().sort((a, b) => a - b);
    const milieu = Math.floor(tri.length / 2);
    return tri.length % 2 ? tri[milieu] : (tri[milieu - 1] + tri[milieu]) / 2;
}

// Classe toutes les cases : `fraction` = part de points sombres, `cochee`
// quand elle dépasse FRACTION_MIN. Rend aussi `papier` (niveau du papier lu
// sur la bande), qui sert de référence au seuillage des cases écrites.
function classerCases(base, h, pixels) {
    const echantillons = base.map(z => luminancesCase(z, h, pixels));
    const moyennes = echantillons.map(v => v.reduce((a, b) => a + b, 0) / (v.length || 1));
    // Niveau du papier = médiane des cases (la grande majorité sont vides).
    const papier = mediane(moyennes);
    const seuil = Math.min(SEUIL_CASE, papier * RATIO_PAPIER);
    const cases = base.map((z, i) => {
        const v = echantillons[i];
        const sombres = v.reduce((acc, l) => acc + (l < seuil ? 1 : 0), 0);
        const fraction = v.length ? sombres / v.length : 0;
        return { ...z, fraction, cochee: fraction >= FRACTION_MIN };
    });
    return { cases, papier };
}

// ============================================================
// CASES ÉCRITES : ÉCHANTILLONNAGE, BANDE DE RÉFÉRENCE, LECTURE
// ============================================================
// Nombre de points de la grille d'une case écrite : la case est projetée par
// l'homographie dans l'image, on mesure sa taille en pixels et on prend ~1
// point par pixel sur la part échantillonnée (borné à GRILLE_ECRITE_MIN/MAX).
// Un échantillonnage plus fin que le pixel n'apporte rien ; plus grossier
// (l'ancien 20 fixe) perd les traits fins par fragmentation.
// @param {{x:number,y:number,cote:number}} zone - case en mm
// @param {number[]} h - homographie bande (mm) → image (px)
// @returns {number}
export function coteEchantillon(zone, h) {
    const demi = zone.cote / 2;
    const a = appliquerHomographie(h, { x: zone.x - demi, y: zone.y - demi });
    const b = appliquerHomographie(h, { x: zone.x + demi, y: zone.y - demi });
    const c = appliquerHomographie(h, { x: zone.x - demi, y: zone.y + demi });
    if (!a || !b || !c) return GRILLE_ECRITE_MIN;
    const cotePx = Math.max(
        Math.hypot(b.x - a.x, b.y - a.y),
        Math.hypot(c.x - a.x, c.y - a.y)
    );
    const points = Math.round(cotePx * PART_ECHANTILLON_ECRIT) + 1;
    return Math.max(GRILLE_ECRITE_MIN, Math.min(GRILLE_ECRITE_MAX, points));
}

// Encre minimale d'une grille : 2 % des points (PART_ENCRE_MIN), au moins 4.
function encreMinimale(cote) {
    return Math.max(4, Math.round(PART_ENCRE_MIN * cote * cote));
}

// Tampon de luminances d'une case, réutilisé d'une case à l'autre : la lecture
// est synchrone, aucune allocation par case ni par trame.
let tamponLum = new Float32Array(GRILLE_ECRITE_MIN * GRILLE_ECRITE_MIN);
const histogrammeLum = new Uint16Array(256);

// Plancher du papier local par rapport au papier de la bande (classerCases) :
// une case entièrement noircie, ou une ombre très profonde, ne doit pas faire
// s'effondrer le seuil — au pire le seuil reste celui d'un papier deux fois
// plus sombre que la médiane des cases.
export const PART_PAPIER_MIN = 0.5;

// 90e centile des luminances d'une case (histogramme 0..255 : O(n), sans tri).
// Le papier occupe la grande majorité de la case : un chiffre au feutre, même
// épais, laisse plus de 15 % de papier clair. Ce centile suit donc l'éclairage
// LOCAL de la case (ombre en dégradé, lampe d'un côté) et ignore l'encre.
function centile90(luminances, n) {
    histogrammeLum.fill(0);
    for (let i = 0; i < n; i++) {
        let v = Math.round(luminances[i]);
        if (v < 0) v = 0;
        else if (v > 255) v = 255;
        histogrammeLum[v] += 1;
    }
    const cible = n * 0.9;
    let cumul = 0;
    for (let v = 0; v < 256; v++) {
        cumul += histogrammeLum[v];
        if (cumul >= cible) return v;
    }
    return 255;
}

// Supprime les points encrés ISOLÉS (aucun voisin encré parmi les 8) : bruit du
// capteur ou poussière sur la vitre. Un trait de 1 px survit (ses points se
// touchent), une poussière de 1 px non. Un point isolé n'ayant par définition
// aucun voisin encré, on peut l'effacer pendant le parcours sans fausser le
// compte des voisins des autres points.
function nettoyerIsolees(g) {
    const { cote, donnees } = g;
    for (let y = 0; y < cote; y++) {
        for (let x = 0; x < cote; x++) {
            const i = y * cote + x;
            if (!donnees[i]) continue;
            let voisin = false;
            for (let dy = -1; dy <= 1 && !voisin; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= cote) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    if (!dx && !dy) continue;
                    const xx = x + dx;
                    if (xx < 0 || xx >= cote) continue;
                    if (donnees[yy * cote + xx]) { voisin = true; break; }
                }
            }
            if (!voisin) donnees[i] = 0;
        }
    }
}

// Une case écrite (10 mm) est échantillonnée sur sa part centrale
// (PART_ECHANTILLON_ECRIT) en cote × cote points (coteEchantillon), puis
// seuillée à RATIO_ENCRE × PAPIER LOCAL : seul le feutre noir (ou rouge foncé)
// passe, les cadres et modèles gris clair (≈ 0,75 du papier) restent au-dessus
// du seuil, même dans une ombre où le papier de la case est plus sombre que la
// médiane des cases de la bande. Une case sans assez d'encre (PART_ENCRE_MIN)
// est vide.
// @param {{x:number,y:number,cote:number}} zone - case en mm
// @param {number[]} h - homographie bande (mm) → image (px)
// @param {{width:number,height:number,data:ArrayLike<number>}} pixels
// @param {number} papier - niveau du papier de la bande (classerCases)
// @returns {{cote:number, donnees:Uint8Array}|null} null si la case est vide
function grilleCaseEcrite(zone, h, pixels, papier) {
    const cote = coteEchantillon(zone, h);
    const n = cote * cote;
    if (tamponLum.length < n) tamponLum = new Float32Array(n);
    const lum = tamponLum;
    const demi = zone.cote * PART_ECHANTILLON_ECRIT / 2;
    let k = 0;
    for (let j = 0; j < cote; j++) {
        const fy = cote > 1 ? (j / (cote - 1) - 0.5) * 2 : 0;
        for (let i = 0; i < cote; i++) {
            const fx = cote > 1 ? (i / (cote - 1) - 0.5) * 2 : 0;
            const x = zone.x + fx * demi;
            const y = zone.y + fy * demi;
            const w = h[6] * x + h[7] * y + 1;
            if (Math.abs(w) < 1e-12) { lum[k] = 255; k += 1; continue; }
            lum[k] = luminance(
                pixels,
                (h[0] * x + h[1] * y + h[2]) / w,
                (h[3] * x + h[4] * y + h[5]) / w
            );
            k += 1;
        }
    }
    const papierCase = Math.max(centile90(lum, n), PART_PAPIER_MIN * papier);
    const seuil = Math.min(SEUIL_CASE, papierCase * RATIO_ENCRE);
    const g = grille(cote);
    for (let i = 0; i < n; i++) if (lum[i] < seuil) g.donnees[i] = 1;
    nettoyerIsolees(g);
    return compterEncre(g) >= encreMinimale(cote) ? g : null;
}

// Les gabarits de lecture d'une bande : TOUS les modèles imprimés, plus les
// chiffres écrits par l'élève dans la bande de référence (son écriture à lui).
// Avant, un chiffre écrit dans la bande de référence REMPLAÇAIT son modèle :
// un repassage raté (modèle mal suivi, tache, case à moitié vide) brouillait
// ce chiffre pour toute la fiche. Le classement prend désormais, pour chaque
// chiffre, la meilleure des deux distances (classer()) — la référence aide
// quand elle est fidèle, le modèle prend le relais sinon.
function gabaritsFiche(casesEcritesZone, h, pixels, papier) {
    const gabarits = [];
    const prises = [];
    casesEcritesZone.filter(z => z.groupe === 'reference').forEach((z) => {
        const g = grilleCaseEcrite(z, h, pixels, papier);
        const normalisee = g ? normaliser(g) : null;
        if (!normalisee) return;
        gabarits.push({ chiffre: z.valeur, grille: normalisee, source: 'eleve' });
        prises.push(z.valeur);
    });
    gabaritsModeles().forEach((m) => {
        gabarits.push({ chiffre: m.chiffre, grille: m.grille, dt: m.dt, source: 'modele' });
    });
    return {
        gabarits,
        prises,
        manquantes: CHIFFRES.filter(c => !prises.includes(c))
    };
}

const POSITIONS_REPS = ['centaines', 'dizaines', 'unités'];
const CENTAINES = Object.freeze([0, 1]);

// Lit les trois cases REP écrites d'une ligne et rend les chiffres reconnus,
// leurs doutes et la valeur (0..199).
function lireRepEcrites(zonesLigne, h, pixels, papier, gabarits, numeroLigne) {
    const chiffres = [];
    const doutes = [];
    let encre = false;
    (zonesLigne || []).forEach((z, position) => {
        const g = grilleCaseEcrite(z, h, pixels, papier);
        if (!g) {
            chiffres.push({
                position, vide: true, chiffre: null, doute: false,
                distance: null, marge: null, seconde: null, grille: null
            });
            return;
        }
        encre = true;
        const normalisee = normaliser(g);
        const grilleChiffre = normalisee ? normalisee.donnees : null;
        const libre = classer(normalisee, gabarits);
        // Centaines : seuls 0 et 1 sont possibles (REP ≤ 199).
        const borne = position === 0 ? classer(normalisee, gabarits, CENTAINES) : libre;
        const retenu = borne || libre;
        if (!retenu) {
            chiffres.push({
                position, vide: false, chiffre: null, doute: true,
                distance: null, marge: null, seconde: null, grille: grilleChiffre
            });
            doutes.push(`EX ${numeroLigne} ${POSITIONS_REPS[position]} : chiffre illisible`);
            return;
        }
        const seconde = retenu.scores[1] ? retenu.scores[1].chiffre : null;
        let doute = !lectureSure(retenu);
        if (position === 0 && libre && !CENTAINES.includes(libre.chiffre)) doute = true;
        if (doute) {
            const quoi = `EX ${numeroLigne} ${POSITIONS_REPS[position]}`;
            if (position === 0 && libre && !CENTAINES.includes(libre.chiffre)) {
                doutes.push(`${quoi} : centaine impossible (0 ou 1)`);
            } else if (retenu.distance > DISTANCE_MAX) {
                doutes.push(`${quoi} : tracé peu lisible`);
            } else {
                doutes.push(`${quoi} : ${retenu.chiffre} ou ${seconde === null ? '?' : seconde} ?`);
            }
        }
        chiffres.push({
            position, vide: false, chiffre: retenu.chiffre,
            distance: retenu.distance, marge: retenu.marge, doute, seconde,
            grille: grilleChiffre
        });
    });
    const valeur = (k) => {
        const c = chiffres[k];
        return c && Number.isInteger(c.chiffre) ? c.chiffre : 0;
    };
    return { reps: valeur(0) * 100 + valeur(1) * 10 + valeur(2), chiffres, doutes, encre };
}

/**
 * Lit UNE bande de la fiche dans une image.
 *
 * Règles :
 *   - une seule bande entière doit être visible (sinon « plusieurs » ou
 *     « cadrage ») ;
 *   - exactement une case dizaine et une case unité, numéro ≠ 00 ;
 *   - temps (si imprimé) : une case au plus par rangée ; aucune = pas de temps ;
 *   - par exercice : une case au plus par colonne (niveau, NO REP) ; une ligne
 *     vide est ignorée ; une ligne remplie doit porter un niveau ;
 *   - REP : à cocher (une case au plus par colonne, comme le niveau) ou
 *     ÉCRITS (défaut) — trois chiffres lus au feutre noir, gabarits pris dans
 *     la bande de référence de l'élève puis, à défaut, sur les modèles
 *     imprimés ; les lectures douteuses ne refusent rien, elles remontent
 *     dans `ecrit.doutes` pour l'écran de vérification ;
 *   - au moins une ligne remplie (« aucune » sinon).
 * Chaque ligne remplie donne une validation `{ mouvementId, rang, reps, noRep }`.
 * En mode écrit, `ecrit` porte le détail : cases de référence prises, chiffres
 * reconnus par ligne (distance, marge, doute, seconde hypothèse) et la liste
 * des doutes rédigés.
 *
 * @param {object} args
 * @param {Array<{id:number, centre?:{x:number,y:number}, corners?:Array}>} args.marqueurs - marqueurs ArUco détectés (px image)
 * @param {{width:number,height:number,data:ArrayLike<number>}} args.pixels - l'image analysée (ImageData)
 * @param {object} [args.config] - config du module (exercices de la leçon, temps, reps)
 * @returns {{ok:true, code:string, temps:number|null, validations:Array, h:number[], cases:Array, coches:object, candidats:number, ecrit:object|null, signature:string}
 *          |{ok:false, motif:string, h?:number[], cases?:Array, ligne?:number, champ?:string, candidats?:number}}
 */
export function lireFiche({ marqueurs, pixels, config } = {}) {
    const cfg = config || construireConfigContratsDefaut();
    const choix = choisirQuadruplet(marqueurs);
    if (!choix) return { ok: false, motif: 'cadrage' };
    const h = choix.h;
    if (!pixels || !pixels.data) return { ok: false, motif: 'cadrage', h, candidats: choix.candidats };

    const base = casesZone(cfg);
    const { cases, papier } = classerCases(base, h, pixels);
    const echec = (motif, extra = {}) => ({
        ok: false, motif, ...extra, h, cases, candidats: choix.candidats
    });
    if (choix.candidats > 1) return echec('plusieurs');

    // Valeurs cochées d'un groupe (et d'une ligne d'exercice).
    const coche = (groupe, ligne) => cases
        .filter(z => z.groupe === groupe && (ligne === undefined || z.ligne === ligne) && z.cochee)
        .map(z => z.valeur);

    // --- numéro : une case par rangée, numéro ≠ 00 ---
    const dizaine = coche('dizaine');
    const unite = coche('unite');
    if (dizaine.length !== 1 || unite.length !== 1) return echec('numero');
    const code = String(dizaine[0] * 10 + unite[0]);
    if (code === '0') return echec('numero');

    // --- temps (si le champ est imprimé) : une case au plus par rangée ---
    let temps = null;
    if (tempsFiche(cfg)) {
        const minutes = coche('minute');
        const secDizaines = coche('seconde-dizaine');
        const secUnites = coche('seconde-unite');
        if (minutes.length > 1 || secDizaines.length > 1 || secUnites.length > 1) return echec('temps');
        if (minutes.length + secDizaines.length + secUnites.length > 0) {
            const valeur = (minutes[0] || 0) * 100 + (secDizaines[0] || 0) * 10 + (secUnites[0] || 0);
            temps = valeur > 0 ? valeur : null; // 0:00 n'est pas un temps
        }
    }

    // --- REP écrits : gabarits (modèles + bande de référence) et papier de la bande ---
    // Le papier sert de référence au seuillage LOCAL de chaque case écrite
    // (grilleCaseEcrite) : le niveau du papier médian des cases de la bande.
    const ecrit = repsEcrits(cfg);
    let gabarits = [];
    let ecrites = [];
    let infoEcrit = null;
    if (ecrit) {
        ecrites = casesEcrites(cfg);
        const lu = gabaritsFiche(ecrites, h, pixels, papier);
        gabarits = lu.gabarits;
        infoEcrit = {
            reference: { prises: lu.prises, manquantes: lu.manquantes },
            lignes: [], doutes: []
        };
    }

    // --- une ligne par exercice de la leçon ---
    const exercices = exercicesLecon(cfg);
    const validations = [];
    const lignes = [];
    const partiesSignature = [];
    for (let ligne = 0; ligne < exercices.length; ligne++) {
        const niveaux = coche('niveau', ligne);
        const noReps = coche('norep', ligne);

        // Deux cases dans la même colonne : refus explicite.
        if (niveaux.length > 1) return echec('ligne', { ligne: ligne + 1, champ: 'niveau' });
        if (noReps.length > 1) return echec('ligne', { ligne: ligne + 1, champ: 'norep' });

        let reps;
        let remplie;
        let motifEcrit = '';
        if (ecrit) {
            // REP écrits au feutre : trois chiffres lus sur les cases de la ligne.
            const zonesLigne = ecrites.filter(z => z.groupe === 'reps-ecrit' && z.ligne === ligne);
            const lue = lireRepEcrites(zonesLigne, h, pixels, papier, gabarits, ligne + 1);
            reps = lue.reps;
            remplie = niveaux.length + noReps.length + (lue.encre ? 1 : 0) > 0;
            infoEcrit.lignes[ligne] = lue.encre ? lue : null;
            if (lue.encre) infoEcrit.doutes.push(...lue.doutes);
            // Motif de présence d'encre (case vide ou remplie), pas la valeur :
            // voir signatureLecture().
            motifEcrit = lue.chiffres.map(c => (c.vide ? '.' : 'X')).join('');
        } else {
            const centaines = coche('reps-centaine', ligne);
            const dizaines = coche('reps-dizaine', ligne);
            const unites = coche('reps-unite', ligne);
            if (centaines.length > 1 || dizaines.length > 1 || unites.length > 1) {
                return echec('ligne', { ligne: ligne + 1, champ: 'reps' });
            }
            reps = (centaines[0] || 0) * 100 + (dizaines[0] || 0) * 10 + (unites[0] || 0);
            remplie = niveaux.length + centaines.length + dizaines.length + unites.length + noReps.length > 0;
        }

        if (!remplie) { lignes.push(null); continue; } // exercice non réalisé
        if (niveaux.length === 0) return echec('niveau', { ligne: ligne + 1 });

        const mouvement = exercices[ligne];
        if (!mouvement) return echec('mouvement', { ligne: ligne + 1 });

        const noRep = noReps[0] || 0;
        validations.push({ mouvementId: mouvement.id, rang: niveaux[0], reps, noRep });
        lignes.push({ niveau: niveaux[0], reps, noRep });
        partiesSignature.push(ecrit
            ? `${mouvement.id}:${niveaux[0]}:${motifEcrit}:${noRep}`
            : `${mouvement.id}:${niveaux[0]}:${reps}:${noRep}`);
    }
    if (validations.length === 0) return echec('aucune');

    return {
        ok: true, code, temps, validations,
        h, cases, candidats: choix.candidats,
        coches: { dizaine: dizaine[0], unite: unite[0], temps, lignes },
        ecrit: infoEcrit,
        signature: [code, temps || '', ...partiesSignature].join('|')
    };
}

/**
 * Signature de stabilité d'une lecture : trame après trame, une fiche tenue
 * immobile donne la même signature — numéro, temps, lignes remplies, niveaux,
 * NO REP, cases à cocher des REP en mode « cases » et, en mode écrit, la
 * simple PRÉSENCE d'encre dans les trois cases manuscrites. La VALEUR d'un
 * chiffre écrit n'y figure pas : un chiffre lu avec hésitation d'une trame à
 * l'autre (orange à l'écran) ne doit pas empêcher la fiche d'être acceptée ;
 * l'élève le vérifie ou le corrige dans l'écran de confirmation, qui fait foi.
 * @param {object} resultat - retour de lireFiche()
 * @returns {string} chaîne vide si la lecture n'est pas valide
 */
export function signatureLecture(resultat) {
    if (!resultat || !resultat.ok) return '';
    return typeof resultat.signature === 'string' ? resultat.signature : '';
}

/**
 * Grille binaire en texte : une ligne de `cote` caractères '0'/'1' par ligne
 * de la grille, lignes séparées par « / » (16 × 16 = 16 lignes de 16).
 * @param {Uint8Array} donnees
 * @param {number} [cote]
 * @returns {string}
 */
function motifBinaire(donnees, cote = COTE_GRILLE) {
    const lignes = [];
    for (let y = 0; y < cote; y++) {
        let ligne = '';
        for (let x = 0; x < cote; x++) ligne += donnees[y * cote + x] ? '1' : '0';
        lignes.push(ligne);
    }
    return lignes.join('/');
}

/**
 * Relevé de DIAGNOSTIC des chiffres écrits (pour constituer des fixtures
 * réelles et régler les seuils) : grilles binaires 16×16 normalisées de chaque
 * chiffre, distance, marge, seconde hypothèse, valeur lue et valeur corrigée
 * par l'élève à l'écran de vérification. AUCUNE image, aucun numéro d'athlète,
 * aucun nom : seulement des tracés de chiffres.
 *
 * Exporté UNIQUEMENT à la demande (bouton de l'écran de vérification) — jamais
 * automatiquement, jamais envoyé : le fichier reste sur la tablette.
 *
 * @param {object} resultat - retour de lireFiche()
 * @param {object} [config] - config du module (associe chaque ligne à sa validation)
 * @returns {{version:number, date:string, reference:object, lignes:Array}|null}
 */
export function diagnosticEcrit(resultat, config) {
    if (!resultat || !resultat.ok || !resultat.ecrit) return null;
    const exercices = exercicesLecon(config || construireConfigContratsDefaut());
    const validations = resultat.validations || [];
    const lignes = [];
    (resultat.ecrit.lignes || []).forEach((lue, ligne) => {
        if (!lue) return;
        const mouvement = exercices[ligne];
        const validation = mouvement
            ? validations.find(v => v.mouvementId === mouvement.id)
            : null;
        const chiffres = (lue.chiffres || []).map((c) => ({
            position: c.position,
            vide: !!c.vide,
            chiffre: c.chiffre === undefined ? null : c.chiffre,
            doute: !!c.doute,
            distance: Number.isFinite(c.distance) ? Number(c.distance.toFixed(4)) : null,
            marge: Number.isFinite(c.marge) ? Number(c.marge.toFixed(4)) : null,
            seconde: c.seconde === undefined ? null : c.seconde,
            grille: c.grille ? motifBinaire(c.grille) : null
        }));
        lignes.push({
            ligne: ligne + 1,
            valeur: lue.reps,
            corrige: validation ? validation.reps : lue.reps,
            chiffres
        });
    });
    const reference = resultat.ecrit.reference || {};
    return {
        version: 1,
        date: new Date().toISOString(),
        reference: {
            prises: Array.isArray(reference.prises) ? reference.prises.slice() : [],
            manquantes: Array.isArray(reference.manquantes) ? reference.manquantes.slice() : []
        },
        lignes
    };
}

/**
 * Formate un temps interne « mmss » (435 → « 4:35 »). Vide si absent.
 * @param {number|string} mmss
 * @returns {string}
 */
export function formaterTemps(mmss) {
    const v = parseInt(mmss, 10);
    if (!(v > 0)) return '';
    return `${Math.floor(v / 100)}:${String(v % 100).padStart(2, '0')}`;
}

/**
 * Récapitulatif lisible d'une bande lue (affiché avant d'enregistrer).
 * @param {object} resultat - retour de lireFiche()
 * @param {object} [config]
 * @returns {{code:string, nombre:number, temps:number|null, tempsTexte:string, lignes:Array, resume:string}|null}
 */
export function decrireFiche(resultat, config) {
    if (!resultat || !resultat.ok) return null;
    const exercices = exercicesLecon(config || construireConfigContratsDefaut());
    const lignes = (resultat.validations || []).map((v) => {
        const idx = exercices.findIndex(m => m.id === v.mouvementId);
        const mouvement = idx >= 0 ? exercices[idx] : null;
        const niveau = NIVEAUX_CROSS.find(n => n.rang === v.rang);
        const label = niveau ? niveau.label : ('N' + v.rang);
        const reps = Number(v.reps) || 0;
        const noRep = Number(v.noRep) || 0;
        return {
            exercice: idx + 1,
            mouvementId: v.mouvementId,
            mouvement: mouvement ? mouvement.label : '',
            rang: v.rang,
            niveau: label,
            reps,
            noRep,
            texte: `EX ${idx + 1} ${label} · ${reps} rep${reps > 1 ? 's' : ''} · ${noRep} NO REP`
        };
    });
    const tempsTexte = formaterTemps(resultat.temps);
    const morceaux = lignes.map(l => l.texte);
    if (tempsTexte) morceaux.push(tempsTexte);
    // REP écrits : les chiffres à faire confirmer par l'élève (écran de
    // vérification), liste vide en mode « cases à cocher ».
    const doutes = (resultat.ecrit && Array.isArray(resultat.ecrit.doutes))
        ? resultat.ecrit.doutes.slice()
        : [];
    return {
        code: resultat.code,
        nombre: lignes.length,
        temps: resultat.temps || null,
        tempsTexte,
        lignes,
        doutes,
        resume: morceaux.join(' · ')
    };
}

// ============================================================
// IMPRIMÉ — SVG A4 (210 × 297 mm), DEUX BANDES EMPILÉES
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

// Le contenu d'UNE bande (coordonnées locales 0..210 × 0..148,5).
function zoneSvg({ config, libelles }) {
    const exercices = exercicesLecon(config);
    const avecTemps = tempsFiche(config);
    const ecrit = repsEcrits(config);
    const sequence = String((config && config.sequence) || '').trim();

    const boites = casesZone(config).map(z =>
        `<rect x="${nombre(z.x - z.cote / 2)}" y="${nombre(z.y - z.cote / 2)}"`
        + ` width="${z.cote}" height="${z.cote}" fill="none" stroke="#000000" stroke-width="0.45"/>`
    ).join('');

    // Cases ÉCRITES : cadre gris clair (il disparaît au seuillage d'encre de la
    // lecture — cf. RATIO_ENCRE) ; dans la bande de référence, le modèle du
    // chiffre est imprimé en gris dans la case pour que l'élève le repasse au
    // feutre noir (même tracé que les gabarits de secours).
    const casesEcritesSvg = ecrit ? casesEcrites(config).map((z) => {
        const cadre = `<rect x="${nombre(z.x - z.cote / 2)}" y="${nombre(z.y - z.cote / 2)}"`
            + ` width="${z.cote}" height="${z.cote}" rx="1" fill="none"`
            + ` stroke="${GRIS_CADRE}" stroke-width="0.35"/>`;
        if (z.groupe !== 'reference') return cadre;
        return cadre + traceSvgChiffre(z.valeur, {
            cx: z.x, cy: z.y, contenu: BANDE_REFERENCE.contenuModele, couleur: GRIS_CADRE, trait: 0.5
        });
    }).join('') : '';

    const textes = [];

    // Titre et consigne (entre les deux marqueurs du haut).
    const titre = sequence ? `CROSS TRAINING · ${sequence.toUpperCase()}` : 'CROSS TRAINING · FICHE';
    textes.push(ligneTexte(26, G.titreY, tronquer(titre, 105, 3), { taille: 3, gras: true }));
    textes.push(ligneTexte(184, G.titreY, ecrit ? 'REP au feutre noir' : 'Colorie UNE case par colonne',
        { taille: 2.4, ancre: 'end' }));
    textes.push(ligneTexte(26, G.consigneY,
        (ecrit
            ? 'Numéro : dizaine + unité · Niveau : N1 à N4 · REP : 3 chiffres au feutre noir · NO REP : 0 à 9'
            : 'Numéro : dizaine + unité · Niveau : N1 à N4 · REP : centaines, dizaines, unités · NO REP : 0 à 9')
        + (avecTemps ? ' · Temps : minutes, secondes' : ''), { taille: 2.1 }));

    // Bloc du haut : le numéro (dizaine puis unité).
    textes.push(ligneTexte(G.haut.numero.etiquetteX, G.haut.yChiffres, 'MON NUMÉRO',
        { taille: 2.5, gras: true, ancre: 'end' }));
    for (let i = 0; i < NB_CHIFFRES; i++) {
        textes.push(ligneTexte(G.haut.numero.x0 + i * G.pasX, G.haut.yChiffres, i,
            { taille: 2.2, ancre: 'middle' }));
    }
    textes.push(ligneTexte(G.haut.numero.etiquetteX, G.haut.y0 + 0.9, 'DIZAINE',
        { taille: 2.3, gras: true, ancre: 'end' }));
    textes.push(ligneTexte(G.haut.numero.etiquetteX, G.haut.y0 + G.pasY + 0.9, 'UNITÉ',
        { taille: 2.3, gras: true, ancre: 'end' }));

    // Bloc du haut : le temps (minutes, dizaines puis unités de secondes).
    if (avecTemps) {
        textes.push(ligneTexte(G.haut.temps.etiquetteX, G.haut.yChiffres, 'MON TEMPS',
            { taille: 2.5, gras: true, ancre: 'end' }));
        for (let i = 0; i < NB_CHIFFRES; i++) {
            textes.push(ligneTexte(G.haut.temps.x0 + i * G.pasX, G.haut.yChiffres, i,
                { taille: 2.2, ancre: 'middle' }));
        }
        ['MINUTES', 'SEC. DIZ.', 'SEC. UNIT.'].forEach((label, r) => {
            textes.push(ligneTexte(G.haut.temps.etiquetteX, G.haut.y0 + r * G.pasY + 0.9, label,
                { taille: 2.3, gras: true, ancre: 'end' }));
        });
    }

    // Légende des colonnes d'exercice (imprimée une fois pour toutes les lignes).
    textes.push(ligneTexte(G.lignes.libelleX, G.legendeY, 'EXERCICE', { taille: 2.3, gras: true }));
    textes.push(ligneTexte(51.2, G.legendeY, 'NIVEAU', { taille: 2.3, gras: true, ancre: 'middle' }));
    textes.push(ligneTexte(ecrit ? REP_ECRITES.x[1] : 100.8, G.legendeY,
        ecrit ? 'REP ÉCRITS (C · D · U)' : 'REP (centaines · dizaines · unités)',
        { taille: 2.2, gras: true, ancre: 'middle' }));
    textes.push(ligneTexte(166, G.legendeY, 'NO REP (0 à 9)', { taille: 2.2, gras: true, ancre: 'middle' }));

    // Une ligne par exercice : libellé + chiffres au-dessus de chaque colonne.
    exercices.forEach((mouvement, ligne) => {
        const y = yLigne(ligne);
        const brut = libelles ? `${ligne + 1}. ${mouvement.label}` : `EX ${ligne + 1}`;
        textes.push(ligneTexte(G.lignes.libelleX, y + G.rangee1 + 0.9,
            tronquer(brut, G.lignes.largeurLibelle, 2.5), { taille: 2.5, gras: true }));

        NIVEAUX_FICHE.forEach((rang, k) => {
            textes.push(ligneTexte(G.x.niveau[k], y, 'N' + rang, { taille: 2.1, ancre: 'middle' }));
        });
        for (let i = 0; i < NB_CHIFFRES; i++) {
            textes.push(ligneTexte(G.x.norep + i * G.pasX, y, i, { taille: 2.1, ancre: 'middle' }));
        }
        if (ecrit) {
            // REP écrits : les trois cases manuscrites, avec leur libellé.
            ['CENT.', 'DIZ.', 'UNIT.'].forEach((label, k) => {
                textes.push(ligneTexte(REP_ECRITES.x[k], y + REP_ECRITES.etiquetteY, label,
                    { taille: 1.8, gras: true, ancre: 'middle' }));
            });
            return;
        }
        for (let i = 0; i < NB_CENTAINES; i++) {
            textes.push(ligneTexte(G.x.centaines[i], y, i, { taille: 2.1, ancre: 'middle' }));
        }
        for (let i = 0; i < NB_CHIFFRES; i++) {
            const x = G.x.dizaines + i * G.pasX;
            textes.push(ligneTexte(x, y, i, { taille: 2.1, ancre: 'middle' }));
            textes.push(ligneTexte(x, y + G.chiffres2, i, { taille: 2.1, ancre: 'middle' }));
        }
    });

    // Bande de référence (REP écrits) : consigne d'écriture + numéro sous
    // chaque case (les modèles gris sont déjà dans les cases).
    if (ecrit) {
        textes.push(ligneTexte(105, BANDE_REFERENCE.titreY,
            'MES CHIFFRES — repasse les modèles gris au feutre noir (0 barré · 7 barré · 1 à crochet)',
            { taille: 2.1, gras: true, ancre: 'middle' }));
        for (let i = 0; i < BANDE_REFERENCE.nb; i++) {
            textes.push(ligneTexte(BANDE_REFERENCE.x0 + i * BANDE_REFERENCE.pas, BANDE_REFERENCE.chiffreY,
                i, { taille: 2.2, gras: true, ancre: 'middle' }));
        }
    }

    return MARQUEURS_ZONE.map(marqueurSvg).join('') + boites + casesEcritesSvg + textes.join('');
}

/**
 * Construit l'imprimé de la fiche : un SVG autonome, au format A4 exact
 * (210 × 297 mm). Cases à cocher, marqueurs et textes en noir ; en mode
 * « REP écrits », les cases manuscrites et leurs modèles sont en GRIS CLAIR
 * (`GRIS_CADRE`), volontairement sous le seuil d'encre de la lecture — seul
 * le feutre noir de l'élève est lu.
 * La page porte DEUX bandes identiques : la feuille se coupe au milieu, une
 * demi-feuille par athlète. Aucun publipostage : le numéro de l'athlète se
 * coche sur la fiche.
 * L'index des exercices suit `exercicesLecon(config)` : la ligne lue sur la
 * fiche correspond donc toujours au même contrat.
 * @param {{config?:object, libelles?:boolean}} [options] - libelles=false : n'imprime que « EX 1 … »
 * @returns {string} balise <svg>…</svg>
 */
export function genererFicheSvg({ config, libelles = true } = {}) {
    const cfg = config || construireConfigContratsDefaut();
    const contenu = zoneSvg({ config: cfg, libelles });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${FICHE.largeur}mm" height="${FICHE.hauteur}mm"`
        + ` viewBox="0 0 ${FICHE.largeur} ${FICHE.hauteur}" font-family="Arial, Helvetica, sans-serif" fill="#000000">`
        + `<rect width="${FICHE.largeur}" height="${FICHE.hauteur}" fill="#ffffff"/>`
        + ZONE.ys.map(y => `<g transform="translate(0 ${nombre(y)})">${contenu}</g>`).join('')
        + '</svg>';
}









