// src/js/modules/danse/danse-live.js
// Live « Mur des contrats » du module Danse.
// Affiche, pour chaque élève, le contrat atteint et le meilleur score parlant.
// RGPD : les tentatives sont anonymes (code) ; la résolution code -> nom/photo
// est faite UNIQUEMENT en local sur l'appareil du professeur.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenDanseConfig, listenDanseTentatives, listenDanseTirages } from './danse-firebase.js';
import { contratAtteint, libelleCarte, libelleCode, libellePlace, pairesCodeCarte, signatureCarte, texteSurFond } from './danse-core.js';
import { EMOJI_DANSE, EMOJI_DANSEUR, ORGANISATION_PAR_ID } from './danse-config.js';
import { normaliserTirages, groupeDeCode } from './danse-tirages.js';

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function renderDanseLive(container, classe) {
    if (!container || !classe) return null;

    container.innerHTML = '<p class="text-slate-500 text-center">Chargement du mur des contrats…</p>';

    let config = {};
    let tentatives = {};
    let tirages = {};
    let charges = 0;

    const essayer = () => {
        if (charges >= 3) rendreMur(container, classe, config, tentatives, tirages);
    };

    const unsubConfig = listenDanseConfig(classe, (cfg) => { config = cfg || {}; charges++; essayer(); });
    const unsubTentatives = listenDanseTentatives(classe, (evs) => { tentatives = evs || {}; charges++; essayer(); });
    const unsubTirages = listenDanseTirages(classe, (t) => { tirages = t || {}; charges++; essayer(); });

    return () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubTentatives && unsubTentatives(); } catch (e) { /* noop */ }
        try { unsubTirages && unsubTirages(); } catch (e) { /* noop */ }
    };
}

export function contratsDanseurDe(config) {
    const role = (config.roles || []).find(r => r && r.id === 'danseur');
    return (role?.contrats || []).filter(c => c && c.id);
}

// Point d'entrée utilisé par activities.js (conteneurs de l'onglet Live).
export function renderDanseLiveActive() {
    const classe = document.getElementById('selectClasse')?.value;
    const container = document.getElementById('live-content');
    if (!container || !classe) return null;
    return renderDanseLive(container, classe);
}

export function indexerParCode(tentatives) {
    const parCode = {};
    Object.entries(tentatives || {}).forEach(([cle, ev]) => {
        if (!ev || ev.code === undefined || ev.code === null) return;
        const code = String(ev.code);
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push({ cle, ...ev });
    });
    return parCode;
}

// Le badge n'est accordé qu'aux tentatives entérinées (verrou prof).
export function tentativesBadge(evs, config) {
    const verrou = !!config.validationProfRequise;
    return (evs || []).filter(e => e && e.valide && (!verrou || e.valideParProf === true));
}

function meilleurScore(evs) {
    const valides = (evs || []).filter(e => e && e.valide && Number.isFinite(Number(e.scoreParlant)));
    if (!valides.length) return null;
    return valides.reduce((a, b) => (Number(b.scoreParlant) > Number(a.scoreParlant) ? b : a));
}

function rendrePastille(badge) {
    if (!badge) {
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold text-slate-400 bg-slate-900 border border-slate-700">${EMOJI_DANSEUR} aucun contrat</span>`;
    }
    const libelle = `${badge.label}${badge.suffixe}`;
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black" style="background:${badge.couleur}; color:${texteSurFond(badge.couleur)}" title="${echapper(libelle)}">${EMOJI_DANSEUR} ${echapper(libelle)}</span>`;
}

