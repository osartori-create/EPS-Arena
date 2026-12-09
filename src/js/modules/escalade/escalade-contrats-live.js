// src/js/modules/escalade/escalade-contrats-live.js
// Live « Mur des badges » du module Contrats escalade.
// Affiche, pour chaque élève, le dernier contrat validé (badge) atteint par rôle.
// RGPD : les évaluations sont anonymes (code) ; la résolution code -> nom/photo
// est faite UNIQUEMENT en local sur l'appareil du professeur.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import {
    listenContratsConfig,
    listenContratsEvaluations,
    setDecisionContratsEvaluation,
    supprimerContratsEvaluation
} from './escalade-contrats-firebase.js';
import { contratAtteint, evaluationCompte, nbReussites, nbPassages, meilleureDegaines, seuilContrat } from './escalade-contrats-core.js';
import { construireConfigContratsDefaut } from './escalade-contrats-config.js';

const EMOJI_ROLE = { grimpeur: '🧗', 'contre-assureur': '🛡️', assureur: '🪢', citoyen: '🤝' };

// Contexte du dernier rendu du mur : la fiche élève et les décisions du
// professeur en ont besoin (classe Firebase, config, évaluations indexées).
// Le Live tourne sur l'appareil du professeur : il connaît la correspondance
// code -> nom et peut donc agir sur Firebase, comme le panneau prof.
let liveContext = null;
// Élève dont la fiche est ouverte (permet de la re-rendre après une décision).
let ficheEleveIdLive = null;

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
        // Le mur n'est plus affiché : la fiche ouverte perd son contexte.
        liveContext = null;
        ficheEleveIdLive = null;
        document.getElementById('contrats-live-fiche')?.remove();
    };
}

// Index code anonyme -> évaluations.
// `Object.entries` (et non `Object.values`) : la CLÉ DE PUSH Firebase est
// conservée dans chaque évaluation (`cle`) et sert au professeur à cibler
// précisément la saisie qu'il valide, invalide ou supprime.
function indexerParCode(evaluations) {
    const parCode = {};
    Object.entries(evaluations || {}).forEach(([cle, ev]) => {
        if (!ev || ev.code === undefined || ev.code === null) return;
        const code = String(ev.code);
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push({ cle, ...ev });
    });
    return parCode;
}

function rolesActifs(config) {
    return (config.roles || []).filter(r => r && r.actif && Array.isArray(r.contrats) && r.contrats.length);
}

function badgeRole(parCode, code, role, config) {
    const evs = code != null ? (parCode[code] || []) : [];
    return contratAtteint(evs.filter(e => e.role === role.id), role.contrats, config);
}

