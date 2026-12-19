// src/js/modules/cross-training/cross-training-scan.js
// Lecture de la fiche papier « à cases » par la caméra du kiosk élève.
//
// La feuille A4 porte DEUX bandes « athlète » identiques (la feuille se coupe
// en deux) : on en cadre UNE seule à la fois. Réutilise les briques déjà
// embarquées : getUserMedia (caméra arrière) et le détecteur ArUco js-aruco
// (libs/cv.js + libs/aruco.js, les mêmes que le module Scan Caméra). Le
// redressement et la lecture des cases sont faits par cross-training-fiche.js
// (pur, testé en Node).
//
// Garde-fous : la lecture ne part qu'après CONFIANCE trames consécutives
// identiques, puis l'élève VOIT la fiche CLONÉE à l'écran (cross-training-verif.js :
// numéro, temps, ligne par exercice aux couleurs des niveaux) et valide.
// Une lecture douteuse (deux cases dans une même colonne, deux bandes
// visibles, cadrage incomplet) est refusée avec une explication.
//
// REP ÉCRITS À LA MAIN : quand un chiffre est douteux (marge trop faible entre
// deux hypothèses, centaine impossible…), l'écran de vérification le signale en
// orange, propose la DEUXIÈME hypothèse de lecture en un clic et laisse CHAQUE
// chiffre (numéro, temps, REP, NO REP) corrigeable sur place par son tambour à
// trois étages avant d'enregistrer — la correction de l'élève fait foi. Ces
// hésitations ne bloquent pas la validation : la signature de stabilité
// (signatureLecture) ne retient que la structure de la fiche, pas la valeur des
// chiffres écrits.
//
// RÉSOLUTION : la détection des marqueurs ArUco se fait sur l'image réduite
// (800 px, rapide) mais les cases écrites sont relues dans la trame NATIVE de
// la caméra (imageNative) — ~61 px par case contre 38. Sur demande, l'écran
// de vérification peut aussi exporter un diagnostic JSON des chiffres lus
// (grilles 16×16 + valeurs corrigées, aucune image ni numéro d'athlète).
//
// Affichage stabilisé : une case à cocher n'est peinte en vert qu'après deux
// trames concordantes (jaune si passagère), un chiffre écrit en vert qu'une
// fois lu sûr et stable (vert pâle sinon, orange si douteux, bleu si vide).
//
// RGPD inchangé : l'image ne quitte jamais la tablette ; seul le numéro
// personnel part (via le kiosk, comme la saisie au pavé).

import {
    ZONE, MARQUEURS_ZONE, lireFiche, diagnosticEcrit, NUMERO_MAX,
    centreDiagonales, appliquerHomographie, casesEcrites, signatureLecture
} from './cross-training-fiche.js';
import { creerFicheVerification } from './cross-training-verif.js';

// Largeur maximale de l'image analysée. 800 px pour une bande de 210 mm donnent
// ~3,8 px/mm : le détecteur ArUco reste rapide à cette taille (≈ 7 ms par
// trame). Les CASES ÉCRITES (chiffres REP manuscrits) ne sont pas lues sur
// cette image réduite mais sur la trame NATIVE de la caméra (1280 × 960) :
// une case de 10 mm y fait ~61 px au lieu de 38, soit 1,6 × plus de détail
// pour le trait de feutre ou de stylo (voir imageNative()).
const LARGEUR_MAX = 800;
const CONFIANCE = 5;     // trames consécutives avec la même lecture
// Une case (à cocher ou écrite) n'est peinte en vert qu'après STABILITE_MIN
// trames consécutives : une trame parasite isolée (bruit, reflet, flou de
// mouvement) ne clignote plus en vert. Une lecture passagère est peinte en
// jaune (case à cocher) ou vert pâle (chiffre), jamais en vert franc.
const STABILITE_MIN = 2;