function rendreMur(container, classe, config, tentatives, tirages) {
    const contrats = contratsDanseurDe(config);
    if (!contrats.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Configuration danse indisponible. Transmettez d\'abord les contrats aux iPads.</p>';
        return;
    }

    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p class="text-slate-500 text-center">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(tentatives);
    const tiragesNorm = normaliserTirages(tirages);

    const lignes = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code != null ? (parCode[code] || []) : [];
        const badge = contratAtteint(tentativesBadge(evs, config), contrats);
        const score = meilleurScore(evs);
        return {
            eleve: e,
            code,
            evs,
            badge,
            rang: badge ? badge.index : -1,
            score: score ? Number(score.scoreParlant) : null,
            attente: evs.some(x => x.valide && x.valideParProf === false),
            tirage: code != null ? groupeDeCode(tiragesNorm, code) : null
        };
    });

    lignes.sort((a, b) => {
        if (b.rang !== a.rang) return b.rang - a.rang;
        if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
        return `${a.eleve.nom || ''} ${a.eleve.prenom || ''}`.localeCompare(`${b.eleve.nom || ''} ${b.eleve.prenom || ''}`);
    });

    const cartes = lignes.map(l => `
        <div onclick="window.danseLiveFiche('${echapper(l.eleve.id)}')"
             class="bg-slate-800 p-3 rounded-xl border border-slate-700 flex items-center gap-3 cursor-pointer hover:border-blue-500 active:scale-[0.99]">
            <div data-photo="${echapper(l.eleve.id)}" class="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-xl shrink-0">👤</div>
            <div class="flex-1 min-w-0">
                <div class="font-bold text-white text-sm truncate">${echapper(l.eleve.prenom)} ${echapper(l.eleve.nom)}</div>
                <div class="flex flex-wrap items-center gap-1 mt-1">
                    ${rendrePastille(l.badge)}
                    ${l.score ? `<span class="text-[10px] font-black text-blue-300">score ${l.score}</span>` : ''}
                    ${l.attente ? '<span class="text-[10px] font-bold text-amber-400">⏳ verrou prof</span>' : ''}
                </div>
            </div>
        </div>`).join('');

    container.innerHTML = `
        <div class="flex justify-between items-center mb-2">
            <h3 class="font-black text-blue-400 uppercase text-sm">${EMOJI_DANSE} Mur des contrats — Danse</h3>
            <span class="text-xs font-bold text-slate-400">${eleves.length} élève(s)</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">${cartes}</div>`;

    chargerPhotos(eleves);

    window.danseLiveFiche = function (eleveId) {
        const ligne = lignes.find(l => l.eleve.id === eleveId);
        if (ligne) ouvrirFiche(ligne, contrats, config);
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

// ============================================================
// FICHE DÉTAILLÉE (modale, 100 % locale)
// ============================================================
function contratLabel(contrats, id) {
    const c = (contrats || []).find(x => x.id === id);
    return c ? `${c.label} ${c.numero} — ${c.titre || ''}` : (id || '—');
}

async function ouvrirFiche(ligne, contrats, config) {
    const evs = (ligne.evs || []).slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const badge = ligne.badge;
    const prochain = badge ? contrats[Math.min(badge.index + 1, contrats.length - 1)] : contrats[0];

    let photoUrl = null;
    try { photoUrl = await getPhotoUrl(ligne.eleve.id); } catch (e) { /* noop */ }
    const photoHtml = photoUrl
        ? `<img src="${photoUrl}" class="w-16 h-16 rounded-full object-cover border-4 border-slate-500">`
        : '<div class="w-16 h-16 rounded-full bg-slate-700 flex items-center justify-center text-2xl">👤</div>';

    const lignesEvs = evs.slice(0, 8).map(ev => `
        <div class="flex items-center justify-between bg-slate-900 border border-slate-700 rounded-xl px-3 py-2">
            <div class="min-w-0">
                <div class="text-xs font-black text-white truncate">${echapper(contratLabel(contrats, ev.contrat))}</div>
                <div class="text-[10px] text-slate-500">Passage ${ev.passage || '—'} · séance ${ev.seance || '—'}${ev.valideParProf === false ? ' · ⏳ verrou' : ''}</div>
            </div>
            <div class="text-right shrink-0">
                <div class="text-sm font-black ${ev.valide ? 'text-emerald-400' : 'text-slate-400'}">${ev.scoreParlant ?? '—'}</div>
                <div class="text-[10px] text-slate-500">${ev.valide ? 'validé' : 'à retenter'}</div>
            </div>
        </div>`).join('') || '<p class="text-xs text-slate-500">Aucune tentative enregistrée.</p>';

    const tirage = ligne.tirage;
    const paires = tirage ? pairesCodeCarte(tirage) : [];
    const maPaire = paires.find(p => p.code === String(ligne.code)) || null;
    const tirageHtml = tirage
        ? `<div class="bg-slate-900 border border-slate-700 rounded-xl p-3 space-y-1">
               <div class="text-[11px] font-black text-blue-400 uppercase">${echapper(tirage.label || 'Groupe')} — qui a quelle carte</div>
               <div class="text-[11px] text-slate-400">Sa carte : <span class="text-white font-black">${echapper(maPaire && maPaire.carte ? `${libelleCarte(maPaire.carte)} · ${signatureCarte(maPaire.carte)}` : '—')}</span></div>
               ${paires.map(p => `
                   <div class="flex items-center gap-1 text-[11px] font-bold ${maPaire && p.index === maPaire.index ? 'text-white font-black' : 'text-slate-400'}">
                       <span class="w-6 text-slate-300 font-black tabular-nums">${echapper(libellePlace(p.index))}</span>
                       <span class="tabular-nums">${echapper(libelleCode(p.code))}</span>
                       <span class="text-slate-400">→</span>
                       <span>${echapper(p.carte ? libelleCarte(p.carte) : '—')}</span>
                   </div>`).join('')}
               <div class="text-[11px] text-slate-500">${echapper(ORGANISATION_PAR_ID[tirage.organisation]?.nom || 'Solo')}</div>
           </div>`
        : '';

    const modal = document.createElement('div');
    modal.id = 'danse-live-fiche';
    modal.className = 'fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50';
    modal.innerHTML = `
        <div class="bg-slate-800 p-6 rounded-3xl border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3">
            <div class="flex items-center gap-4">
                ${photoHtml}
                <div class="min-w-0">
                    <h3 class="text-2xl font-black text-white truncate">${echapper(ligne.eleve.prenom)} ${echapper(ligne.eleve.nom)}</h3>
                    <p class="text-slate-400 text-sm">${ligne.code != null ? echapper(libelleCode(ligne.code)) : '—'}</p>
                </div>
                <button onclick="document.getElementById('danse-live-fiche').remove()" class="ml-auto bg-slate-700 px-3 py-1.5 rounded-xl font-bold text-white">✕</button>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
                ${rendrePastille(badge)}
                ${ligne.score ? `<span class="text-xs font-black text-blue-300">meilleur score ${ligne.score}</span>` : ''}
            </div>
            <div class="bg-slate-900 border border-slate-700 rounded-xl p-3">
                <div class="text-[11px] font-black text-emerald-400 uppercase">Contrat à viser</div>
                <div class="text-sm font-black text-white">${echapper(prochain.label)} ${prochain.numero} — ${echapper(prochain.titre || '')}</div>
                <div class="text-[11px] text-slate-400">${echapper(prochain.descriptif || '')}</div>
            </div>
            ${tirageHtml}
            <div class="space-y-2">${lignesEvs}</div>
        </div>`;
    document.body.appendChild(modal);
}
