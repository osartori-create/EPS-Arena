// src/js/modules/escalade/escalade-voies-live.js
// Live « Suivi des réalisations » : classement temps réel par élève.
// Affiche, pour chaque élève ayant au moins une montée, ses statistiques
// (montées, réussites, taux, cotation max). Au clic, ouvre une fiche avec
// badges et progression.
// RGPD : les montées sont anonymes (code) ; la résolution code -> nom/photo
// se fait UNIQUEMENT en local sur l'appareil du professeur.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenSuiviConfig, listenMontees } from './escalade-voies-firebase.js';
import { calculerStatsEleve, courbeProgression } from './escalade-voies-core.js';
import { COTATION_INDEX } from './escalade-voies-config.js';

// Contexte du dernier rendu : la fiche élève ouverte en a besoin pour
// retrouver les montées d'un code et afficher badges / progression.
let liveContext = null;

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function renderSuiviLive(container, classe) {
    if (!container || !classe) return null;

    container.innerHTML = '<p class="text-slate-500 text-center">Chargement du suivi...</p>';

    let config = {};
    let montees = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 2) renderSuivi(container, classe, config, montees);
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
        liveContext = null;
        document.getElementById('suivi-live-fiche')?.remove();
    };
}

// Indexe la correspondance locale code -> élève (jamais transmise).
function indexerParCode(eleves) {
    const parCode = {};
    eleves.forEach(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        if (code !== null) parCode[code] = e;
    });
    return parCode;
}
function renderSuivi(container, classe, config, montees) {
    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(eleves);

    // Regroupe les montées par code, puis calcule les stats de chacun.
    const parMontees = {};
    Object.values(montees).forEach(m => {
        if (!m || m.code === undefined || m.code === null) return;
        const code = String(m.code);
        if (!parMontees[code]) parMontees[code] = [];
        parMontees[code].push(m);
    });

    const statsParCode = {};
    Object.keys(parMontees).forEach(code => {
        statsParCode[code] = calculerStatsEleve(parMontees[code]);
    });

    liveContext = { classe, config, montees, eleves, parCode, statsParCode };

    const idxCotation = (c) => (c ? (COTATION_INDEX[c] ?? -1) : -1);

    const lignes = Object.keys(statsParCode).map(code => ({
        code,
        eleve: parCode[code] || null,
        stats: statsParCode[code],
        cotationIdx: idxCotation(statsParCode[code].cotationMax)
    })).sort((a, b) =>
        (b.cotationIdx - a.cotationIdx) ||
        (Math.round(b.stats.tauxReussite) - Math.round(a.stats.tauxReussite)) ||
        (b.stats.total - a.stats.total) ||
        String(a.code).localeCompare(String(b.code))
    );

    const cartes = lignes.map(l => {
        const nom = l.eleve ? `${l.eleve.prenom || ''} ${l.eleve.nom || ''}`.trim() : `#${l.code}`;
        return `
            <div onclick="window.suiviLiveFiche('${echapper(l.code)}')" class="bg-slate-800 p-3 rounded-xl border border-slate-700 flex items-center gap-3 cursor-pointer hover:border-blue-500 active:scale-[0.99]">
                <div data-photo="${echapper(l.code)}" class="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-xl shrink-0">👤</div>
                <div class="flex-1 min-w-0">
                    <div class="font-bold text-white text-sm truncate">${echapper(nom)}</div>
                    <div class="text-[10px] text-slate-400">#${echapper(l.code)}</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="font-black text-blue-400 text-sm">${echapper(l.stats.cotationMax || '—')}</div>
                    <div class="text-[10px] text-slate-400">${l.stats.total} m. · ${Math.round(l.stats.tauxReussite)}%</div>
                </div>
            </div>`;
    }).join('');

    container.innerHTML = `
        <div class="flex justify-between items-center mb-2">
            <h3 class="font-black text-blue-400 uppercase text-sm">🏔️ Suivi des réalisations — Classement</h3>
            <span class="text-xs font-bold text-slate-400">${lignes.length} élève(s) actif(s)</span>
        </div>
        <div class="space-y-2">${cartes || '<p class="text-slate-500 text-center">Aucune montée pour l\'instant.</p>'}</div>`;

    chargerPhotos(lignes);

    window.suiviLiveFiche = function (code) {
        const ctx = liveContext;
        if (!ctx) return;
        const eleve = ctx.parCode[code] || null;
        const stats = ctx.statsParCode[code];
        if (!stats) return;
        ouvrirFiche(ctx, code, eleve, stats);
    };
}
// Résout les photos localement (id d'élève, jamais transmis) après le rendu.
async function chargerPhotos(lignes) {
    for (const l of lignes) {
        if (!l.eleve || !l.eleve.id) continue;
        try {
            const url = await getPhotoUrl(l.eleve.id);
            if (url) {
                document.querySelectorAll(`[data-photo="${l.code}"]`).forEach(el => {
                    el.innerHTML = `<img src="${url}" class="w-full h-full rounded-full object-cover">`;
                });
            }
        } catch (err) { /* photo absente : emoji conservé */ }
    }
}

