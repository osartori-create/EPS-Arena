// src/js/modules/cross-training/cross-training-prof.js
// Panneau professeur du module « Cross Training – Contrats ».
// - Onglet Suivi  : progression des élèves (niveau atteint par mouvement,
//   palier atteint pour les rôles juge / préparateur) ;
// - Onglet Config : mouvements, niveaux, consignes, NO REP, vidéos ;
// - Transmettre   : publie la config + l'activité + active_classes.

import { listenContratsConfig, getContratsConfigSnapshot, setContratsConfig, listenContratsEvaluations, setDecisionContratsEvaluation, supprimerContratsEvaluation } from './cross-training-firebase.js';
import { db, ref, set, getEtab } from '../../core/firebase-service.js';
import { NIVEAUX_CROSS, FAMILLES, PALIERS_JUGE, PALIERS_PREPA, construireConfigContratsDefaut, nouveauMouvementDefaut } from './cross-training-config.js';
import { genererFicheSvg, NB_EXERCICES_FICHE, exercicesLecon, formaterTemps } from './cross-training-fiche.js';
import { niveauAtteint, RANG_MAX } from './cross-training-core.js';
import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { registerModule } from '../registry.js';

const STORAGE_RESULTATS = 'eps_arena_cross_training_resultats';

let currentClasse = '';
let config = null;
let evaluations = {};
let configListener = null;
let evalsListener = null;
let onglet = 'suivi';
let ficheCode = null;
let photosParCode = {};

export function initContratsProf(classe) {
    currentClasse = classe;
    config = construireConfigContratsDefaut();
    evaluations = {};
    photosParCode = {};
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
    fermerApercuImpression();
    if (configListener) { configListener(); configListener = null; }
    if (evalsListener) { evalsListener(); evalsListener = null; }
    currentClasse = '';
    config = null;
    evaluations = {};
    photosParCode = {};
}

// ============================================================
// TRANSMETTRE
// ============================================================
window.ctTransmettre = async function (classe, options = {}) {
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

        await setContratsConfig(cible, cfg);
        await set(ref(db, `${baseProf}/${cible}/config`), { activite: 'cross-training' });
        await set(ref(db, `${baseProf}/active_classes/${cible}`), true);

        if (!silencieux) alert('✅ Contrats Cross Training transmis aux iPads !');
        return { ok: true, classe: cible };
    } catch (err) {
        console.error('[Cross-training] Erreur transmission :', err);
        if (!silencieux) alert(`❌ Erreur transmission : ${err.message}`);
        throw err;
    }
};

function configValide(cfg) {
    return !!(cfg && Array.isArray(cfg.roles)
        && cfg.roles.some(r => r && r.id === 'athlete' && Array.isArray(r.contrats)));
}

// ============================================================
// HELPERS
// ============================================================
function roleParId(id) {
    const roles = (config?.roles || []).filter(r => r && r.actif);
    return roles.find(r => r.id === id) || construireConfigContratsDefaut().roles.find(r => r.id === id);
}

function mouvements() {
    return (roleParId('athlete').contrats || []);
}

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;');
}

function labelRang(rang) { const n = NIVEAUX_CROSS.find(x => x.rang === rang); return n ? n.label : '—'; }
function couleurRang(rang) { const n = NIVEAUX_CROSS.find(x => x.rang === rang); return n ? n.couleur : '#64748b'; }

function evaluationsDuCode(code) {
    const out = {};
    Object.values(evaluations || {}).forEach(ev => {
        if (ev && ev.code === String(code)) out[ev.id] = ev;
    });
    return out;
}

function consoliderResultats() {
    const lignes = Object.values(evaluations || {}).map(ev => ({ ...ev }));
    try {
        const tous = JSON.parse(localStorage.getItem(STORAGE_RESULTATS) || '{}');
        tous[currentClasse] = lignes;
        localStorage.setItem(STORAGE_RESULTATS, JSON.stringify(tous));
    } catch (e) { /* stockage refusé */ }
}

// ============================================================
// RENDU GÉNÉRAL
// ============================================================
function getProfContainer() {
    let conteneur = document.getElementById('ct-prof-container');
    if (!conteneur) {
        const parent = document.getElementById('viewCrossTrainingSettings');
        if (!parent) return null;
        conteneur = document.createElement('div');
        conteneur.id = 'ct-prof-container';
        conteneur.className = 'space-y-4';
        parent.appendChild(conteneur);
    }
    return conteneur;
}

