// src/js/ui/prof/layout.js
import { db, ref, onValue } from '../../core/firebase-service.js';
import { 
    initIntervalTimer, 
    startTimer, 
    stopTimer, 
    resetTimer, 
    backToSettings, 
    savePreset, 
    loadPreset, 
    deletePreset 
} from '../../modules/commun/timer.js';
import { initCalculateur } from '../../modules/commun/calculateur.js';
import '../../services/sync-service.js';
import { MENU } from './menu.js';
import { initCompteEnseignant } from './compte-enseignant.js';
import { identiteCourante } from '../../core/auth-service.js';
import { alignerEspaceLocal } from '../../core/espace-local.js';
import { initTuilesAdmin, rafraichirTuilesAdmin } from '../admin/admin-tuiles.js';

let sidebarCollapsed = localStorage.getItem('eps_arena_sidebar_collapsed') === '1';
const sectionsSauvees = JSON.parse(localStorage.getItem('eps_arena_sidebar_sections') || 'null');
let expandedSections = Array.isArray(sectionsSauvees) ? sectionsSauvees : ['organisation'];

function renderSidebar() {
    const nav = document.getElementById('sidebarNav');
    if (!nav) return;

    nav.innerHTML = MENU.map(section => `
        <div class="mb-1">
            <button onclick="toggleSection('${section.id}')" data-section="${section.id}" title="${section.section}"
                    class="sidebar-section w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-bold transition-colors">
                <span class="sidebar-icon text-lg leading-none shrink-0">${section.icon}</span>
                <span class="sidebar-label whitespace-nowrap">${section.section}</span>
                <span class="sidebar-chevron ml-auto text-[10px] text-slate-500" id="chevron-${section.id}">▸</span>
            </button>
            <div id="section-items-${section.id}" class="sidebar-items">
                ${section.items.map(item => `
                    <button onclick="switchTab('${item.view}')" data-view="${item.view}" title="${item.label}"
                            class="sidebar-item w-full flex items-center gap-3 pl-9 pr-3 py-2 rounded-xl text-sm font-bold transition-colors">
                        <span class="sidebar-icon text-lg leading-none shrink-0">${item.icon}</span>
                        <span class="sidebar-label whitespace-nowrap">${item.label}</span>
                    </button>
                `).join('')}
            </div>
        </div>
    `).join('');

    appliquerEtatSidebar();
    // Vue active par défaut : admin
    nav.querySelector('.sidebar-item[data-view="admin"]')?.classList.add('sidebar-active');
}

function appliquerEtatSidebar() {
    const aside = document.getElementById('sidebar');
    const title = document.getElementById('sidebarTitle');
    const footer = document.getElementById('sidebarFooterLabel');
    if (aside) aside.style.width = sidebarCollapsed ? '4rem' : '15rem';
    if (title) title.style.display = sidebarCollapsed ? 'none' : '';
    if (footer) footer.style.display = sidebarCollapsed ? 'none' : '';
    document.querySelectorAll('#sidebarNav .sidebar-label, #sidebarNav .sidebar-chevron').forEach(el => {
        el.style.display = sidebarCollapsed ? 'none' : '';
    });
    document.querySelectorAll('#sidebarNav .sidebar-section').forEach(el => {
        el.classList.toggle('justify-center', sidebarCollapsed);
    });
    document.querySelectorAll('#sidebarNav .sidebar-items').forEach(el => {
        const sectionId = el.id.replace('section-items-', '');
        if (sidebarCollapsed) {
            el.classList.add('hidden');
        } else {
            el.classList.toggle('hidden', !expandedSections.includes(sectionId));
        }
    });
    document.querySelectorAll('#sidebarNav .sidebar-chevron').forEach(el => {
        const id = el.id.replace('chevron-', '');
        el.textContent = expandedSections.includes(id) ? '▾' : '▸';
    });
}