async function ouvrirFiche(ctx, code, eleve, stats) {
    const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}`.trim() : `#${code}`;

    let photoUrl = null;
    if (eleve && eleve.id) { try { photoUrl = await getPhotoUrl(eleve.id); } catch (e) { /* noop */ } }
    const photoHtml = photoUrl
        ? `<img src="${photoUrl}" class="w-16 h-16 rounded-full object-cover border-4 border-slate-500">`
        : '<div class="w-16 h-16 rounded-full bg-slate-700 flex items-center justify-center text-2xl">👤</div>';

    const mesMontees = Object.values(ctx.montees).filter(m => m && String(m.code) === String(code));
    const progression = courbeProgression(mesMontees);

    let badgesHtml = '<div class="flex flex-wrap gap-2">';
    if (stats.badges && stats.badges.length) {
        stats.badges.forEach(b => {
            badgesHtml += `<span class="inline-flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-lg text-[11px] font-black text-white border border-slate-600">${echapper(b.emoji)} ${echapper(b.titre)}</span>`;
        });
    } else {
        badgesHtml += '<span class="text-xs text-slate-500 italic">Aucun badge pour l\'instant.</span>';
    }
    badgesHtml += '</div>';

    let progressionHtml = '';
    if (progression.length) {
        progressionHtml = progression.map(p =>
            `<span class="inline-block bg-slate-900 px-2 py-0.5 rounded text-[10px] font-black text-yellow-400 mr-1">${echapper(p.cotation)}</span>`
        ).join('<span class="text-slate-600">→</span> ');
    } else {
        progressionHtml = '<span class="text-xs text-slate-500 italic">Aucune voie réussie.</span>';
    }

    document.getElementById('suivi-live-fiche')?.remove();

    const modal = document.createElement('div');
    modal.id = 'suivi-live-fiche';
    modal.className = 'fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50';
    modal.innerHTML = `
        <div class="bg-slate-800 p-6 rounded-3xl border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div class="flex items-center gap-4 mb-4">
                ${photoHtml}
                <div>
                    <h3 class="text-2xl font-black text-white">${echapper(nom)}</h3>
                    <p class="text-slate-400 text-sm">Code #${echapper(code)}</p>
                </div>
                <button onclick="document.getElementById('suivi-live-fiche').remove()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl font-bold text-white">✕</button>
            </div>
            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                <div class="bg-slate-900 p-3 rounded-xl text-center"><div class="text-[10px] text-slate-400 uppercase">Montées</div><div class="text-2xl font-black text-white">${stats.total}</div></div>
                <div class="bg-slate-900 p-3 rounded-xl text-center"><div class="text-[10px] text-slate-400 uppercase">Réussites</div><div class="text-2xl font-black text-emerald-400">${stats.reussies}</div></div>
                <div class="bg-slate-900 p-3 rounded-xl text-center"><div class="text-[10px] text-slate-400 uppercase">Taux</div><div class="text-2xl font-black text-yellow-400">${Math.round(stats.tauxReussite)}%</div></div>
                <div class="bg-slate-900 p-3 rounded-xl text-center"><div class="text-[10px] text-slate-400 uppercase">Cotation max</div><div class="text-2xl font-black text-blue-400">${echapper(stats.cotationMax || '—')}</div></div>
            </div>
            <div class="bg-slate-900 p-4 rounded-2xl border border-slate-700 mb-4">
                <h4 class="font-bold text-slate-300 uppercase text-xs mb-2">🏅 Badges</h4>
                ${badgesHtml}
            </div>
            <div class="bg-slate-900 p-4 rounded-2xl border border-slate-700">
                <h4 class="font-bold text-slate-300 uppercase text-xs mb-2">📈 Progression (cotation max réussie)</h4>
                <div>${progressionHtml}</div>
            </div>
        </div>`;
    document.body.appendChild(modal);
}


