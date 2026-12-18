// src/js/modules/cross-training/cross-training-scan.js
// Lecture de la fiche papier « à cases » par la caméra du kiosk élève.
//
// La feuille A4 porte TROIS zones « athlète » identiques : on en cadre UNE
// seule à la fois. Réutilise les briques déjà embarquées : getUserMedia
// (caméra arrière) et le détecteur ArUco js-aruco (libs/cv.js + libs/aruco.js,
// les mêmes que le module Scan Caméra). Le redressement et la lecture des
// cases sont faits par cross-training-fiche.js (pur, testé en Node).
//
// Garde-fous : la lecture ne part qu'après CONFIANCE trames consécutives
// identiques, puis l'élève VOIT le récapitulatif (« Numéro 23 · 3 niveaux :
// EX 1 N2 · EX 5 N3 · EX 9 N1 ») et valide. Une lecture douteuse (deux cases
// dans une même ligne, deux zones visibles, cadrage incomplet) est refusée
// avec une explication.
//
// RGPD inchangé : l'image ne quitte jamais la tablette ; seul le numéro
// personnel part (via le kiosk, comme la saisie au pavé).

import { ZONE, lireFiche, decrireFiche, centreDiagonales, appliquerHomographie } from './cross-training-fiche.js';

const LARGEUR_MAX = 640; // largeur maximale de l'image analysée (performance)
const CONFIANCE = 5;     // trames consécutives avec la même lecture

// La zone doit occuper les trois quarts de la largeur de l'image au moins :
// le détecteur js-aruco n'accepte un marqueur que si son contour est assez
// long (≥ 20 % de la largeur du cadre), soit un marqueur de ~37 px sur 640.
// D'où le « bien remplie dans l'image » : on approche la tablette de la zone
// plutôt que de photographier toute la feuille de loin.
const CONSIGNE = 'Cadre UNE seule zone, bien remplie dans l’image : ses 4 coins doivent être visibles.';

const MESSAGES = {
    cadrage: CONSIGNE,
    plusieurs: 'Plusieurs zones visibles : approche la tablette d’UNE seule zone.',
    numero: 'Numéro : colorie UNE seule dizaine et UNE seule unité.',
    ligne: 'Une seule case par exercice : reprends la fiche.',
    aucune: 'Aucune validation lue : colorie le niveau réussi d’au moins un exercice.',
    mouvement: 'Exercice hors maquette : vérifie la fiche.'
};

