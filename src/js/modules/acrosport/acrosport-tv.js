// src/js/modules/acrosport/acrosport-tv.js
// TV « Répartition par palier » du module Acrosport.
// Histogramme par palier + photos des membres de chaque groupe.
// RGPD : performances anonymes ; résolution code -> élève en local.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenAcrosportConfig, listenAcrosportPerformances, listenAcrosportGroupesComposes } from './acrosport-firebase.js';
import { groupesComposesAffichage } from './acrosport-groupes.js';
import { palierGroupe, couvertureRoles } from './acrosport-core.js';
import { getCurrentClasse } from '../../core/live-engine.js';

let currentUnsub = null;

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function texteLisible(couleur) {
    const hex = String(couleur || '').replace('#', '');
    if (hex.length < 6) return '#ffffff';
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#ffffff' : '#0f172a';
}

function listeMembres(g) {
    if (Array.isArray(g?.membres)) return g.membres;
    if (g?.membres && typeof g.membres === 'object') return Object.values(g.membres);
    return [];
}

export function renderAcrosportTV(container, classe) {
    if (!container) container = document.getElementById('tvGlobe');
    if (!container) return null;
    if (!classe) classe = getCurrentClasse();
    if (!classe) {
        container.innerHTML = '<p style="text-align:center;color:#64748b;margin-top:50px;">Sélectionnez une classe.</p>';
        return null;
    }

    if (currentUnsub) {
        try { currentUnsub(); } catch (e) { /* noop */ }
        currentUnsub = null;
    }

    container.style.height = '100vh';
    container.style.width = '100%';
    container.style.backgroundColor = '#0f172a';
    container.style.overflowY = 'auto';
    container.style.padding = '24px';
    container.style.display = 'block';

    container.innerHTML = '<p style="text-align:center;color:#64748b;margin-top:50px;">Chargement...</p>';

    let config = {};
    let performances = {};
    let composes = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 3) renderTV(container, classe, config, performances, composes);
    }

    const unsubConfig = listenAcrosportConfig(classe, (cfg) => {
        config = cfg || {};
        loaded++;
        essayerRendu();
    });
    const unsubPerf = listenAcrosportPerformances(classe, (perf) => {
        performances = perf || {};
        loaded++;
        essayerRendu();
    });
    // Groupes composés au kiosk (nœud séparé de `config`).
    const unsubComposes = listenAcrosportGroupesComposes(classe, (data) => {
        composes = data || {};
        loaded++;
        essayerRendu();
    });

    currentUnsub = () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubPerf && unsubPerf(); } catch (e) { /* noop */ }
        try { unsubComposes && unsubComposes(); } catch (e) { /* noop */ }
    };
    return currentUnsub;
}

function renderTV(container, classe, config, performances, composes) {
    const paliers = config.paliers || [];
    // Groupes du glisser-déposer (transmis) + groupes composés par les élèves.
    const groupes = (config.groupes || []).concat(groupesComposesAffichage(composes));

    if (!groupes.length) {
        container.innerHTML = '<p style="text-align:center;color:#64748b;margin-top:50px;">Aucun groupe transmis. Transmettez la configuration aux iPads.</p>';
        return;
    }

    const eleves = getExistingEleves(classe);
    const parCode = {};
    eleves.forEach(e => {
        if (e.codeAutoEval != null) parCode[String(e.codeAutoEval)] = e;
    });

    const perfsParGroupe = {};
    Object.values(performances || {}).forEach(p => {
        if (!p || !p.groupeId) return;
        (perfsParGroupe[p.groupeId] = perfsParGroupe[p.groupeId] || []).push(p);
    });

    const buckets = paliers.map(p => ({ palier: p, groupes: [] }));
    const nonEvalues = [];

    groupes.forEach(g => {
        const actuel = palierGroupe(perfsParGroupe[g.id] || [], paliers);
        const bucket = actuel ? buckets.find(b => b.palier.id === actuel.id) : null;
        if (bucket) bucket.groupes.push(g);
        else nonEvalues.push(g);
    });

    const sections = buckets.map(b => renderSection(b.palier, b.groupes, parCode, perfsParGroupe)).join('');
    const sectionNon = nonEvalues.length
        ? renderSection({ id: 'none', label: 'Non évalués', couleur: '#475569' }, nonEvalues, parCode, perfsParGroupe)
        : '';

    container.innerHTML = `<div style="max-width:1400px;margin:0 auto;">
        <h1 style="color:#fff;font-weight:900;font-size:28px;text-align:center;margin-bottom:20px;">🏅 Répartition par palier — Acrosport</h1>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;">
            ${sections}${sectionNon}
        </div>
    </div>`;

    chargerPhotos(Object.values(parCode));
}

