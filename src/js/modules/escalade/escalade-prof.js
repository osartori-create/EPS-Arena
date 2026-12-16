// src/js/modules/escalade/escalade-prof.js
// Module professeur pour l’Escalade (classique et Bloc Contest)

import { getEtab, db, ref, onValue } from '../../core/firebase-service.js';
import { resoudreEleveParCode } from '../../core/live-engine.js';

import {
    initBlocProf,
    cleanupBlocProf,
    transmettreConfigBloc
} from './escalade-prof-blocs.js';
import { initSuiviProf, cleanupSuiviProf } from './escalade-voies-prof.js';
import { initContratsProf, cleanupContratsProf } from './escalade-contrats-prof.js';
import {
    listenCordees,
    cordeesListe,
    ajouterCodeCordee,
    retirerCodeCordee,
    enregistrerCordeeClasse,
    dissoudreCordee,
    viderCordeesClasse,
    codeMontee
} from './escalade-cordees.js';

import { registerModule, getModule } from '../registry.js';

// ============================================================
// SÉLECTEUR DE MODE ESCALADE (Classique / Bloc Contest)
// ============================================================
let escaladeMode = 'classic';

function getEscaladeModeKey() {
    const cl = document.getElementById('selectClasse')?.value || 'default';
    return `eps_arena_escalade_mode_${cl}`;
}

// Sous-modules escalade activables simultanément (kiosk multi-ateliers).
const SOUS_MODULES_ESCALADE = [
    { id: 'contrats', label: 'Contrats (évaluation par contrats)' },
    { id: 'suivi', label: 'Suivi des réalisations' },
    { id: 'bloc', label: 'Bloc Contest' },
    { id: 'classique', label: 'Escalade classique' }
];

// Courte description affichée quand on clique sur un bouton de mode (vue de configuration).
const DESCRIPTIONS_MODULES = {
    classic: 'Cordées et voies : les élèves composent leurs cordées au kiosk (2 à 4 grimpeurs), puis enregistrent leurs montées (hauteur, cotation, points).',
    bloc: 'Défis de blocs notés (score + décote) avec classement par équipe.',
    suivi: 'Tableau de suivi des montées et de la progression de chaque élève, par secteur et voie.',
    contrats: 'Évaluation par contrats (grimpeur, dégaines, erreurs) validés au fil de la séance/séquence.'
};

function getSousModulesKey() {
    const cl = document.getElementById('selectClasse')?.value || 'default';
    return `eps_arena_escalade_sous_modules_${cl}`;
}

function getSousModulesActifs() {
    const saved = JSON.parse(localStorage.getItem(getSousModulesKey()) || 'null');
    return (Array.isArray(saved) && saved.length) ? saved : ['classique'];
}

function setSousModulesActifs(liste) {
    localStorage.setItem(getSousModulesKey(), JSON.stringify(liste));
}