// Compteurs par sous-niveau du grimpeur : « Vert N°1 ✓ 3/3 », « Vert N°2 2/3 »,
// et pour le contrat « découverte » (Jaune) le nombre de passages et le record.
// C'est ici que le professeur voit qu'un élève est à 2/3 avant de décider.
function resumeSousNiveauxHTML(role, evs, config) {
    if (!(role?.contrats || []).some(c => c && c.mode === 'grimpeur')) return '';
    const puces = role.contrats.map(c => {
        const seuil = seuilContrat(c, config);
        const suffixe = infoContrat(role, c.id)?.suffixe || '';
        const libelle = `${c.label}${suffixe}`;
        const couleur = c.couleur || '#64748b';

        if (seuil === Infinity) {
            const passages = nbPassages(evs, c.id);
            if (!passages) return '';
            return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-black text-white" style="background:${couleur}" title="Niveau découverte : passages enregistrés, record de dégaines">${echapper(libelle)}<span class="opacity-80">${passages} pass. · record ${meilleureDegaines(evs, c.id)}</span></span>`;
        }

        const compte = nbReussites(evs, c.id);
        // Un niveau tenté (même sans réussite) mérite son compteur : le
        // professeur voit « 0/3 » sur un niveau en échec.
        if (!nbPassages(evs, c.id)) return '';
        const valide = compte >= seuil;
        return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-black text-white" style="background:${couleur}" title="Réussites cumulées, toutes séances confondues">${echapper(libelle)}<span class="opacity-80">${valide ? `✓ ${seuil}/${seuil}` : `${compte}/${seuil}`}</span></span>`;
    }).filter(Boolean).join('');
    return puces ? `<div class="mt-2 flex flex-wrap gap-1">${puces}</div>` : '';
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
    const seanceCourante = config?.seance || 1;

    // Contexte partagé avec la fiche élève (décisions ✅ / ❌ / 🗑).
    liveContext = { classe, config, evaluations, parCode, roles, eleves, seance: seanceCourante };

    const lignes = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const badges = roles.map(r => ({ role: r, badge: badgeRole(parCode, code, r, config) }));
        const badgeTri = (badges.find(b => b.role.id === roleTri.id) || {}).badge || null;
        // Évaluations invalidées par le professeur : signalées sur la carte pour
        // que l'élève concerné soit repris en priorité.
        const aRevalider = code != null
            ? (parCode[code] || []).filter(ev => ev.valide && ev.valideParProf === false).length
            : 0;
        return { eleve: e, code, badges, aRevalider, rang: rangBadge(roleTri, badgeTri) };
    });

    lignes.sort((a, b) => {
        if (a.rang !== b.rang) return a.rang - b.rang;
        const na = `${a.eleve.nom || ''} ${a.eleve.prenom || ''}`;
        const nb = `${b.eleve.nom || ''} ${b.eleve.prenom || ''}`;
        return na.localeCompare(nb);
    });

    const cartes = lignes.map(l => {
        const pastilles = l.badges.map(b => rendrePastille(b.role, b.badge)).join('');
        const alerte = l.aRevalider
            ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black text-amber-300 bg-amber-950 border border-amber-700" title="${l.aRevalider} évaluation(s) invalidée(s) par le professeur — à revalider">⚠️ ${l.aRevalider} à revalider</span>`
            : '';
        return `
            <div onclick="window.contratsLiveFiche('${echapper(l.eleve.id)}')" class="bg-slate-800 p-3 rounded-xl border border-slate-700 flex items-center gap-3 cursor-pointer hover:border-blue-500 active:scale-[0.99]">
                <div data-photo="${echapper(l.eleve.id)}" class="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-xl shrink-0">👤</div>
                <div class="flex-1 min-w-0">
                    <div class="font-bold text-white text-sm truncate">${echapper(l.eleve.prenom)} ${echapper(l.eleve.nom)}</div>
                    <div class="flex flex-wrap gap-1 mt-1">${pastilles}${alerte}</div>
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
        ouvrirFiche(eleve);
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

async function ouvrirFiche(eleve) {
    const ctx = liveContext;
    if (!ctx || !eleve) return;
    ficheEleveIdLive = eleve.id;

    const code = (eleve.codeAutoEval !== undefined && eleve.codeAutoEval !== null) ? String(eleve.codeAutoEval) : null;
    const evs = code != null ? (ctx.parCode[code] || []) : [];
    const seance = ctx.seance || 1;

    // Une seule fiche à la fois : celle déjà ouverte est remplacée.
    document.getElementById('contrats-live-fiche')?.remove();

    let photoUrl = null;
    try { photoUrl = await getPhotoUrl(eleve.id); } catch (e) { /* noop */ }
    const photoHtml = photoUrl
        ? `<img src="${photoUrl}" class="w-16 h-16 rounded-full object-cover border-4 border-slate-500">`
        : '<div class="w-16 h-16 rounded-full bg-slate-700 flex items-center justify-center text-2xl">👤</div>';

    const blocsRoles = ctx.roles.map(r => {
        const duRole = evs.filter(e => e.role === r.id);
        const badge = contratAtteint(duRole, r.contrats, ctx.config);
        const emoji = EMOJI_ROLE[r.id] || '';
        const badgeHtml = badge
            ? `<span class="px-2 py-0.5 rounded-full text-xs font-black text-white" style="background:${badge.couleur}">${echapper(badge.label)}${echapper(badge.suffixe)}</span>`
            : '<span class="text-xs font-bold text-slate-500">aucun contrat validé</span>';
        // Compteurs par sous-niveau (x/3) et passages du niveau « découverte ».
        const compteurs = resumeSousNiveauxHTML(r, duRole, ctx.config);

        // Évaluations de la séance en cours : réussies ET en échec, la plus
        // récente d'abord. C'est ici que le professeur tranche (✅ / ❌ / 🗑),
        // avec la même règle de validité que le kiosk et le panneau prof.
        const deSeance = duRole
            .filter(ev => String(ev.seance) === String(seance))
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        // Les passages d'un contrat « découverte » (Jaune) ne sont ni des
        // réussites ni des échecs : ils ne comptent dans aucun compteur.
        const activiteIds = new Set((r.contrats || []).filter(c => c.modeActivite === true).map(c => c.id));
        const compte = deSeance.filter(evaluationCompte).length;
        const invalidees = deSeance.filter(ev => ev.valide && ev.valideParProf === false).length;
        const echecs = deSeance.filter(ev => !ev.valide && !activiteIds.has(ev.contrat)).length;
        const resume = deSeance.length
            ? `Séance ${echapper(seance)} · ✅ ${compte} · ❌ ${invalidees} · ✗ ${echecs}`
            : `Séance ${echapper(seance)} : aucune évaluation pour l'instant`;

        const lignes = deSeance.map(ev => ligneEvaluationLive(r, ev)).join('');

        // Historique compact des séances précédentes (référence : les décisions
        // du professeur portent sur la séance en cours).
        const historique = duRole
            .filter(ev => evaluationCompte(ev) && String(ev.seance) !== String(seance))
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
            .slice(0, 6)
            .map(ev => {
                const info = infoContrat(r, ev.contrat);
                const libelle = info ? `${info.label}${info.suffixe}` : String(ev.contrat ?? '—');
                return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-black text-white" style="background:${info?.couleur || '#64748b'}" title="${echapper(r.label)} : validé en séance ${echapper(ev.seance ?? '?')}">${echapper(libelle)}<span class="opacity-75">S${echapper(ev.seance ?? '?')}</span></span>`;
            }).join('');

        return `
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-bold text-white">${emoji} ${echapper(r.label)}</span>
                    ${badgeHtml}
                </div>
                <div class="text-[11px] text-slate-400 mt-1">${resume}</div>
                ${compteurs}
                ${lignes ? `<ul class="mt-2 space-y-1 border-t border-slate-800 pt-2">${lignes}</ul>` : ''}
                ${historique ? `<div class="mt-2 flex flex-wrap items-center gap-1"><span class="text-[10px] uppercase font-bold text-slate-500">Séances précédentes</span>${historique}</div>` : ''}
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
            <p class="mt-4 text-[10px] font-bold text-slate-500 text-center leading-relaxed">
                ✅ validé par toi · ⏳ auto-éval qui compte déjà · ❌ invalidé (à refaire) · ✗ non réussi · 🧗 passage (niveau découverte)<br>
                Tes décisions s'appliquent immédiatement au kiosk de l'élève.
            </p>
        </div>`;
    document.body.appendChild(modal);
}

// Une ligne d'évaluation dans la fiche : contrat, séance, score, statut et les
// trois décisions du professeur (✅ / ❌ / 🗑), comme dans le panneau prof.
function ligneEvaluationLive(role, ev) {
    const info = infoContrat(role, ev.contrat);
    const libelle = info ? `${info.label}${info.suffixe}` : String(ev.contrat ?? '—');
    const score = detailScore(ev, info?.contrat);
    return `
        <li class="flex items-center gap-2 text-[11px]">
            <span class="inline-block w-2 h-2 rounded-full shrink-0" style="background:${info?.couleur || '#64748b'}"></span>
            <span class="font-bold text-white truncate">${echapper(libelle)}</span>
            ${ev.seance !== undefined && ev.seance !== null ? `<span class="text-slate-500">S${echapper(ev.seance)}</span>` : ''}
            ${score ? `<span class="text-slate-400 font-black">${echapper(score)}</span>` : ''}
            ${statutLiveHTML(ev, info?.contrat)}
            ${boutonsDecisionLive(ev)}
        </li>`;
}

// Statut d'une évaluation, avec la règle de validité unique du module
// (`evaluationCompte`) : ✅ confirmé par le prof, ⏳ auto-éval qui compte déjà,
// ❌ invalidé (à refaire), ✗ non réussi — et 🧗 pour un passage enregistré sur
// un contrat « découverte » (Jaune), qui ne valide rien par construction.
function statutLiveHTML(ev, contrat = null) {
    if (contrat && contrat.modeActivite === true) {
        return `<span class="text-[10px] font-black text-amber-300" title="Niveau découverte : passage de ${ev.degaines ?? 0} dégaine(s)">🧗</span>`;
    }
    if (evaluationCompte(ev)) {
        return ev.valideParProf === true
            ? '<span class="text-[10px] font-black text-emerald-400" title="Validé par le professeur">✅</span>'
            : '<span class="text-[10px] font-black text-emerald-300" title="Auto-évaluation réussie (compte déjà)">⏳</span>';
    }
    if (ev.valide && ev.valideParProf === false) {
        return '<span class="text-[10px] font-black text-amber-400" title="Invalidé : l\'élève doit refaire ce contrat">❌</span>';
    }
    return '<span class="text-[10px] font-black text-red-400" title="Contrat non réussi">✗</span>';
}

function boutonsDecisionLive(ev) {
    if (!ev.cle) return '<span class="ml-auto text-[10px] text-slate-500">non modifiable</span>';
    const boutons = [];
    if (ev.valideParProf !== true) {
        boutons.push(`<button onclick="window.contratsLiveDecider('${ev.cle}', true)" title="Confirmer la validation"
            class="bg-emerald-600 px-1.5 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">✅</button>`);
    }
    if (ev.valideParProf !== false) {
        boutons.push(`<button onclick="window.contratsLiveDecider('${ev.cle}', false)" title="Invalider : le niveau ne compte plus, l'élève doit le refaire"
            class="bg-amber-600 px-1.5 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">❌</button>`);
    }
    boutons.push(`<button onclick="window.contratsLiveSupprimer('${ev.cle}')" title="Supprimer cette évaluation"
        class="bg-red-600 px-1.5 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">🗑</button>`);
    return `<div class="flex gap-1 shrink-0 ml-auto">${boutons.join('')}</div>`;
}

// ============================================================
// DÉCISIONS DU PROFESSEUR DEPUIS LE LIVE (✅ valider / ❌ invalider / 🗑 supprimer)
// ============================================================
// Le Live tourne sur l'appareil du professeur : il utilise les MÊMES écritures
// Firebase que le panneau Contrats, donc aucun changement d'écran pendant la
// séance. Mise à jour locale optimiste puis re-rendu de la fiche ; les
// écouteurs Firebase re-synchronisent ensuite le mur (et le panneau prof).
window.contratsLiveDecider = async function (cle, valide) {
    const ctx = liveContext;
    if (!ctx || !cle) return;
    try {
        await setDecisionContratsEvaluation(ctx.classe, cle, valide);
        const ev = (ctx.evaluations || {})[cle];
        if (ev) ev.valideParProf = valide;
        ctx.parCode = indexerParCode(ctx.evaluations);
        rafraichirFicheLive();
    } catch (err) {
        console.error('[Contrats/Live] Décision impossible :', err);
        alert(`❌ Décision non enregistrée : ${err.message}`);
    }
};

window.contratsLiveSupprimer = async function (cle) {
    const ctx = liveContext;
    if (!ctx || !cle) return;
    if (!confirm('🗑 Supprimer définitivement cette évaluation ? L\'élève devra la refaire.')) return;
    try {
        await supprimerContratsEvaluation(ctx.classe, cle);
        if (ctx.evaluations) delete ctx.evaluations[cle];
        ctx.parCode = indexerParCode(ctx.evaluations);
        rafraichirFicheLive();
    } catch (err) {
        console.error('[Contrats/Live] Suppression impossible :', err);
        alert(`❌ Suppression non effectuée : ${err.message}`);
    }
};

// Re-rendu de la fiche déjà ouverte après une décision.
function rafraichirFicheLive() {
    const ctx = liveContext;
    if (!ctx || !ficheEleveIdLive) return;
    const eleve = (ctx.eleves || []).find(e => e.id === ficheEleveIdLive);
    if (eleve) ouvrirFiche(eleve);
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
