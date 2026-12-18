// src/js/ui/prof/activities.js
// ─── Modules CO ─────────────────────────────────────────────
import { getEtab } from '../../core/firebase-service.js';
import { populateReserveWithStudents, exportCOConfig, importCOConfig } from '../../modules/co/co-interface.js';
import { renderCircuits, getCircuits, addCircuit as addCircuitCO, editCircuit as editCircuitCO, delCircuit } from '../../modules/co/circuit-manager.js';

// ─── Modules Escalade ───────────────────────────────────────
// (les cordées se composent au kiosk : plus d'interface de glisser-déposer)
import { initBlocProf } from '../../modules/escalade/escalade-prof-blocs.js';

// ─── Modules Badminton ──────────────────────────────────────
import { initBadmintonInterface, generateBadmintonTeams, loadBadmintonAssignments, initSortableBadminton, saveBadmintonAssignments, updateCodes, exportBadmintonConfig, importBadmintonConfig, transmettreBadmintonConfig } from '../../modules/badminton/badminton-interface.js';

// ─── Modules Arcathlon ──────────────────────────────────────
import { initArcathlonInterface, generateArcathlonTeams, transmettreArcathlonConfig } from '../../modules/arcathlon/arcathlon-interface.js';

// ─── Modules Évaluation ─────────────────────────────────────
import { initEvaluationInterface } from '../../modules/evaluation/evaluation-interface.js';

// ─── Modules Tournoi ────────────────────────────────────────
import { loadTournoiVariant } from '../../modules/tournoi/tournoi-dispatcher.js';

// ─── Modules Natation ───────────────────────────────────────
import { initNatationInterface, transmettreNatationConfig } from '../../modules/natation/index.js';

// ─── Modules Demi-fond ──────────────────────────────────────
import '../../modules/demi-fond/index.js';

// ─── Modules PPG ────────────────────────────────────────────
import '../../modules/ppg/index.js';

// ─── Services / Core ────────────────────────────────────────
import { generateTeams as generateClassicTeams } from '../../modules/teams/team-generator.js';
import { getPhotoUrl } from '../../services/admin-service.js';
import { db, ref, set, remove, onValue } from '../../core/firebase-service.js';
import { getModule, getAllModules } from '../../modules/registry.js';
import { normaliserGenerique, aplanirCollections, archiver } from '../../services/archive-service.js';

// ─── Panneau « Session de classe » (Publier la classe + QR + Terminer) ─
import { initPanneauSession } from './session-panneau.js';

// ─── Modules "prof" (enregistrement + side effects) ─────────
import '../../modules/escalade/escalade-prof.js';
import '../../modules/danse/danse-prof.js';
import '../../modules/acrosport/acrosport-prof.js';
import '../../modules/gym/gym-contrats-prof.js';
import '../../modules/cross-training/cross-training-prof.js';
import '../../modules/multi/multi-prof.js';
import '../../modules/co/co-prof.js';
import '../../modules/relais/index.js';
import '../../modules/cross/index.js';
import '../../modules/scan-camera/index.js';

// ─── Exports Excel (exposent window.exporter*Excel) ────────
import '../../modules/badminton/badminton-export.js';
import '../../modules/relais/relais-export.js';
import '../../modules/tournoi/tournoi-export.js';

let currentDiscipline = 'multi';

// ============================================================
// UTILITAIRES
// ============================================================
function isLightColor(hex) {
    const r = parseInt(hex.slice(1,3), 16);
    const g = parseInt(hex.slice(3,5), 16);
    const b = parseInt(hex.slice(5,7), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.5;
}

function getBaseProf() {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}`;
}

// ============================================================
// ARCHIVAGE GRIST CENTRALISÉ (par discipline)
// ============================================================
// Mapping discipline → chemin(s) Firebase du nœud de résultats.
// Les données sont lues en one-shot, aplaties (aplanirCollections),
// normalisées (normaliserGenerique) puis poussées vers Grist (ou Excel).
const ARCHIVE_SOURCES = {
    badminton:   (b, c) => `${b}/${c}/badminton/results`,
    relais:      (b, c) => [`${b}/${c}/relais/mesures-10s`, `${b}/${c}/relais/mesures-2zones`],
    'demi-fond': (b, c) => `${b}/${c}/demi-fond`,
    ppg:         (b, c) => `${b}/${c}/ppg/observations`,
    tournoi:     (b, c) => `${b}/${c}/tournoi/joueurs`,
    co:          (b, c) => `${b}/${c}/co/passages`,
    arcathlon:   (b, c) => `${b}/${c}/arcathlon/passages`,
    danse:       (b, c) => `${b}/${c}/danse/tentatives`,
    cross:       (b, c) => `${b}/cross/courses`
};

const ARCHIVE_LABELS = {
    badminton: 'Badminton',
    relais: 'Relais',
    'demi-fond': 'Demi-fond',
    ppg: 'PPG',
    tournoi: 'Tournoi',
    co: 'Course d\'orientation',
    arcathlon: 'Arcathlon',
    danse: 'Danse',
    cross: 'Cross'
};

async function lireCheminUneFois(chemin) {
    const snap = await new Promise(resolve => onValue(ref(db, chemin), resolve, { onlyOnce: true }));
    return snap.val() || {};
}

// Archive la discipline courante (bouton « 🗄️ Archiver Grist » du Live).
window.archiverDisciplineCourante = async function() {
    const disc = currentDiscipline;
    const source = ARCHIVE_SOURCES[disc];
    if (!source) {
        alert(`Archivage Grist non disponible pour l'activité « ${disc} ».`);
        return;
    }

    const classe = document.getElementById('selectClasse')?.value || '';
    if (!classe) {
        alert('Sélectionnez une classe.');
        return;
    }

    const base = getBaseProf();
    let chemins = source(base, classe);
    if (!Array.isArray(chemins)) chemins = [chemins];

    const tous = [];
    for (const chemin of chemins) {
        const brut = await lireCheminUneFois(chemin);
        tous.push(...aplanirCollections(brut));
    }

    if (tous.length === 0) {
        alert('Aucune donnée à archiver pour cette activité.');
        return;
    }

    const lignes = normaliserGenerique(classe, disc, tous);
    try {
        const resultat = await archiver(ARCHIVE_LABELS[disc] || disc, classe, lignes);
        const message = resultat.cible === 'grist'
            ? `✅ ${resultat.nb} résultat(s) archivé(s) dans Grist.`
            : `💾 Grist non configuré/inaccessible — export Excel local (${resultat.nb} ligne(s)) généré.`;
        alert(message);
    } catch (err) {
        console.error('[archive] Erreur :', err);
        alert('❌ Erreur lors de l\'archivage : ' + err.message);
    }
};