function render() {
    const conteneur = getProfContainer();
    if (!conteneur) return;

    conteneur.innerHTML = `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-3">
            <div class="flex flex-wrap items-center gap-2">
                <button onclick="window.ctOnglet('suivi')" class="${onglet === 'suivi' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">📊 Suivi</button>
                <button onclick="window.ctOnglet('bilan')" class="${onglet === 'bilan' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">📈 Bilan</button>
                <button onclick="window.ctOnglet('config')" class="${onglet === 'config' ? 'bg-blue-600' : 'bg-slate-700'} px-4 py-2 rounded-xl font-black text-xs text-white active:scale-95">⚙️ Config</button>
                <button onclick="window.ctTransmettre()" class="bg-emerald-600 px-4 py-2 rounded-xl font-black text-xs text-white border-2 border-emerald-400 active:scale-95">📡 Transmettre</button>
            </div>

            <div class="grid grid-cols-2 gap-2 text-left">
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-400">Séance</span>
                    <input id="ct-config-seance" type="number" min="1" value="${config?.seance || 1}" onchange="window.ctModifMeta('seance', this.value)"
                           class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                </label>
                <label class="block">
                    <span class="text-[10px] font-black uppercase text-slate-400">Séquence</span>
                    <input id="ct-config-sequence" type="text" value="${echapper(config?.sequence || 'Séquence 1')}" onchange="window.ctModifMeta('sequence', this.value)"
                           class="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                </label>
            </div>
        </div>
        <div id="ct-prof-corps" class="space-y-3">${onglet === 'suivi' ? renderSuivi() : (onglet === 'bilan' ? renderBilan() : renderConfig())}</div>
    `;
}

window.ctOnglet = (nom) => {
    onglet = ['config', 'suivi', 'bilan'].includes(nom) ? nom : 'suivi';
    if (nom === 'bilan') ficheCode = null;
    render();
};

window.ctModifMeta = (champ, valeur) => {
    if (champ === 'seance') config.seance = parseInt(valeur, 10) || 1;
    else config[champ] = String(valeur ?? '');
    if (currentClasse) setContratsConfig(currentClasse, config);
};

// ============================================================
// ONGLET SUIVI
// ============================================================
function courtLabel(t) {
    let s = String(t || '').trim();
    return s.length > 12 ? s.slice(0, 11) + '…' : s;
}

// URL de la photo d'un élève (cache + chargement asynchrone depuis l'IndexedDB).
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

// Note /20 de la dernière évaluation WOD de l'élève.
function noteEvaluation(code) {
    let derniere = null;
    Object.values(evaluationsDuCode(code)).forEach(ev => {
        if (ev && ev.role === 'evaluation' && ev.valideParProf !== false) {
            if (!derniere || (ev.timestamp || 0) > (derniere.timestamp || 0)) derniere = ev;
        }
    });
    return derniere ? derniere.note : null;
}