function messageErreur(resultat) {
    if (!resultat) return CONSIGNE;
    if (resultat.motif === 'ligne' && resultat.ligne) {
        return `Exercice ${resultat.ligne} : colorie UNE seule case niveau (pas deux).`;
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
        + 'display:flex;align-items:center;justify-content:center;padding:12px;overflow:auto');
    overlay.innerHTML = `
        <div style="width:100%;max-width:34rem;display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
                <p style="margin:0;color:#e2e8f0;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:0.04em">Scanner ma fiche</p>
                <button type="button" data-ct-scan="fermer"
                        style="background:rgba(255,255,255,0.15);color:#ffffff;border:none;border-radius:12px;padding:8px 14px;font-weight:900;font-size:12px;cursor:pointer">✕ Fermer</button>
            </div>
            <div style="position:relative;border-radius:18px;overflow:hidden;background:#000000;border:2px solid rgba(255,255,255,0.15)">
                <canvas data-ct-scan="canvas" style="display:block;width:100%;height:auto"></canvas>
                <div data-ct-scan="erreur"
                     style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;padding:24px;background:#0f172a;text-align:center;color:#ffffff;font-size:14px;font-weight:800"></div>
            </div>
            <p data-ct-scan="statut"
               style="margin:0;text-align:center;color:#cbd5e1;font-size:12px;font-weight:800">Initialisation de la caméra…</p>
            <div data-ct-scan="recap" style="display:none;background:#ffffff;border-radius:18px;padding:16px;text-align:center">
                <p style="margin:0 0 4px;color:#64748b;font-size:11px;font-weight:900;text-transform:uppercase">Fiche lue — vérifie avant d’enregistrer</p>
                <p data-ct-scan="recap-numero" style="margin:0;color:#1d4ed8;font-size:34px;font-weight:900;line-height:1.1">—</p>
                <p data-ct-scan="recap-detail" style="margin:4px 0 6px;color:#0f172a;font-size:17px;font-weight:900">—</p>
                <p data-ct-scan="recap-lignes" style="margin:0 0 14px;color:#475569;font-size:13px;font-weight:800">—</p>
                <button type="button" data-ct-scan="enregistrer"
                        style="width:100%;background:#059669;color:#ffffff;border:none;border-radius:16px;padding:16px;font-weight:900;font-size:17px;cursor:pointer">✅ C’est bon, enregistrer</button>
                <button type="button" data-ct-scan="reprendre"
                        style="margin-top:8px;width:100%;background:#e2e8f0;color:#334155;border:none;border-radius:16px;padding:12px;font-weight:900;font-size:14px;cursor:pointer">↺ Reprendre la photo</button>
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
    etat = {
        overlay, video, canvas, ctx: canvas ? canvas.getContext('2d') : null,
        config, onValider, onAnnuler,
        zoneErreur: bouton(overlay, 'erreur'),
        statut: bouton(overlay, 'statut'),
        recap: bouton(overlay, 'recap'),
        recapNumero: bouton(overlay, 'recap-numero'),
        recapDetail: bouton(overlay, 'recap-detail'),
        recapLignes: bouton(overlay, 'recap-lignes'),
        stream: null, detector: null, rafId: 0,
        enMarche: false, signature: '', confiance: 0,
        dernier: null, marqueurs: [], resultatEnAttente: null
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

function analyser(image) {
    const marqueurs = etat.detector.detect(image)
        .map(m => ({ id: m.id, corners: m.corners, centre: centreDiagonales(m.corners) }));
    const resultat = lireFiche({ marqueurs, pixels: image, config: etat.config });

    etat.marqueurs = marqueurs;
    etat.dernier = resultat;

    if (!resultat.ok) {
        etat.signature = '';
        etat.confiance = 0;
        majStatut(messageErreur(resultat));
        return;
    }

    // Une validation lue = un couple (mouvement, niveau) ; la signature change
    // dès qu'une ligne ou un niveau change.
    const signature = [
        resultat.code,
        ...resultat.validations.map(v => `${v.mouvementId}:${v.rang}`)
    ].join('|');
    if (etat.signature === signature) etat.confiance += 1;
    else { etat.signature = signature; etat.confiance = 1; }

    if (etat.confiance >= CONFIANCE) {
        accepter(resultat);
        return;
    }
    majStatut('Fiche reconnue — ne bouge plus…');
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

    const d = decrireFiche(resultat, etat.config) || { code: resultat.code, resume: '', lignes: [] };
    etat.recapNumero.textContent = `Numéro ${d.code}`;
    etat.recapDetail.textContent = d.resume || '—';
    if (etat.recapLignes) {
        etat.recapLignes.textContent = (d.lignes || [])
            .map(l => `${l.mouvement || ('EX ' + l.exercice)} · ${l.niveau}`)
            .join('   ');
    }
    etat.recap.style.display = 'block';
    etat.statut.style.display = 'none';
}

function enregistrerLecture() {
    if (!etat || !etat.resultatEnAttente) return;
    const resultat = etat.resultatEnAttente;
    const rappel = etat.onValider;
    fermerScanFiche();
    if (typeof rappel === 'function') rappel(resultat);
}

function reprendreLecture() {
    if (!etat) return;
    etat.resultatEnAttente = null;
    etat.dernier = null;
    etat.marqueurs = [];
    etat.signature = '';
    etat.confiance = 0;
    etat.recap.style.display = 'none';
    etat.statut.style.display = 'block';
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
        // Contour de LA ZONE cadrée (repère de la zone : 210 × 96 mm).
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

            // Chaque case : verte si cochée, contour clair sinon.
            (dernier.cases || []).forEach(z => {
                const a = appliquerHomographie(dernier.h, { x: z.x - z.cote / 2, y: z.y - z.cote / 2 });
                const b = appliquerHomographie(dernier.h, { x: z.x + z.cote / 2, y: z.y + z.cote / 2 });
                if (!a || !b) return;
                const x = Math.min(a.x, b.x);
                const y = Math.min(a.y, b.y);
                const w = Math.abs(b.x - a.x);
                const h = Math.abs(b.y - a.y);
                ctx.fillStyle = z.cochee ? 'rgba(34,197,94,0.85)' : 'rgba(255,255,255,0.55)';
                ctx.fillRect(x, y, w, h);
                ctx.strokeStyle = z.cochee ? '#16a34a' : 'rgba(15,23,42,0.55)';
                ctx.lineWidth = 1;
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
