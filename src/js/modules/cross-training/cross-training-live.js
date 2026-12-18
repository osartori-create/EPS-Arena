// src/js/modules/cross-training/cross-training-live.js
// Live professeur du module « Cross Training – Contrats » : progression des
// élèves en temps réel, avec photos et fiche élève (valider / invalider /
// supprimer). Les noms et photos sont résolus en LOCAL uniquement (RGPD).

import { listenContratsConfig, listenContratsEvaluations, setDecisionContratsEvaluation, supprimerContratsEvaluation } from './cross-training-firebase.js';
import { construireConfigContratsDefaut } from './cross-training-config.js';
import { niveauAtteint, scoreChaine, RANG_MAX } from './cross-training-core.js';
import { NIVEAUX_CROSS } from './cross-training-config.js';
import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';

let currentClasse = '';
let currentContainer = null;
let config = construireConfigContratsDefaut();
let evaluations = {};
let ficheCode = null;
let photosParCode = {};

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;');
}

function couleurRang(rang) {
    const n = NIVEAUX_CROSS.find(x => x.rang === rang);
    return n ? n.couleur : '#64748b';
}

function labelRang(rang) {
    const n = NIVEAUX_CROSS.find(x => x.rang === rang);
    return n ? n.label : '—';
}

// Tous les contrats actifs (mouvements de l'athlète + rôles juge/préparateur).
function contrats() {
    const out = [];
    (config?.roles || []).forEach(r => {
        if (!r || !r.actif) return;
        (r.contrats || []).forEach(c => {
            if (c) out.push({ id: c.id, label: c.label, roleId: r.id });
        });
    });
    return out;
}

function evaluationsDuCode(code) {
    const out = {};
    Object.entries(evaluations || {}).forEach(([cle, ev]) => {
        if (ev && String(ev.code) === String(code)) out[cle] = ev;
    });
    return out;
}

function urlPhoto(code, eleve) {
    if (photosParCode[code] !== undefined) return photosParCode[code] || null;
    photosParCode[code] = null;
    if (eleve && eleve.id) {
        getPhotoUrl(eleve.id)
            .then(url => { photosParCode[code] = url || null; render(); })
            .catch(() => { photosParCode[code] = null; render(); });
    }
    return null;
}

export function renderContratsLive(container, classe) {
    if (!container || !classe) return null;
    currentClasse = classe;
    currentContainer = container;
    config = construireConfigContratsDefaut();
    evaluations = {};
    ficheCode = null;
    photosParCode = {};

    render();

    const u1 = listenContratsConfig(classe, (d) => {
        config = (d && Array.isArray(d.roles) && d.roles.length) ? d : construireConfigContratsDefaut();
        render();
    });
    const u2 = listenContratsEvaluations(classe, (d) => {
        evaluations = d || {};
        render();
    });

    return () => { u1(); u2(); currentContainer = null; };
}

function render() {
    const container = currentContainer;
    if (!container) return;
    if (ficheCode !== null) renderFiche(container);
    else renderGrille(container);
}

