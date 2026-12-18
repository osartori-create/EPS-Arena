// src/js/modules/cross-training/cross-training-fiche.js
// Fiche papier « à cases » du module Cross Training — PALIER 1 : la fiche
// INDIVIDUELLE de progression (un niveau validé par fiche).
//
// Principe : une fiche A4 GÉNÉRIQUE (aucun publipostage, aucun QR). L'élève
// colorie entièrement au feutre noir :
//   - son numéro personnel : une case « dizaine » + une case « unité » ;
//   - son rôle : ATHLÈTE, JUGE & COACH ou PRÉPA WARM-UP ;
//   - s'il est athlète : le mouvement travaillé (1..9) et le niveau réussi ;
//   - sinon : le palier atteint (N1..N4), sans mouvement.
// La tablette photographie la fiche : quatre marqueurs ArUco aux coins
// donnent l'homographie (redressement, rotation, échelle), puis chaque case
// est échantillonnée en son centre. Toutes les valeurs sont BORNÉES (cases à
// cocher) : aucun OCR de manuscrit, donc rien de fragile.
//
// Ce fichier ne touche ni au DOM ni à Firebase : tout est testable en Node.
//   - zonesFiche() / MARQUEURS_FICHE : la géométrie (millimètres A4, origine
//     en haut à gauche) — partagée par l'imprimé ET par le décodeur ;
//   - genererFicheSvg() : l'imprimé (SVG 210×297 mm) ;
//   - lireFiche() : le décodage d'une image (ImageData) ;
//   - decrireFiche() : le récapitulatif lisible affiché avant d'enregistrer.

import { generateMarkerMatrix } from '../scan-camera/scan-camera-core.js';
import { NIVEAUX_CROSS, construireConfigContratsDefaut } from './cross-training-config.js';

// ============================================================
// GÉOMÉTRIE DE LA FICHE (millimètres, A4 portrait)
// ============================================================
export const FICHE = { largeur: 210, hauteur: 297 };

// Marqueurs ArUco de calage (format js-aruco 7×7, cf. scan-camera-core.js),
// un par coin. Leurs identifiants sont réservés à la fiche : motifs bien
// contrastés (pas de grande plage uniforme), plus tolérants à la photo.
// Le centre du marqueur est le point de correspondance : il est retrouvé
// par l'intersection des diagonales, exacte en projection perspective.
export const MARQUEUR_COTE = 22; // mm (bordure noire et zone claire intérieure)
export const MARQUEURS_FICHE = [
    { id: 405, coin: 'haut-gauche', x: 16, y: 16 },
    { id: 682, coin: 'haut-droit', x: 194, y: 16 },
    { id: 819, coin: 'bas-gauche', x: 16, y: 281 },
    { id: 204, coin: 'bas-droit', x: 194, y: 281 }
];

// Les trois rôles, dans l'ordre imprimé (l'index est celui lu sur la fiche).
export const ROLES_FICHE = [
    { id: 'athlete', label: 'ATHLÈTE' },
    { id: 'juge', label: 'JUGE & COACH' },
    { id: 'preparateur', label: 'PRÉPA WARM-UP' }
];

export const NB_CHIFFRES = 10;        // cases 0..9 pour les dizaines et les unités
export const NB_MOUVEMENTS_FICHE = 9; // les 9 mouvements du poster
export const NIVEAUX_FICHE = [1, 2, 3, 4];

