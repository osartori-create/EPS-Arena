// src/js/modules/tournoi/variantes/atp/atp-live.js
// Live prof ATP : classement temps réel + ajustement manuel des points + export CSV
import { getEtab } from '../../../../core/firebase-service.js';
import { db, ref, onValue, set } from '../../../../core/firebase-service.js';
import { getCurrentClasse } from '../../tournoi-core.js';
import { getPhotoUrl } from '../../../../services/admin-service.js';
import { recalculerTout, trierClassement, appliquerAjustements, BAREME_DEFAUT, getMedaille, formatEcart, codesInconnus, POINTS_INITIAUX } from './atp-core.js';
import { construireFicheJoueur } from './atp-fiche.js';

let unsub = null;

// État partagé (pour l'ajustement manuel et l'export CSV)
let _classe = '';
let _elevesMap = {};
let _codes = [];
let _matchs = {};
let _config = {};
let _ajustements = {};

function getATPBasePath(classe) {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}/${classe}/tournoi/atp`;
}

function getBareme() {
    if (_config.bareme && Array.isArray(_config.bareme) && _config.bareme.length > 0) return _config.bareme;
    return BAREME_DEFAUT;
}

// Calcule la base (sans ajustements) et le classement final (avec ajustements)
function calculerClassement() {
    const base = recalculerTout(_codes, _matchs, getBareme());
    appliquerAjustements(base, _ajustements);
    return { base, classement: trierClassement(base, _elevesMap) };
}

export function renderLive() {
    const container = document.getElementById('live-content');
    if (!container) return;

    _classe = getCurrentClasse() || document.getElementById('selectClasse')?.value;
    if (!_classe) {
        container.innerHTML = '<p class="text-slate-500 text-center">Sélectionnez une classe.</p>';
        return;
    }

    if (unsub) { try { unsub(); } catch (e) {} unsub = null; }

    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${_classe}`) || '[]');
    _elevesMap = {};
    eleves.forEach(e => { if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) _elevesMap[String(e.codeAutoEval)] = e; });
    _codes = eleves.map(e => String(e.codeAutoEval)).filter(Boolean);
    _matchs = {};
    _config = {};
    _ajustements = {};

    const base = getATPBasePath(_classe);
    const u1 = onValue(ref(db, `${base}/matchs`), snap => { _matchs = snap.val() || {}; render(); });
    const u2 = onValue(ref(db, `${base}/config`), snap => { _config = snap.val() || {}; render(); });
    const u3 = onValue(ref(db, `${base}/ajustements`), snap => { _ajustements = snap.val() || {}; render(); });
    unsub = () => { u1(); u2(); u3(); };
}

async function render() {
    const container = document.getElementById('live-content');
    if (!container) return;

    const { classement } = calculerClassement();

    // Diagnostic : codes saisis au kiosk qui ne correspondent à aucun élève.
    const inconnus = codesInconnus(_codes, _matchs);
    const setInconnus = new Set(inconnus);
    const nbMatchsInconnus = Object.values(_matchs || {}).filter(m => m && (
        setInconnus.has(String(m.codeV)) || setInconnus.has(String(m.codeP))
    )).length;

    let html = `
        <div class="flex justify-between items-center mb-3 gap-2 flex-wrap">
            <h3 class="font-black text-blue-400 uppercase text-sm">🏆 Classement ATP en direct</h3>
            <span class="text-[10px] text-slate-500">👆 Clique sur un joueur pour sa fiche · ✏️ sur les points pour ajuster</span>
        </div>
    `;

    if (inconnus.length > 0) {
        html += `
            <div class="bg-amber-900/20 border-2 border-amber-500 p-2 rounded-xl mb-3">
                <p class="text-xs font-black text-amber-400">⚠️ ${nbMatchsInconnus} match(s) avec un code inconnu : ${inconnus.map(c => '#' + c).join(', ')}</p>
                <p class="text-[10px] text-slate-400 mt-0.5">Ces matchs sont bien comptés (les codes inconnus apparaissent en « Élève inconnu »). Corrige la saisie dans la vue Prof.</p>
            </div>
        `;
    }

    html += `<div class="space-y-2 max-h-[70vh] overflow-y-auto pr-1">`;

    for (const item of classement) {
        const eleve = item.eleve;
        let photo = null;
        if (eleve) { try { photo = await getPhotoUrl(eleve.id); } catch (e) { photo = null; } }
        const photoHtml = photo
            ? `<img src="${photo}" class="w-10 h-10 rounded-full object-cover border-2 border-slate-600">`
            : `<div class="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-lg">👤</div>`;

        const couleur = item.rang === 1 ? 'border-yellow-500 bg-yellow-500/5' :
                        item.rang === 2 ? 'border-slate-400' :
                        item.rang === 3 ? 'border-amber-600' : 'border-slate-700';

        html += `
            <div class="flex items-center gap-3 bg-slate-800 p-2 rounded-xl border-2 ${couleur} cursor-pointer transition-colors hover:border-blue-500 active:scale-[0.99]"
                 onclick="window.atpOuvrirFiche('${item.code}')" title="Voir la fiche du joueur">
                <div class="text-2xl min-w-[42px] text-center font-black text-slate-300">${getMedaille(item.rang)}</div>
                ${photoHtml}
                <div class="flex-1 min-w-0">
                    <div class="font-bold text-white text-sm truncate">${eleve ? eleve.prenom + ' ' + eleve.nom : '<span class="text-amber-400">Élève inconnu</span>'} <span class="text-yellow-400 font-black ml-1">#${item.code}</span></div>
                    <div class="text-[10px] text-slate-500">${item.victoires}V-${item.defaites}D · diff ${formatEcart(item.diffPoints)}</div>
                </div>
                <button onclick="event.stopPropagation(); window.atpEditPoints('${item.code}')" title="Modifier les points"
                        class="text-right group">
                    <div class="text-2xl font-black ${item.points >= 100 ? 'text-emerald-400' : 'text-red-400'}">${item.points}</div>
                    <div class="text-[9px] text-slate-500 uppercase group-hover:text-blue-400">pts ✏️</div>
                </button>
            </div>
        `;
    }

    html += `</div>`;
    container.innerHTML = html;
}