function renderGrille(container) {
    const eleves = getExistingEleves(currentClasse);
    const parCode = {};
    eleves.forEach(e => {
        if (e && e.codeAutoEval !== undefined && e.codeAutoEval !== null) parCode[String(e.codeAutoEval)] = e;
    });

    const codes = new Set(Object.keys(parCode));
    Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) codes.add(String(ev.code)); });

    const liste = [...codes].sort((a, b) => {
        const ea = parCode[a], eb = parCode[b];
        if (ea && eb) return (ea.nom || '').localeCompare(eb.nom || '') || (ea.prenom || '').localeCompare(eb.prenom || '');
        if (ea) return -1;
        if (eb) return 1;
        return (Number(a) - Number(b)) || a.localeCompare(b, 'fr', { numeric: true });
    });

    const cartes = liste.map(code => {
        const eleve = parCode[code];
        const evs = evaluationsDuCode(code);
        const score = scoreChaine(evs, contrats());
        const photo = urlPhoto(code, eleve);
        const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`;
        const avatar = photo
            ? `<img src="${echapper(photo)}" alt="" class="w-12 h-12 rounded-full object-cover border border-slate-600">`
            : `<div class="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-xl">👤</div>`;
        const pastilles = contrats().map(c => {
            const a = niveauAtteint(evs, c.id);
            return a > 0
                ? `<span class="inline-block w-4 h-4 rounded-full border border-white/20" style="background:${couleurRang(a)}" title="${echapper(c.label)}"></span>`
                : `<span class="inline-block w-4 h-4 rounded-full border border-white/20 bg-slate-700"></span>`;
        }).join('');

        return `
            <button onclick="window.ctLiveFiche('${echapper(code)}')"
                    class="bg-slate-800 border border-slate-700 rounded-2xl p-3 text-left hover:border-blue-500 active:scale-[0.98] transition-transform">
                <div class="flex items-center gap-3">
                    ${avatar}
                    <div class="flex-1 min-w-0">
                        <p class="text-sm font-black text-white truncate">${echapper(nom)}</p>
                        <p class="text-[11px] text-slate-400">Code ${echapper(code)} · ${score} pt(s)</p>
                    </div>
                    <div class="flex gap-1">${pastilles}</div>
                </div>
            </button>`;
    }).join('');

    container.innerHTML = `
        <div class="space-y-3">
            <p class="text-xs text-slate-400 font-bold uppercase">${liste.length} élève(s) · ${contrats().length} contrat(s)</p>
            ${cartes || '<p class="text-slate-500 text-sm">Aucune donnée. Saisis des codes au kiosk.</p>'}
        </div>`;
}

function renderFiche(container) {
    const code = ficheCode;
    const eleve = getExistingEleves(currentClasse).find(e => String(e.codeAutoEval) === String(code));
    const photo = urlPhoto(code, eleve);
    const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`;
    const avatar = photo
        ? `<img src="${echapper(photo)}" alt="" class="w-20 h-20 rounded-full object-cover border-2 border-slate-600 mx-auto">`
        : `<div class="w-20 h-20 rounded-full bg-slate-700 flex items-center justify-center text-4xl mx-auto">👤</div>`;

    const evs = evaluationsDuCode(code);
    const entrees = Object.entries(evs).sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    const lignes = entrees.map(([cle, ev]) => {
        const c = contrats().find(x => x.id === ev.contrat);
        const rang = parseInt(ev.rang, 10) || 0;
        const decision = ev.valideParProf === true ? '· ✅ Validée' : (ev.valideParProf === false ? '· ❌ Invalidée' : '');
        const score = ev.role === 'evaluation' ? ` · note ${ev.note ?? '?'}/20` : '';
        return `
            <div class="bg-slate-900/60 rounded-lg p-2 flex items-center gap-2">
                <div class="flex-1 min-w-0">
                    <p class="text-xs font-bold text-slate-100">${echapper(c ? c.label : (ev.contrat || '?'))} <span class="text-slate-400">(${echapper(ev.role || '?')})</span></p>
                    <p class="text-[10px] text-slate-400">${labelRang(rang)} ${rang}/${RANG_MAX}${score} · ${ev.timestamp ? new Date(ev.timestamp).toLocaleString('fr-FR') : ''} ${decision}</p>
                </div>
                <button onclick="window.ctLiveDecision('${echapper(cle)}', true)" class="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-black">✅</button>
                <button onclick="window.ctLiveDecision('${echapper(cle)}', false)" class="px-2 py-1 rounded bg-amber-700 text-white text-[10px] font-black">❌</button>
                <button onclick="window.ctLiveSuppr('${echapper(cle)}')" class="px-2 py-1 rounded bg-red-700 text-white text-[10px] font-black">🗑</button>
            </div>`;
    }).join('');

    container.innerHTML = `
        <div class="space-y-3">
            <button onclick="window.ctLiveRetour()" class="w-full bg-slate-800 border border-slate-700 rounded-2xl p-3 text-left text-slate-300 font-black text-sm active:scale-[0.98]">← Tous les élèves</button>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 text-center">
                ${avatar}
                <h3 class="font-black text-white mt-2">${echapper(nom)}</h3>
                <p class="text-[11px] text-slate-400">Code ${echapper(code)} · ${scoreChaine(evs, contrats())} pt(s)</p>
            </div>
            <div class="space-y-2 max-h-[60vh] overflow-y-auto">${lignes || '<p class="text-slate-500 text-sm">Aucune évaluation pour cet élève.</p>'}</div>
        </div>`;
}

window.ctLiveFiche = (code) => { ficheCode = String(code); render(); };
window.ctLiveRetour = () => { ficheCode = null; render(); };
window.ctLiveDecision = (cle, valide) => { setDecisionContratsEvaluation(currentClasse, cle, !!valide); };
window.ctLiveSuppr = (cle) => {
    if (confirm('Supprimer cette évaluation ?')) supprimerContratsEvaluation(currentClasse, cle);
};

