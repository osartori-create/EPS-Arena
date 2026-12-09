// src/js/modules/escalade/escalade-contrats-tv.js
// TV « Distribution par couleurs » du module Contrats escalade.
// Histogramme, par rôle actif, du nombre d'élèves par couleur de contrat atteint.
// RGPD : évaluations anonymes (code) ; résolution locale uniquement.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenContratsConfig, listenContratsEvaluations } from './escalade-contrats-firebase.js';
import { contratAtteint } from './escalade-contrats-core.js';
import { construireConfigContratsDefaut } from './escalade-contrats-config.js';

const EMOJI_ROLE = { grimpeur: '🧗', 'contre-assureur': '🛡️', assureur: '🪢', citoyen: '🤝' };

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Cache des photos (URL d'objet) : chaque élève n'est résolu qu'une seule fois.
// Cela évite de recréer une URL à chaque re-render (le rendu est relancé à chaque validation kiosk).
const photoCache = new Map();

function photoDe(eleve) {
    if (!eleve || !eleve.id) return Promise.resolve(null);
    if (photoCache.has(eleve.id)) return Promise.resolve(photoCache.get(eleve.id));
    return Promise.resolve(getPhotoUrl(eleve.id))
        .then(url => { const v = url || null; photoCache.set(eleve.id, v); return v; })
        .catch(() => { photoCache.set(eleve.id, null); return null; });
}

// Avatar rond de l'élève (photo ou repli 👤), posé à l'intérieur des barres de couleur.
// L'anneau blanc garantit la lisibilité sur toutes les couleurs, y compris le noir.
function avatarHtml(eleve, url) {
    const nom = [eleve.prenom, eleve.nom].filter(Boolean).join(' ');
    const style = 'width:44px; height:44px; box-sizing:border-box; border-radius:50%; border:2px solid #fff; flex:0 0 auto;';
    if (url) {
        return `<img src="${echapper(url)}" alt="${echapper(nom)}" title="${echapper(nom)}" style="${style} object-fit:cover;">`;
    }
    return `<div title="${echapper(nom)}" style="${style} background:#334155; display:flex; align-items:center; justify-content:center; font-size:22px; color:#cbd5e1;">👤</div>`;
}

export function renderContratsTV(container, classe) {
    if (!container || !classe) return null;

    container.style.overflowY = 'auto';
    container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">Chargement de la répartition...</p>';

    let config = {};
    let evaluations = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 2) {
            renderHistogramme(container, classe, config, evaluations)
                .catch(err => console.error('[Contrats TV] rendu impossible :', err));
        }
    }

    const unsubConfig = listenContratsConfig(classe, (cfg) => {
        // Config jamais transmise (`{}`) : config par défaut, comme au kiosk.
        config = (cfg && Array.isArray(cfg.roles) && cfg.roles.length) ? cfg : construireConfigContratsDefaut();
        loaded++;
        essayerRendu();
    });
    const unsubEvals = listenContratsEvaluations(classe, (evs) => {
        evaluations = evs || {};
        loaded++;
        essayerRendu();
    });

    return () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubEvals && unsubEvals(); } catch (e) { /* noop */ }
    };
}

function indexerParCode(evaluations) {
    const parCode = {};
    Object.values(evaluations || {}).forEach(ev => {
        if (!ev || ev.code === undefined || ev.code === null) return;
        const code = String(ev.code);
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push(ev);
    });
    return parCode;
}

function rolesActifs(config) {
    return (config.roles || []).filter(r => r && r.actif && Array.isArray(r.contrats) && r.contrats.length);
}

function couleursRole(role) {
    const vues = new Map();
    (role.contrats || []).forEach(c => {
        if (!vues.has(c.label)) vues.set(c.label, c.couleur || '#64748b');
    });
    return Array.from(vues.entries()).map(([label, couleur]) => ({ label, couleur }));
}

