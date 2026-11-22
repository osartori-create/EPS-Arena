// src/js/modules/acrosport/acrosport-croquis.js
// Rendu et saisie du « schéma fil de fer » de l'Acrosport.
// Le groupe repasse au doigt sur une photo de référence ; on ne conserve QUE
// des traits (coordonnées normalisées 0..1), jamais l'image.
// RGPD : la photo reste en mémoire sur la tablette et n'est jamais transmise ;
// seuls les traits (JSON anodin) partent dans l'enchaînement.

import { normaliserCroquis, CROQUIS_LIMITES } from './acrosport-core.js';
import { COULEURS_CROQUIS } from './acrosport-config.js';

const EPAISSEUR_MIN = 3;

// Prépare le « backing store » du canvas (net sur écran HiDPI) SANS le
// redimensionner à chaque tracé : un resize vide le canvas et coûte cher.
function preparerCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const largeur = Math.max(1, Math.round(rect.width || canvas.clientWidth || 320));
    const hauteur = Math.max(1, Math.round(rect.height || canvas.clientHeight || 240));
    const w = Math.round(largeur * dpr);
    const h = Math.round(hauteur * dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, largeur, hauteur };
}

// Dessine la photo de référence en « contain » (entière et centrée).
function dessinerPhoto(ctx, image, largeur, hauteur) {
    if (!image || !image.naturalWidth || !image.naturalHeight) return;
    const ratio = Math.min(largeur / image.naturalWidth, hauteur / image.naturalHeight);
    const w = image.naturalWidth * ratio;
    const h = image.naturalHeight * ratio;
    ctx.drawImage(image, (largeur - w) / 2, (hauteur - h) / 2, w, h);
}

/**
 * Redessine un tracé « fil de fer » sur un canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {Object} croquis - { largeur, hauteur, traits: [{ couleur, points }] }
 * @param {{ photo?: HTMLImageElement|null }} opts
 */
export function dessinerCroquis(canvas, croquis, opts = {}) {
    if (!canvas) return;
    const c = normaliserCroquis(croquis);
    const { ctx, largeur, hauteur } = preparerCanvas(canvas);

    ctx.clearRect(0, 0, largeur, hauteur);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, largeur, hauteur);

    dessinerPhoto(ctx, opts.photo, largeur, hauteur);

    const epaisseur = Math.max(EPAISSEUR_MIN, Math.min(largeur, hauteur) * 0.018);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    c.traits.forEach(trait => {
        const points = trait.points;
        if (points.length < 2) return;

        const tracer = () => {
            ctx.beginPath();
            points.forEach(([x, y], i) => {
                const px = x * largeur;
                const py = y * hauteur;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
        };

        // Halo sombre : le trait reste lisible sur une photo claire.
        tracer();
        ctx.strokeStyle = 'rgba(2, 6, 23, 0.75)';
        ctx.lineWidth = epaisseur + 3;
        ctx.stroke();

        tracer();
        ctx.strokeStyle = trait.couleur;
        ctx.lineWidth = epaisseur;
        ctx.stroke();
    });

    if (!c.traits.length && !opts.photo) {
        ctx.fillStyle = '#475569';
        ctx.font = `600 ${Math.max(12, Math.round(Math.min(largeur, hauteur) * 0.06))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Trace les gymnastes au doigt ✍️', largeur / 2, hauteur / 2);
    }
}

/**
 * Active le dessin au doigt (ou à la souris) sur un canvas.
 * Les points sont ajoutés DIRECTEMENT dans le croquis fourni.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   getCroquis: () => Object,
 *   getCouleur?: () => string,
 *   getPhoto?: () => HTMLImageElement|null,
 *   surModifie?: () => void
 * }} opts
 * @returns {{ detacher: () => void }}
 */
export function attacherDessinCroquis(canvas, opts = {}) {
    if (!canvas) return { detacher() {} };

    const getCroquis = typeof opts.getCroquis === 'function' ? opts.getCroquis : () => opts.croquis;
    const getCouleur = typeof opts.getCouleur === 'function'
        ? opts.getCouleur
        : () => COULEURS_CROQUIS[0].couleur;
    const getPhoto = typeof opts.getPhoto === 'function' ? opts.getPhoto : () => null;
    const surModifie = typeof opts.surModifie === 'function' ? opts.surModifie : () => {};

    let trait = null;
    let dernier = null;
    let pointerId = null;

    const croquis = () => {
        const c = getCroquis();
        return (c && typeof c === 'object') ? c : null;
    };

    const redessiner = () => {
        dessinerCroquis(canvas, croquis(), { photo: getPhoto() });
    };

    const point = (e) => {
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        return [
            Math.min(1, Math.max(0, (e.clientX - rect.left) / w)),
            Math.min(1, Math.max(0, (e.clientY - rect.top) / h))
        ];
    };

    const finir = (garder) => {
        if (!trait) return;
        if (!garder || trait.points.length < 2) {
            const c = croquis();
            const i = (c && Array.isArray(c.traits)) ? c.traits.indexOf(trait) : -1;
            if (i >= 0) c.traits.splice(i, 1);
        }
        trait = null;
        dernier = null;
        pointerId = null;
        redessiner();
        surModifie();
    };

    const onDown = (e) => {
        if (trait) return; // un seul doigt à la fois
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const c = croquis();
        if (!c) return;
        if (!Array.isArray(c.traits)) c.traits = [];
        if (c.traits.length >= CROQUIS_LIMITES.traitsMax) return;
        e.preventDefault();
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }

        pointerId = e.pointerId;
        const p = point(e);
        trait = { couleur: getCouleur(), points: [p] };
        dernier = p;
        c.traits.push(trait);
        redessiner();
    };

    const onMove = (e) => {
        if (!trait || e.pointerId !== pointerId) return;
        if (trait.points.length >= CROQUIS_LIMITES.pointsParTraitMax) return;
        const p = point(e);
        const rect = canvas.getBoundingClientRect();
        const dx = Math.abs(p[0] - dernier[0]) * Math.max(1, rect.width);
        const dy = Math.abs(p[1] - dernier[1]) * Math.max(1, rect.height);
        if (dx < 1.5 && dy < 1.5) return; // évite les points inutiles (JSON léger)
        trait.points.push(p);
        dernier = p;
        redessiner();
    };

    const onUp = (e) => {
        if (e.pointerId !== pointerId) return;
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
        finir(e.type !== 'pointercancel');
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    return {
        detacher() {
            canvas.removeEventListener('pointerdown', onDown);
            canvas.removeEventListener('pointermove', onMove);
            canvas.removeEventListener('pointerup', onUp);
            canvas.removeEventListener('pointercancel', onUp);
        }
    };
}