export function initEscaladeModeSelector() {
    const escView = document.getElementById('viewEscaladeSettings');
    if (!escView) {
        console.warn('[Escalade] viewEscaladeSettings introuvable');
        return;
    }
    // Éviter les doublons
    if (document.getElementById('escalade-mode-selector')) {
        // S'assurer qu'il est visible
        const selector = document.getElementById('escalade-mode-selector');
        selector.style.display = 'flex';
        return;
    }
    
    const selector = document.createElement('div');
    selector.id = 'escalade-mode-selector';
    selector.className = 'flex flex-wrap gap-2 mb-4 bg-slate-800 p-3 rounded-2xl border border-slate-700';
    selector.innerHTML = `
        <div class="w-full text-xs font-black uppercase tracking-wider text-slate-400">① Vue de configuration</div>
        <button id="escalade-mode-classic" class="px-4 py-2 rounded-xl font-black text-xs uppercase bg-blue-600 text-white">🧗 Escalade classique</button>
        <button id="escalade-mode-bloc" class="px-4 py-2 rounded-xl font-black text-xs uppercase bg-slate-700 text-slate-300">🧗 Bloc Contest</button>
        <button id="escalade-mode-suivi" class="px-4 py-2 rounded-xl font-black text-xs uppercase bg-slate-700 text-slate-300">🏔️ Suivi des réalisations</button>
        <button id="escalade-mode-contrats" class="px-4 py-2 rounded-xl font-black text-xs uppercase bg-slate-700 text-slate-300">⛰️ Contrats</button>
        <div id="escalade-mode-description" class="w-full text-xs text-slate-300 bg-slate-900/70 border border-slate-700 p-2 rounded-lg leading-snug"></div>
    `;
    // Insérer en haut de la vue
    escView.prepend(selector);
    
    document.getElementById('escalade-mode-classic').addEventListener('click', () => {
        setEscaladeMode('classic');
    });
    document.getElementById('escalade-mode-bloc').addEventListener('click', () => {
        setEscaladeMode('bloc');
    });
    document.getElementById('escalade-mode-suivi').addEventListener('click', () => {
        setEscaladeMode('suivi');
    });
    document.getElementById('escalade-mode-contrats').addEventListener('click', () => {
        setEscaladeMode('contrats');
    });

    // Sélecteur des sous-modules actifs (multi-ateliers kiosk).
    const smRow = document.createElement('div');
    smRow.className = 'w-full mt-2 pt-2 border-t border-slate-700 flex flex-wrap items-center gap-3 text-xs';
    let smHtml = '<span class="w-full text-xs font-black uppercase tracking-wider text-slate-400">② Ateliers sur les iPads — en mode Contrats/Suivi/Bloc, « Transmettre » envoie uniquement la vue affichée ; en classique, les cases cochées</span>';
    SOUS_MODULES_ESCALADE.forEach(sm => {
        smHtml += `<label class="flex items-center gap-1 text-slate-300 font-bold cursor-pointer"><input type="checkbox" class="sm-check" data-sm="${sm.id}"> ${sm.label}</label>`;
    });
    smRow.innerHTML = smHtml;
    selector.appendChild(smRow);

    const actifs = getSousModulesActifs();
    smRow.querySelectorAll('.sm-check').forEach(cb => {
        cb.checked = actifs.includes(cb.dataset.sm);
        cb.addEventListener('change', () => {
            const liste = [...smRow.querySelectorAll('.sm-check:checked')].map(x => x.dataset.sm);
            setSousModulesActifs(liste);
        });
    });

    // Restaurer le mode sauvegardé (par classe), sinon classique.
    const saved = localStorage.getItem(getEscaladeModeKey());
    setEscaladeMode(saved === 'bloc' || saved === 'suivi' || saved === 'contrats' ? saved : 'classic');
}