function renderSuivi() {
    const eleves = getExistingEleves(currentClasse).slice();
    eleves.sort((a, b) => (a.nom || '').localeCompare(b.nom || '') || (a.prenom || '').localeCompare(b.prenom || ''));
    const listeMouvements = mouvements();

    const parCode = {};
    eleves.forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) parCode[String(e.codeAutoEval)] = e;
    });

    const codesConnus = new Set(Object.keys(parCode));
    Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) codesConnus.add(String(ev.code)); });

    const colonnes = [
        ...listeMouvements.map(f => ({ id: f.id, label: courtLabel(f.label) })),
        { id: 'juge', label: 'Juge' },
        { id: 'preparateur', label: 'Prépa' }
    ];

    const header = `<th class="text-left p-1.5 text-[10px] font-black uppercase text-slate-400">Élève</th>`
        + colonnes.map(c => `<th class="p-1 text-[10px] font-black uppercase text-slate-400 text-center">${echapper(c.label)}</th>`).join('')
        + `<th class="p-1 text-[10px] font-black uppercase text-slate-400 text-center">Note</th>`;

    const lignes = [...codesConnus].sort().map(code => {
        const eleve = parCode[code];
        const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`;
        const cellules = colonnes.map(c => {
            const atteint = niveauAtteint(evaluationsDuCode(code), c.id);
            const badge = atteint > 0
                ? `<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-black text-white" style="background:${couleurRang(atteint)}">${labelRang(atteint)}</span>`
                : '<span class="text-slate-500">—</span>';
            return `<td class="p-1 text-center">${badge}</td>`;
        }).join('');
        const photo = urlPhoto(code, eleve);
        const avatar = photo
            ? `<img src="${echapper(photo)}" alt="" class="w-8 h-8 rounded-full object-cover border border-slate-600">`
            : '<div class="w-8 h-8 rounded-full bg-slate-700"></div>';
        const note = noteEvaluation(code);
        const noteCell = note !== null
            ? `<td class="p-1 text-center"><span class="text-[10px] font-black text-blue-500">${note}</span></td>`
            : '<td class="p-1 text-center"><span class="text-slate-500">—</span></td>';
        return `<tr class="border-t border-slate-700"><td class="p-1.5 text-xs font-bold text-slate-200"><div class="flex items-center gap-2">${avatar}<span>${echapper(nom)}${eleve ? ` <span class="text-slate-500 font-normal">(${echapper(String(eleve.codeAutoEval))})</span>` : ''}</span></div></td>${cellules}${noteCell}</tr>`;
    }).join('');

    return `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
            <h3 class="font-black text-white mb-2">Meilleur niveau par mouvement / rôle</h3>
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

// Mesures lues sur la fiche papier quand l'évaluation vient d'un scan :
// « 45 reps · 3 NO REP · 4:35 » (vide pour une saisie au pavé).
function mesuresFiche(ev) {
    const morceaux = [];
    if (ev.reps !== undefined && ev.reps !== null) morceaux.push(`${ev.reps} reps`);
    if (ev.norep !== undefined && ev.norep !== null) morceaux.push(`${ev.norep} NO REP`);
    const temps = formaterTemps(ev.temps);
    if (temps) morceaux.push(temps);
    return morceaux.join(' · ');
}

function renderEvaluations() {
    const entrees = Object.entries(evaluations || {}).sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    const items = entrees.map(([cle, ev]) => {
        const f = mouvements().find(x => x.id === ev.contrat);
        const nomContrat = f ? f.label : (ev.role === 'athlete' ? (ev.contrat || '?') : (ev.contrat || '?'));
        const rang = parseInt(ev.rang, 10) || 0;
        const detail = ev.role === 'evaluation' ? `note ${ev.note ?? '?'}/20 (D1 ${ev.D1} · D2 ${ev.D2} · D3 ${ev.D3})` : labelRang(rang);
        const decision = ev.valideParProf === true ? '· ✅ Validée' : (ev.valideParProf === false ? '· ❌ Invalidée' : '');
        const etat = ev.role === 'athlete' && ev.valide === false ? '· 💪 non atteint' : '';
        const mesures = mesuresFiche(ev);
        return `
            <div class="bg-slate-900/60 rounded-lg p-2 flex items-center gap-2">
                <div class="flex-1 min-w-0">
                    <p class="text-xs font-bold text-slate-100">#${echapper(String(ev.code || '?'))} · ${echapper(nomContrat)} <span class="text-slate-400">(${echapper(ev.role || '?')})</span></p>
                    <p class="text-[10px] text-slate-400">${echapper(detail)} ${labelRang(rang)} ${rang}/${RANG_MAX}${mesures ? ` · ${echapper(mesures)}` : ''} · ${ev.timestamp ? new Date(ev.timestamp).toLocaleString('fr-FR') : ''} ${decision} ${etat}</p>
                </div>
                <button onclick="window.ctDecision('${echapper(cle)}', true)" class="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-black">✅</button>
                <button onclick="window.ctDecision('${echapper(cle)}', false)" class="px-2 py-1 rounded bg-amber-700 text-white text-[10px] font-black">❌</button>
                <button onclick="window.ctSupprimer('${echapper(cle)}')" class="px-2 py-1 rounded bg-red-700 text-white text-[10px] font-black">🗑</button>
            </div>`;
    }).join('');

    return `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
            <h3 class="font-black text-white mb-2">Toutes les évaluations</h3>
            <div class="space-y-2 max-h-80 overflow-y-auto">${items || '<p class="text-xs text-slate-500">Aucune évaluation reçue.</p>'}</div>
        </div>`;
}

window.ctDecision = (cle, valide) => {
    setDecisionContratsEvaluation(currentClasse, cle, !!valide);
};
window.ctSupprimer = (cle) => {
    if (!confirm('Supprimer cette évaluation ?')) return;
    supprimerContratsEvaluation(currentClasse, cle);
};

// ============================================================
// ONGLET BILAN (tableau de bord + fiche élève)
// ============================================================
// Dernière évaluation WOD d'un code.
function evaluationWodDe(code) {
    let derniere = null;
    Object.values(evaluationsDuCode(code)).forEach(ev => {
        if (ev && ev.role === 'evaluation' && ev.valideParProf !== false) {
            if (!derniere || (ev.timestamp || 0) > (derniere.timestamp || 0)) derniere = ev;
        }
    });
    return derniere;
}

function descripteurPalier(paliers, note) {
    const p = (paliers || []).find(x => x.note === parseFloat(note));
    return p ? p.descripteur : '';
}

function niveauPalier(paliers, note) {
    const p = (paliers || []).find(x => x.note === parseFloat(note));
    return p ? p.niveau : '';
}

function renderBilan() {
    if (ficheCode !== null) return renderFicheEleve();
    return renderBilanGeneral();
}

function renderBilanGeneral() {
    const eleves = getExistingEleves(currentClasse).slice();
    const parCode = {};
    eleves.forEach(e => { if (e.codeAutoEval != null) parCode[String(e.codeAutoEval)] = e; });

    const codes = new Set(Object.keys(parCode));
    Object.values(evaluations || {}).forEach(ev => { if (ev && ev.code) codes.add(String(ev.code)); });

    const notes = [];
    codes.forEach(code => {
        const ev = evaluationWodDe(code);
        if (!ev) return;
        const eleve = parCode[code];
        notes.push({
            code,
            nom: eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`,
            note: ev.note, D1: ev.D1, D2: ev.D2, D3: ev.D3,
            juge: ev.juge, prepa: ev.prepa, statut: ev.statut
        });
    });

    const complets = notes.filter(n => n.statut === 'Complet');
    const moyenne = complets.length
        ? Math.round((complets.reduce((a, n) => a + n.note, 0) / complets.length) * 100) / 100
        : null;
    const minNote = complets.length ? Math.min(...complets.map(n => n.note)) : null;
    const maxNote = complets.length ? Math.max(...complets.map(n => n.note)) : null;

    const tranches = [
        { label: '< 8 — Insuffisant', min: -1, max: 8 },
        { label: '8 – 11,75 — Fragile', min: 8, max: 12 },
        { label: '12 – 14,75 — Satisfaisant', min: 12, max: 15 },
        { label: '15 – 17,75 — Très satisfaisant', min: 15, max: 18 },
        { label: '18 – 20 — Expert', min: 18, max: 21 }
    ];
    const repartition = tranches.map(t => ({
        label: t.label,
        nb: complets.filter(n => n.note >= t.min && n.note < t.max).length
    }));

    const classement = complets.slice().sort((a, b) => b.note - a.note);

    const stats = `
        <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 text-center">
                <p class="text-[10px] font-black uppercase text-slate-400">Moyenne (/20)</p>
                <p class="text-2xl font-black text-white">${moyenne !== null ? moyenne : '—'}</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 text-center">
                <p class="text-[10px] font-black uppercase text-slate-400">Élèves complets</p>
                <p class="text-2xl font-black text-white">${complets.length} / ${notes.length}</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 text-center">
                <p class="text-[10px] font-black uppercase text-slate-400">Plus basse</p>
                <p class="text-2xl font-black text-white">${minNote !== null ? minNote : '—'}</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 text-center">
                <p class="text-[10px] font-black uppercase text-slate-400">Plus haute</p>
                <p class="text-2xl font-black text-white">${maxNote !== null ? maxNote : '—'}</p>
            </div>
        </div>`;

    const repartitionHtml = repartition.map(t => {
        const pct = complets.length ? Math.round(100 * t.nb / complets.length) : 0;
        return `
            <div class="flex items-center gap-2">
                <span class="w-48 text-[11px] font-bold text-slate-300">${t.label}</span>
                <div class="flex-1 h-4 bg-slate-900 rounded-full overflow-hidden">
                    <div class="h-full bg-blue-500" style="width:${pct}%"></div>
                </div>
                <span class="w-8 text-right text-sm font-black text-white">${t.nb}</span>
            </div>`;
    }).join('');

    const classementHtml = classement.map((n, i) => `
        <button onclick="window.ctFicheEleve('${echapper(n.code)}')"
                class="w-full flex items-center gap-2 bg-slate-900/60 rounded-lg p-2 text-left active:scale-[0.98]">
            <span class="w-6 text-center font-black text-slate-400">${i + 1}</span>
            <span class="flex-1 text-xs font-bold text-slate-100">${echapper(n.nom)}</span>
            <span class="text-xs font-black text-blue-400">${n.note}/20</span>
        </button>`).join('');

    return `
        <div class="space-y-3">
            ${stats}
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
                <h3 class="font-black text-white mb-2">Répartition des notes (/20)</h3>
                <div class="space-y-1.5">${repartitionHtml}</div>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4">
                <h3 class="font-black text-white mb-2">Classement (complets)</h3>
                <div class="space-y-1">${classementHtml || '<p class="text-xs text-slate-500">Aucune évaluation complète.</p>'}</div>
            </div>
        </div>`;
}

