// src/js/modules/gym/gym-contrats-live.js
// Live professeur du module « Gym – Contrats » : progression des élèves en
// temps réel (score de chaîne + meilleur niveau par figure).
// Aucune donnée nominative : uniquement les codes anonymes.

import { listenContratsConfig, listenContratsEvaluations } from './gym-contrats-firebase.js';
import { construireConfigContratsDefaut } from './gym-contrats-config.js';
import { niveauAtteint, scoreChaine } from './gym-contrats-core.js';
import { NIVEAUX_GYM } from './gym-contrats-config.js';

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function couleurRang(rang) {
    const n = NIVEAUX_GYM.find(x => x.rang === rang);
    return n ? n.couleur : '#64748b';
}

export function renderContratsLive(container, classe) {
    if (!container || !classe) return null;

    let config = construireConfigContratsDefaut();
    let evaluations = {};

    const figures = () => (config.roles?.find(r => r && r.id === 'gymnaste')?.contrats) || [];

    const render = () => {
        const parCode = {};
        Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) parCode[String(ev.code)] = true; });
        const codes = Object.keys(parCode).sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b, 'fr', { numeric: true }));

        const cartes = codes.map(code => {
            const evs = {};
            Object.values(evaluations || {}).forEach(ev => { if (ev && String(ev.code) === code) evs[ev.id] = ev; });
            const score = scoreChaine(evs, figures());
            const badges = figures().map(f => {
                const a = niveauAtteint(evs, f.id);
                return a > 0
                    ? `<span class="inline-block w-5 h-5 rounded-full border border-white/20" style="background:${couleurRang(a)}" title="${f.titre}"></span>`
                    : `<span class="inline-block w-5 h-5 rounded-full border border-white/20 bg-slate-700"></span>`;
            }).join('');

            return `
                <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3">
                    <div class="flex items-center justify-between mb-2">
                        <span class="text-lg font-black text-white">#${echapper(code)}</span>
                        <span class="text-sm font-black text-blue-400">${score} pt(s)</span>
                    </div>
                    <div class="flex gap-1">${badges}</div>
                </div>`;
        }).join('');

        container.innerHTML = `
            <div class="space-y-3">
                <p class="text-xs text-slate-400 font-bold uppercase">${codes.length} élève(s) · ${figures().length} figure(s)</p>
                ${cartes || '<p class="text-slate-500 text-sm">Aucune évaluation reçue.</p>'}
            </div>`;
    };

    render();
    const u1 = listenContratsConfig(classe, (d) => {
        config = (d && Array.isArray(d.roles) && d.roles.length) ? d : construireConfigContratsDefaut();
        render();
    });
    const u2 = listenContratsEvaluations(classe, (d) => {
        evaluations = d || {};
        render();
    });

    return () => { u1(); u2(); };
}