function setEscaladeMode(mode) {
    escaladeMode = mode;
    localStorage.setItem(getEscaladeModeKey(), mode);

    const escView = document.getElementById('viewEscaladeSettings');
    const classicEl = document.getElementById('escalade-classic-block');
    let blocEl = document.getElementById('bloc-prof-container');
    let suiviEl = document.getElementById('suivi-prof-container');
    let contratsEl = document.getElementById('contrats-prof-container');

    const btnClassic = document.getElementById('escalade-mode-classic');
    const btnBloc = document.getElementById('escalade-mode-bloc');
    const btnSuivi = document.getElementById('escalade-mode-suivi');
    const btnContrats = document.getElementById('escalade-mode-contrats');

    const clsOn = 'px-4 py-2 rounded-xl font-black text-xs uppercase bg-blue-600 text-white';
    const clsOff = 'px-4 py-2 rounded-xl font-black text-xs uppercase bg-slate-700 text-slate-300';

    // Masquer / afficher les contenus selon le mode.
    if (classicEl) classicEl.style.display = (mode === 'classic') ? '' : 'none';
    if (blocEl) blocEl.style.display = (mode === 'bloc') ? '' : 'none';
    if (suiviEl) suiviEl.style.display = (mode === 'suivi') ? '' : 'none';
    if (contratsEl) contratsEl.style.display = (mode === 'contrats') ? '' : 'none';

    if (btnClassic) btnClassic.className = (mode === 'classic') ? clsOn : clsOff;
    if (btnBloc) btnBloc.className = (mode === 'bloc') ? clsOn : clsOff;
    if (btnSuivi) btnSuivi.className = (mode === 'suivi') ? clsOn : clsOff;
    if (btnContrats) btnContrats.className = (mode === 'contrats') ? clsOn : clsOff;

    const descEl = document.getElementById('escalade-mode-description');
    if (descEl) descEl.textContent = DESCRIPTIONS_MODULES[mode] || '';

    const activeClasse = document.getElementById('selectClasse') ? document.getElementById('selectClasse').value : '';

    if (mode === 'classic') {
        initCordeesEscalade(activeClasse);
        initClassicSuivi(activeClasse);
    } else if (mode === 'bloc') {
        if (!blocEl && escView) {
            blocEl = document.createElement('div');
            blocEl.id = 'bloc-prof-container';
            blocEl.className = 'space-y-4 mt-6';
            escView.appendChild(blocEl);
        }
        if (blocEl) blocEl.style.display = '';
        if (activeClasse) initBlocProf(activeClasse);
        else if (blocEl) blocEl.innerHTML = '<p class="text-slate-500">Sélectionnez une classe.</p>';
    } else if (mode === 'suivi') {
        if (activeClasse) initSuiviProf(activeClasse);
        else if (suiviEl) suiviEl.innerHTML = '<p class="text-slate-500">Sélectionnez une classe.</p>';
    } else if (mode === 'contrats') {
        if (activeClasse) initContratsProf(activeClasse);
        else if (contratsEl) contratsEl.innerHTML = '<p class="text-slate-500">Sélectionnez une classe.</p>';
    }

    // Émettre un événement pour que activities.js mette à jour currentDiscipline
    window.dispatchEvent(new CustomEvent('escalade-mode-changed', {
        detail: { mode: escaladeMode }
    }));
}

// ============================================================
// FONCTIONS D’INITIALISATION
// ============================================================

export function initProf(classe) {
    // Forcer la création du sélecteur
    initEscaladeModeSelector();
    // Si la classe est fournie et qu'on est en mode Bloc Contest, initialiser
    if (classe && escaladeMode === 'bloc') {
        const blocContainer = document.getElementById('bloc-prof-container');
        if (blocContainer) {
            blocContainer.style.display = '';
            initBlocProf(classe);
        }
    } else if (classe) {
        // Mode classique
        // On s'assure que le conteneur classique est visible
        const classicContainer = document.getElementById('escalade-classic-block');
        if (classicContainer) classicContainer.style.display = '';
        initCordeesEscalade(classe);
        initClassicSuivi(classe);
    }
}

export function initKiosk(classe, code) {
    console.log('[Escalade] Kiosk init pour', classe, code);
}

// ============================================================
// TRANSMISSION FIREBASE
// ============================================================