// ============================================================
// INITIALISATION PRINCIPALE
// ============================================================
export function initActivities() {
    console.log("🚀 initActivities appelée !");

    // Initialisations par défaut (fallback)
    try { initBadmintonInterface(6); } catch (e) { console.error("Erreur Badminton :", e); }
    try { initArcathlonInterface(); } catch (e) { console.error("Erreur Arcathlon :", e); }
    try { initEvaluationInterface(); } catch (e) { console.error("Erreur Évaluation :", e); }

    // ============================================================
    // CHANGEMENT DE DISCIPLINE
    // ============================================================
    // Token global pour invalider les appels obsolètes
let __switchDisciplineToken = 0;

window.switchDiscipline = async function(disc) {
    // ✅ Cleanup du module précédent (surtout Tournoi, mais utile pour tous)
    if (window.__currentVariantUnload) {
        try { await window.__currentVariantUnload(); } catch (e) {}
        window.__currentVariantUnload = null;
    }
    const myToken = ++__switchDisciplineToken;
    currentDiscipline = disc;
    localStorage.setItem('eps_arena_current_discipline', disc);
    console.log(`[switchDiscipline] → ${disc} (token ${myToken})`);

    // ✅ Si un autre appel démarre, celui-ci s'arrête à chaque await
    const checkAlive = () => myToken === __switchDisciplineToken;

    // ✅ ÉTAPE 1 : créer les conteneurs dynamiques si nécessaire
    try {
        if (disc === 'natation') {
            const m = await import('../../modules/natation/natation-interface.js');
            if (!checkAlive()) return;
            m.initNatationInterface();
        } else if (disc === 'relais') {
            const m = await import('../../modules/relais/relais-interface.js');
            if (!checkAlive()) return;
            m.initRelaisInterface();
        } else if (disc === 'demi-fond') {
            const m = await import('../../modules/demi-fond/demifond-interface.js');
            if (!checkAlive()) return;
            m.initDemiFondInterface();
        } else if (disc === 'ppg') {
            const m = await import('../../modules/ppg/ppg-interface.js');
            if (!checkAlive()) return;
            m.initPPGInterface();
        }
    } catch (err) {
        console.error(`[switchDiscipline] Erreur init ${disc} :`, err);
    }

    if (!checkAlive()) return;

    // ✅ ÉTAPE 2 : masquer TOUTES les vues
    const allViews = [
        'viewMultiSettings', 'viewCOSettings', 'viewEscaladeSettings',
        'viewBadmintonSettings', 'viewArcathlonSettings', 'viewEvaluationSettings',
        'viewTournoiSettings', 'viewNatationSettings', 'viewRelaisSettings',
        'viewDemiFondSettings', 'viewPPGSettings', 'viewDanseSettings', 'viewAcrosportSettings', 'viewGymSettings', 'viewCrossTrainingSettings'
    ];
    allViews.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden');
            el.style.display = 'none';
        }
    });

    // Cacher les conteneurs internes de CO
    ['co-classique-container', 'co-orientshow-container'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.style.display = 'none';
            el.innerHTML = '';
        }
    });

    if (!checkAlive()) return;

    // ✅ ÉTAPE 3 : afficher la bonne vue
    const viewMap = {
        'multi': 'viewMultiSettings',
        'co': 'viewCOSettings',
        'escalade': 'viewEscaladeSettings',
        'badminton': 'viewBadmintonSettings',
        'arcathlon': 'viewArcathlonSettings',
        'evaluation': 'viewEvaluationSettings',
        'tournoi': 'viewTournoiSettings',
        'natation': 'viewNatationSettings',
        'relais': 'viewRelaisSettings',
        'demi-fond': 'viewDemiFondSettings',
        'ppg': 'viewPPGSettings',
        'danse': 'viewDanseSettings',
        'acrosport': 'viewAcrosportSettings',
        'gym': 'viewGymSettings',
        'cross-training': 'viewCrossTrainingSettings'
    };
    const targetId = viewMap[disc];
    if (targetId) {
        const targetView = document.getElementById(targetId);
        if (targetView) {
            targetView.classList.remove('hidden');
            targetView.style.display = '';
        } else {
            console.warn(`[switchDiscipline] Conteneur "${targetId}" introuvable.`);
        }
    }

    if (!checkAlive()) return;

    // ✅ ÉTAPE 4 : init spécifiques
    if (disc === 'co') {
        const coModule = getModule('co');
        if (coModule?.initProf) {
            const activeClasse = document.getElementById('selectClasse').value;
            setTimeout(() => { if (checkAlive()) coModule.initProf(activeClasse); }, 50);
        }
    } else if (disc === 'multi') {
        const multiModule = getModule('multi');
        if (multiModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            multiModule.initProf(classe);
        }
    } else if (disc === 'escalade' || disc === 'bloccontest') {
        const escaladeModule = getModule('escalade');
        if (escaladeModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            escaladeModule.initProf(classe);
        }
        // Le mode escalade (classique / suivi / bloc / contrats) est restauré par
        // initProf → setEscaladeMode → événement « escalade-mode-changed », qui
        // synchronise déjà escalade-live.js et escalade-tv-ui.js. Ne pas forcer
        // ici « classic »/« bloc » : cela écraserait le mode restauré (course).
    } else if (disc === 'acrosport') {
        const acrosportModule = getModule('acrosport');
        if (acrosportModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            acrosportModule.initProf(classe);
        }
    } else if (disc === 'danse') {
        const danseModule = getModule('danse');
        if (danseModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            danseModule.initProf(classe);
        }
    } else if (disc === 'gym') {
        const gymModule = getModule('gym');
        if (gymModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            gymModule.initProf(classe);
        }
    } else if (disc === 'cross-training') {
        const ctModule = getModule('cross-training');
        if (ctModule?.initProf) {
            const classe = document.getElementById('selectClasse').value;
            ctModule.initProf(classe);
        }
    } else if (disc === 'badminton') {
        try {
            initBadmintonInterface();
            initSortableBadminton();
            loadBadmintonAssignments();
            import('../../modules/badminton/badminton-ui-prof.js')
                .then(m => m.initBadmintonModeSelector())
                .catch(err => console.error('Erreur init sélecteur badminton :', err));
        } catch (e) { console.error('Erreur Badminton :', e); }
    } else if (disc === 'arcathlon') {
        try { initArcathlonInterface(); } catch (e) {}
    } else if (disc === 'evaluation') {
        setTimeout(() => { if (checkAlive()) initEvaluationInterface(); }, 50);
        } else if (disc === 'tournoi') {
        const container = document.getElementById('tournoi-prof-container');
        if (container) {
            const classe = document.getElementById('selectClasse').value;
            if (classe) {
                const m = await import('../../modules/tournoi/tournoi-prof.js');
                if (!checkAlive()) return;
                window.__currentVariantUnload = await m.initTournoiProf(classe);
            }
        }
    }

    // ✅ ÉTAPE 5 : mettre à jour les boutons de discipline
    const btnIds = ['multi', 'co', 'escalade', 'acrosport', 'badminton', 'arcathlon', 'evaluation', 'tournoi', 'natation', 'relais', 'demi-fond', 'ppg', 'danse', 'gym', 'cross-training'];
    btnIds.forEach(id => {
        const btn = document.getElementById(`btnDisc-${id}`);
        if (btn) {
            btn.classList.remove('border-blue-500', 'border-slate-600');
            btn.classList.add(id === disc ? 'border-blue-500' : 'border-slate-600');
        }
    });
};

    // ============================================================
    // ÉCOUTE DU CHANGEMENT DE MODE ESCALADE
    // ============================================================
    window.addEventListener('escalade-mode-changed', (e) => {
    const mode = e.detail.mode;
        currentDiscipline = (mode === 'bloc') ? 'bloccontest' : 'escalade';
        import('../../modules/escalade/escalade-live.js').then(module => {
            if (module.setEscaladeMode) module.setEscaladeMode(mode);
        });
        import('../../modules/escalade/escalade-tv-ui.js').then(module => {
            if (module.setEscaladeMode) module.setEscaladeMode(mode);
        });
        console.log('[activities] currentDiscipline mis à jour :', currentDiscipline);
    });

    // ============================================================
    // GÉNÉRATION DES ÉQUIPES / GROUPES
    // ============================================================
    window.generateTeams = async function() {
        const activeClasse = document.getElementById('selectClasse').value;
        if (!activeClasse) return alert("Sélectionnez une classe d'abord.");
        const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${activeClasse}`) || '[]');
        if (eleves.length === 0) return alert("Aucun élève dans cette classe.");

        const dispatch = {
            'natation': () => {
                initNatationInterface();
                alert('Liste des élèves mise à jour.');
            },
            'relais': async () => {
                const relaisModule = getModule('relais');
                if (relaisModule?.generateTeams) {
                    await relaisModule.generateTeams(activeClasse);
                } else {
                    const m = await import('../../modules/relais/relais-interface.js');
                    if (m.relaisGenererGroupes) window.relaisGenererGroupes();
                }
            },
            'co': async () => {
                const coModule = getModule('co');
                if (coModule?.generateTeams) {
                    await coModule.generateTeams(activeClasse);
                } else {
                    await populateReserveWithStudents(eleves);
                    alert("Tous les élèves sont dans la réserve CO.");
                }
            },
            'escalade': () => {
                // Les cordées se composent au kiosk : rien à générer ici.
                alert('Les élèves composent leurs cordées au kiosk (2 à 4 grimpeurs).\nRien à générer côté professeur : ouvre l’onglet Escalade pour les voir en direct.');
            },
            'bloccontest': () => {
                alert('Les cordées se composent au kiosk : rien à générer côté professeur.');
            },
            'badminton': () => {
                const joueurs = eleves.filter(e => e.code !== 'INAPTE');
                const inaptes = eleves.filter(e => e.code === 'INAPTE');
                generateBadmintonTeams([...joueurs, ...inaptes]);
                alert("✅ Terrains générés par niveau de force !");
            },
            'arcathlon': () => {
                generateArcathlonTeams();
            },
            'multi': async () => {
                const multiModule = getModule('multi');
                if (multiModule?.generateTeams) {
                    await multiModule.generateTeams(activeClasse, eleves);
                }
            }
        };

        if (dispatch[currentDiscipline]) {
            await dispatch[currentDiscipline]();
        } else {
            alert("❌ Aucune génération définie pour cette discipline.");
        }
    };

    // ============================================================
    // SOUS-ONGLETS (Réglages / Live / TV)
    // ============================================================
    window.switchActivitySubTab = function(subTab) {
    const disc = currentDiscipline;

    // ✅ Bouton "Vitesses élèves" visible uniquement pour le Relais
    const vitessesBtn = document.getElementById('subtab-vitesses');
    if (vitessesBtn) {
        vitessesBtn.classList.toggle('hidden', disc !== 'relais');
    }
     
    // ✅ NOUVEAU : cacher TOUT dans viewActivities sauf les 2 premiers blocs (sélecteur + sous-onglets)
    const viewActivitiesEl = document.getElementById('viewActivities');
    if (viewActivitiesEl) {
        [...viewActivitiesEl.children].forEach((child, idx) => {
            if (idx >= 2) {
                child.classList.add('hidden');
                child.style.display = '';
            }
        });
    }

        // Mise à jour des boutons
        ['settings', 'live', 'tv'].forEach(tab => {
            const btn = document.getElementById(`subtab-${tab}`);
            if (btn) {
                btn.classList.remove('bg-blue-600', 'text-white', 'bg-slate-700', 'text-slate-300');
                btn.classList.add(tab === subTab ? 'bg-blue-600' : 'bg-slate-700');
                btn.classList.add(tab === subTab ? 'text-white' : 'text-slate-300');
            }
        });

        // Cacher toutes les vues de paramètres
        const settingsViews = [
    'viewMultiSettings', 'viewCOSettings', 'viewEscaladeSettings',
    'viewBadmintonSettings', 'viewArcathlonSettings', 'viewEvaluationSettings',
    'viewTournoiSettings', 'viewNatationSettings', 'viewRelaisSettings',
    'viewPPGSettings', 'viewDanseSettings', 'viewAcrosportSettings', 'viewGymSettings', 'viewCrossTrainingSettings'
];
        settingsViews.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });

        // Cacher Live et TV
        const viewLive = document.getElementById('viewLive');
        const viewTV = document.getElementById('viewTV');
        if (viewLive) {
            viewLive.classList.add('hidden');
            viewLive.style.display = 'none';
        }
        if (viewTV) {
            viewTV.classList.add('hidden');
            viewTV.style.display = 'none';
            viewTV.style.height = '';
            viewTV.style.padding = '';
            viewTV.style.overflow = '';
        }

        if (subTab === 'settings') {
            // Afficher la vue de réglages de la discipline courante
            const map = {
    'multi': 'viewMultiSettings',
    'co': 'viewCOSettings',
    'escalade': 'viewEscaladeSettings',
    'badminton': 'viewBadmintonSettings',
    'arcathlon': 'viewArcathlonSettings',
    'evaluation': 'viewEvaluationSettings',
    'tournoi': 'viewTournoiSettings',
    'natation': 'viewNatationSettings',
    'bloccontest': 'viewEscaladeSettings',
    'relais': 'viewRelaisSettings',
    'demi-fond': 'viewDemiFondSettings',
    'ppg': 'viewPPGSettings',
    'danse': 'viewDanseSettings',
    'acrosport': 'viewAcrosportSettings',
    'gym': 'viewGymSettings',
    'cross-training': 'viewCrossTrainingSettings'
};
            const targetId = map[disc];
            if (targetId) {
                const target = document.getElementById(targetId);
                if (target) target.classList.remove('hidden');
            }
            // Réinitialiser certains modules si nécessaire
            if (disc === 'evaluation') setTimeout(() => initEvaluationInterface(), 50);
            if (disc === 'escalade' || disc === 'bloccontest') {
                const escaladeModule = getModule('escalade');
                if (escaladeModule?.initProf) {
                    const classe = document.getElementById('selectClasse').value;
                    escaladeModule.initProf(classe);
                }
            }
            if (disc === 'multi') {
                const multiModule = getModule('multi');
                if (multiModule?.initProf) {
                    const classe = document.getElementById('selectClasse').value;
                    multiModule.initProf(classe);
                }
            }
            if (disc === 'relais') {
                import('../../modules/relais/relais-interface.js')
                    .then(m => m.initRelaisInterface())
                    .catch(err => console.error('Erreur init Relais :', err));
            }
            if (disc === 'co') {
                const coModule = getModule('co');
                if (coModule?.renderLive) {
                    const result = coModule.renderLive();
                    if (result?.catch) result.catch(console.error);
                } else {
                    import('../../modules/co/co-live.js').then(m => m.renderCOLive()).catch(console.error);
                }
            }
        } else if (subTab === 'live') {
    // ✅ Force viewLive visible ET viewTV caché
    if (viewLive) {
        viewLive.classList.remove('hidden');
        viewLive.style.display = '';
    }
    if (viewTV) {
        viewTV.classList.add('hidden');
        viewTV.style.display = 'none';
    }
    const container = document.getElementById('live-content');
    container.innerHTML = '<p class="text-slate-500 text-center">Chargement du Live...</p>';

            // --- GESTION DU BOUTON ARCHIVER GRIST ---
            // Affiché uniquement pour les disciplines gérées par le dispatcher central.
            // Natation et escalade ont leurs propres boutons (dans leur Live respectif).
            const archiverBtn = document.getElementById('btn-archiver-grist');
            if (archiverBtn) {
                const aUneSource = Object.prototype.hasOwnProperty.call(ARCHIVE_SOURCES, disc);
                archiverBtn.style.display = aUneSource ? '' : 'none';
            }

            // --- GESTION DES BOUTONS D'EXPORT ---
            const exportCSVBtn = document.querySelector('#viewLive .bg-indigo-600');
            const exportIDoceoBtn = document.querySelector('#viewLive .bg-green-600');

            // Par défaut, on les masque pour les disciplines où ils ne sont pas utiles
            if (disc === 'escalade' || disc === 'bloccontest' || disc === 'natation' || disc === 'relais' || disc === 'ppg') {
    if (exportCSVBtn) exportCSVBtn.style.display = 'none';
    if (exportIDoceoBtn) exportIDoceoBtn.style.display = 'none';
} else {
                // Pour les autres disciplines, on les restaure
                if (exportCSVBtn) exportCSVBtn.style.display = '';

                // 1/2 fond : export CSV dédié (lit Firebase, pas le DOM)
                if (disc === 'demi-fond') {
                    exportCSVBtn.textContent = '📥 Export CSV';
                    exportCSVBtn.onclick = function() {
                        if (typeof window.exportDemiFondLiveCSV === 'function') window.exportDemiFondLiveCSV();
                        else alert('Export CSV non disponible.');
                    };
                } else if (disc === 'tournoi') {
                    // Tournoi (ATP) : export CSV du classement live
                    exportCSVBtn.textContent = '📥 Export CSV';
                    exportCSVBtn.onclick = function() {
                        if (typeof window.exportTournoiLiveCSV === 'function') window.exportTournoiLiveCSV();
                        else alert('Export CSV non disponible.');
                    };
                } else {
                    exportCSVBtn.onclick = function() { window.exportResultsLive(); };
                }

                // Pour CO, on restaure le bouton iDoceo
                if (exportIDoceoBtn) {
                    if (disc === 'co') {
                        exportIDoceoBtn.textContent = '📥 Export iDoceo (CO)';
                        exportIDoceoBtn.className = 'bg-green-600 px-4 py-2 rounded-xl font-black text-xs uppercase text-white border-2 border-green-400';
                        exportIDoceoBtn.onclick = function() {
                            if (typeof exportCOiDoceo === 'function') exportCOiDoceo();
                            else alert('Export CO non disponible.');
                        };
                        exportIDoceoBtn.style.display = '';
                    } else {
                        exportIDoceoBtn.style.display = 'none';
                    }
                }
            }

            // --- Chargement du Live selon la discipline ---
            const liveModules = {
                'badminton': () => import('../../modules/badminton/badminton-live.js').then(m => m.renderBadmintonLive()),
                'escalade': () => import('../../modules/escalade/escalade-live.js').then(m => m.renderEscaladeLive('classic')),
                'bloccontest': () => import('../../modules/escalade/escalade-live.js').then(m => m.renderEscaladeLive('bloc')),
                'co': () => {
                    const coModule = getModule('co');
                    return coModule?.renderLive ? coModule.renderLive() : import('../../modules/co/co-live.js').then(m => m.renderCOLive(window.lastLiveData || {}));
                },
                'multi': () => import('../../modules/multi/multi-live.js').then(m => m.renderMultiLive(window.lastLiveData || {})),
                'natation': () => {
                    const classe = document.getElementById('selectClasse')?.value;
                    const mode = classe ? (localStorage.getItem(`eps_arena_natation_mode_${classe}`) || 'indice') : 'indice';
                    if (mode === 'koh-lanta') {
                        return import('../../modules/natation/natation-koh-lanta-live.js').then(m => m.renderNatationKohLantaLive());
                    }
                    if (mode === 'longue') {
                        return import('../../modules/natation/natation-longue-live.js').then(m => m.renderNatationLongueLive());
                    }
                    return import('../../modules/natation/natation-live.js').then(m => m.renderNatationLive());
                },
                'relais': () => import('../../modules/relais/relais-live.js').then(m => m.renderRelaisLive()),
                'demi-fond': () => import('../../modules/demi-fond/demifond-live.js').then(m => m.renderDemiFondLive()),
                'ppg': () => import('../../modules/ppg/ppg-live.js').then(m => m.renderPPGLive()),
                'danse': () => import('../../modules/danse/danse-live.js').then(m => m.renderDanseLiveActive()),
                'acrosport': () => import('../../modules/acrosport/acrosport-live.js').then(m => m.renderAcrosportLive()),
                'gym': () => {
                    const classe = document.getElementById('selectClasse')?.value;
                    const conteneur = document.getElementById('live-content');
                    return import('../../modules/gym/gym-contrats-live.js').then(m => m.renderContratsLive(conteneur, classe));
                },
                'cross-training': () => {
                    const classe = document.getElementById('selectClasse')?.value;
                    const conteneur = document.getElementById('live-content');
                    return import('../../modules/cross-training/cross-training-live.js').then(m => m.renderContratsLive(conteneur, classe));
                },
                'tournoi': () => {
    // Lit la variante active dans la config puis charge le bon module Live
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const classe = document.getElementById('selectClasse').value;
    if (!classe) return Promise.resolve();

    const configRef = ref(db, `${getEtab()}/profs/${profCode}/${classe}/tournoi/config`);
    return new Promise(resolve => {
        onValue(configRef, snap => {
            const cfg = snap.val() || {};
            const mode = cfg.mode || 'elimination';
            const modulePath = mode === 'atp'
                ? '../../modules/tournoi/variantes/atp/atp-live.js'
                : '../../modules/tournoi/variantes/elimination/elimination-live.js';
            const fnName = mode === 'atp' ? 'renderLive' : 'renderEliminationLive';
            import(modulePath)
                .then(m => m[fnName]())
                .catch(err => {
                    console.error('Erreur Live Tournoi :', err);
                    container.innerHTML = '<p class="text-red-400">Erreur de chargement du Live.</p>';
                })
                .finally(resolve);
        }, { onlyOnce: true });
    });
}
            };
            if (liveModules[disc]) {
                const result = liveModules[disc]();
                if (result?.catch) result.catch(err => console.error(`Erreur Live ${disc} :`, err));
            } else {
                container.innerHTML = `<p class="text-red-400">Aucun module Live pour cette discipline.</p>`;
            }

        } else if (subTab === 'tv') {
    // ✅ Force viewTV visible ET viewLive caché
    if (viewLive) {
        viewLive.classList.add('hidden');
        viewLive.style.display = 'none';
    }
    const tvViewEl = document.getElementById('viewTV');
    if (tvViewEl) {
        tvViewEl.classList.remove('hidden');
        tvViewEl.style.display = 'block';
        tvViewEl.style.height = '100vh';
                setTimeout(() => {
                    const tvModules = {
                        'badminton': () => import('../../modules/badminton/badminton-tv.js').then(m => m.renderBadmintonTV()),
                        'escalade': () => import('../../modules/escalade/escalade-tv-ui.js').then(m => m.renderEscaladeTV('classic')),
                        'bloccontest': () => import('../../modules/escalade/escalade-tv-ui.js').then(m => m.renderEscaladeTV('bloc')),
                        'co': () => {
                            const coModule = getModule('co');
                            return coModule?.renderTV ? coModule.renderTV() : Promise.resolve();
                        },
                        'natation': () => {
                            const classe = document.getElementById('selectClasse')?.value;
                            const mode = classe ? (localStorage.getItem(`eps_arena_natation_mode_${classe}`) || 'indice') : 'indice';
                            if (mode === 'koh-lanta') {
                                return import('../../modules/natation/natation-koh-lanta-tv.js').then(m => m.renderNatationKohLantaTV());
                            }
                            if (mode === 'longue') {
                                return import('../../modules/natation/natation-longue-tv.js').then(m => m.renderNatationLongueTV());
                            }
                            return import('../../modules/natation/natation-tv.js').then(m => m.renderNatationTV());
                        },
                        'relais': () => import('../../modules/relais/relais-tv.js').then(m => m.renderRelaisTV()),
                        'demi-fond': () => import('../../modules/demi-fond/demifond-tv.js').then(m => m.renderDemiFondTV()),
                        'ppg': () => import('../../modules/ppg/ppg-tv.js').then(m => m.renderPPGTV()),
                        'danse': () => import('../../modules/danse/danse-tv.js').then(m => m.renderDanseTVActive()),
                        'acrosport': () => import('../../modules/acrosport/acrosport-tv.js').then(m => m.renderAcrosportTV()),
                        'gym': () => {
                            const classe = document.getElementById('selectClasse')?.value;
                            const conteneur = document.getElementById('tvGlobe');
                            return import('../../modules/gym/gym-contrats-tv.js').then(m => m.renderContratsTV(conteneur, classe));
                        },
                        'cross-training': () => {
                            const classe = document.getElementById('selectClasse')?.value;
                            const conteneur = document.getElementById('tvGlobe');
                            return import('../../modules/cross-training/cross-training-tv.js').then(m => m.renderContratsTV(conteneur, classe));
                        },
                        'tournoi': () => {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const classe = document.getElementById('selectClasse').value;
    if (!classe) return Promise.resolve();

    const configRef = ref(db, `${getEtab()}/profs/${profCode}/${classe}/tournoi/config`);
    return new Promise(resolve => {
        onValue(configRef, snap => {
            const cfg = snap.val() || {};
            const mode = cfg.mode || 'elimination';
            const modulePath = mode === 'atp'
                ? '../../modules/tournoi/variantes/atp/atp-tv.js'
                : '../../modules/tournoi/variantes/elimination/elimination-tv.js';
            const fnName = mode === 'atp' ? 'renderTV' : 'renderEliminationTV';
            import(modulePath)
                .then(m => m[fnName]())
                .catch(err => {
                    console.error('Erreur TV Tournoi :', err);
                    document.getElementById('tvGlobe').innerHTML = '<p class="text-red-400">Erreur de chargement de la TV.</p>';
                })
                .finally(resolve);
        }, { onlyOnce: true });
    });
}
                    };
                    if (tvModules[disc]) {
                        tvModules[disc]().catch(err => console.error(`Erreur TV ${disc} :`, err));
                    } else {
                        document.getElementById('tvGlobe').innerHTML = '<p class="text-slate-500 text-center">Mode TV non disponible pour cette discipline.</p>';
                    }
                }, 100);
            }
        }
    };

    // ============================================================
    // TRANSMISSION FIREBASE (« 📡 Publier la classe »)
    // ============================================================
    // Cette fonction ne montre AUCUNE alerte de succès : c'est
    // ui/prof/session-panneau.js qui enchaîne sur l'ouverture de la
    // session et affiche le QR code. Ses deux obligations :
    //   - LÈVER une erreur quand rien n'a été écrit (sinon une session
    //     s'ouvrirait sur une classe sans activité) ;
    //   - écrire `active_classes/<classe>` même quand le module métier
    //     l'oublie (l'écriture est idempotente).
    window.transmettreDisciplineCourante = async function() {
        const select = document.getElementById('selectClasse');
        const activeClasse = select ? String(select.value || '').trim() : '';
        if (!activeClasse) throw new Error('Sélectionne une classe.');

        const baseProf = getBaseProf();

        const handlers = {
            'relais': async () => {
                const m = await import('../../modules/relais/relais-interface.js');
                await m.transmettreRelaisConfig();
            },
            'escalade': async () => {
                const escaladeModule = getModule('escalade');
                if (!escaladeModule?.transmettre) {
                    // Le module escalade est toujours enregistré : aucun repli local.
                    throw new Error('Module Escalade indisponible : recharge la page puis réessaie.');
                }
                // L'alerte récap est gérée par escaladeModule.transmettre().
                await escaladeModule.transmettre(activeClasse);
            },
            'bloccontest': async () => {
                if (typeof window.transmettreConfigBloc !== 'function') {
                    throw new Error('Module Bloc Contest indisponible : recharge la page puis réessaie.');
                }
                // (le transmetteur bloc gère son alerte de succès)
                await window.transmettreConfigBloc(activeClasse);
            },
            'acrosport': async () => {
                const acrosportModule = getModule('acrosport');
                if (!acrosportModule?.transmettre) {
                    throw new Error('Module Acrosport non chargé.');
                }
                await acrosportModule.transmettre(activeClasse);
            },
            'danse': async () => {
                const danseModule = getModule('danse');
                if (!danseModule?.transmettre) {
                    throw new Error('Module Danse non chargé.');
                }
                await danseModule.transmettre(activeClasse);
            },
            'gym': async () => {
                const gymModule = getModule('gym');
                if (!gymModule?.transmettre) {
                    throw new Error('Module Gym non chargé.');
                }
                await gymModule.transmettre(activeClasse);
            },
            'cross-training': async () => {
                const ctModule = getModule('cross-training');
                if (!ctModule?.transmettre) {
                    throw new Error('Module Cross Training non chargé.');
                }
                await ctModule.transmettre(activeClasse);
            },
            'multi': async () => {
                const multiModule = getModule('multi');
                if (!multiModule?.transmettre) {
                    throw new Error('Module Multi non chargé.');
                }
                await multiModule.transmettre(activeClasse);
            },
            'co': async () => {
                const coModule = getModule('co');
                if (!coModule?.transmettre) {
                    throw new Error('Module CO non chargé.');
                }
                await coModule.transmettre(activeClasse);
            },
            'badminton': async () => {
                await transmettreBadmintonConfig();
            },
            'arcathlon': async () => {
                await transmettreArcathlonConfig();
            },
            'natation': async () => {
                await transmettreNatationConfig();
            },
            'tournoi': async () => {
    // Lecture de la variante active dans la config tournoi
    const tournoiConfigRef = ref(db, `${baseProf}/${activeClasse}/tournoi/config`);
    const snap = await new Promise(resolve => onValue(tournoiConfigRef, resolve, { onlyOnce: true }));
    const mode = snap.val()?.mode || 'elimination';

    const configData = { activite: 'tournoi', mode };
    await set(ref(db, `${baseProf}/${activeClasse}/config`), configData);
    await set(ref(db, `${baseProf}/active_classes/${activeClasse}`), true);
    alert(`✅ Module Tournoi (variante "${mode}") activé pour les iPads !`);
},
            'demi-fond': async () => {
                const sousModule = localStorage.getItem('eps_arena_demifond_sous_module') || '3x5min';
                if (sousModule === 'enchainement') {
                    if (typeof window.enchainementTransmettre !== 'function') {
                        throw new Error('Module 1/2 Fond (enchaînement) indisponible : ouvre son onglet Réglages puis réessaie.');
                    }
                    // AWAIT indispensable : sans lui, la session s'ouvrait
                    // avant que la configuration ne soit écrite.
                    await window.enchainementTransmettre();
                    return;
                }
                // L'import charge l'interface, qui publie `troisCinqMinTransmettre`.
                await import('../../modules/demi-fond/variantes/trois-cinq-min/trois-cinq-min-interface.js');
                if (typeof window.troisCinqMinTransmettre !== 'function') {
                    throw new Error('Module 1/2 Fond indisponible : ouvre son onglet Réglages puis réessaie.');
                }
                await window.troisCinqMinTransmettre();
            },
'ppg': async () => {
    // Le PPG n'a pas besoin de transmission complexe : la séance du jour est déjà dans Firebase.
    // On publie juste l'activité en cours pour que le kiosk élève route correctement.
    const today = new Date().toISOString().split('T')[0];
    const seanceRef = ref(db, `${baseProf}/${activeClasse}/ppg/seance/${today}`);
    const snap = await new Promise(resolve => onValue(seanceRef, resolve, { onlyOnce: true }));
    const seance = snap.val();
    if (!seance || !seance.ateliers || seance.ateliers.length === 0) {
        // `throw` et non `alert` + `return` : sans cela, l'appelant croirait
        // la publication réussie et ouvrirait une session sur une classe
        // dont le kiosk n'a aucune séance à proposer.
        throw new Error("Aucune séance configurée pour aujourd'hui.\nConfigure d'abord les ateliers dans l'onglet PPG (Réglages).");
    }
    await set(ref(db, `${baseProf}/${activeClasse}/config`), { activite: 'ppg' });
    await set(ref(db, `${baseProf}/active_classes/${activeClasse}`), true);
    alert(`✅ PPG activé pour les iPads (${seance.ateliers.length} atelier${seance.ateliers.length > 1 ? 's' : ''}).`);
}
        };

        if (handlers[currentDiscipline]) {
            try {
                await handlers[currentDiscipline]();
            } catch (e) {
                console.error("Erreur transmission :", e);
                // On ne masque pas l'échec : sans ce `throw`, une session
                // s'ouvrirait sur une classe dont la config n'a pas été écrite.
                throw e;
            }
        } else {
            throw new Error(`Aucune transmission définie pour « ${currentDiscipline} ».`);
        }

        // 1. Publication de la classe. Idempotente : plusieurs modules
        //    l'écrivent déjà, et ceux qui l'oublient (ppg, suivi) en ont
        //    besoin pour apparaître dans la liste du kiosk.
        await set(ref(db, `${baseProf}/active_classes/${activeClasse}`), true);

        // 2. Contrôle : sans `config.activite`, le kiosk resterait bloqué
        //    sur « En attente de l'activité du professeur… ». Mieux vaut
        //    refuser d'ouvrir une session dans le vide.
        const configData = await new Promise((resolve) => {
            onValue(
                ref(db, `${baseProf}/${activeClasse}/config`),
                (snap) => resolve(snap.val() || {}),
                { onlyOnce: true }
            );
        });
        if (!configData || !configData.activite) {
            throw new Error("La configuration de l'activité n'a pas été écrite.");
        }

        return configData.activite;
    };

    // Ancien nom conservé : des consoles ouvertes ou des favoris peuvent
    // encore appeler `transmettreConfig()`.
    window.transmettreConfig = window.transmettreDisciplineCourante;

    // Panneau « Session de classe » (QR + Terminer). Branché ici pour être
    // sûr que `transmettreDisciplineCourante` existe déjà au premier clic.
    initPanneauSession();

    // ============================================================
    // MODAL DE PURGE
    // ============================================================
    window.openPurgeModal = function() {
        const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
        const basePath = `${getEtab()}/profs/${profCode}`;

        const overlay = document.createElement('div');
        overlay.id = 'purge-modal-overlay';
        overlay.className = 'fixed inset-0 bg-black/95 z-50 flex items-center justify-center p-4';
        overlay.style.overflowY = 'auto';

        const modal = document.createElement('div');
        modal.className = 'bg-slate-900 p-6 rounded-3xl border-2 border-slate-700 w-full max-w-4xl max-h-[90vh] overflow-y-auto';
        modal.innerHTML = `
            <div class="flex justify-between items-center mb-6">
                <h2 class="text-2xl font-black text-blue-400 uppercase">🗑️ Gestion des purges</h2>
                <button onclick="window.closePurgeModal()" class="bg-slate-700 hover:bg-slate-600 px-4 py-2 rounded-xl font-black text-sm text-white transition-colors">
                    ✖ Fermer
                </button>
            </div>
            <p class="text-sm text-slate-400 mb-4">
                <span class="text-emerald-400">●</span> Sélectionne les éléments à supprimer. 
                <span class="text-yellow-400 font-bold">⚠️ Les suppressions sont irréversibles.</span>
                <br><span class="text-xs text-slate-500">Seul ton espace personnel (<strong>${profCode}</strong>) est accessible.</span>
            </p>
            <div id="purge-loading" class="text-center py-10 text-slate-400">
                <p>⏳ Chargement des données...</p>
            </div>
            <div id="purge-content" class="hidden space-y-6"></div>
            <div id="purge-actions" class="hidden mt-8 border-t border-slate-700 pt-6 space-y-3">
                <button id="purge-selected-btn" class="w-full bg-red-600 hover:bg-red-700 py-4 rounded-2xl font-black text-white text-xl active:scale-95 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" disabled>
                    🗑️ Supprimer les activités sélectionnées
                </button>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button id="purge-all-classes-btn" class="bg-orange-600 hover:bg-orange-700 py-3 rounded-xl font-black text-sm text-white active:scale-95 transition-colors">
                        🧹 Supprimer toutes MES classes
                    </button>
                    <button id="purge-all-data-only-btn" class="bg-amber-600 hover:bg-amber-700 py-3 rounded-xl font-black text-sm text-white active:scale-95 transition-colors">
                        📄 Supprimer les DONNÉES (sans config) de toutes mes classes
                    </button>
                </div>
            </div>
        `;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        window.closePurgeModal = function() {
            const el = document.getElementById('purge-modal-overlay');
            if (el) el.remove();
        };
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) window.closePurgeModal();
        });

        loadPurgeData(basePath);
    };

    async function loadPurgeData(basePath) {
        const loading = document.getElementById('purge-loading');
        const content = document.getElementById('purge-content');
        const actions = document.getElementById('purge-actions');

        try {
            const classesRef = ref(db, basePath);
            const snapshot = await new Promise((resolve) => {
                onValue(classesRef, resolve, { onlyOnce: true });
            });
            const classesData = snapshot.val() || {};
            const classNames = Object.keys(classesData).filter(key => key !== 'active_classes' && key !== 'live' && key !== 'config');

            if (classNames.length === 0) {
                loading.innerHTML = '<p class="text-yellow-400">ℹ️ Aucune classe trouvée dans ton espace.</p>';
                return;
            }

            loading.classList.add('hidden');
            content.classList.remove('hidden');
            actions.classList.remove('hidden');

            let html = '';

            for (const className of classNames) {
                const classPath = `${basePath}/${className}`;
                const classRef = ref(db, classPath);
                const classSnap = await new Promise((resolve) => {
                    onValue(classRef, resolve, { onlyOnce: true });
                });
                const classContent = classSnap.val() || {};
                const activityNames = Object.keys(classContent).filter(key => 
                    !['config', 'active_classes', 'live'].includes(key) && typeof classContent[key] === 'object'
                );

                if (activityNames.length === 0) {
                    html += `
                        <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700">
                            <h3 class="text-lg font-black text-white">${className}</h3>
                            <p class="text-sm text-slate-500 italic">Aucune activité détectée.</p>
                        </div>
                    `;
                    continue;
                }

                html += `
                    <div class="bg-slate-800 p-4 rounded-2xl border border-slate-700" data-classe="${className}">
                        <div class="flex items-center gap-3 mb-3">
                            <input type="checkbox" class="classe-select-all w-5 h-5 accent-blue-500" data-classe="${className}">
                            <h3 class="text-xl font-black text-white">${className}</h3>
                            <span class="text-xs text-slate-400">(${activityNames.length} activité(s))</span>
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 ml-6">
                `;

                for (const activity of activityNames) {
                    const hasConfig = classContent[activity]?.config !== undefined;
                    html += `
                        <div class="bg-slate-900 p-3 rounded-xl border border-slate-600 flex flex-wrap items-center gap-3" data-classe="${className}" data-activity="${activity}">
                            <input type="checkbox" class="activity-select w-5 h-5 accent-red-500" data-classe="${className}" data-activity="${activity}">
                            <span class="font-bold text-white text-sm flex-1">${activity}</span>
                            <div class="flex gap-2 text-xs">
                                <label class="flex items-center gap-1 text-slate-400">
                                    <input type="radio" name="mode_${className}_${activity}" value="data" checked class="mode-radio">
                                    Données
                                </label>
                                <label class="flex items-center gap-1 text-slate-400">
                                    <input type="radio" name="mode_${className}_${activity}" value="full" class="mode-radio">
                                    + Config
                                </label>
                            </div>
                            ${!hasConfig ? '<span class="text-[10px] text-amber-400 bg-amber-950 px-2 py-0.5 rounded-full">(pas de config)</span>' : ''}
                        </div>
                    `;
                }

                html += `
                        </div>
                    </div>
                `;
            }

            content.innerHTML = html;

            document.querySelectorAll('.classe-select-all').forEach(cb => {
                cb.addEventListener('change', function() {
                    const classe = this.dataset.classe;
                    const checkboxes = document.querySelectorAll(`.activity-select[data-classe="${classe}"]`);
                    checkboxes.forEach(c => c.checked = this.checked);
                    updatePurgeButtonState();
                });
            });

            document.querySelectorAll('.activity-select').forEach(cb => {
                cb.addEventListener('change', updatePurgeButtonState);
            });

            document.getElementById('purge-selected-btn').addEventListener('click', function() {
                const selected = [];
                document.querySelectorAll('.activity-select:checked').forEach(cb => {
                    const classe = cb.dataset.classe;
                    const activity = cb.dataset.activity;
                    const mode = document.querySelector(`input[name="mode_${classe}_${activity}"]:checked`)?.value || 'data';
                    selected.push({ classe, activity, mode });
                });

                if (selected.length === 0) {
                    alert('Aucune activité sélectionnée.');
                    return;
                }

                const msg = selected.map(s => `- ${s.classe} / ${s.activity} (${s.mode === 'data' ? 'Données uniquement' : 'Données + Config'})`).join('\n');
                if (!confirm(`⚠️ Supprimer définitivement :\n${msg}\n\nCette action est irréversible. Confirmer ?`)) return;

                let promises = selected.map(({ classe, activity, mode }) => {
                    const activityPath = `${basePath}/${classe}/${activity}`;
                    if (mode === 'full') {
                        return remove(ref(db, activityPath));
                    } else {
                        return deleteDataOnly(activityPath);
                    }
                });

                Promise.all(promises)
                    .then(() => {
                        alert('✅ Suppression(s) effectuée(s) avec succès !');
                        window.closePurgeModal();
                        location.reload();
                    })
                    .catch(err => {
                        console.error(err);
                        alert('❌ Erreur lors de la suppression : ' + err.message);
                    });
            });

            document.getElementById('purge-all-classes-btn').addEventListener('click', function() {
                if (!confirm(`⚠️ Supprimer TOUT ton espace (toutes les classes, toutes les activités) ?\nCette action est irréversible.`)) return;
                if (!confirm(`✅ Dernière confirmation : supprimer définitivement le dossier "${basePath}" ?`)) return;

                remove(ref(db, basePath))
                    .then(() => {
                        alert('✅ Toutes vos classes ont été supprimées.');
                        window.closePurgeModal();
                        location.reload();
                    })
                    .catch(err => {
                        console.error(err);
                        alert('❌ Erreur : ' + err.message);
                    });
            });

            document.getElementById('purge-all-data-only-btn').addEventListener('click', function() {
                if (!confirm(`⚠️ Supprimer toutes les DONNÉES (résultats, passages, etc.) de toutes vos classes ?\nLes configurations seront conservées.`)) return;
                if (!confirm(`✅ Dernière confirmation : lancer la suppression massive des données ?`)) return;

                const classesRef = ref(db, basePath);
                onValue(classesRef, async (snap) => {
                    const data = snap.val() || {};
                    const classNames = Object.keys(data).filter(k => !['active_classes', 'live', 'config'].includes(k));
                    let total = 0;
                    let errors = [];

                    for (const className of classNames) {
                        const classContent = data[className] || {};
                        const activityNames = Object.keys(classContent).filter(k => 
                            !['config', 'active_classes', 'live'].includes(k) && typeof classContent[k] === 'object'
                        );
                        for (const activity of activityNames) {
                            const activityPath = `${basePath}/${className}/${activity}`;
                            try {
                                await deleteDataOnly(activityPath);
                                total++;
                            } catch (e) {
                                errors.push(`${className}/${activity} : ${e.message}`);
                            }
                        }
                    }

                    if (errors.length > 0) {
                        alert(`⚠️ ${total} activité(s) nettoyée(s), mais des erreurs sont survenues :\n${errors.join('\n')}`);
                    } else {
                        alert(`✅ ${total} activité(s) nettoyée(s) (configs conservées).`);
                    }
                    window.closePurgeModal();
                    location.reload();
                }, { onlyOnce: true });
            });

            updatePurgeButtonState();

        } catch (err) {
            console.error(err);
            loading.innerHTML = `<p class="text-red-400">❌ Erreur de chargement : ${err.message}</p>`;
        }
    }

    async function deleteDataOnly(activityPath) {
        const activityRef = ref(db, activityPath);
        const snap = await new Promise((resolve) => {
            onValue(activityRef, resolve, { onlyOnce: true });
        });
        const content = snap.val() || {};

        const toDelete = Object.keys(content).filter(key => key !== 'config');
        if (toDelete.length === 0) {
            console.log(`ℹ️ Rien à supprimer dans ${activityPath} (seulement config ou vide).`);
            return;
        }

        const promises = toDelete.map(key => {
            const childRef = ref(db, `${activityPath}/${key}`);
            return remove(childRef);
        });

        await Promise.all(promises);
        console.log(`✅ Données supprimées (config conservée) dans ${activityPath}`);
    }

    function updatePurgeButtonState() {
        const checked = document.querySelectorAll('.activity-select:checked').length;
        const btn = document.getElementById('purge-selected-btn');
        if (btn) {
            btn.disabled = checked === 0;
            btn.textContent = checked === 0 ? '🗑️ Supprimer les activités sélectionnées' : `🗑️ Supprimer ${checked} activité(s) sélectionnée(s)`;
        }
    }

    // ============================================================
    // FONCTIONS CO (circuits)
    // ============================================================
    window.addCircuit = function() {
        const cat = prompt("Catégorie :");
        if (!cat) return;
        const nom = prompt("Nom du circuit :");
        if (!nom) return;
        const b = prompt("Liste des balises :");
        if (b) {
            addCircuitCO(cat, nom, b);
            renderCircuits('circuitList', "");
        }
    };
    window.editCircuit = function(id) {
        const circ = getCircuits().find(c => c.id === id);
        const n = prompt("Modifier les balises :", circ.balises.join(', '));
        if (n !== null) { editCircuitCO(id, n); renderCircuits('circuitList', ""); }
    };
    window.delCircuit = function(id) {
        if (confirm("Supprimer ce circuit ?")) { delCircuit(id); renderCircuits('circuitList', ""); }
    };

    // ============================================================
    // BADMINTON
    // ============================================================
    window.generateBadmintonTeamsFromCurrentClass = async function() {
        const activeClasse = document.getElementById('selectClasse').value;
        const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${activeClasse}`) || '[]');
        if (eleves.length === 0) return alert("Aucun élève dans cette classe.");
        const nbTerrains = parseInt(document.getElementById('badmintonNbTerrains').value) || 6;
        generateBadmintonTeams(eleves, nbTerrains);
        alert("✅ Terrains générés par niveau de force !");
    };

    // ============================================================
    // EXPORTS / IMPORTS
    // ============================================================
    window.exportCOConfig = exportCOConfig;
    window.importCOConfig = importCOConfig;
    window.exportBadmintonConfig = exportBadmintonConfig;
    window.importBadmintonConfig = importBadmintonConfig;
    window.generateArcathlonTeams = generateArcathlonTeams;
    window.transmettreArcathlonConfig = transmettreArcathlonConfig;

    // ============================================================
    // ✅ Écoute globale du changement de classe :
    // re-dispatche vers la discipline courante pour recharger les équipes/élèves
    const selectClasseEl = document.getElementById('selectClasse');
    if (selectClasseEl && !selectClasseEl.__multiDispatchListener) {
        selectClasseEl.addEventListener('change', () => {
            const disc = currentDiscipline || 'multi';
            console.log(`[activities] Classe changée → re-dispatch ${disc}`);
            window.switchDiscipline(disc);
        });
        selectClasseEl.__multiDispatchListener = true;
    }

    // ============================================================
    // LANCEMENT DE LA DISCIPLINE PAR DÉFAUT
    // ============================================================
    setTimeout(() => {
        const savedDisc = localStorage.getItem('eps_arena_current_discipline') || 'multi';
        window.switchDiscipline(savedDisc);
    }, 100);
}

export default {
    initActivities
};