function barre(label, couleur, eleves, photos, maxN, total, grise) {
    const n = eleves.length;
    const largeur = Math.round((n / maxN) * 100);
    const pct = total > 0 ? Math.round((n / total) * 100) : 0;
    const couleurLabel = grise ? '#94a3b8' : 'white';
    const avatars = eleves.map(e => avatarHtml(e, photos.get(e.id))).join('');
    return `
        <div style="display:flex; align-items:center; gap:16px; margin:10px 0;">
            <div style="flex:0 0 150px; text-align:right; color:${couleurLabel}; font-weight:800; font-size:24px;">${echapper(label)}</div>
            <div style="flex:1; min-width:0;">
                <div style="width:${largeur}%; min-width:${n > 0 ? 64 : 0}px; max-width:100%; min-height:60px; background:${couleur}; border:2px solid rgba(255,255,255,0.4); border-radius:12px; box-sizing:border-box; display:flex; flex-wrap:wrap; align-content:center; gap:6px; padding:6px 8px;">
                    ${avatars}
                </div>
            </div>
            <div style="flex:0 0 160px; color:#facc15; font-weight:900; font-size:26px;">${n} <span style="color:#94a3b8; font-size:16px; font-weight:700;">(${pct}%)</span></div>
        </div>`;
}

// Jeton de rendu : évite qu'un rendu asynchrone ancien (résolution des photos)
// n'écrase un rendu plus récent déclenché par une nouvelle validation.
let renderToken = 0;

async function renderHistogramme(container, classe, config, evaluations) {
    const monToken = ++renderToken;

    const roles = rolesActifs(config);
    if (!roles.length) {
        container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">Configuration des contrats non disponible.</p>';
        return;
    }

    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(evaluations);
    const total = eleves.length;

    // Répartition : role.id -> { labelCouleur: [élèves], __aucun__: [élèves] }
    const repartition = {};
    roles.forEach(role => {
        const parCouleur = {};
        couleursRole(role).forEach(c => { parCouleur[c.label] = []; });
        parCouleur.__aucun__ = [];
        repartition[role.id] = parCouleur;
    });

    eleves.forEach(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code != null ? (parCode[code] || []) : [];
        roles.forEach(role => {
            // Seuil du core : 3 réussites par sous-niveau pour le grimpeur,
            // 1 pour les contrats « échelle » (la config le paramètre).
            const badge = contratAtteint(evs.filter(x => x.role === role.id), role.contrats, config);
            const cible = repartition[role.id];
            if (badge && cible[badge.label] !== undefined) cible[badge.label].push(e);
            else cible.__aucun__.push(e);
        });
    });

    // Résolution des photos une seule fois par élève (cache) avant de construire les barres.
    const photos = new Map();
    await Promise.all(eleves.map(async e => { photos.set(e.id, await photoDe(e)); }));
    if (monToken !== renderToken) return;

    const sections = roles.map(role => {
        const couleurs = couleursRole(role);
        const rep = repartition[role.id];
        const aucun = rep.__aucun__.length;
        const maxN = Math.max(1, ...couleurs.map(c => rep[c.label].length), aucun);

        const barres = couleurs.map(c => barre(c.label, c.couleur, rep[c.label], photos, maxN, total, false)).join('');
        const barreAucun = barre('Aucun', '#475569', rep.__aucun__, photos, maxN, total, true);

        const emoji = EMOJI_ROLE[role.id] || '🏅';
        return `
            <div style="background:#1e293b; border:2px solid #334155; border-radius:18px; padding:18px 24px; margin-bottom:18px;">
                <h2 style="color:white; font-size:1.6rem; font-weight:900; margin:0 0 10px 0;">${emoji} ${echapper(role.label)}</h2>
                ${barres}
                ${barreAucun}
            </div>`;
    }).join('');

    if (monToken !== renderToken) return;

    container.innerHTML = `
        <h1 style="text-align:center; color:#3b82f6; font-size:2.4rem; font-weight:900; margin:0 0 6px 0;">🏅 Contrats — répartition par couleur</h1>
        <p style="text-align:center; color:#94a3b8; font-size:1.1rem; font-weight:700; margin:0 0 24px 0;">${total} élève(s) · dernier contrat validé</p>
        ${sections}`;
}