export async function transmettre(classe) {
    // Bouton global « 📡 Publier la classe » (onglet Activités, en haut de
    // page) : contextuel.
    // - En mode Contrats / Suivi / Bloc (vue de configuration ①), on transmet
    //   uniquement l'atelier affiché (l'utilisateur voit ce qu'il transmet).
    // - En mode classique, on transmet les ateliers cochés dans ② (multi-ateliers).
    let sousModules;
    if (escaladeMode === 'contrats' || escaladeMode === 'suivi' || escaladeMode === 'bloc') {
        sousModules = [escaladeMode];
    } else {
        sousModules = getSousModulesActifs();
    }
    if (!sousModules.length) return alert('Coche au moins un atelier à transmettre.');
    if (!classe) return alert('Sélectionnez une classe.');

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const baseProf = `${getEtab()}/profs/${profCode}`;
    const { ref, set, db } = await import('../../core/firebase-service.js');

    const erreurs = [];

    // 1. Transmettre la config de chaque sous-module actif.
    for (const sm of sousModules) {
        try {
            if (sm === 'contrats') {
                if (window.contratsTransmettre) await window.contratsTransmettre(classe, { silencieux: true });
            } else if (sm === 'suivi') {
                if (window.suiviTransmettre) await window.suiviTransmettre(classe, { silencieux: true });
            } else if (sm === 'bloc') {
                await transmettreConfigBloc(classe, { silencieux: true });
            } else if (sm === 'classique') {
                await transmettreClassique(classe, baseProf, ref, set, db);
            }
        } catch (err) {
            console.warn('[Escalade] Erreur transmission sous-module', sm, err);
            erreurs.push(sm);
        }
    }

    // 2. Activer le côté kiosk.
    //    - Plusieurs sous-modules : le kiosk affiche le choix de l'atelier.
    //    - Un seul sous-module : on écrit l'activité correspondante (tableau ci-dessous).
    //    - On écrase toujours la config racine pour éviter une config résiduelle.
    //      (une ancienne config multi-ateliers ferait apparaître des ateliers fantômes).
    const reussis = sousModules.filter(sm => !erreurs.includes(sm));
    if (reussis.length === 0) {
        return alert(`❌ Aucun atelier n'a pu être transmis (${erreurs.join(', ')}).`);
    }
    const labelDe = (id) => (SOUS_MODULES_ESCALADE.find(s => s.id === id) || {}).label || id;
    if (reussis.length > 1) {
        await set(ref(db, `${baseProf}/${classe}/config`), { activite: 'escalade', sousModules: reussis });
    } else {
        const ACTIVITE_PAR_MODULE = { contrats: 'escalade-contrats', suivi: 'escalade-suivi', bloc: 'bloccontest', classique: 'escalade' };
        await set(ref(db, `${baseProf}/${classe}/config`), { activite: ACTIVITE_PAR_MODULE[reussis[0]] || 'escalade' });
    }
    await set(ref(db, `${baseProf}/active_classes/${classe}`), true);
    const labels = reussis.map(labelDe);
    if (erreurs.length) {
        alert(`⚠️ Activé : ${labels.join(', ')} — erreur(s) sur : ${erreurs.join(', ')}.`);
    } else {
        alert(`✅ Atelier(s) activé(s) pour les iPads : ${labels.join(', ')}.`);
    }
}

// Transmet l'activité escalade classique : uniquement la liste des codes
// personnels qui alimente le pavé du kiosk.
// Les CORDÉES ne sont pas transmises : elles se composent au kiosk et vivent
// dans /escalade/groupees (nœud séparé, temps réel — cf. escalade-cordees.js).
async function transmettreClassique(classe, baseProf, ref, set, db) {
    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${classe}`) || '[]');
    const codes = eleves
        .map(e => (e && e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval).trim() : '')
        .filter(Boolean);

    if (!codes.length) {
        // Sans codes personnels, le pavé du kiosk n'aurait aucune touche.
        throw new Error('aucun code personnel (renseigne-les dans Carnet > Élèves)');
    }

    await set(ref(db, `${baseProf}/${classe}/escalade/config`), { activite: 'escalade', codes });
}

// ============================================================
// CORDÉES COMPOSÉES PAR LES ÉLÈVES (vue professeur, temps réel)
// ============================================================
let cordeesClasse = '';
let cordeesData = {};
let cordeesListener = null;

// Annuaire LOCAL code -> « Prénom NOM ». Aucun nom ne part dans Firebase.
function nomsParCode(classe) {
    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${classe}`) || '[]');
    const map = {};
    eleves.forEach(e => {
        if (!e) return;
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval).trim() : '';
        if (!code) return;
        map[code] = `${e.prenom || ''} ${e.nom || ''}`.trim() || code;
    });
    return map;
}

export function cleanupCordeesEscalade() {
    if (cordeesListener) { cordeesListener(); cordeesListener = null; }
    cordeesClasse = '';
    cordeesData = {};
}

// Abonnement temps réel : toute composition / correction apparaît aussitôt.
export function initCordeesEscalade(classe) {
    const cl = classe || document.getElementById('selectClasse')?.value || '';
    if (!cl) {
        const c = document.getElementById('escaladeCordeesProf');
        if (c) c.innerHTML = '<p class="text-slate-500 text-xs">Sélectionnez une classe.</p>';
        return;
    }
    if (cordeesClasse === cl && cordeesListener) {
        afficherCordees();
        return;
    }

    cleanupCordeesEscalade();
    cordeesClasse = cl;
    cordeesListener = listenCordees(cl, (data) => {
        cordeesData = data || {};
        afficherCordees();
    });
    afficherCordees();
}