function renderSection(palier, groupes, parCode, perfsParGroupe) {
    const cartes = groupes.length
        ? groupes.map(g => renderGroupeTv(g, parCode, perfsParGroupe)).join('')
        : '<p style="color:#64748b;font-size:13px;margin:0;">Aucun groupe</p>';
    const couleurTxt = texteLisible(palier.couleur);

    return `<div style="background:#1e293b;border:1px solid #334155;border-radius:20px;overflow:hidden;">
        <div style="display:flex;align-items:center;gap:12px;padding:10px 18px;background:${palier.couleur};">
            <span style="color:${couleurTxt};font-weight:900;font-size:22px;">${echapper(palier.label)}</span>
            <span style="color:${couleurTxt};font-weight:900;font-size:22px;margin-left:auto;">${groupes.length}</span>
        </div>
        <div style="padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;">${cartes}</div>
    </div>`;
}

function renderGroupeTv(g, parCode, perfsParGroupe) {
    const perfs = (perfsParGroupe && perfsParGroupe[g.id]) || [];
    const derniere = perfs.reduce((best, p) => {
        const ts = Number(p.timestamp) || 0;
        const bestTs = best ? (Number(best.timestamp) || 0) : -1;
        return ts > bestTs ? p : best;
    }, null);
    const rotation = derniere && derniere.enchainement
        ? couvertureRoles(g, derniere.enchainement)
        : null;

    const avatars = listeMembres(g).map(m => {
        const eleve = parCode[String(m.code)];
        const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}`.trim() : `Code ${m.code}`;
        const idPhoto = eleve ? eleve.id : `acr-code-${m.code}`;
        return `<div style="position:relative;display:inline-block;" title="${echapper(nom)}">
            <div data-photo="${echapper(idPhoto)}" style="width:54px;height:54px;border-radius:50%;background:#334155;display:flex;align-items:center;justify-content:center;font-size:22px;overflow:hidden;">👤</div>
        </div>`;
    }).join('');

    const rotationHtml = !rotation || !rotation.codes.length
        ? ''
        : rotation.complet
            ? '<span style="color:#34d399;font-weight:900;font-size:13px;" title="Rôles couverts">🔁 ✓</span>'
            : `<span style="color:#fbbf24;font-weight:900;font-size:13px;" title="Rôles à faire tourner">🔁 ${rotation.manquants.length}</span>`;

    return `<div style="background:#0f172a;border:1px solid #334155;border-radius:14px;padding:10px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${g.couleur || '#64748b'};"></span>
            <span style="color:#fff;font-weight:900;font-size:16px;">${echapper(g.nom)}</span>
            <span style="margin-left:auto;">${rotationHtml}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">${avatars}</div>
    </div>`;
}

async function chargerPhotos(eleves) {
    for (const e of eleves) {
        try {
            const url = await getPhotoUrl(e.id);
            if (url) {
                document.querySelectorAll(`[data-photo="${e.id}"]`).forEach(el => {
                    el.innerHTML = `<img src="${url}" style="width:100%;height:100%;object-fit:cover;">`;
                });
            }
        } catch (err) { /* photo absente : emoji conservé */ }
    }
}

