// src/js/modules/escalade/escalade-contrats-live.js
// Live « Mur des badges » du module Contrats escalade.
// Affiche, pour chaque élève, le dernier contrat validé (badge) atteint par rôle.
// RGPD : les évaluations sont anonymes (code) ; la résolution code -> nom/photo
// est faite UNIQUEMENT en local sur l'appareil du professeur.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenContratsConfig, listenContratsEvaluations } from './escalade-contrats-firebase.js';
import { contratAtteint, evaluationCompte } from './escalade-contrats-core.js';
import { construireConfigContratsDefaut } from './escalade-contrats-config.js';

const EMOJI_ROLE = { grimpeur: '🧗', 'contre-assureur': '🛡️', assureur: '🪢', citoyen: '🤝' };

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function renderContratsLive(container, classe) {
    if (!container || !classe) return null;

    container.innerHTML = '<p class="text-slate-500 text-center">Chargement du mur des badges...</p>';

    let config = {};
    let evaluations = {};
    let loaded = 0;

    function essayerRendu() {
        if (loaded >= 2) renderMur(container, classe, config, evaluations);
    }

    const unsubConfig = listenContratsConfig(classe, (cfg) => {
        // Config jamais transmise (`{}`) : on retombe sur la config par défaut,
        // la même que celle utilisée par le kiosk pour évaluer.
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

function badgeRole(parCode, code, role) {
    const evs = code != null ? (parCode[code] || []) : [];
    return contratAtteint(evs.filter(e => e.role === role.id), role.contrats);
}

function rendrePastille(role, badge) {
    const emoji = EMOJI_ROLE[role.id] || '';
    if (!badge) {
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold text-slate-400 bg-slate-900 border border-slate-700" title="${echapper(role.label)} : aucun contrat validé">${emoji} —</span>`;
    }
    const libelle = `${badge.label}${badge.suffixe}`;
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black text-white shadow" style="background:${badge.couleur}" title="${echapper(role.label)} : ${echapper(libelle)}">${emoji} ${echapper(libelle)}</span>`;
}

function rangBadge(role, badge) {
    if (!badge) return Infinity;
    return (role.contrats || []).findIndex(c => c.id === badge.contrat.id);
}

function renderMur(container, classe, config, evaluations) {
    const roles = rolesActifs(config);
    if (!roles.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Configuration des contrats non disponible. Transmettez d\'abord les contrats aux iPads.</p>';
        return;
    }

    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(evaluations);
    const roleTri = roles.find(r => r.id === 'grimpeur') || roles[0];

    const lignes = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const badges = roles.map(r => ({ role: r, badge: badgeRole(parCode, code, r) }));
        const badgeTri = (badges.find(b => b.role.id === roleTri.id) || {}).badge || null;
        return { eleve: e, code, badges, rang: rangBadge(roleTri, badgeTri) };
    });

    lignes.sort((a, b) => {
        if (a.rang !== b.rang) return a.rang - b.rang;
        const na = `${a.eleve.nom || ''} ${a.eleve.prenom || ''}`;
        const nb = `${b.eleve.nom || ''} ${b.eleve.prenom || ''}`;
        return na.localeCompare(nb);
    });

    const cartes = lignes.map(l => {
        const pastilles = l.badges.map(b => rendrePastille(b.role, b.badge)).join('');
        return `
            <div onclick="window.contratsLiveFiche('${echapper(l.eleve.id)}')" class="bg-slate-800 p-3 rounded-xl border border-slate-700 flex items-center gap-3 cursor-pointer hover:border-blue-500 active:scale-[0.99]">
                <div data-photo="${echapper(l.eleve.id)}" class="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-xl shrink-0">👤</div>
                <div class="flex-1 min-w-0">
                    <div class="font-bold text-white text-sm truncate">${echapper(l.eleve.prenom)} ${echapper(l.eleve.nom)}</div>
                    <div class="flex flex-wrap gap-1 mt-1">${pastilles}</div>
                </div>
            </div>`;
    }).join('');

    container.innerHTML = `
        <div class="flex justify-between items-center mb-2">
            <h3 class="font-black text-blue-400 uppercase text-sm">🏅 Mur des badges — Contrats</h3>
            <span class="text-xs font-bold text-slate-400">${eleves.length} élève(s)</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">${cartes}</div>`;

    chargerPhotos(eleves);

    window.contratsLiveFiche = function (eleveId) {
        const eleve = eleves.find(e => e.id === eleveId);
        if (!eleve) return;
        ouvrirFiche(eleve, parCode, roles);
    };
}

async function chargerPhotos(eleves) {
    for (const e of eleves) {
        try {
            const url = await getPhotoUrl(e.id);
            if (url) {
                document.querySelectorAll(`[data-photo="${e.id}"]`).forEach(el => {
                    el.innerHTML = `<img src="${url}" class="w-full h-full rounded-full object-cover">`;
                });
            }
        } catch (err) { /* photo absente : emoji conservé */ }
    }
}

async function ouvrirFiche(eleve, parCode, roles) {
    const code = (eleve.codeAutoEval !== undefined && eleve.codeAutoEval !== null) ? String(eleve.codeAutoEval) : null;
    const evs = code != null ? (parCode[code] || []) : [];

    let photoUrl = null;
    try { photoUrl = await getPhotoUrl(eleve.id); } catch (e) { /* noop */ }
    const photoHtml = photoUrl
        ? `<img src="${photoUrl}" class="w-16 h-16 rounded-full object-cover border-4 border-slate-500">`
        : '<div class="w-16 h-16 rounded-full bg-slate-700 flex items-center justify-center text-2xl">👤</div>';

    const blocsRoles = roles.map(r => {
        const duRole = evs.filter(e => e.role === r.id);
        const badge = contratAtteint(duRole, r.contrats);
        const reussies = evaluationsReussies(duRole);
        const emoji = EMOJI_ROLE[r.id] || '';
        const badgeHtml = badge
            ? `<span class="px-2 py-0.5 rounded-full text-xs font-black text-white" style="background:${badge.couleur}">${echapper(badge.label)}${echapper(badge.suffixe)}</span>`
            : '<span class="text-xs font-bold text-slate-500">aucun contrat validé</span>';

        // Détail des évaluations réussies : le professeur voit QUOI a été validé
        // (et avec quel score), pas seulement un compteur.
        const lignes = reussies.slice(0, 8).map(ev => {
            const info = infoContrat(r, ev.contrat);
            const libelle = info ? `${info.label}${info.suffixe}` : String(ev.contrat ?? '—');
            const score = detailScore(ev, info?.contrat);
            return `
                <li class="flex items-center gap-2 text-[11px]">
                    <span class="inline-block w-2 h-2 rounded-full shrink-0" style="background:${info?.couleur || '#64748b'}"></span>
                    <span class="font-bold text-white">${echapper(libelle)}</span>
                    ${ev.seance !== undefined && ev.seance !== null ? `<span class="text-slate-500">S${echapper(ev.seance)}</span>` : ''}
                    ${score ? `<span class="ml-auto text-emerald-400 font-black">${echapper(score)}</span>` : ''}
                </li>`;
        }).join('');

        const reste = reussies.length > 8 ? `<li class="text-[11px] text-slate-500">+ ${reussies.length - 8} autre(s)</li>` : '';

        return `
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-bold text-white">${emoji} ${echapper(r.label)}</span>
                    ${badgeHtml}
                </div>
                <div class="text-[11px] text-slate-400 mt-1">${reussies.length} évaluation(s) réussie(s)</div>
                ${lignes ? `<ul class="mt-2 space-y-1 border-t border-slate-800 pt-2">${lignes}${reste}</ul>` : ''}
            </div>`;
    }).join('');

    const modal = document.createElement('div');
    modal.id = 'contrats-live-fiche';
    modal.className = 'fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50';
    modal.innerHTML = `
        <div class="bg-slate-800 p-6 rounded-3xl border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div class="flex items-center gap-4 mb-4">
                ${photoHtml}
                <div>
                    <h3 class="text-2xl font-black text-white">${echapper(eleve.prenom)} ${echapper(eleve.nom)}</h3>
                    <p class="text-slate-400 text-sm">Code ${code != null ? echapper(code) : '—'}</p>
                </div>
                <button onclick="document.getElementById('contrats-live-fiche').remove()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl font-bold text-white">✕</button>
            </div>
            <div class="space-y-2">${blocsRoles}</div>
        </div>`;
    document.body.appendChild(modal);
}

// Évaluations réussies, la plus récente d'abord.
// Une évaluation invalidée par le professeur ne compte plus (règle du core).
function evaluationsReussies(evs) {
    return (evs || [])
        .filter(evaluationCompte)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

// Numéro + suffixe d'un contrat dans son rôle (même logique que le kiosk).
function infoContrat(role, contratId) {
    const contrats = role?.contrats || [];
    const contrat = contrats.find(c => c.id === contratId);
    if (!contrat) return null;
    const memeCouleur = contrats.filter(c => c.label === contrat.label);
    const numero = memeCouleur.findIndex(c => c.id === contrat.id) + 1;
    return {
        contrat,
        numero,
        suffixe: memeCouleur.length > 1 ? ` N°${numero}` : '',
        couleur: contrat.couleur || '#64748b',
        label: contrat.label
    };
}

// Score lisible d'une évaluation réussie (score parlant ou nombre de compétences).
// Un contrat « échelle » n'a plus de seuil : il n'est validé que si TOUTES ses
// compétences sont notées 3, d'où l'affichage du nombre de compétences.
function detailScore(ev, contrat) {
    if (contrat && contrat.mode === 'grimpeur' && ev.score !== undefined && ev.score !== null) {
        return String(ev.score);
    }
    const notes = ev.notes && typeof ev.notes === 'object' ? Object.values(ev.notes) : [];
    if (notes.length) {
        if (contrat && contrat.mode === 'echelle') return `${notes.length} comp.`;
        const somme = notes.reduce((s, n) => s + (parseInt(n, 10) || 0), 0);
        return String(somme);
    }
    return '';
}