function afficherCordees() {
    const container = document.getElementById('escaladeCordeesProf');
    if (!container) return;

    const liste = cordeesListe(cordeesData);
    if (!liste.length) {
        container.innerHTML = `<div class="bg-slate-900 p-4 rounded-2xl border border-dashed border-slate-600">
            <p class="text-xs text-slate-400 font-bold">Aucune cordée pour l'instant.</p>
            <p class="text-[11px] text-slate-500 mt-1">Les élèves composent les leurs au kiosk : ils saisissent leur code personnel puis celui de 1 à 3 camarades (2 à 4 grimpeurs). Ils peuvent ensuite modifier leur cordée (bouton « ✏️ Ma cordée »).</p>
        </div>`;
        return;
    }

    const noms = nomsParCode(cordeesClasse);
    container.innerHTML = liste.map(c => {
        const membres = c.codes.map(code => {
            const nom = noms[code] || '';
            return `<div class="flex items-center gap-2 bg-slate-900 rounded-lg px-2 py-1 border border-slate-700">
                <span class="font-black text-white text-xs">${code}</span>
                ${nom ? `<span class="text-[11px] font-bold text-slate-400 truncate flex-1">${nom}</span>` : '<span class="flex-1"></span>'}
                <button onclick="window.escaladeProfRetirerMembre('${c.id}','${code}')" title="Retirer de la cordée"
                    class="bg-red-950 text-red-300 px-1.5 rounded text-[10px] font-black border border-red-800 active:scale-95">✖</button>
            </div>`;
        }).join('');

        return `<div class="bg-slate-800 p-3 rounded-2xl border-2 border-slate-700 space-y-2" style="border-left:6px solid ${c.couleur || '#64748b'}">
            <div class="flex items-center gap-2">
                <span class="inline-block w-3 h-3 rounded-full" style="background:${c.couleur || '#64748b'}"></span>
                <span class="font-black text-white text-sm">${c.label}</span>
                <span class="text-[10px] font-bold text-slate-400 uppercase">${c.codes.length} grimpeur(s)</span>
                <button onclick="window.escaladeProfSupprimerCordee('${c.id}')" title="Dissoudre la cordée"
                    class="ml-auto bg-red-950 text-red-300 px-2 py-1 rounded-lg text-[11px] font-black border border-red-800 active:scale-95">🗑️</button>
            </div>
            <div class="space-y-1">${membres}</div>
            <div class="flex gap-1">
                <input id="escalade-prof-add-${c.id}" type="text" inputmode="numeric" maxlength="4" placeholder="Code"
                    class="w-20 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1 text-xs font-black text-white text-center">
                <button onclick="window.escaladeProfAjouterMembre('${c.id}')"
                    class="flex-1 bg-blue-600 py-1 rounded-lg text-[11px] font-black text-white active:scale-95">＋ Ajouter</button>
            </div>
        </div>`;
    }).join('');
}

// Retire un élève ; il ne resterait qu'un grimpeur -> la cordée est dissoute
// (une cordée d'escalade compte au minimum 2 personnes).
window.escaladeProfRetirerMembre = async function (id, code) {
    if (!cordeesClasse) return;
    const cordee = cordeesListe(cordeesData).find(c => c.id === id);
    if (!cordee) return;

    if (cordee.codes.length <= 2) {
        if (!confirm(`${cordee.label} ne compterait plus qu'un grimpeur : dissoudre la cordée ?`)) return;
        const suivant = { ...cordeesData, groupes: { ...(cordeesData.groupes || {}) } };
        delete suivant.groupes[id];
        cordeesData = suivant;
        afficherCordees();
        try { await dissoudreCordee(cordeesClasse, id); } catch (err) { console.error('[escalade] Dissolution impossible :', err); }
        return;
    }

    const suivant = retirerCodeCordee(cordeesData, id, code);
    cordeesData = suivant;
    afficherCordees();
    try { await enregistrerCordeeClasse(cordeesClasse, id, suivant.groupes[id]); } catch (err) { console.error('[escalade] Retrait impossible :', err); }
};