// La bande doit occuper les trois quarts de la largeur de l'image au moins :
// le détecteur js-aruco n'accepte un marqueur que si son contour est assez
// long (≥ 20 % de la largeur du cadre), soit un marqueur de ~37 px sur 640.
// D'où le « bien remplie dans l'image » : on approche la tablette de la bande
// plutôt que de photographier toute la feuille de loin.
const CONSIGNE = 'Cadre UNE seule bande (une demi-feuille), bien remplie dans l’image : ses 4 coins doivent être visibles.';

const MESSAGES = {
    cadrage: CONSIGNE,
    plusieurs: 'Plusieurs bandes visibles : approche la tablette d’UNE seule bande.',
    numero: 'Numéro : colorie UNE seule dizaine et UNE seule unité.',
    temps: 'Temps : une seule case par rangée (minutes, secondes).',
    aucune: 'Aucune ligne remplie : colorie au moins un exercice (niveau + répétitions).',
    mouvement: 'Exercice hors fiche : vérifie que la fiche correspond à la leçon.'
};

const CHAMPS = { niveau: 'de niveau', reps: 'de répétitions', norep: 'de NO REP' };

function messageErreur(resultat) {
    if (!resultat) return CONSIGNE;
    if (resultat.motif === 'ligne' && resultat.ligne) {
        return `Exercice ${resultat.ligne} : une seule case ${CHAMPS[resultat.champ] || ''} (pas deux).`;
    }
    if (resultat.motif === 'niveau' && resultat.ligne) {
        return `Exercice ${resultat.ligne} : colorie ton niveau (N1 à N4).`;
    }
    return MESSAGES[resultat.motif] || CONSIGNE;
}

let etat = null;

function bouton(racine, cle) {
    return racine.querySelector(`[data-ct-scan="${cle}"]`);
}

// ============================================================
// OUVERTURE / FERMETURE
// ============================================================
/**
 * Ouvre la fenêtre de scan de la fiche.
 * @param {object} [options]
 * @param {object} [options.config] - config du module (ordre des mouvements)
 * @param {(resultat:object)=>void} [options.onValider] - appelé avec le résultat de lireFiche() validé par l'élève
 * @param {()=>void} [options.onAnnuler] - appelé à la fermeture sans validation
 */
