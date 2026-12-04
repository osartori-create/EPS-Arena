// src/js/modules/tournoi/variantes/atp/atp-fiche.js
// Fiche joueur ATP partagée par la vue Live et la vue Prof :
// évolution du score (100 → … → total) et liste de toutes les rencontres.
import { evolutionJoueur } from './atp-core.js';

function formatDate(ts) {
    if (!ts) return '—';
    try {
        return new Date(ts).toLocaleString('fr-FR', {
            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        });
    } catch (e) {
        return '—';
    }
}

function formatDelta(delta) {
    const n = Number(delta) || 0;
    return n > 0 ? `+${n}` : String(n);
}

/**
 * Construit les sections « évolution du score » + « toutes les rencontres ».
 *
 * @param {Object} options
 * @param {string|number} options.code          code du joueur ciblé
 * @param {Array<string|number>} [options.codes] codes connus (élèves de la classe)
 * @param {Object} [options.historique]         matchs ({ clé: match })
 * @param {Array} [options.bareme]              barème en vigueur
 * @param {number} [options.ajustement]         ajustement manuel du professeur
 * @param {Function} [options.resolveNom]       (code) => nom affichable | null
 * @returns {{ evo: Object, totalAffiche: number, html: string }}
 */
export function construireFicheJoueur({
    code,
    codes = [],
    historique = {},
    bareme,
    ajustement = 0,
    resolveNom = null
} = {}) {
    const evo = evolutionJoueur(codes, historique, bareme, code);
    const ajust = Number(ajustement) || 0;
    const totalAffiche = evo.final + ajust;

    const nomDe = (c) => {
        const codeTxt = String(c);
        const nom = typeof resolveNom === 'function' ? resolveNom(codeTxt) : null;
        if (nom) return nom;
        return `<span class="text-amber-400 font-bold">Élève inconnu</span> <span class="text-yellow-400 font-black">#${codeTxt}</span>`;
    };

    // ─── Évolution du score ───────────────────────────────────
    let chips = `<span class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-600 text-slate-300"
                        title="Point de départ">${evo.depart}</span>`;

    evo.rencontres.forEach((r, i) => {
        const couleur = r.victoire
            ? 'border-emerald-600 text-emerald-400'
            : 'border-red-600 text-red-400';
        const titre = `#${i + 1} ${r.victoire ? 'Victoire' : 'Défaite'} ${r.scoreSoi}-${r.scoreAdv} contre le #${r.adversaire} · ${formatDelta(r.delta)} pts (écart ${formatDelta(r.ecart)})`;
        chips += `
            <span class="text-slate-600">→</span>
            <span class="px-2 py-1 rounded-lg bg-slate-900 border ${couleur}" title="${titre}">${r.pointsApres}</span>`;
    });

    if (ajust !== 0) {
        chips += `
            <span class="text-slate-600">+</span>
            <span class="px-2 py-1 rounded-lg bg-slate-900 border border-amber-500 text-amber-400"
                  title="Ajustement manuel du professeur">✏️ ${formatDelta(ajust)}</span>`;
    }

    chips += `
            <span class="text-slate-600">=</span>
            <span class="px-2 py-1 rounded-lg bg-slate-900 border border-blue-500 text-blue-300">${totalAffiche}</span>`;

    const htmlEvolution = `
        <div class="bg-slate-800 p-3 rounded-xl border border-slate-700">
            <div class="text-[10px] font-black text-blue-400 uppercase mb-2">📈 Évolution du score</div>
            <div class="flex flex-wrap items-center gap-1 text-sm font-black">${chips}</div>
            <p class="text-[10px] text-slate-500 mt-2">Survole une valeur pour voir le match correspondant.</p>
        </div>`;

    // ─── Toutes les rencontres ────────────────────────────────
    let lignes = '';
    if (evo.rencontres.length === 0) {
        lignes = `<p class="text-slate-500 text-xs text-center py-4">Aucune rencontre enregistrée pour l'instant.</p>`;
    } else {
        const ordonnees = [...evo.rencontres].reverse(); // le plus récent en haut
        ordonnees.forEach(r => {
            const couleur = r.victoire ? 'text-emerald-400' : 'text-red-400';
            lignes += `
                <tr class="border-t border-slate-700">
                    <td class="p-1.5 text-slate-500 whitespace-nowrap">${formatDate(r.timestamp)}</td>
                    <td class="p-1.5 text-white font-bold">${nomDe(r.adversaire)}</td>
                    <td class="p-1.5 font-black ${couleur} whitespace-nowrap">${r.victoire ? 'V' : 'D'} ${r.scoreSoi}-${r.scoreAdv}</td>
                    <td class="p-1.5 font-black ${couleur} whitespace-nowrap">${formatDelta(r.delta)}</td>
                    <td class="p-1.5 text-right text-slate-300 whitespace-nowrap">${r.pointsApres}</td>
                </tr>`;
        });
    }

    const htmlRencontres = `
        <div class="bg-slate-800 p-3 rounded-xl border border-slate-700">
            <div class="text-[10px] font-black text-blue-400 uppercase mb-2">📋 Toutes les rencontres (${evo.rencontres.length})</div>
            ${evo.rencontres.length === 0 ? lignes : `
            <div class="overflow-x-auto">
                <table class="w-full text-xs border-collapse">
                    <thead>
                        <tr class="text-[10px] text-slate-500 uppercase">
                            <th class="p-1.5 text-left">Date</th>
                            <th class="p-1.5 text-left">Adversaire</th>
                            <th class="p-1.5 text-left">Score</th>
                            <th class="p-1.5 text-left">Pts</th>
                            <th class="p-1.5 text-right">Total</th>
                        </tr>
                    </thead>
                    <tbody>${lignes}</tbody>
                </table>
            </div>`}
        </div>`;

    return { evo, totalAffiche, html: htmlEvolution + htmlRencontres };
}
