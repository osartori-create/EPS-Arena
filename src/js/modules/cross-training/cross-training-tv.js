// src/js/modules/cross-training/cross-training-tv.js
// Écran TV du module « Cross Training – Contrats » : répartition de la classe
// par niveau, mouvement par mouvement (combien d'élèves ont atteint N1 … N4).

import { listenContratsConfig, listenContratsEvaluations } from './cross-training-firebase.js';
import { construireConfigContratsDefaut } from './cross-training-config.js';
import { niveauAtteint } from './cross-training-core.js';
import { NIVEAUX_CROSS } from './cross-training-config.js';

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;');
}

function contratsOf(cfg) {
    const out = [];
    (cfg.roles || []).forEach(r => {
        if (!r || !r.actif) return;
        (r.contrats || []).forEach(c => {
            if (c) out.push({ id: c.id, label: c.label, roleId: r.id });
        });
    });
    return out;
}

export function renderContratsTV(container, classe) {
    if (!container || !classe) return null;

    let config = construireConfigContratsDefaut();
    let evaluations = {};

    const render = () => {
        const parCode = {};
        Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) parCode[String(ev.code)] = true; });
        const codes = Object.keys(parCode);

        const blocs = contratsOf(config).map(f => {
            const compteurs = { 1: 0, 2: 0, 3: 0, 4: 0, 0: codes.length };
            codes.forEach(code => {
                const evs = {};
                Object.values(evaluations || {}).forEach(ev => { if (ev && String(ev.code) === code) evs[ev.id] = ev; });
                const a = niveauAtteint(evs, f.id);
                if (a > 0) { compteurs[a] += 1; compteurs[0] -= 1; }
            });
            const barres = NIVEAUX_CROSS.map(n => {
                const nb = compteurs[n.rang] || 0;
                const pct = codes.length ? Math.round(100 * nb / codes.length) : 0;
                return `
                    <div class="flex items-center gap-2">
                        <span class="w-12 text-[11px] font-black uppercase" style="color:${n.couleur}">${n.label}</span>
                        <div class="flex-1 h-4 bg-slate-900 rounded-full overflow-hidden">
                            <div class="h-full" style="width:${pct}%;background:${n.couleur}"></div>
                        </div>
                        <span class="w-10 text-right text-sm font-black text-white">${nb}</span>
                    </div>`;
            }).join('');

            return `
                <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
                    <h3 class="font-black text-white mb-2">${echapper(f.label)} <span class="text-slate-500 text-xs font-normal">(${compteurs[0]} sans niveau)</span></h3>
                    <div class="space-y-1.5">${barres}</div>
                </div>`;
        }).join('');

        container.innerHTML = `
            <div class="space-y-4">
                <p class="text-xl font-black text-white">Cross Training – Contrats · ${codes.length} élève(s)</p>
                ${blocs || '<p class="text-slate-500">Aucune donnée.</p>'}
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