function renderFicheEleve() {
    const code = ficheCode;
    const eleve = getExistingEleves(currentClasse).find(e => String(e.codeAutoEval) === String(code));
    const nom = eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}` : `#${code}`;
    const ev = evaluationWodDe(code);

    if (!ev) {
        return `
            <div class="space-y-3">
                <button onclick="window.ctRetourBilan()" class="w-full bg-slate-800 border border-slate-700 rounded-2xl p-3 text-left text-slate-300 font-black text-sm">← Bilan</button>
                <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 text-center">
                    <p class="text-sm text-slate-400">Aucune évaluation WOD pour ${echapper(nom)}.</p>
                </div>
            </div>`;
    }

    const jugeDesc = descripteurPalier(PALIERS_JUGE, ev.juge);
    const jugeNiv = niveauPalier(PALIERS_JUGE, ev.juge);
    const prepaDesc = descripteurPalier(PALIERS_PREPA, ev.prepa);
    const prepaNiv = niveauPalier(PALIERS_PREPA, ev.prepa);

    const mouvementsHtml = (ev.mouvements || []).map(m => {
        const mvt = mouvements().find(x => x.id === m.mouvement);
        const fam = FAMILLES.find(f => f.id === m.famille);
        return m.mouvement
            ? `<p class="text-xs text-slate-400">• ${fam ? fam.label : m.famille} : ${mvt ? mvt.label : m.mouvement} — niveau ${m.niveau}</p>`
            : '';
    }).join('');

    return `
        <div class="space-y-3">
            <button onclick="window.ctRetourBilan()" class="w-full bg-slate-800 border border-slate-700 rounded-2xl p-3 text-left text-slate-300 font-black text-sm">← Bilan</button>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 text-center">
                <h3 class="font-black text-white text-lg">${echapper(nom)}</h3>
                <p class="text-3xl font-black text-blue-400 my-1">${ev.note} / 20</p>
                <p class="text-[11px] text-slate-400">Statut : ${ev.statut}</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-1">
                <h4 class="font-black text-white mb-2">Décomposition de la note</h4>
                <p class="text-xs text-slate-300">D1 Performance : <b>${ev.D1}/6</b> — REP WOD 1 : ${ev.reps} · Temps WOD 3 : ${ev.temps}</p>
                <p class="text-xs text-slate-300">D2 Compétence : <b>${ev.D2}/6</b> — Total niveaux : ${ev.totalNiveaux}/16 · NO REP : ${ev.norep}</p>
                <p class="text-xs text-slate-300">D3 Rôles : <b>${ev.D3}/8</b></p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-1">
                <h4 class="font-black text-white mb-2">Mouvements choisis (WOD 1)</h4>
                ${mouvementsHtml || '<p class="text-xs text-slate-500">Aucun mouvement saisi.</p>'}
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-2">
                <h4 class="font-black text-white mb-2">Rôles</h4>
                <p class="text-xs text-slate-300">Juge & Coach : <b>${ev.juge}/4</b> — ${jugeNiv} — ${echapper(jugeDesc)}</p>
                <p class="text-xs text-slate-300">Prépa Warm-Up : <b>${ev.prepa}/4</b> — ${prepaNiv} — ${echapper(prepaDesc)}</p>
            </div>
        </div>`;
}