window.escaladeProfAjouterMembre = async function (id) {
    const input = document.getElementById(`escalade-prof-add-${id}`);
    const code = (input && input.value ? input.value : '').trim();
    if (!code) return;

    const resultat = ajouterCodeCordee(cordeesData, id, code);
    if (resultat.erreur) { alert(resultat.erreur); return; }

    cordeesData = resultat.data;
    afficherCordees();
    try { await enregistrerCordeeClasse(cordeesClasse, id, resultat.data.groupes[id]); } catch (err) { console.error('[escalade] Ajout impossible :', err); }
};

window.escaladeProfSupprimerCordee = async function (id) {
    if (!cordeesClasse) return;
    const cordee = cordeesListe(cordeesData).find(c => c.id === id);
    if (!cordee) return;
    if (!confirm(`Dissoudre ${cordee.label} ? Les ${cordee.codes.length} grimpeurs devront recomposer une cordée au kiosk.`)) return;

    const suivant = { ...cordeesData, groupes: { ...(cordeesData.groupes || {}) } };
    delete suivant.groupes[id];
    cordeesData = suivant;
    afficherCordees();
    try { await dissoudreCordee(cordeesClasse, id); } catch (err) { console.error('[escalade] Dissolution impossible :', err); }
};

window.escaladeProfViderCordees = async function () {
    const cl = cordeesClasse || document.getElementById('selectClasse')?.value || '';
    if (!cl) return alert('Sélectionnez une classe.');
    if (!confirm(`Effacer TOUTES les cordées de ${cl} ?\nLes élèves devront les recomposer au kiosk.`)) return;

    cordeesData = {};
    afficherCordees();
    try { await viderCordeesClasse(cl); } catch (err) { console.error('[escalade] Effacement impossible :', err); }
};

// ============================================================
// LIVE / TV
// ============================================================

export function renderLive(classe) {
    import('./escalade-live.js').then(module => {
        const data = window.lastLiveData || {};
        module.renderEscaladeLive(data);
    }).catch(err => console.error('Erreur Live Escalade :', err));
}

export function renderTV(classe) {
    import('./escalade-tv-ui.js').then(module => {
        module.renderEscaladeTV();
    }).catch(err => console.error('Erreur TV Escalade :', err));
}

// ============================================================
// SUIVI DES MONTÉES (escalade classique)
// ============================================================
let classicSuiviUnsub = null;
let classicSuiviClasse = '';

export function initClassicSuivi(classe) {
    const cl = classe || document.getElementById('selectClasse')?.value || '';
    if (!cl) {
        const c = document.getElementById('escaladeClassicSuivi');
        if (c) c.innerHTML = '<p class="text-xs text-slate-400">Sélectionnez une classe.</p>';
        return;
    }
    if (classicSuiviClasse === cl && classicSuiviUnsub) return;
    if (classicSuiviUnsub) { classicSuiviUnsub(); classicSuiviUnsub = null; }
    classicSuiviClasse = cl;

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const monteesRef = ref(db, `${getEtab()}/profs/${profCode}/${cl}/escalade/montees`);
    classicSuiviUnsub = onValue(monteesRef, (snap) => {
        renderClassicSuivi(cl, snap.val() || {});
    });
}

function cleanupClassicSuivi() {
    if (classicSuiviUnsub) { classicSuiviUnsub(); classicSuiviUnsub = null; }
    classicSuiviClasse = '';
}