window.toggleSidebar = function() {
    sidebarCollapsed = !sidebarCollapsed;
    localStorage.setItem('eps_arena_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    appliquerEtatSidebar();
};

window.toggleSection = function(id) {
    if (sidebarCollapsed) {
        sidebarCollapsed = false;
        localStorage.setItem('eps_arena_sidebar_collapsed', '0');
        expandedSections = [id];
    } else if (expandedSections.includes(id)) {
        expandedSections = expandedSections.filter(x => x !== id);
    } else {
        expandedSections.push(id);
    }
    localStorage.setItem('eps_arena_sidebar_sections', JSON.stringify(expandedSections));
    appliquerEtatSidebar();
};

export function initLayout() {

    // Exposer les fonctions du Timer
    window.startTimer = startTimer;
    window.stopTimer = stopTimer;
    window.resetTimer = resetTimer;
    window.backToSettings = backToSettings;
    window.savePreset = savePreset;
    window.loadPreset = loadPreset;
    window.deletePreset = deletePreset;

    window.openTool = function(toolName) {
        document.getElementById('tools-menu').classList.add('hidden');
        if (toolName === 'timer') {
            document.getElementById('tools-timer-container').classList.remove('hidden');
            initIntervalTimer();
        } else if (toolName === 'calculateur') {
            document.getElementById('tools-calculator').classList.remove('hidden');
            initCalculateur();
        }
    };

    window.backToToolsMenu = function() {
        document.getElementById('tools-timer-container').classList.add('hidden');
        document.getElementById('tools-calculator').classList.add('hidden');
        document.getElementById('tools-menu').classList.remove('hidden');
    };

    // 1. Gestion des onglets (CORRIGÉ : on n'utilise plus el.style.display pour les vues standard)
    let currentTab = '';

    // Le bouton d'en-tête (« 📡 Publier la classe » / « ⏹ Terminer la séance »)
    // reste visible tant qu'une session court, même depuis un autre onglet :
    // sinon, un professeur qui referme le QR puis change d'onglet n'a plus
    // aucun moyen de terminer la séance. `session-panneau.js` publie cet
    // état dans `window.epsArenaSessionActive` et prévient par l'événement
    // `session-etat-change`.
    function majVisibiliteTransmettre() {
        const btn = document.getElementById('btnTransmettre');
        const btnRouvrir = document.getElementById('btnRouvrirSession');
        const classe = document.getElementById('selectClasse')?.value || '';
        const session = window.epsArenaSessionActive === true;
        const afficher = session || (currentTab === 'activities' && !!classe);
        if (btn) btn.classList.toggle('hidden', !afficher);
        // La pastille ne sert qu'à retrouver le QR d'une session en cours.
        if (btnRouvrir) btnRouvrir.classList.toggle('hidden', !session);
        // Live / TV : visibles dès qu'une activité est lancée (session ouverte),
        // quel que soit l'onglet — sinon ils resteraient perdus dans la page
        // Activités. Ils ramènent ensuite sur l'onglet Activités au clic.
        const btnLive = document.getElementById('btnHeaderLive');
        const btnTV = document.getElementById('btnHeaderTV');
        if (btnLive) btnLive.classList.toggle('hidden', !session);
        if (btnTV) btnTV.classList.toggle('hidden', !session);
    }

    window.switchTab = function(tabName) {
        currentTab = tabName;
    // 'sync' figure dans la liste : le panneau Synchronisation n'est visible
    // que sur l'onglet Administration, et seulement si sa tuile est ouverte
    // (c'est admin-tuiles.js qui le décide, jamais switchTab).
    ['admin', 'activities', 'live', 'tools', 'evaluations', 'carnet', 'inaptitudes', 'sync', 'cross', 'scancamera', 'presences', 'planner', 'calendrier', 'groupes', 'plan', 'unss'].forEach(t => {
        const viewId = 'view' + t.charAt(0).toUpperCase() + t.slice(1);
        const el = document.getElementById(viewId);
        if (el) el.classList.add('hidden');
    });

    const tvView = document.getElementById('viewTV');
    if (tvView) {
        if (tabName === 'tv') {
            tvView.style.display = 'block';
        } else {
            tvView.classList.add('hidden');
            tvView.style.display = 'none';
            tvView.style.height = '';
        }
    }

    // Surbrillance de l'item actif dans la barre latérale
    document.querySelectorAll('#sidebarNav .sidebar-item').forEach(btn => {
        btn.classList.toggle('sidebar-active', btn.dataset.view === tabName);
    });
    // Déplier automatiquement la section de l'onglet actif
    const btnActif = document.querySelector(`#sidebarNav .sidebar-item[data-view="${tabName}"]`);
    if (btnActif) {
        const section = btnActif.closest('.sidebar-items');
        const sectionId = section ? section.id.replace('section-items-', '') : '';
        if (sectionId && !expandedSections.includes(sectionId)) {
            expandedSections.push(sectionId);
            localStorage.setItem('eps_arena_sidebar_sections', JSON.stringify(expandedSections));
            appliquerEtatSidebar();
        }
    }

    if (tabName !== 'tv') {
        const targetView = document.getElementById('view' + tabName.charAt(0).toUpperCase() + tabName.slice(1));
        if (targetView) {
            targetView.classList.remove('hidden');
            targetView.style.display = '';
        }
    }

    if (tabName === 'evaluations') {
    import('../../modules/grilles/grilles-interface.js').then(m => {
        m.initGrillesInterface();
    }).catch(err => console.error('Erreur init Grilles :', err));
}
if (tabName === 'cross') {
    import('../../modules/cross/cross-interface.js').then(m => m.initCrossInterface());
}
if (tabName === 'scancamera') {
    import('../../modules/scan-camera/scan-camera-interface.js').then(m => m.initScanCameraInterface());
}
if (tabName === 'presences') {
    import('../../carnet/appel.js').then(m => {
        m.initAppelInterface();
    }).catch(err => console.error('Erreur init Appel :', err));
}
if (tabName === 'planner') {
    import('../../carnet/planner.js').then(m => {
        m.initPlannerInterface();
    }).catch(err => console.error('Erreur init Planner :', err));
}
if (tabName === 'calendrier') {
    import('../../carnet/calendrier.js').then(m => {
        m.initCalendrierInterface();
    }).catch(err => console.error('Erreur init Calendrier :', err));
}
if (tabName === 'groupes') {
    import('../../carnet/groupes.js').then(m => {
        m.initGroupesInterface();
    }).catch(err => console.error('Erreur init Groupes :', err));
}
if (tabName === 'plan') {
    import('../../carnet/plan.js').then(m => {
        m.initPlanInterface();
    }).catch(err => console.error('Erreur init Plan :', err));
}
if (tabName === 'unss') {
    import('../../carnet/unss.js').then(m => {
        m.initUnssInterface();
    }).catch(err => console.error('Erreur init UNSS :', err));
}
if (tabName === 'carnet') {
    import('../../carnet/carnet.js').then(m => {
        m.initCarnetInterface();
    }).catch(err => console.error('Erreur init Carnet :', err));
}
if (tabName === 'inaptitudes') {
    import('../../carnet/bilan-inaptitudes.js').then(m => {
        m.initBilanInaptitudes();
    }).catch(err => console.error('Erreur init Inaptitudes :', err));
}
// 🔁 La synchronisation entre appareils est devenue une TUILE de l'onglet
// Administration : sa visibilité appartient à `ui/admin/admin-tuiles.js`
// (`ouvrirSectionAdmin('sync')`), pas à `switchTab`. On se contente ici de
// rafraîchir les badges à chaque retour sur l'onglet — classes, élèves et
// météo ont pu changer depuis un autre onglet.
if (tabName === 'admin') rafraichirTuilesAdmin();
    majVisibiliteTransmettre();
};

    // Boutons d'en-tête « 📊 Live » / « 📺 TV » : ils ramènent sur l'onglet
    // Activités puis affichent le bon sous-onglet. La discipline courante est
    // déjà restaurée (eps_arena_current_discipline), donc le rendu est correct.
    window.ouvrirLiveHeader = function() {
        if (currentTab !== 'activities') switchTab('activities');
        if (typeof window.switchActivitySubTab === 'function') window.switchActivitySubTab('live');
    };
    window.ouvrirTVHeader = function() {
        if (currentTab !== 'activities') switchTab('activities');
        if (typeof window.switchActivitySubTab === 'function') window.switchActivitySubTab('tv');
    };

    // 2. Gestion des classes
    function initClassesSelect() {
        const select = document.getElementById('selectClasse');
        if (!select) return; 
        select.innerHTML = '<option value="">-- Classe --</option>';
        let classes = JSON.parse(localStorage.getItem('eps_arena_classes')) || [];
        classes.forEach(nom => {
            const option = document.createElement('option');
            option.value = nom;
            option.textContent = nom;
            select.appendChild(option);
        });
    }
    initClassesSelect();
    const selectClasseEl = document.getElementById('selectClasse');
    if (selectClasseEl) selectClasseEl.addEventListener('change', majVisibiliteTransmettre);

    // `session-panneau.js` émet cet événement dès que la session s'ouvre ou
    // se ferme : le bouton d'en-tête apparaît/disparaît sans attendre un
    // changement d'onglet.
    document.addEventListener('session-etat-change', majVisibiliteTransmettre);
    majVisibiliteTransmettre();

    window.addClasse = function() {
        const input = document.getElementById('inputNouvelleClasse');
        const nom = (input ? input.value : '').trim();
        if (!nom) {
            if (input) input.focus();
            return alert("Saisis un nom de classe.");
        }
        let classes = JSON.parse(localStorage.getItem('eps_arena_classes')) || [];
        if (!classes.includes(nom)) {
            classes.push(nom);
            localStorage.setItem('eps_arena_classes', JSON.stringify(classes));
            const select = document.getElementById('selectClasse');
            if (select) {
                const option = document.createElement('option');
                option.value = nom; option.textContent = nom;
                select.appendChild(option); select.value = nom;
                select.dispatchEvent(new Event('change'));
            }
            if (input) input.value = '';
            alert("Classe ajoutée !");
            // La tuile « Identité & classes » compte les classes : on la prévient.
            document.dispatchEvent(new Event('admin-etat-change'));
        } else {
            alert("Cette classe existe déjà.");
            const select = document.getElementById('selectClasse');
            if (select) {
                select.value = nom; select.dispatchEvent(new Event('change'));
            }
        }
    };

    // 3. Espace de travail (uid du compte propriétaire)
    const profInput = document.getElementById('profCode');
    if (profInput) {
        profInput.value = localStorage.getItem('eps_arena_profCode') || '';
        profInput.addEventListener('change', (e) => {
            // Pas de majuscules : un uid Firebase y est sensible.
            const valeur = e.target.value.trim();
            localStorage.setItem('eps_arena_profCode', valeur);
            // Les écouteurs Firebase de la page visent l'ancien espace : on
            // recharge pour repartir sur le bon (sinon l'écran ment).
            location.reload();
        });
    }

    // 4. Connexion Firebase
    onValue(ref(db, '.info/connected'), (snap) => {
        const dot = document.getElementById('connDot');
        const label = document.getElementById('connLabel');
        if (dot && label) {
            dot.className = "w-3 h-3 rounded-full " + (snap.val() ? "bg-emerald-500" : "bg-red-500");
            label.textContent = snap.val() ? "En ligne" : "Hors ligne";
        }
    });

    renderSidebar();

    // Grille de tuiles de l'onglet Administration. Sans `#admin-tuiles`
    // (autres pages), l'init ne fait rien : inutile de tester sa présence.
    // Elle branche aussi l'écoute de `admin-etat-change`, l'événement émis
    // par les écrans qui modifient une donnée lue par les badges.
    initTuilesAdmin();

    // Bloc « Compte enseignant » de l'onglet Administration.
    // Il ne fait rien si son conteneur est absent (pages sans onglet admin).
    try {
        initCompteEnseignant();
    } catch (err) {
        console.error('Erreur init Compte enseignant :', err);
    }

    // L'espace adressé par l'appareil est vérifié sur TOUTES les pages qui
    // passent par ici, y compris celles sans bloc Administration (poste
    // élève). Firebase restaure la session sans repasser par « Se
    // connecter » : sans cette vérification, un appareil resté sur un
    // ancien code prof viserait `data/profs/<ancien code>`, un dossier
    // inexistant — et tous les modules paraîtraient vides, sans erreur.
    // `alignerEspaceLocal` recharge la page une seule fois (marque en
    // sessionStorage), et ne fait jamais rien pour une session anonyme.
    identiteCourante()
        .then((identite) => {
            const alignement = alignerEspaceLocal(identite.ownerUid);
            if (alignement.action === 'bloque') {
                console.warn(
                    '[Espace] Réalignement impossible (' + alignement.raison + ') :',
                    alignement.actuel || '(vide)', '→', alignement.cible
                );
            }
        })
        .catch((erreur) => console.warn('[Espace] Vérification impossible :', erreur));
}