window.ctFicheEleve = (code) => { ficheCode = String(code); render(); };
window.ctRetourBilan = () => { ficheCode = null; render(); };

// ============================================================
// ONGLET CONFIG
// ============================================================
function optionsFamille(sel) {
    return FAMILLES.map(f => `<option value="${f.id}" ${sel === f.id ? 'selected' : ''}>${f.label}</option>`).join('');
}

function renderConfig() {
    const liste = mouvements();

    const cartes = liste.map(f => {
        const niveaux = (f.niveaux || [])
            .slice()
            .sort((a, b) => (a.rang || 0) - (b.rang || 0))
            .map(n => {
                const rang = parseInt(n.rang, 10) || 0;
                const videos = (n.videos || []).join('\n');
                return `
                <div class="grid grid-cols-[44px_1fr_1fr] gap-2 items-center">
                    <span class="text-[10px] font-black uppercase" style="color:${couleurRang(rang)}">${labelRang(rang)}</span>
                    <input value="${echapper(n.titre || '')}" placeholder="Titre (ex : Assisted squat)" onchange="window.ctModifNiveau('${f.id}', ${rang}, 'titre', this.value)"
                           class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">
                    <input value="${echapper(videos)}" placeholder="Vidéo(s) YouTube (1 par ligne)" onchange="window.ctModifNiveau('${f.id}', ${rang}, 'videos', this.value)"
                           class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] font-mono text-slate-300">
                </div>`;
            }).join('');

        const noRep = (f.noRep || []).join('\n');

        // Aperçu de la vignette (découpe du poster des 9 mouvements) ; un
        // chemin vide laisse un cadre neutre, sans émoticône de repli.
        const vignette = String(f.vignette || '').trim();
        const apercuVignette = vignette
            ? `<div class="w-16 h-16 rounded-xl bg-white border border-slate-600 overflow-hidden p-1 shrink-0">
                   <img src="${echapper(vignette)}" alt="${echapper(f.label || '')}" loading="lazy" decoding="async"
                        class="w-full h-full object-contain" onerror="this.style.display='none'">
               </div>`
            : `<div class="w-16 h-16 rounded-xl bg-slate-900 border border-slate-600 shrink-0"></div>`;

        return `
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 space-y-2">
                <div class="flex items-center gap-2">
                    <input value="${echapper(f.label || '')}" onchange="window.ctModifMouvement('${f.id}', 'label', this.value)" class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-sm font-black text-white">
                    <select onchange="window.ctModifMouvement('${f.id}', 'famille', this.value)" class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">${optionsFamille(f.famille)}</select>
                    <button onclick="window.ctMouvementSuppr('${f.id}')" class="px-2 py-1 rounded bg-red-700 text-white text-xs">✕</button>
                </div>
                <div class="flex items-center gap-2">
                    ${apercuVignette}
                    <input value="${echapper(f.vignette || '')}" placeholder="Vignette (chemin)" onchange="window.ctModifMouvement('${f.id}', 'vignette', this.value)"
                           class="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] font-mono text-slate-300">
                </div>
                <textarea rows="2" placeholder="Consigne affichée à l'élève" onchange="window.ctModifMouvement('${f.id}', 'consigne', this.value)"
                          class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">${echapper(f.consigne || '')}</textarea>
                <textarea rows="2" placeholder="NO REP — un critère par ligne" onchange="window.ctModifNoRep('${f.id}', this.value)"
                          class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-[10px] text-slate-300">${echapper(noRep)}</textarea>
                <div class="space-y-1">${niveaux}</div>
            </div>`;
    }).join('');

    const rolesNiveau = ['juge', 'preparateur'].map(roleId => {
        const role = roleParId(roleId);
        const c = (role.contrats || [])[0];
        if (!c) return '';
        const paliers = (c.niveaux || []).slice().sort((a, b) => (a.rang || 0) - (b.rang || 0)).map(n => {
            const rang = parseInt(n.rang, 10) || 0;
            return `
                <div class="grid grid-cols-[44px_1fr] gap-2 items-center">
                    <span class="text-[10px] font-black uppercase" style="color:${couleurRang(rang)}">${labelRang(rang)}</span>
                    <input value="${echapper(n.detail || '')}" placeholder="Description du palier" onchange="window.ctModifPalier('${roleId}', ${rang}, this.value)"
                           class="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">
                </div>`;
        }).join('');
        return `
            <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 space-y-2">
                <p class="text-xs font-black text-white">${echapper(c.label || role.label)}</p>
                <textarea rows="2" placeholder="Consigne" onchange="window.ctModifPalierConsigne('${roleId}', this.value)"
                          class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs text-white">${echapper(c.consigne || '')}</textarea>
                <div class="space-y-1">${paliers}</div>
            </div>`;
    }).join('');

    return `
        <div class="space-y-3">${cartes}</div>
        <button onclick="window.ctAjouterMouvement()" class="w-full bg-blue-600 py-3 rounded-2xl font-black text-white text-sm active:scale-95">＋ Ajouter un mouvement</button>
        <div class="space-y-3">${rolesNiveau}</div>
        <p class="text-[10px] text-slate-500 px-1">Les vignettes pointent vers <span class="font-mono">assets/cross-training/vignettes/&lt;mouvement&gt;.jpg</span> (découpes du poster des 9 mouvements). Modifie la maquette ici, puis « 📡 Transmettre ». Les vidéos viennent de la playlist « Cross training collège ».</p>
        ${blocFichePapier(liste)}
    `;
}

