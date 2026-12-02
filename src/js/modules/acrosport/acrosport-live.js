// src/js/modules/acrosport/acrosport-live.js
// Live « Mur des paliers » du module Acrosport.
// Affiche, pour chaque groupe, le palier atteint et les membres (photos locales).
// RGPD : performances anonymes (groupeId + code) ; résolution code -> élève en local.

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

export function renderAcrosportLive(container, classe) {
    if (!container) container = document.getElementById('live-content');
    if (!container) return null;
    if (!classe) classe = getCurrentClasse();
    if (!classe) {
        container.innerHTML = '<p class="text-slate-500 text-center">Sélectionnez une classe.</p>';
        return null;
    }

    if (currentUnsub) {
        try { currentUnsub(); } catch (e) { /* noop */ }
        currentUnsub = null;
    }

    container.innerHTML = '<p class="text-slate-500 text-center">Chargement du mur des paliers...</p>';

    let config = {};
    let performances = {};
    let composes = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 3) renderMur(container, classe, config, performances, composes);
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

function renderMur(container, classe, config, performances, composes) {
    const paliers = config.paliers || [];
    // Groupes du glisser-déposer (transmis) + groupes composés par les élèves.
    const groupes = (config.groupes || []).concat(groupesComposesAffichage(composes));

    if (!groupes.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Aucun groupe transmis. Transmettez d\'abord la configuration aux iPads.</p>';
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

    const ordre = {};
    paliers.forEach((p, i) => { ordre[p.id] = i; });

    const cartes = groupes.map(g => {
        const perfs = perfsParGroupe[g.id] || [];
        const actuel = palierGroupe(perfs, paliers);
        const idxActuel = actuel ? ordre[actuel.id] : -1;
        const derniere = perfs.reduce((best, p) => {
            const ts = Number(p.timestamp) || 0;
            const bestTs = best ? (Number(best.timestamp) || 0) : -1;
            return ts > bestTs ? p : best;
        }, null);
        const rotation = derniere && derniere.enchainement
            ? couvertureRoles(g, derniere.enchainement)
            : null;

        const points = paliers.map((p, i) => {
            const atteint = i <= idxActuel;
            return `<span class="inline-block w-2.5 h-2.5 rounded-full" style="background:${p.couleur};opacity:${atteint ? 1 : 0.22}"></span>`;
        }).join('');

        const avatars = listeMembres(g).map(m => {
            const eleve = parCode[String(m.code)];
            const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}`.trim() : `Code ${m.code}`;
            const idPhoto = eleve ? eleve.id : `acr-code-${m.code}`;
            return `<div class="relative" title="${echapper(nom)}">
                <div data-photo="${echapper(idPhoto)}" class="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-lg overflow-hidden">👤</div>
            </div>`;
        }).join('');

        const palierHtml = actuel
            ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-black" style="background:${actuel.couleur};color:${texteLisible(actuel.couleur)}">${echapper(actuel.label)}</span>`
            : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold text-slate-500 bg-slate-900 border border-slate-700">—</span>';

        const rotationHtml = !rotation || !rotation.codes.length
            ? ''
            : rotation.complet
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-900 text-emerald-300 border border-emerald-700">🔁</span>'
                : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-900 text-amber-300 border border-amber-700" title="Rôles à faire tourner">🔁 ${rotation.manquants.length}</span>`;

        return `<div class="bg-slate-900 p-3 rounded-2xl border border-slate-700">
            <div class="flex items-center gap-2 mb-2">
                <span class="inline-block w-3 h-3 rounded-full shrink-0" style="background:${g.couleur || '#64748b'}"></span>
                <span class="font-black text-white text-sm">${echapper(g.nom)}</span>
                <span class="ml-auto flex items-center gap-1">${rotationHtml}${palierHtml}</span>
            </div>
            <div class="flex gap-1 mb-2">${points}</div>
            <div class="flex flex-wrap gap-1">${avatars}</div>
        </div>`;
    }).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
            <div class="flex items-center gap-2 mb-3">
                <h3 class="font-black text-blue-400 uppercase text-sm">🏅 Mur des paliers — Acrosport</h3>
                <span class="text-xs font-bold text-slate-400">${groupes.length} groupe(s)</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">${cartes}</div>
        </div>`;

    chargerPhotos(Object.values(parCode));
}

async function chargerPhotos(eleves) {
    for (const e of eleves) {
        try {
            const url = await getPhotoUrl(e.id);
            if (url) {
                document.querySelectorAll(`[data-photo="${e.id}"]`).forEach(el => {
                    el.innerHTML = `<img src="${url}" class="w-full h-full object-cover">`;
                });
            }
        } catch (err) { /* photo absente : emoji conservé */ }
    }
}

