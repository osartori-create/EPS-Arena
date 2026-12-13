// src/js/modules/gym/gym-contrats-prof.js
// Panneau professeur du module « Gym – Contrats ».
// - Onglet Suivi   : progression des élèves (meilleur niveau par figure) ;
// - Onglet Config  : figures, niveaux, consignes, mode de déblocage ;
// - Transmettre    : publie la config + l'activité + active_classes.
//
// Les résultats sont aussi consolidés en local (`eps_arena_gym_contrats_resultats`)
// pour l'export Excel et l'archivage faits par la coque (src/js/gym/prof.js).

import { listenContratsConfig, getContratsConfigSnapshot, setContratsConfig, listenContratsEvaluations, setDecisionContratsEvaluation, supprimerContratsEvaluation } from './gym-contrats-firebase.js';
import { db, ref, set, getEtab } from '../../core/firebase-service.js';
import { NIVEAUX_GYM, DEBLOCAGES, construireConfigContratsDefaut, nouvelleFigureDefaut } from './gym-contrats-config.js';
import { niveauAtteint, RANG_MAX } from './gym-contrats-core.js';
import { getExistingEleves } from '../../services/admin-service.js';
import { registerModule } from '../registry.js';

const STORAGE_RESULTATS = 'eps_arena_gym_contrats_resultats';

let currentClasse = '';
let config = null;
let evaluations = {};
let configListener = null;
let evalsListener = null;
let onglet = 'suivi';

export function initContratsProf(classe) {
    currentClasse = classe;
    config = construireConfigContratsDefaut();
    evaluations = {};
    render();

    if (configListener) configListener();
    configListener = listenContratsConfig(classe, (data) => {
        const roles = (data && Array.isArray(data.roles)) ? data.roles : [];
        config = roles.length > 0 ? data : construireConfigContratsDefaut();
        render();
    });

    if (evalsListener) evalsListener();
    evalsListener = listenContratsEvaluations(classe, (data) => {
        evaluations = data || {};
        consoliderResultats();
        render();
    });
}

export function cleanupContratsProf() {
    if (configListener) { configListener(); configListener = null; }
    if (evalsListener) { evalsListener(); evalsListener = null; }
    currentClasse = '';
    config = null;
    evaluations = {};
}

// ============================================================
// TRANSMETTRE
// ============================================================
window.gymTransmettre = async function (classe, options = {}) {
    const silencieux = !!(options && options.silencieux);
    const cible = classe || currentClasse || document.getElementById('selectClasse')?.value || '';

    if (!cible) {
        const msg = 'Sélectionne une classe.';
        if (!silencieux) alert(msg);
        throw new Error(msg);
    }

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const baseProf = `${getEtab()}/profs/${profCode}`;

    try {
        let cfg = configValide(config) ? config : construireConfigContratsDefaut();
        if (!configValide(config)) {
            const stockee = await getContratsConfigSnapshot(cible);
            cfg = configValide(stockee) ? stockee : construireConfigContratsDefaut();
        }

        // 1. La config du module (lue par le kiosk, le Live et la TV).
        await setContratsConfig(cible, cfg);
        // 2. L'activité : c'est elle qui route le kiosk vers la Gym.
        await set(ref(db, `${baseProf}/${cible}/config`), { activite: 'gym-contrats' });
        // 3. La classe devient visible dans le sélecteur du kiosk.
        await set(ref(db, `${baseProf}/active_classes/${cible}`), true);

        if (!silencieux) alert('✅ Contrats Gym transmis aux iPads !');
        return { ok: true, classe: cible };
    } catch (err) {
        console.error('[Gym] Erreur transmission :', err);
        if (!silencieux) alert(`❌ Erreur transmission : ${err.message}`);
        throw err;
    }
};

function configValide(cfg) {
    return !!(cfg && Array.isArray(cfg.roles)
        && cfg.roles.some(r => r && r.id === 'gymnaste' && Array.isArray(r.contrats)));
}

function gymnaste() {
    const roles = (config?.roles || []).filter(r => r && r.actif);
    return roles.find(r => r.id === 'gymnaste') || construireConfigContratsDefaut().roles[0];
}

function figures() {
    return gymnaste().contrats || [];
}