// Bloc « fiche papier à cases » de l'onglet Config : la fiche de LA LEÇON est
// imprimée ici (une page A4 = deux bandes identiques, une par athlète), puis
// lue par la caméra du kiosk (cross-training-scan.js). Le professeur choisit
// les exercices de la leçon (2 à 4), l'impression du temps du WOD et le mode
// du champ REP : écrit au feutre noir (défaut : 3 cases + bande de référence)
// ou à cocher (centaines, dizaines, unités).
function blocFichePapier(liste) {
    const fiche = (config && config.fiche) || {};
    const retenus = Array.isArray(fiche.exercices) ? fiche.exercices : [];
    const temps = fiche.temps !== false;
    const ecrit = fiche.reps !== 'cases';
    const complet = retenus.length >= NB_EXERCICES_FICHE;

    const choix = (liste || []).map((m) => {
        const coche = retenus.includes(m.id);
        // 4 exercices au plus ; on ne descend pas sous 2 exercices.
        const bloque = coche ? retenus.length <= 2 : complet;
        return `
            <label class="flex items-center gap-2 text-xs font-bold ${bloque ? 'text-slate-500' : 'text-slate-200'}">
                <input type="checkbox" ${coche ? 'checked' : ''} ${bloque ? 'disabled' : ''}
                       onchange="window.ctFicheExercice('${echapper(m.id)}', this.checked)" class="accent-indigo-500">
                ${echapper(m.label || m.id)}
            </label>`;
    }).join('');

    const ordre = exercicesLecon(config).map((m, i) => `EX ${i + 1} = ${m.label}`).join(' · ');

    return `
        <div class="bg-slate-800 border border-slate-700 rounded-2xl p-3 space-y-2">
            <p class="text-xs font-black text-white">🖨 Fiche papier « à cases » de la leçon</p>
            <p class="text-[11px] text-slate-400 leading-snug">
                Une page A4 porte <b>deux bandes identiques</b> : la feuille se coupe au milieu, une demi-feuille par athlète.
                L’athlète colorie au feutre (case pleine ou simple croix, noir ou rouge foncé) son numéro, le temps du WOD
                s’il est imprimé, puis pour chaque exercice le niveau atteint (N1..N4) et le total de NO REP (0 à 9) —
                <b>une seule case par colonne</b>. Le total de répétitions (0 à 199) s’<b>écrit</b> au feutre noir dans
                trois grandes cases (défaut) ou se coche, au choix ci-dessous. À la tablette, il cadre UNE bande (bien
                remplie dans l’image, les 4 coins visibles) et touche <b>« 📷 Scanner ma fiche papier »</b> : la caméra
                enregistre tous les exercices d’un coup et lui fait confirmer les chiffres douteux.
            </p>
            <p class="text-[11px] font-black uppercase text-slate-400">Exercices de la leçon (2 à 4)</p>
            <div class="space-y-1">${choix}</div>
            <p class="text-[10px] text-slate-400">Ordre imprimé : ${echapper(ordre || '—')}</p>
            <p class="text-[11px] font-black uppercase text-slate-400">Total des répétitions (REP)</p>
            <label class="flex items-start gap-2 text-[11px] font-bold text-slate-200">
                <input type="radio" name="ct-fiche-reps" ${ecrit ? 'checked' : ''} onchange="window.ctFicheReps('ecrit')" class="mt-0.5 accent-indigo-500">
                <span><b>Écrits au feutre noir</b> (recommandé) — 3 cases de 10 mm par exercice (centaines 0-1, dizaines,
                unités) + une bande « MES CHIFFRES » de 10 cases en bas de bande : l’élève y repasse une fois les modèles
                gris <b>0 barré · 1 à crochet · 7 barré</b> — ses propres tracés servent de référence à la lecture, même
                sans réseau. Cadres et modèles sont imprimés en gris clair : seul le feutre noir est lu.</span>
            </label>
            <label class="flex items-start gap-2 text-[11px] font-bold text-slate-200">
                <input type="radio" name="ct-fiche-reps" ${ecrit ? '' : 'checked'} onchange="window.ctFicheReps('cases')" class="mt-0.5 accent-indigo-500">
                <span><b>À cocher</b> — colonnes de cases 0..9 (centaines, dizaines, unités), format d’origine : aucune
                écriture, mais 22 cases à cocher par exercice.</span>
            </label>
            <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300">
                <input type="checkbox" id="ct-fiche-temps" ${temps ? 'checked' : ''} onchange="window.ctFicheTemps(this.checked)" class="accent-indigo-500">
                Imprimer le temps (minutes + secondes)
            </label>
            <label class="flex items-center gap-2 text-[11px] font-bold text-slate-300">
                <input type="checkbox" id="ct-fiche-libelles" checked class="accent-indigo-500">
                Imprimer les libellés des mouvements
            </label>
            <button onclick="window.ctImprimerFiche()" class="w-full bg-indigo-600 py-3 rounded-2xl font-black text-white text-sm active:scale-95">🖨 Imprimer la fiche (1 A4 = 2 athlètes)</button>
            <p class="text-[10px] text-slate-500">Aperçu puis impression A4 (100 % ou « ajuster à la page » : les marqueurs de coin servent de repère) — <b>couleur recommandée</b> : le gris clair des cases REP écrites doit sortir pâle. Réimprime la fiche si tu changes les exercices de la leçon ou le mode des REP.</p>
        </div>`;
}