// ============================================================
// AJUSTEMENT MANUEL DES POINTS (bonus/malus persistant)
// ============================================================
window.atpEditPoints = function(code) {
    if (!_classe) return alert('Sélectionnez une classe.');
    // ⚠️ On repart du calcul PUR (sans ajustement) : sinon l'ajustement déjà
    // enregistré serait compté deux fois et le nouveau total serait faux.
    const base = recalculerTout(_codes, _matchs, getBareme());
    const basePoints = base[String(code)]?.points ?? POINTS_INITIAUX;
    const ajustement = Number(_ajustements[String(code)]) || 0;
    const affiche = basePoints + ajustement;

    const saisie = prompt(`Nouveau total de points pour #${code} (actuel : ${affiche})`, affiche);
    if (saisie === null) return;
    const desire = parseInt(saisie, 10);
    if (isNaN(desire)) return alert('Valeur invalide.');

    const delta = desire - basePoints;
    const basePath = getATPBasePath(_classe);
    set(ref(db, `${basePath}/ajustements/${String(code)}`), delta)
        .catch(err => alert('❌ Erreur : ' + err.message));
};

// ============================================================
// FICHE JOUEUR (rencontres + évolution du score)
// ============================================================
window.atpOuvrirFiche = async function(code) {
    const codeTxt = String(code);
    if (!_classe) return alert('Sélectionnez une classe.');

    const eleve = _elevesMap[codeTxt] || null;

    // Recalcul à la volée : on ne dépend jamais d'un rendu périmé.
    const base = recalculerTout(_codes, _matchs, getBareme());
    const infos = base[codeTxt] || {};
    const ajust = Number(_ajustements[codeTxt]) || 0;

    let photo = null;
    if (eleve) { try { photo = await getPhotoUrl(eleve.id); } catch (e) { photo = null; } }
    const photoHtml = photo
        ? `<img src="${photo}" class="w-14 h-14 rounded-full object-cover border-2 border-slate-500">`
        : `<div class="w-14 h-14 rounded-full bg-slate-700 flex items-center justify-center text-2xl">👤</div>`;

    const fiche = construireFicheJoueur({
        code: codeTxt,
        codes: _codes,
        historique: _matchs,
        bareme: getBareme(),
        ajustement: ajust,
        resolveNom: (c) => {
            const trouve = _elevesMap[String(c)];
            return trouve ? `${trouve.prenom} ${trouve.nom}` : null;
        }
    });

    const total = fiche.totalAffiche;
    const nomHtml = eleve
        ? `${eleve.prenom} ${eleve.nom}`
        : '<span class="text-amber-400">Élève inconnu</span>';

    document.getElementById('atp-modal-fiche')?.remove();

    const modal = document.createElement('div');
    modal.id = 'atp-modal-fiche';
    modal.className = 'fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4';
    modal.innerHTML = `
        <div class="bg-slate-900 p-5 rounded-3xl border-2 border-slate-700 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div class="flex items-center gap-4 mb-4">
                ${photoHtml}
                <div class="min-w-0">
                    <h3 class="text-lg font-black text-white truncate">${nomHtml}</h3>
                    <p class="text-xs text-slate-400">
                        <span class="text-yellow-400 font-black">#${codeTxt}</span>
                        · ${Number(infos.victoires) || 0}V-${Number(infos.defaites) || 0}D
                        · diff ${formatEcart(infos.diffPoints || 0)}
                    </p>
                </div>
                <div class="ml-auto text-right">
                    <div class="text-2xl font-black ${total >= POINTS_INITIAUX ? 'text-emerald-400' : 'text-red-400'}">${total}</div>
                    <div class="text-[9px] text-slate-500 uppercase">pts</div>
                </div>
                <button onclick="document.getElementById('atp-modal-fiche').remove()"
                        class="bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-xl font-black text-xs text-white">✕</button>
            </div>
            <div class="space-y-2">${fiche.html}</div>
        </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
};

// ============================================================
// EXPORT CSV DU CLASSEMENT LIVE
// ============================================================
window.exportTournoiLiveCSV = function() {
    if (!_classe) return alert('Sélectionnez une classe.');
    const { classement } = calculerClassement();

    let csv = '\uFEFF"Rang";"Code";"Nom de famille";"Prénom";"Points";"Victoires";"Défaites";"Diff"\n';
    classement.forEach(it => {
        csv += `"${it.rang}";"${it.code}";"${it.eleve?.nom || ''}";"${it.eleve?.prenom || ''}";"${it.points}";"${it.victoires}";"${it.defaites}";"${it.diffPoints}"\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `ATP_Live_${_classe}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};