function consoliderResultats() {
    const lignes = Object.values(evaluations || {}).map(ev => ({ ...ev }));
    try {
        const tous = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
        tous[currentClasse] = lignes;
        localStorage.setItem(STORAGE_RESULTATS, JSON.stringify(tous));
    } catch (e) { /* stockage refusé */ }
}

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ============================================================
// RENDU GÉNÉRAL
// ============================================================
// Conteneur du panneau prof : `#gym-prof-container` dans la page autonome
// (gym-contrats.html) OU créé dans `#viewGymSettings` du hub (maitre.html).
function getProfContainer() {
    let conteneur = document.getElementById('gym-prof-container');
    if (!conteneur) {
        const parent = document.getElementById('viewGymSettings');
        if (!parent) return null;
        conteneur = document.createElement('div');
        conteneur.id = 'gym-prof-container';
        conteneur.className = 'space-y-4';
        parent.appendChild(conteneur);
    }
    return conteneur;
}

function render() {
    const conteneur = getProfContainer();
    if (!conteneur) return;

    const optionsDeblocage = DEBLOCAGES.map(d =>
        `<option value="${d.id}" ${(config?.deblocage || 'libre') === d.id ? 'selected' : ''}>${echapper(d.label)}</option>`
    ).join('');

    conteneur.innerHTML = `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-3">
            <div class="flex flex-wrap items-center gap-2">
                <button onclick="window.gymOnglet('suivi')" class="${onglet === 'suivi' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">📊 Suivi</button>
                <button onclick="window.gymOnglet('config')" class="${onglet === 'config' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">⚙️ Config</button>
                <button onclick="window.gymTransmettre()" class="bg-emerald-600 px-4 py-2 rounded-xl font-black text-xs text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
            </div>

            <div class="grid grid-cols-2 gap-2 text-left">
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-400">Séance</span>
                    <input id="gym-config-seance" type="number" min="1" value="${config?.seance || 1}" onchange="window.gymModifMeta('seance', this.value)"
                           class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                </label>
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-400">Séquence</span>
                    <input id="gym-config-sequence" type="text" value="${echapper(config?.sequence || 'Séquence 1')}" onchange="window.gymModifMeta('sequence', this.value)"
                           class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                </label>
            </div>
            <label class="block">
                <span class="text-[10px] font-black uppercase text-slate-400">Déblocage entre les figures</span>
                <select id="gym-config-deblocage" onchange="window.gymModifMeta('deblocage', this.value)" class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                    ${optionsDeblocage}
                </select>
            </label>
        </div>
        <div id="gym-prof-corps" class="space-y-3">${onglet === 'suivi' ? renderSuivi() : renderConfig()}</div>
    `;
}

window.gymOnglet = (nom) => {
    onglet = (nom === 'config' || nom === 'suivi') ? nom : 'suivi';
    render();
};

// ============================================================
// ONGLET SUIVI
// ============================================================
function niveauDeRang(rang) { return NIVEAUX_GYM.find(n => n.rang === rang); }
function labelRang(rang) { const n = niveauDeRang(rang); return n ? n.label : '—'; }
function couleurRang(rang) { const n = niveauDeRang(rang); return n ? n.couleur : '#64748b'; }

function courtTitre(f) {
    let t = String(f.titre || f.id || '').replace(/^(La |L'|Le )/i, '').trim();
    return t.length > 14 ? t.slice(0, 13) + '…' : t;
}

function evaluationsDuCode(code) {
    const out = {};
    Object.values(evaluations || {}).forEach(ev => {
        if (ev && ev.code === String(code)) out[ev.id] = ev;
    });
    return out;
}

function renderSuivi() {
    const eleves = getExistingEleves(currentClasse).slice();
    eleves.sort((a, b) => (a.nom || '').localeCompare(b.nom || '') || (a.prenom || '').localeCompare(b.prenom || ''));
    const figuresListe = figures();

    const parCode = {};
    eleves.forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) parCode[String(e.codeAutoEval)] = e;
    });

    const codesConnus = new Set(Object.keys(parCode));
    Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) codesConnus.add(String(ev.code)); });

    const header = `<th class="text-left p-1.5 text-[10px] font-black uppercase text-slate-400">Élève</th>`
        + figuresListe.map(f => `<th class="p-1 text-[10px] font-black uppercase text-slate-400 text-center">${echapper(courtTitre(f))}</th>`).join('');

    const lignes = [...codesConnus].sort().map(code => {
        const eleve = parCode[code];
        const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`;
        const cellules = figuresListe.map(f => {
            const atteint = niveauAtteint(evaluationsDuCode(code), f.id);
            const badge = atteint > 0
                ? `<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-black text-white" style="background:${couleurRang(atteint)}">${labelRang(atteint)}</span>`
                : '<span class="text-slate-500">—</span>';
            return `<td class="p-1 text-center">${badge}</td>`;
        }).join('');
        return `<tr class="border-t border-slate-700"><td class="p-1.5 text-xs font-bold text-slate-200">${echapper(nom)}${eleve ? ` <span class="text-slate-500 font-normal">(${echapper(String(eleve.codeAutoEval))})</span>` : ''}</td>${cellules}</tr>`;
    }).join('');

    return `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
            <h3 class="font-black text-white mb-2">Meilleur niveau par figure</h3>
            <div class="overflow-x-auto">
                <table class="w-full border-collapse">
                    <thead><tr>${header}</tr></thead>
                    <tbody>${lignes || '<tr><td class="text-xs text-slate-500 p-2">Aucune donnée.</td></tr>'}</tbody>
                </table>
            </div>
        </div>
        ${renderEvaluations()}
    `;
}