// ============================================================
// MUTATIONS DE CONFIG (autosave sur Firebase)
// ============================================================
function trouverMouvement(id) {
    return mouvements().find(f => f.id === id);
}

function persisterConfig() {
    if (currentClasse) setContratsConfig(currentClasse, config);
}

window.ctModifMouvement = (id, champ, valeur) => {
    const f = trouverMouvement(id);
    if (!f) return;
    f[champ] = String(valeur ?? '');
    persisterConfig();
};

window.ctModifNoRep = (id, valeur) => {
    const f = trouverMouvement(id);
    if (!f) return;
    f.noRep = String(valeur ?? '').split('\n').map(s => s.trim()).filter(Boolean);
    persisterConfig();
};

window.ctModifNiveau = (id, rang, champ, valeur) => {
    const f = trouverMouvement(id);
    if (!f) return;
    const n = (f.niveaux || []).find(x => parseInt(x.rang, 10) === rang);
    if (!n) return;
    if (champ === 'videos') n.videos = String(valeur ?? '').split('\n').map(s => s.trim()).filter(Boolean);
    else n[champ] = String(valeur ?? '');
    persisterConfig();
};

window.ctModifPalier = (roleId, rang, valeur) => {
    const role = roleParId(roleId);
    const c = (role.contrats || [])[0];
    if (!c) return;
    const n = (c.niveaux || []).find(x => parseInt(x.rang, 10) === rang);
    if (n) {
        n.detail = String(valeur ?? '');
        persisterConfig();
    }
};

window.ctModifPalierConsigne = (roleId, valeur) => {
    const role = roleParId(roleId);
    const c = (role.contrats || [])[0];
    if (c) {
        c.consigne = String(valeur ?? '');
        persisterConfig();
    }
};

window.ctMouvementSuppr = (id) => {
    const f = trouverMouvement(id);
    if (!f) return;
    if (!confirm(`Supprimer le mouvement « ${f.label} » ?`)) return;
    const role = roleParId('athlete');
    role.contrats = role.contrats.filter(c => c.id !== id);
    persisterConfig();
    render();
};

window.ctAjouterMouvement = () => {
    const role = roleParId('athlete');
    role.contrats.push(nouveauMouvementDefaut());
    persisterConfig();
    render();
};

// ============================================================
// IMPRESSION DE LA FICHE — APERÇU DANS LA PAGE (pas de fenêtre surgissante)
// ============================================================
// En plein écran / « application installée » sur iPad, window.open() est peu
// fiable (et sans barre de navigateur on ne revient pas de la fenêtre ouverte).
// L'aperçu s'ouvre donc DANS la page, dans un calque, avec juste
// « 🖨 Imprimer » et « ✕ Fermer ». Une feuille de style @media print masque
// tout le reste de la page : seule la fiche part à l'imprimante.
function fermerApercuImpression() {
    const overlay = document.getElementById('ct-apercu-impression');
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    const style = document.getElementById('ct-style-impression');
    if (style) style.remove();
}