// Positions (mm). Les cases sont décrites par leur CENTRE et leur côté.
const G = Object.freeze({
    numero: { x0: 56, pas: 12.5, cote: 8, yDizaine: 59, yUnite: 76, etiquetteX: 50 },
    role: { cote: 8, y: 102, xs: [44, 94, 144] },
    mouvement: { x: 38, y0: 130, pas: 9, cote: 8, texteX: 46 },
    niveau: { cote: 10, y: 227, xs: [44, 80, 116, 152] }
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

/**
 * Toutes les cases de la fiche, dans l'ordre de lecture du décodeur.
 * @returns {Array<{groupe:string, index:number, valeur:number|string, x:number, y:number, cote:number}>}
 */
export function zonesFiche() {
    const zones = [];

    // Numéro : une case par chiffre (0..9) pour les dizaines, idem unités.
    for (let i = 0; i < NB_CHIFFRES; i++) {
        const x = G.numero.x0 + i * G.numero.pas;
        zones.push({ groupe: 'dizaine', index: i, valeur: i, x, y: G.numero.yDizaine, cote: G.numero.cote });
        zones.push({ groupe: 'unite', index: i, valeur: i, x, y: G.numero.yUnite, cote: G.numero.cote });
    }

    // Rôle.
    ROLES_FICHE.forEach((r, i) => {
        zones.push({ groupe: 'role', index: i, valeur: r.id, x: G.role.xs[i], y: G.role.y, cote: G.role.cote });
    });

    // Mouvements : une ligne par mouvement de l'athlète (1..9).
    for (let i = 0; i < NB_MOUVEMENTS_FICHE; i++) {
        zones.push({
            groupe: 'mouvement', index: i, valeur: String(i),
            x: G.mouvement.x, y: G.mouvement.y0 + i * G.mouvement.pas, cote: G.mouvement.cote
        });
    }

    // Niveau atteint (N1..N4).
    NIVEAUX_FICHE.forEach((rang, i) => {
        zones.push({ groupe: 'niveau', index: i, valeur: rang, x: G.niveau.xs[i], y: G.niveau.y, cote: G.niveau.cote });
    });

    return zones;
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
// HOMOGRAPHIE (4 points de la fiche → 4 points de l'image)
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

/**
 * Homographie fiche (mm) → image (px), construite sur les CENTRES des quatre
 * marqueurs de coin. Les quatre doivent être détectés : sans eux, pas de
 * repère fiable (on préfère refuser que lire de travers).
 * @param {Array<{id:number, centre?:{x:number,y:number}, corners?:Array}>} marqueurs
 * @returns {number[]|null}
 */
export function homographieDepuisMarqueurs(marqueurs) {
    const centres = new Map();
    (marqueurs || []).forEach(m => {
        if (!m) return;
        const centre = m.centre || (m.corners ? centreDiagonales(m.corners) : null);
        if (centre && Number.isFinite(centre.x) && Number.isFinite(centre.y)) {
            centres.set(Number(m.id), centre);
        }
    });

    const depuis = [];
    const vers = [];
    for (const m of MARQUEURS_FICHE) {
        const c = centres.get(m.id);
        if (!c) return null;
        depuis.push({ x: m.x, y: m.y });
        vers.push({ x: c.x, y: c.y });
    }
    return homographie(depuis, vers);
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
 * Lit une fiche dans une image.
 *
 * Règles : exactement UNE case par groupe (dizaines, unités, rôle, niveau ;
 * et mouvement pour l'athlète). Zéro ou deux cases cochées dans un groupe
 * font refuser la fiche avec un motif explicite — jamais d'enregistrement
 * silencieux d'une lecture douteuse.
 *
 * @param {object} args
 * @param {Array<{id:number, centre?:{x:number,y:number}, corners?:Array}>} args.marqueurs - marqueurs ArUco détectés (px image)
 * @param {{width:number,height:number,data:ArrayLike<number>}} args.pixels - l'image analysée (ImageData)
 * @param {object} [args.config] - config du module (pour l'ordre des mouvements)
 * @returns {{ok:true, code:string, role:string, mouvementId:string|null, rang:number, h:number[], zones:Array, coches:object}
 *          |{ok:false, motif:string, h?:number[], zones?:Array, coches?:object}}
 */
export function lireFiche({ marqueurs, pixels, config } = {}) {
    const h = homographieDepuisMarqueurs(marqueurs);
    if (!h) return { ok: false, motif: 'cadrage' };
    if (!pixels || !pixels.data) return { ok: false, motif: 'cadrage', h };

    const base = zonesFiche();
    const luminances = base.map(z => luminositeCase(z, h, pixels));
    // Niveau du papier = médiane des cases (la grande majorité sont vides).
    const seuil = Math.min(SEUIL_CASE, mediane(luminances) * RATIO_PAPIER);
    const zones = base.map((z, i) => ({ ...z, cochee: luminances[i] < seuil }));
    const coches = groupe => zones.filter(z => z.groupe === groupe && z.cochee).map(z => z.index);
    const tot = {
        dizaine: coches('dizaine'),
        unite: coches('unite'),
        role: coches('role'),
        mouvement: coches('mouvement'),
        niveau: coches('niveau')
    };
    const echec = motif => ({ ok: false, motif, h, zones, coches: tot });

    if (tot.dizaine.length !== 1 || tot.unite.length !== 1) return echec('numero');
    const code = String(tot.dizaine[0] * 10 + tot.unite[0]);
    if (code === '0') return echec('numero');

    if (tot.role.length !== 1) return echec('role');
    if (tot.niveau.length !== 1) return echec('niveau');

    const role = ROLES_FICHE[tot.role[0]].id;
    const rang = NIVEAUX_FICHE[tot.niveau[0]];

    let mouvementId = null;
    if (role === 'athlete') {
        if (tot.mouvement.length !== 1) return echec('mouvement');
        const liste = mouvementsFiche(config || construireConfigContratsDefaut());
        const mvt = liste[tot.mouvement[0]];
        if (!mvt) return echec('mouvement');
        mouvementId = mvt.id;
    }

    return { ok: true, code, role, mouvementId, rang, h, zones, coches: tot };
}

/**
 * Récapitulatif lisible d'une fiche lue (affiché avant d'enregistrer).
 * @param {object} resultat - retour de lireFiche()
 * @param {object} [config]
 * @returns {{code:string, role:string, mouvement:string, niveau:string}|null}
 */
export function decrireFiche(resultat, config) {
    if (!resultat || !resultat.ok) return null;
    const role = ROLES_FICHE.find(r => r.id === resultat.role);
    const niveau = NIVEAUX_CROSS.find(n => n.rang === resultat.rang);
    const mvt = resultat.mouvementId
        ? (mouvementsFiche(config || construireConfigContratsDefaut())
            .find(m => m.id === resultat.mouvementId) || null)
        : null;
    return {
        code: resultat.code,
        role: role ? role.label : String(resultat.role || ''),
        mouvement: mvt ? mvt.label : '',
        niveau: niveau ? niveau.label : ('N' + resultat.rang)
    };
}

// ============================================================
// IMPRIMÉ — SVG A4 (210 × 297 mm)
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

/**
 * Construit l'imprimé de la fiche : un SVG autonome, au format A4 exact
 * (210 × 297 mm), en noir sur blanc (aucun gris : seuillage robuste).
 * Les libellés des mouvements viennent de la config : l'index lu sur la
 * fiche correspond donc toujours au même contrat.
 * @param {{config?:object}} [options]
 * @returns {string} balise <svg>…</svg>
 */
export function genererFicheSvg({ config } = {}) {
    const zones = zonesFiche();
    const mouvements = mouvementsFiche(config);
    const parGroupe = g => zones.filter(z => z.groupe === g);

    const cases = zones.map(z =>
        `<rect x="${nombre(z.x - z.cote / 2)}" y="${nombre(z.y - z.cote / 2)}"`
        + ` width="${z.cote}" height="${z.cote}" fill="none" stroke="#000000" stroke-width="0.5"/>`
    ).join('');

    const textes = [];

    // Chiffres sous chaque case du numéro.
    ['dizaine', 'unite'].forEach(groupe => {
        parGroupe(groupe).forEach(z => {
            textes.push(ligneTexte(z.x, z.y + z.cote / 2 + 3.4, z.index, { taille: 2.6, ancre: 'middle' }));
        });
    });

    // Étiquettes des rôles.
    parGroupe('role').forEach(z => {
        textes.push(ligneTexte(z.x, z.y + z.cote / 2 + 4.6, ROLES_FICHE[z.index].label,
            { taille: 2.9, gras: true, ancre: 'middle' }));
    });

    // Mouvements : numéro + libellé de la config, dans l'ordre imprimé.
    parGroupe('mouvement').forEach(z => {
        const m = mouvements[z.index];
        const libelle = m ? m.label : '—';
        textes.push(ligneTexte(G.mouvement.texteX, z.y + 1.2, `${z.index + 1}. ${libelle}`,
            { taille: 3.2, gras: true }));
    });

    // Niveaux.
    parGroupe('niveau').forEach(z => {
        textes.push(ligneTexte(z.x, z.y + z.cote / 2 + 4.6, 'N' + z.valeur,
            { taille: 3.4, gras: true, ancre: 'middle' }));
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${FICHE.largeur}mm" height="${FICHE.hauteur}mm"`
        + ` viewBox="0 0 ${FICHE.largeur} ${FICHE.hauteur}" font-family="Arial, Helvetica, sans-serif" fill="#000000">`
        + `<rect width="${FICHE.largeur}" height="${FICHE.hauteur}" fill="#ffffff"/>`
        + MARQUEURS_FICHE.map(marqueurSvg).join('')
        + ligneTexte(105, 36, 'CROSS TRAINING — MA FICHE', { taille: 6, gras: true, ancre: 'middle' })
        + ligneTexte(105, 44, 'Feutre noir : colorie ENTIÈREMENT une seule case par ligne, puis scanne la fiche.',
            { taille: 3.1, ancre: 'middle' })
        + ligneTexte(34, 52, 'MON NUMÉRO — coche le chiffre des dizaines puis celui des unités',
            { taille: 3.2, gras: true })
        + ligneTexte(G.numero.etiquetteX, G.numero.yDizaine + 1.1, 'DIZAINE',
            { taille: 3.1, gras: true, ancre: 'end' })
        + ligneTexte(G.numero.etiquetteX, G.numero.yUnite + 1.1, 'UNITÉ',
            { taille: 3.1, gras: true, ancre: 'end' })
        + ligneTexte(34, 94, 'MON RÔLE — une seule case', { taille: 3.2, gras: true })
        + ligneTexte(34, 122, 'MON MOUVEMENT — athlète seulement', { taille: 3.2, gras: true })
        + ligneTexte(34, 216, 'MON NIVEAU ATTEINT — une seule case', { taille: 3.2, gras: true })
        + cases
        + textes.join('')
        + ligneTexte(105, 246, 'Juge / Prépa : coche le rôle et le niveau, sans mouvement.',
            { taille: 2.9, ancre: 'middle' })
        + ligneTexte(105, 251, 'Fiche générique (aucun nom) · impression A4 · à scanner avant de la rendre.',
            { taille: 2.9, ancre: 'middle' })
        + '</svg>';
}