function renderEvaluations() {
    const entrees = Object.entries(evaluations || {}).sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    const items = entrees.map(([cle, ev]) => {
        const f = figures().find(x => x.id === ev.figure);
        const nomFigure = f ? f.titre : (ev.figure || '?');
        const rang = parseInt(ev.rang, 10) || 0;
        const decision = ev.valideParProf === true ? '· ✅ Validée' : (ev.valideParProf === false ? '· ❌ Invalidée' : '');
        return `
            <div class="bg-slate-900/60 rounded-lg p-2 flex items-center gap-2">
                <div class="flex-1 min-w-0">
                    <p class="text-xs font-bold text-slate-100">#${echapper(String(ev.code || '?'))} · ${echapper(nomFigure)}</p>
                    <p class="text-[10px] text-slate-400">${labelRang(rang)} ${rang}/${RANG_MAX} · ${ev.timestamp ? new Date(ev.timestamp).toLocaleString('fr-FR') : ''} ${decision}</p>
                </div>
                <button onclick="window.gymDecision('${echapper(cle)}', true)" class="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-black">✅</button>
                <button onclick="window.gymDecision('${echapper(cle)}', false)" class="px-2 py-1 rounded bg-amber-700 text-white text-[10px] font-black">❌</button>
                <button onclick="window.gymSupprimer('${echapper(cle)}')" class="px-2 py-1 rounded bg-red-700 text-white text-[10px] font-black">🗑</button>
            </div>`;
    }).join('');

    return `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
            <h3 class="font-black text-white mb-2">Toutes les évaluations</h3>
            <div class="space-y-2 max-h-80 overflow-y-auto">${items || '<p class="text-xs text-slate-500">Aucune évaluation reçue.</p>'}</div>
        </div>`;
}

window.gymDecision = (cle, valide) => {
    setDecisionContratsEvaluation(currentClasse, cle, !!valide);
};
window.gymSupprimer = (cle) => {
    if (!confirm('Supprimer cette évaluation ?')) return;
    supprimerContratsEvaluation(currentClasse, cle);
};

// ============================================================
// ONGLET CONFIG
// ============================================================
function renderConfig() {
    const liste = figures();

    const cartes = liste.map(f => {
        const niveaux = (f.niveaux || [])
            .slice()
            .sort((a, b) => (a.rang || 0) - (b.rang || 0))
            .map(n => {
                const rang = parseInt(n.rang, 10) || 0;
                return `
                <div class="grid grid-cols-[70px_1fr_1fr] gap-2 items-center">
                    <span class="text-[10px] font-black uppercase" style="color:${couleurRang(rang)}">${labelRang(rang)}</span>
                    <input data-figure="${f.id}" data-rang="${rang}" data-champ="detail" value="${echapper(n.detail || '')}" placeholder="Précision (ex : Départ à genoux)" onchange="window.gymModifNiveau('${f.id}', ${rang}, 'detail', this.value)"
                           class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">
                    <input data-figure="${f.id}" data-rang="${rang}" data-champ="image" value="${echapper(n.image || '')}" placeholder="Image (chemin)" onchange="window.gymModifNiveau('${f.id}', ${rang}, 'image', this.value)"
                           class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] font-mono text-slate-300">
                </div>`;
            }).join('');

        return `
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 space-y-2">
                <div class="flex items-center gap-2">
                    <input value="${echapper(f.emoji || '')}" onchange="window.gymModif('${f.id}', 'emoji', this.value)" class="w-11 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-center text-white">
                    <input value="${echapper(f.titre || '')}" onchange="window.gymModif('${f.id}', 'titre', this.value)" class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-sm font-black text-white">
                    <button onclick="window.gymFigureHaut('${f.id}')" class="px-2 py-1 rounded bg-slate-700 text-white text-xs">▲</button>
                    <button onclick="window.gymFigureBas('${f.id}')" class="px-2 py-1 rounded bg-slate-700 text-white text-xs">▼</button>
                    <button onclick="window.gymFigureSuppr('${f.id}')" class="px-2 py-1 rounded bg-red-700 text-white text-xs">✕</button>
                </div>
                <textarea rows="2" placeholder="Consigne affichée à l'élève" onchange="window.gymModif('${f.id}', 'consigne', this.value)"
                          class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">${echapper(f.consigne || '')}</textarea>
                <div class="space-y-1">${niveaux}</div>
            </div>`;
    }).join('');

    return `
        <div class="space-y-3">${cartes}</div>
        <button onclick="window.gymAjouterFigure()" class="w-full bg-blue-600 py-3 rounded-2xl font-black text-white text-sm active:scale-95">＋ Ajouter une figure</button>
        <p class="text-[10px] text-slate-500 px-1">Les vignettes pointent vers <span class="font-mono">assets/gym/niveaux/&lt;figure&gt;-&lt;1..4&gt;.jpg</span>. Modifie-les ici, puis « 📡 Transmettre ».</p>
    `;
}