function ouvrirApercuImpression(pages, titre) {
    fermerApercuImpression();

    const style = document.createElement('style');
    style.id = 'ct-style-impression';
    style.textContent = `
        @page { size: A4 portrait; margin: 0; }
        #ct-apercu-impression .ct-apercu-page svg { display: block; width: 100%; height: auto; }
        @media print {
            body > *:not(#ct-apercu-impression) { display: none !important; }
            #ct-apercu-impression { position: static !important; inset: auto !important; background: #ffffff !important; display: block !important; padding: 0 !important; overflow: visible !important; }
            #ct-apercu-impression .ct-apercu-barre { display: none !important; }
            #ct-apercu-impression .ct-apercu-page { width: 210mm !important; height: 297mm !important; margin: 0 !important; box-shadow: none !important; page-break-after: always; break-after: page; }
            #ct-apercu-impression .ct-apercu-page:last-child { page-break-after: auto; break-after: auto; }
            #ct-apercu-impression .ct-apercu-page svg { width: 210mm !important; height: 297mm !important; }
        }`;
    document.head.appendChild(style);

    const overlay = document.createElement('div');
    overlay.id = 'ct-apercu-impression';
    overlay.setAttribute('style',
        'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.96);overflow:auto;padding:12px;'
        + 'display:flex;flex-direction:column;gap:12px;align-items:center');
    overlay.innerHTML = `
        <div class="ct-apercu-barre" style="width:100%;max-width:210mm;display:flex;gap:8px;align-items:center">
            <button type="button" onclick="window.ctLancerImpression()"
                    style="flex:1;background:#4f46e5;color:#ffffff;border:none;border-radius:14px;padding:14px;font-weight:900;font-size:15px;cursor:pointer">🖨 Imprimer</button>
            <button type="button" onclick="window.ctFermerApercu()"
                    style="background:rgba(255,255,255,0.15);color:#ffffff;border:none;border-radius:14px;padding:14px 18px;font-weight:900;font-size:14px;cursor:pointer">✕ Fermer</button>
        </div>
        <p class="ct-apercu-barre" style="margin:0;max-width:210mm;width:100%;text-align:center;color:#cbd5e1;font-size:12px;font-weight:700">
            ${echapper(titre || 'Aperçu')} — ${pages.length} page${pages.length > 1 ? 's' : ''} A4.
        </p>
        ${pages.map(svg => `<div class="ct-apercu-page" style="width:100%;max-width:210mm;background:#ffffff;box-shadow:0 6px 24px rgba(0,0,0,0.35)">${svg}</div>`).join('')}
    `;
    document.body.appendChild(overlay);
}

window.ctLancerImpression = () => {
    try { window.print(); } catch (e) { console.warn('[Cross-training] Impression impossible', e); }
};
window.ctFermerApercu = () => fermerApercuImpression();

// Exercices retenus pour la fiche de la leçon (2 à 4). L'ordre de la maquette
// est conservé : « EX n » reste stable d'une impression à l'autre.
window.ctFicheExercice = (id, coche) => {
    if (!config.fiche) config.fiche = { exercices: [], temps: true, reps: 'ecrit' };
    const courants = Array.isArray(config.fiche.exercices) ? config.fiche.exercices.slice() : [];
    let suivants = coche
        ? (courants.includes(id) ? courants : courants.concat([id]))
        : courants.filter(x => x !== id);
    if (suivants.length < 2) suivants = courants; // au moins deux exercices
    const ordre = mouvements().map(m => m.id);
    config.fiche.exercices = ordre.filter(x => suivants.includes(x)).slice(0, NB_EXERCICES_FICHE);
    persisterConfig();
    render();
};

window.ctFicheTemps = (actif) => {
    if (!config.fiche) config.fiche = { exercices: [], temps: true, reps: 'ecrit' };
    config.fiche.temps = !!actif;
    persisterConfig();
    render();
};

// Mode du champ REP : 'ecrit' (3 cases manuscrites + bande de référence) ou
// 'cases' (centaines / dizaines / unités à cocher). La fiche et le kiosk
// lisent le même mode : réimprimer la fiche après le changement.
window.ctFicheReps = (mode) => {
    if (!config.fiche) config.fiche = { exercices: [], temps: true, reps: 'ecrit' };
    config.fiche.reps = mode === 'cases' ? 'cases' : 'ecrit';
    persisterConfig();
    render();
};

// Aperçu d'impression de la fiche : UNE page A4 portant deux bandes identiques
// (une par athlète) — la feuille se coupe au milieu. Aucun publipostage : le
// numéro de l'élève se coche sur la fiche.
window.ctImprimerFiche = () => {
    const caseLibelles = document.getElementById('ct-fiche-libelles');
    const libelles = !caseLibelles || caseLibelles.checked;
    const svg = genererFicheSvg({ config, libelles });
    ouvrirApercuImpression([svg], 'Fiche Cross Training — 1 A4 = 2 athlètes (à couper en deux)');
};

// ============================================================
// ENREGISTREMENT DANS LE HUB EPS-ARENA (maitre.html / eleve.html)
// ============================================================
export function registerCrossTrainingModule() {
    return {
        id: 'cross-training',
        label: '🏋️ Cross Training',
        icon: '🏋️',
        initProf: initContratsProf,
        initKiosk: (classe) => import('./cross-training-kiosk.js').then(m => m.initContratsKiosk(classe)),
        transmettre: (classe) => window.ctTransmettre(classe, { silencieux: true }),
        cleanup: cleanupContratsProf,
        isDefault: false
    };
}

registerModule(registerCrossTrainingModule());