export function ouvrirScanFiche({ config = null, onValider = null, onAnnuler = null } = {}) {
    fermerScanFiche();

    const overlay = document.createElement('div');
    overlay.id = 'ct-scan-overlay';
    overlay.setAttribute('style',
        'position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.96);'
        + 'display:flex;align-items:flex-start;justify-content:center;padding:12px;overflow:auto');
    overlay.innerHTML = `
        <div style="width:100%;max-width:34rem;display:flex;flex-direction:column;gap:10px;margin:auto">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
                <p style="margin:0;color:#e2e8f0;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:0.04em">Scanner ma fiche</p>
                <button type="button" data-ct-scan="fermer"
                        style="background:rgba(255,255,255,0.15);color:#ffffff;border:none;border-radius:12px;padding:8px 14px;font-weight:900;font-size:12px;cursor:pointer">✕ Fermer</button>
            </div>
            <div data-ct-scan="camera" style="display:flex;flex-direction:column;gap:10px">
                <div style="position:relative;border-radius:18px;overflow:hidden;background:#000000;border:2px solid rgba(255,255,255,0.15)">
                    <canvas data-ct-scan="canvas" style="display:block;width:100%;height:auto"></canvas>
                    <div data-ct-scan="erreur"
                         style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;padding:24px;background:#0f172a;text-align:center;color:#ffffff;font-size:14px;font-weight:800"></div>
                </div>
                <p data-ct-scan="statut"
                   style="margin:0;text-align:center;color:#cbd5e1;font-size:12px;font-weight:800">Initialisation de la caméra…</p>
            </div>
            <div data-ct-scan="recap" style="display:none;background:#ffffff;border-radius:18px;padding:16px">
                <div data-ct-scan="recap-fiche"></div>
                <p data-ct-scan="recap-message"
                   style="display:none;margin:12px 0 0;padding:8px 10px;border-radius:12px;background:#fef2f2;color:#991b1b;font-size:12px;font-weight:900;text-align:center"></p>
                <button type="button" data-ct-scan="enregistrer"
                        style="margin-top:14px;width:100%;background:#059669;color:#ffffff;border:none;border-radius:16px;padding:16px;font-weight:900;font-size:17px;cursor:pointer">✅ C’est bon, enregistrer</button>
                <button type="button" data-ct-scan="reprendre"
                        style="margin-top:8px;width:100%;background:#e2e8f0;color:#334155;border:none;border-radius:16px;padding:12px;font-weight:900;font-size:14px;cursor:pointer">↺ Reprendre la photo</button>
                <button type="button" data-ct-scan="diagnostic"
                        style="display:none;margin-top:10px;width:100%;background:transparent;color:#94a3b8;border:none;padding:6px;font-weight:800;font-size:11px;cursor:pointer;text-decoration:underline">⬇ Exporter un diagnostic des chiffres lus (sans image, sans numéro)</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);

    const video = document.createElement('video');
    video.autoplay = true;
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.style.display = 'none';
    document.body.appendChild(video);

    const canvas = bouton(overlay, 'canvas');
    // Canvas hors DOM pour relire les cases écrites dans la trame NATIVE de la
    // caméra (willReadFrequently : un getImageData par trame).
    const canvasNat = document.createElement('canvas');
    etat = {
        overlay, video, canvas, ctx: canvas ? canvas.getContext('2d') : null,
        canvasNat, ctxNat: canvasNat.getContext('2d', { willReadFrequently: true }),
        config, onValider, onAnnuler,
        zoneErreur: bouton(overlay, 'erreur'),
        statut: bouton(overlay, 'statut'),
        camera: bouton(overlay, 'camera'),
        recap: bouton(overlay, 'recap'),
        recapFiche: bouton(overlay, 'recap-fiche'),
        recapMessage: bouton(overlay, 'recap-message'),
        diagnostic: bouton(overlay, 'diagnostic'),
        ecrites: casesEcrites(config), // cases REP manuscrites + bande de référence
        stream: null, detector: null, rafId: 0,
        enMarche: false, signature: '', confiance: 0,
        dernier: null, marqueurs: [], resultatEnAttente: null,
        stabilite: [], stabiliteChiffres: []
    };

    const fermer = bouton(overlay, 'fermer');
    if (fermer) fermer.addEventListener('click', () => {
        const rappel = etat ? etat.onAnnuler : null;
        fermerScanFiche();
        if (typeof rappel === 'function') rappel();
    });
    const enregistrer = bouton(overlay, 'enregistrer');
    if (enregistrer) enregistrer.addEventListener('click', enregistrerLecture);
    const reprendre = bouton(overlay, 'reprendre');
    if (reprendre) reprendre.addEventListener('click', reprendreLecture);
    const diagnostic = bouton(overlay, 'diagnostic');
    if (diagnostic) diagnostic.addEventListener('click', exporterDiagnostic);

    demarrerCamera();
}

/** Ferme la fenêtre de scan et libère la caméra (appelé aussi au nettoyage du kiosk). */
export function fermerScanFiche() {
    if (!etat) return;
    arreterFlux();
    if (etat.overlay && etat.overlay.parentNode) etat.overlay.parentNode.removeChild(etat.overlay);
    if (etat.video && etat.video.parentNode) etat.video.parentNode.removeChild(etat.video);
    etat = null;
}

// ============================================================
// CAMÉRA ET BOUCLE DE DÉTECTION
// ============================================================
function arreterFlux() {
    if (!etat) return;
    if (etat.rafId) cancelAnimationFrame(etat.rafId);
    etat.rafId = 0;
    etat.enMarche = false;
    if (etat.stream) {
        etat.stream.getTracks().forEach(t => t.stop());
        etat.stream = null;
    }
    if (etat.video) etat.video.srcObject = null;
}

function demarrerCamera() {
    if (!etat) return;

    if (!window.AR || !window.AR.Detector) {
        erreurCamera('La détection de marqueurs n’est pas chargée.<br>Vérifie la présence de libs/cv.js et libs/aruco.js.');
        return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        erreurCamera('Caméra indisponible.<br>Ce scan demande une connexion HTTPS et un navigateur récent.');
        return;
    }

    navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
    }).then(async (flux) => {
        if (!etat) {
            flux.getTracks().forEach(t => t.stop());
            return false;
        }
        etat.stream = flux;
        etat.video.srcObject = flux;
        try { await etat.video.play(); } catch (e) { /* lecture refusée : le flux arrive quand même */ }
        return true;
    }).then((demarre) => {
        if (!demarre || !etat) return;
        etat.detector = new window.AR.Detector();
        etat.enMarche = true;
        majStatut(CONSIGNE);
        boucle();
    }).catch((err) => {
        console.error('[Cross-training] Caméra du scan impossible :', err);
        if (!etat) return;
        if (err && err.name === 'NotAllowedError') {
            erreurCamera('Accès caméra refusé.<br>Autorise la caméra dans les réglages, puis réessaie.');
        } else {
            erreurCamera('Caméra indisponible.<br>Vérifie qu’aucune autre application ne l’utilise.');
        }
    });
}

function boucle() {
    if (!etat || !etat.enMarche) return;
    const { video, canvas, ctx, detector } = etat;

    if (video.readyState >= 2 && detector && ctx) {
        const largeur = video.videoWidth || 640;
        const hauteur = video.videoHeight || 480;
        const echelle = Math.min(1, LARGEUR_MAX / largeur);
        const cw = Math.max(1, Math.round(largeur * echelle));
        const ch = Math.max(1, Math.round(hauteur * echelle));
        if (canvas.width !== cw) canvas.width = cw;
        if (canvas.height !== ch) canvas.height = ch;

        ctx.drawImage(video, 0, 0, cw, ch);
        analyser(ctx.getImageData(0, 0, cw, ch));
        if (etat && etat.enMarche) dessiner();
    }

    if (etat && etat.enMarche) etat.rafId = requestAnimationFrame(boucle);
}

// Stabilité d'affichage des cases à cocher : chaque case garde son compteur de
// trames consécutives dans le même état (cochée ou non).
function majStabiliteCases(cases) {
    if (!etat) return;
    const avant = etat.stabilite || [];
    etat.stabilite = (cases || []).map((z, i) => {
        const p = avant[i];
        const meme = p && p.cochee === z.cochee;
        return { cochee: z.cochee, compte: meme ? Math.min(99, p.compte + 1) : 1 };
    });
}

// Stabilité d'affichage des chiffres écrits : même chiffre lu (ou même état
// vide / doute) sur plusieurs trames consécutives.
function majStabiliteChiffres(ecrit) {
    if (!etat) return;
    const avant = etat.stabiliteChiffres || [];
    etat.stabiliteChiffres = [];
    if (!ecrit || !Array.isArray(ecrit.lignes)) return;
    ecrit.lignes.forEach((ligne, l) => {
        if (!ligne || !Array.isArray(ligne.chiffres)) return;
        etat.stabiliteChiffres[l] = ligne.chiffres.map((chiffre, p) => {
            const cle = chiffre.vide ? 'vide' : chiffre.doute ? 'doute' : `chiffre:${chiffre.chiffre}`;
            const prec = avant[l] && avant[l][p];
            const meme = prec && prec.cle === cle;
            return { cle, compte: meme ? Math.min(99, prec.compte + 1) : 1 };
        });
    });
}

// Trame NATIVE de la caméra pour les cases écrites. La détection des marqueurs
// reste sur l'image réduite (rapide) ; les quatre marqueurs vus, on recopie
// dans un canvas hors DOM la seule région qui les entoure, à la résolution
// native (1280 × 960) : une case écrite de 10 mm y fait ~61 px au lieu de 38,
// donc un trait de stylo de 1 px n'est plus confondu avec du bruit.
// Les marqueurs sont ramenés dans le repère de cette sous-image ; lireFiche()
// rend une homographie dans ce même repère, que homographieVersCanvas()
// reporte ensuite sur le canvas affiché.
// Renvoie null si la caméra n'offre pas mieux que l'image analysée.
function imageNative(marqueurs, image) {
    if (!etat || !etat.video || !etat.ctxNat) return null;
    const largeurNat = etat.video.videoWidth || 0;
    const hauteurNat = etat.video.videoHeight || 0;
    if (!largeurNat || !hauteurNat) return null;
    const kx = largeurNat / image.width;
    const ky = hauteurNat / image.height;
    if (kx < 1.05 && ky < 1.05) return null; // déjà à la résolution analysée

    // Les quatre coins de la bande doivent être vus : sinon rien à relire.
    const vus = new Set((marqueurs || []).map(m => m.id));
    if (!MARQUEURS_ZONE.every(m => vus.has(m.id))) return null;

    // Boîte englobante des marqueurs (la bande déborde de 14 mm autour des
    // centres : marge de 10 %), ramenée dans la trame native.
    let x0 = largeurNat;
    let y0 = hauteurNat;
    let x1 = 0;
    let y1 = 0;
    (marqueurs || []).forEach((m) => {
        const points = (m.corners && m.corners.length ? m.corners : [m.centre]).filter(Boolean);
        points.forEach((c) => {
            const x = Math.min(largeurNat, Math.max(0, c.x * kx));
            const y = Math.min(hauteurNat, Math.max(0, c.y * ky));
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        });
    });
    if (!(x1 > x0) || !(y1 > y0)) return null;
    const margeX = (x1 - x0) * 0.10;
    const margeY = (y1 - y0) * 0.10;
    const gauche = Math.max(0, Math.floor(x0 - margeX));
    const haut = Math.max(0, Math.floor(y0 - margeY));
    const droite = Math.min(largeurNat, Math.ceil(x1 + margeX));
    const bas = Math.min(hauteurNat, Math.ceil(y1 + margeY));
    const largeur = droite - gauche;
    const hauteur = bas - haut;
    if (largeur < 8 || hauteur < 8) return null;

    const { canvasNat, ctxNat } = etat;
    if (canvasNat.width !== largeur) canvasNat.width = largeur;
    if (canvasNat.height !== hauteur) canvasNat.height = hauteur;
    ctxNat.drawImage(etat.video, gauche, haut, largeur, hauteur, 0, 0, largeur, hauteur);
    const pixels = ctxNat.getImageData(0, 0, largeur, hauteur);

    const versSousImage = (p) => (p ? { x: p.x * kx - gauche, y: p.y * ky - haut } : p);
    const marqueursNat = (marqueurs || []).map(m => ({
        id: m.id,
        corners: (m.corners || []).map(versSousImage),
        centre: versSousImage(m.centre)
    }));
    return { pixels, marqueurs: marqueursNat, gauche, haut, kx, ky };
}

// Reporte dans le repère du canvas affiché (image réduite) une homographie
// bande (mm) → sous-image native : x_canvas = (x_natif) / kx, etc.
// Exportée pour les tests (coordonnées du dessin des cases à l'écran).
// @param {number[]} h - homographie bande (mm) → sous-image native (px)
// @param {{gauche:number, haut:number, kx:number, ky:number}} native
// @returns {number[]}
export function homographieVersCanvas(h, native) {
    if (!h || !native) return h;
    const { gauche, haut, kx, ky } = native;
    return [
        h[0] / kx, h[1] / kx, (h[2] + gauche) / kx,
        h[3] / ky, h[4] / ky, (h[5] + haut) / ky,
        h[6], h[7]
    ];
}

function analyser(image) {
    const marqueurs = etat.detector.detect(image)
        .map(m => ({ id: m.id, corners: m.corners, centre: centreDiagonales(m.corners) }));

    // Cases écrites (REP manuscrits) relues dans la trame native quand elle
    // est disponible ; sinon (caméra 640 px, marqueurs incomplets) sur l'image
    // analysée, comme avant.
    const native = imageNative(marqueurs, image);
    const brut = native
        ? lireFiche({ marqueurs: native.marqueurs, pixels: native.pixels, config: etat.config })
        : lireFiche({ marqueurs, pixels: image, config: etat.config });
    const resultat = (native && brut && brut.h)
        ? { ...brut, h: homographieVersCanvas(brut.h, native) }
        : brut;

    etat.marqueurs = marqueurs;
    etat.dernier = resultat;
    if (resultat && resultat.cases) majStabiliteCases(resultat.cases);
    else etat.stabilite = [];
    majStabiliteChiffres(resultat && resultat.ok ? resultat.ecrit : null);

    if (!resultat.ok) {
        etat.signature = '';
        etat.confiance = 0;
        majStatut(messageErreur(resultat));
        return;
    }

    // Signature de structure (signatureLecture) : la valeur d'un chiffre écrit
    // douteux n'y entre pas — ses hésitations d'une trame à l'autre ne
    // bloquent plus la validation ; l'élève le vérifie ou le corrige juste
    // après, dans l'écran de confirmation.
    const signature = signatureLecture(resultat);
    if (etat.signature === signature) etat.confiance += 1;
    else { etat.signature = signature; etat.confiance = 1; }

    if (etat.confiance >= CONFIANCE) {
        accepter(resultat);
        return;
    }
    const doutes = (resultat.ecrit && resultat.ecrit.doutes) || [];
    majStatut(doutes.length
        ? 'Fiche reconnue — des chiffres seront à vérifier…'
        : 'Fiche reconnue — ne bouge plus…');
}

// ============================================================
// RÉSULTAT : RÉCAPITULATIF PUIS VALIDATION DE L'ÉLÈVE
// ============================================================
function accepter(resultat) {
    etat.enMarche = false;
    if (etat.rafId) cancelAnimationFrame(etat.rafId);
    etat.rafId = 0;
    etat.resultatEnAttente = resultat;
    arreterFlux(); // la caméra s'éteint : plus utile tant que l'élève n'a pas repris

    // La caméra laisse la place à la fiche CLONÉE (cross-training-verif.js) :
    // numéro, temps, ligne par exercice aux couleurs des niveaux, chaque chiffre
    // sur son tambour à trois étages. Une correction réécrit `resultat` en place.
    afficherVerification(resultat);
    if (etat.camera) etat.camera.style.display = 'none';
    etat.recap.style.display = 'block';
}

// Monte l'écran de vérification dans la carte blanche (une fois par lecture) et
// règle le bouton d'export de diagnostic : proposé seulement quand des chiffres
// ont été écrits (mode « REP écrits ») — sur demande explicite, jamais
// automatique.
function afficherVerification(resultat) {
    masquerMessageRecap();
    if (etat.diagnostic) {
        etat.diagnostic.style.display = (resultat && resultat.ecrit) ? 'block' : 'none';
    }
    creerFicheVerification({
        zone: etat.recapFiche,
        resultat,
        config: etat.config,
        onChangement: masquerMessageRecap
    });
}

// Bandeau d'alerte de la carte de vérification (ex. numéro 00 refusé).
function messageRecap(texte) {
    if (!etat || !etat.recapMessage) return;
    etat.recapMessage.textContent = texte || '';
    etat.recapMessage.style.display = texte ? 'block' : 'none';
}

function masquerMessageRecap() {
    if (etat && etat.recapMessage) {
        etat.recapMessage.textContent = '';
        etat.recapMessage.style.display = 'none';
    }
}

function enregistrerLecture() {
    if (!etat || !etat.resultatEnAttente) return;
    const resultat = etat.resultatEnAttente;
    // Numéro 00 (lireFiche() l'interdit déjà à la lecture) ou au-delà de
    // NUMERO_MAX (99 : la fiche papier ne porte que deux chiffres — dizaine et
    // unité — et les tambours du numéro ne vont pas plus loin) : refusé. On le
    // signale sans fermer : les tambours du numéro restent là pour corriger.
    const code = parseInt(resultat.code, 10) || 0;
    if (code < 1 || code > NUMERO_MAX) {
        messageRecap(code > NUMERO_MAX
            ? `Numéro ${code} impossible : un numéro sur deux chiffres, de 1 à ${NUMERO_MAX}. Corrige ton numéro avec les tambours avant d’enregistrer.`
            : 'Numéro 00 impossible : corrige ton numéro avec les tambours avant d’enregistrer.');
        return;
    }
    const rappel = etat.onValider;
    fermerScanFiche();
    if (typeof rappel === 'function') rappel(resultat);
}

// Export de DIAGNOSTIC des chiffres lus, sur clic de l'élève/du professeur :
// relevé JSON (grilles 16×16 + valeurs lues et corrigées), téléchargé
// localement — aucune image, aucun numéro d'athlète, aucun envoi réseau.
function exporterDiagnostic() {
    if (!etat || !etat.resultatEnAttente) return;
    const releve = diagnosticEcrit(etat.resultatEnAttente, etat.config);
    if (!releve) return;
    const horodatage = new Date().toISOString().replace(/[:.]/g, '-');
    const blob = new Blob([JSON.stringify(releve, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `cross-training-chiffres-${horodatage}.json`;
    document.body.appendChild(lien);
    lien.click();
    if (lien.parentNode) lien.parentNode.removeChild(lien);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function reprendreLecture() {
    if (!etat) return;
    etat.resultatEnAttente = null;
    etat.dernier = null;
    etat.marqueurs = [];
    etat.signature = '';
    etat.confiance = 0;
    etat.stabilite = [];
    etat.stabiliteChiffres = [];
    masquerMessageRecap();
    if (etat.recapFiche) etat.recapFiche.textContent = '';
    etat.recap.style.display = 'none';
    if (etat.camera) etat.camera.style.display = 'flex';
    majStatut(CONSIGNE);
    if (!etat.stream) demarrerCamera();
    else if (!etat.enMarche) { etat.enMarche = true; boucle(); }
}

// ============================================================
// AFFICHAGE : CONTOUR DE LA ZONE CADRÉE, CASES ET MARQUEURS
// ============================================================
function dessiner() {
    const { ctx, dernier, marqueurs } = etat;
    if (!ctx) return;

    if (dernier && dernier.h) {
        // Contour de LA BANDE cadrée (repère de la bande : 210 × 148,5 mm).
        const coins = [
            { x: 0, y: 0 }, { x: ZONE.largeur, y: 0 },
            { x: ZONE.largeur, y: ZONE.hauteur }, { x: 0, y: ZONE.hauteur }
        ].map(p => appliquerHomographie(dernier.h, p)).filter(Boolean);

        if (coins.length === 4) {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(coins[0].x, coins[0].y);
            for (let i = 1; i < 4; i++) ctx.lineTo(coins[i].x, coins[i].y);
            ctx.closePath();
            ctx.stroke();

            // Chaque case : verte si cochée et stable depuis STABILITE_MIN
            // trames, jaune si vue cochée à la seule trame courante (passagère),
            // contour clair sinon.
            (dernier.cases || []).forEach((z, i) => {
                const a = appliquerHomographie(dernier.h, { x: z.x - z.cote / 2, y: z.y - z.cote / 2 });
                const b = appliquerHomographie(dernier.h, { x: z.x + z.cote / 2, y: z.y + z.cote / 2 });
                if (!a || !b) return;
                const x = Math.min(a.x, b.x);
                const y = Math.min(a.y, b.y);
                const w = Math.abs(b.x - a.x);
                const h = Math.abs(b.y - a.y);
                const st = etat.stabilite && etat.stabilite[i];
                const confirmee = !!(z.cochee && st && st.cochee && st.compte >= STABILITE_MIN);
                const passagere = !!(z.cochee && !confirmee);
                ctx.fillStyle = confirmee ? 'rgba(34,197,94,0.85)'
                    : passagere ? 'rgba(250,204,21,0.45)' : 'rgba(255,255,255,0.55)';
                ctx.fillRect(x, y, w, h);
                ctx.strokeStyle = confirmee ? '#16a34a'
                    : passagere ? '#eab308' : 'rgba(15,23,42,0.55)';
                ctx.lineWidth = 1;
                ctx.strokeRect(x, y, w, h);
            });

            // Cases ÉCRITES (REP manuscrits) : bande de référence en violet,
            // REP lus en vert (sûr) ou orange (à vérifier), case vide en bleu.
            (etat.ecrites || []).forEach((z) => {
                const a = appliquerHomographie(dernier.h, { x: z.x - z.cote / 2, y: z.y - z.cote / 2 });
                const b = appliquerHomographie(dernier.h, { x: z.x + z.cote / 2, y: z.y + z.cote / 2 });
                if (!a || !b) return;
                const x = Math.min(a.x, b.x);
                const y = Math.min(a.y, b.y);
                const w = Math.abs(b.x - a.x);
                const h = Math.abs(b.y - a.y);
                let fond = 'rgba(167,139,250,0.30)';
                let trait = '#a78bfa';
                if (z.groupe === 'reps-ecrit') {
                    const ligne = (dernier.ecrit && dernier.ecrit.lignes)
                        ? dernier.ecrit.lignes[z.ligne]
                        : null;
                    const chiffre = (ligne && ligne.chiffres) ? ligne.chiffres[z.position] : null;
                    const st = etat.stabiliteChiffres && etat.stabiliteChiffres[z.ligne]
                        ? etat.stabiliteChiffres[z.ligne][z.position]
                        : null;
                    if (chiffre && !chiffre.vide) {
                        if (chiffre.doute) {
                            // Lu avec hésitation : à confirmer/corriger à l'écran
                            // de vérification (cela ne bloque pas la validation).
                            fond = 'rgba(251,146,60,0.35)';
                            trait = '#fb923c';
                        } else if (st && st.compte >= STABILITE_MIN) {
                            fond = 'rgba(34,197,94,0.30)';
                            trait = '#22c55e';
                        } else {
                            // Lu, mais pas encore confirmé sur deux trames.
                            fond = 'rgba(34,197,94,0.16)';
                            trait = '#86efac';
                        }
                    } else {
                        fond = 'rgba(56,189,248,0.12)';
                        trait = 'rgba(56,189,248,0.75)';
                    }
                }
                ctx.fillStyle = fond;
                ctx.fillRect(x, y, w, h);
                ctx.strokeStyle = trait;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(x, y, w, h);
            });
        }
    }

    // Marqueurs détectés (contour jaune).
    (marqueurs || []).forEach(m => {
        if (!m.corners || m.corners.length < 4) return;
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.corners[0].x, m.corners[0].y);
        for (let i = 1; i < m.corners.length; i++) ctx.lineTo(m.corners[i].x, m.corners[i].y);
        ctx.closePath();
        ctx.stroke();
    });
}

// ============================================================
// MESSAGES
// ============================================================
function majStatut(texte) {
    if (etat && etat.statut) etat.statut.textContent = texte;
}

function erreurCamera(html) {
    if (!etat) return;
    if (etat.zoneErreur) {
        etat.zoneErreur.innerHTML = html;
        etat.zoneErreur.style.display = 'flex';
    }
    if (etat.statut) etat.statut.textContent = '❌ Caméra indisponible';
}