async function renderClassicSuivi(classe, montees) {
    const container = document.getElementById('escaladeClassicSuivi');
    if (!container) return;

    const entrees = Object.values(montees).filter(Boolean);
    if (entrees.length === 0) {
        container.innerHTML = '<p class="text-xs text-slate-400">Aucune montée pour l\'instant.</p>';
        return;
    }

    const parCode = {};
    entrees.forEach(m => {
        const code = codeMontee(m);
        if (!code) return;
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push(m);
    });

    const lignes = [];
    for (const [code, ms] of Object.entries(parCode)) {
        const info = await resoudreEleveParCode(classe, code);
        const totalPoints = ms.reduce((s, m) => s + (Number(m.points) || 0), 0);
        const hauteurMax = Math.max(...ms.map(m => Number(m.hauteur) || 0));
        const tops = ms.filter(m => (m.reussie === true) || (Number(m.hauteur) >= 9)).length;
        const cotationMax = ms.map(m => String(m.cotation || '')).filter(Boolean).sort().pop() || '—';
        const cordee = ms.map(m => String(m.groupe || '')).filter(Boolean)[0] || '—';
        lignes.push({ code, nom: info.nom, cordee, nbMontees: ms.length, tops, totalPoints, hauteurMax, cotationMax });
    }
    lignes.sort((a, b) => b.totalPoints - a.totalPoints || a.nom.localeCompare(b.nom, 'fr'));

    const rows = lignes.map(l => `
        <tr class="border-t border-slate-700 hover:bg-slate-800/50">
            <td class="p-2 font-bold text-white whitespace-nowrap">${l.nom}</td>
            <td class="p-2 text-center text-xs text-slate-400">${l.code}</td>
            <td class="p-2 text-center text-xs text-slate-300">${l.cordee}</td>
            <td class="p-2 text-center font-black text-white">${l.nbMontees}</td>
            <td class="p-2 text-center font-black text-emerald-400">${l.tops}</td>
            <td class="p-2 text-center font-black text-yellow-400">${l.totalPoints.toFixed(1)}</td>
            <td class="p-2 text-center font-black text-blue-400">${l.cotationMax}</td>
            <td class="p-2 text-center font-black text-white">${l.hauteurMax}m</td>
        </tr>`).join('');

    container.innerHTML = `
        <table class="w-full text-xs border-collapse">
            <thead>
                <tr class="text-slate-400 uppercase text-[10px]">
                    <th class="p-2 text-left">Élève</th>
                    <th class="p-2 text-center">N°</th>
                    <th class="p-2 text-center">Cordée</th>
                    <th class="p-2 text-center">Montées</th>
                    <th class="p-2 text-center">Tops</th>
                    <th class="p-2 text-center">Points</th>
                    <th class="p-2 text-center">Cotation max</th>
                    <th class="p-2 text-center">Hauteur max</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>`;
}

// ============================================================
// ALIAS POUR COMPATIBILITÉ AVEC activities.js
// ============================================================
export const generateEscaladeTeams = null; // plus de génération automatique : les cordées se composent au kiosk
export const initEscaladeProf = initProf;
export const transmettreEscalade = transmettre;

// ============================================================
// EXPOSITION DES FONCTIONS GLOBALES (compatibilité HTML)
// ============================================================

window.initCordeesEscalade = initCordeesEscalade;
window.transmettreConfigBloc = transmettreConfigBloc;

// ============================================================
// ENREGISTREMENT EXPLICITE DU MODULE
// ============================================================
export function registerEscaladeModule() {
    registerModule({
        id: 'escalade',
        label: '🧗 Escalade',
        icon: '🧗',
        initProf,
        initKiosk,
        transmettre,
        renderLive,
        renderTV,
        isDefault: false,
        cleanup: () => {
            cleanupBlocProf();
            cleanupSuiviProf();
            cleanupContratsProf();
            cleanupCordeesEscalade();
            cleanupClassicSuivi();
            console.log('[Escalade] Nettoyage effectué');
        }
    });
    console.log('✅ Module escalade enregistré (appel explicite)');
}

// Appel automatique au chargement (pour compatibilité avec l'import)
registerEscaladeModule();

// ============================================================
// EXPORT PAR DÉFAUT
// ============================================================

export default {
    id: 'escalade',
    label: '🧗 Escalade',
    initProf,
    initKiosk,
    transmettre,
    renderLive,
    renderTV,
    registerEscaladeModule
};