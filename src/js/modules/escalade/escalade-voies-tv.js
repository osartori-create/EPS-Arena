// src/js/modules/escalade/escalade-voies-tv.js
// TV « Suivi des réalisations » : classement plein écran par élève, défilement
// horizontal. Barre = taux de réussite, score = cotation max atteinte.
// RGPD : montées anonymes (code) ; résolution code -> nom/photo locale uniquement.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenSuiviConfig, listenMontees } from './escalade-voies-firebase.js';
import { calculerStatsEleve } from './escalade-voies-core.js';
import { COTATION_INDEX } from './escalade-voies-config.js';

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Cache des photos (URL d'objet) : chaque élève n'est résolu qu'une seule fois.
const photoCache = new Map();

function photoDe(eleve) {
    if (!eleve || !eleve.id) return Promise.resolve(null);
    if (photoCache.has(eleve.id)) return Promise.resolve(photoCache.get(eleve.id));
    return Promise.resolve(getPhotoUrl(eleve.id))
        .then(url => { const v = url || null; photoCache.set(eleve.id, v); return v; })
        .catch(() => { photoCache.set(eleve.id, null); return null; });
}

function avatarHtml(eleve, url) {
    const nom = [eleve?.prenom, eleve?.nom].filter(Boolean).join(' ');
    const style = 'width:72px; height:72px; box-sizing:border-box; border-radius:50%; border:3px solid #3b82f6; flex:0 0 auto;';
    if (url) {
        return `<img src="${echapper(url)}" alt="${echapper(nom)}" title="${echapper(nom)}" style="${style} object-fit:cover;">`;
    }
    return `<div title="${echapper(nom)}" style="${style} background:#334155; display:flex; align-items:center; justify-content:center; font-size:34px; color:#cbd5e1;">👤</div>`;
}

// Jeton de rendu : évite qu'un rendu asynchrone ancien (résolution des photos)
// n'écrase un rendu plus récent déclenché par une nouvelle montée.
let renderToken = 0;

export function renderSuiviTV(container, classe) {
    if (!container || !classe) return null;

    container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">Chargement du suivi...</p>';

    let config = {};
    let montees = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 2) {
            renderClassement(container, classe, config, montees)
                .catch(err => console.error('[Suivi TV] rendu impossible :', err));
        }
    }

    const unsubConfig = listenSuiviConfig(classe, (cfg) => {
        config = cfg || {};
        loaded++;
        essayerRendu();
    });
    const unsubMontees = listenMontees(classe, (m) => {
        montees = m || {};
        loaded++;
        essayerRendu();
    });

    return () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubMontees && unsubMontees(); } catch (e) { /* noop */ }
    };
}

function indexerParCode(eleves) {
    const parCode = {};
    eleves.forEach(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        if (code !== null) parCode[code] = e;
    });
    return parCode;
}
async function renderClassement(container, classe, config, montees) {
    const monToken = ++renderToken;

    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(eleves);

    const parMontees = {};
    Object.values(montees).forEach(m => {
        if (!m || m.code === undefined || m.code === null) return;
        const code = String(m.code);
        if (!parMontees[code]) parMontees[code] = [];
        parMontees[code].push(m);
    });

    const idxCotation = (c) => (c ? (COTATION_INDEX[c] ?? -1) : -1);

    const classement = Object.keys(parMontees).map(code => {
        const stats = calculerStatsEleve(parMontees[code]);
        return {
            code,
            eleve: parCode[code] || null,
            stats,
            cotationIdx: idxCotation(stats.cotationMax)
        };
    }).sort((a, b) =>
        (b.cotationIdx - a.cotationIdx) ||
        (Math.round(b.stats.tauxReussite) - Math.round(a.stats.tauxReussite)) ||
        (b.stats.total - a.stats.total) ||
        String(a.code).localeCompare(String(b.code))
    );

    if (!classement.length) {
        container.innerHTML = '<p style="text-align:center; color:#64748b; margin-top:50px;">En attente des performances...</p>';
        return;
    }

    const photos = new Map();
    await Promise.all(classement.map(async c => {
        photos.set(c.eleve?.id || c.code, await photoDe(c.eleve));
    }));
    if (monToken !== renderToken) return;

    const cards = [];
    for (let i = 0; i < classement.length; i++) {
        const c = classement[i];
        const nom = c.eleve ? `${c.eleve.prenom || ''} ${c.eleve.nom || ''}`.trim() : `Code ${c.code}`;
        const pct = Math.round(c.stats.tauxReussite);
        const medaille = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '';

        cards.push(`
            <div style="flex-shrink:0; width:150px; display:flex; flex-direction:column; align-items:center; padding:12px; background:#1e293b; border-radius:16px; border:2px solid #334155;">
                <div style="position:relative;">
                    ${avatarHtml(c.eleve, photos.get(c.eleve?.id || c.code))}
                    ${medaille ? `<div style="position:absolute; top:-6px; right:-6px; font-size:28px;">${medaille}</div>` : ''}
                </div>
                <div style="color:white; font-weight:800; font-size:14px; margin-top:8px; text-align:center; line-height:1.1;">${echapper(nom)}</div>
                <div style="color:#94a3b8; font-size:11px; margin-top:2px; font-weight:700;">${c.stats.reussies} réussite(s) · ${c.stats.total} montée(s)</div>
                <div style="width:100%; background:#0f172a; height:10px; border-radius:5px; overflow:hidden; margin-top:8px;">
                    <div style="background:linear-gradient(90deg,#3b82f6,#22c55e); width:${pct}%; height:100%;"></div>
                </div>
                <div style="color:#facc15; font-size:20px; font-weight:900; margin-top:4px;">${echapper(c.stats.cotationMax || '—')}</div>
            </div>
        `);
    }

    if (monToken !== renderToken) return;

    container.innerHTML = `
        <h1 style="text-align:center; color:#3b82f6; font-size:2.4rem; font-weight:900; margin-bottom:6px;">🏔️ Suivi des réalisations — Classement</h1>
        <p style="text-align:center; color:#94a3b8; font-size:1.1rem; font-weight:700; margin-bottom:24px;">${classement.length} élève(s) · barre = taux de réussite · score = cotation max</p>
        <div style="display:flex; gap:14px; overflow-x:auto; padding-bottom:10px;">
            ${cards.join('')}
        </div>`;
}