// ============================================================
// MUTATIONS DE CONFIG (autosave sur Firebase)
// ============================================================
function trouverFigure(id) {
    return figures().find(f => f.id === id);
}

function persisterConfig() {
    if (currentClasse) setContratsConfig(currentClasse, config);
}

window.gymModifMeta = (champ, valeur) => {
    if (champ === 'seance') config.seance = parseInt(valeur, 10) || 1;
    else config[champ] = String(valeur ?? '');
    persisterConfig();
};

window.gymModif = (figureId, champ, valeur) => {
    const f = trouverFigure(figureId);
    if (!f) return;
    f[champ] = String(valeur ?? '');
    persisterConfig();
};

window.gymModifNiveau = (figureId, rang, champ, valeur) => {
    const f = trouverFigure(figureId);
    if (!f) return;
    const n = (f.niveaux || []).find(x => parseInt(x.rang, 10) === rang);
    if (n) {
        n[champ] = String(valeur ?? '');
        persisterConfig();
    }
};

window.gymFigureHaut = (figureId) => {
    const role = gymnaste();
    const idx = role.contrats.findIndex(c => c.id === figureId);
    if (idx > 0) {
        [role.contrats[idx - 1], role.contrats[idx]] = [role.contrats[idx], role.contrats[idx - 1]];
        persisterConfig();
        render();
    }
};

window.gymFigureBas = (figureId) => {
    const role = gymnaste();
    const idx = role.contrats.findIndex(c => c.id === figureId);
    if (idx >= 0 && idx < role.contrats.length - 1) {
        [role.contrats[idx + 1], role.contrats[idx]] = [role.contrats[idx], role.contrats[idx + 1]];
        persisterConfig();
        render();
    }
};

window.gymFigureSuppr = (figureId) => {
    const f = trouverFigure(figureId);
    if (!f) return;
    if (!confirm(`Supprimer la figure « ${f.titre} » ?`)) return;
    const role = gymnaste();
    role.contrats = role.contrats.filter(c => c.id !== figureId);
    persisterConfig();
    render();
};

window.gymAjouterFigure = () => {
    const role = gymnaste();
    role.contrats.push(nouvelleFigureDefaut());
    persisterConfig();
    render();
};

// ============================================================
// ENREGISTREMENT DANS LE HUB EPS-ARENA (maitre.html / eleve.html)
// ============================================================
// Consommé par `ui/prof/activities.js` (switchDiscipline) et le registre
// central. La transmission écrit `config.activite = 'gym-contrats'`, ce qui
// route le kiosk élève (eleve-app.js) vers ce module.
export function registerGymModule() {
    return {
        id: 'gym',
        label: '🤸 Gym – Contrats',
        icon: '🤸',
        initProf: initContratsProf,
        initKiosk: (classe) => import('./gym-contrats-kiosk.js').then(m => m.initContratsKiosk(classe)),
        transmettre: (classe) => window.gymTransmettre(classe, { silencieux: true }),
        cleanup: cleanupContratsProf,
        isDefault: false
    };
}

registerModule(registerGymModule());
