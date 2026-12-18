// src/js/ui/eleve/eleve-app.js
import { getEtab, db, ref, onValue, push, assurerRNE } from '../../core/firebase-service.js';
import { getPerformancePath } from '../../core/firebase-service.js';
import { preparerSessionGroupe } from '../../core/groupe-session.js';
import {
    CLE_SESSION_KIOSK_GENERIQUE,
    normaliserTokenSession,
    estSessionActive
} from '../../core/session-classe.js';
import {
    lireSessionFirebase,
    ecouterSessionFirebase
} from '../../core/session-firebase.js';
import { calculateClimbingPoints, BAREME } from '../../modules/escalade/escalade-calculations.js';
import { BAREME_ESCALADE } from '../../config/constants.js';
import { initEscaladeKiosk, sendEscalade as sendEscaladeAction } from '../../modules/eleve/escalade-kiosk.js';
import { showFeedback, showTeamMountain } from './eleve-actions.js';
import { initBadmintonKiosk } from '../../modules/badminton/badminton-dispatcher.js';
import { initOrientShowKiosk } from '../../modules/eleve/orientshow-kiosk.js';
import { initTournoi } from '../../modules/tournoi/tournoi-dispatcher.js';
import { initBlocKiosk, cleanupBlocKiosk } from '../../modules/escalade/escalade-kiosk-blocs.js';
import { initNatationKiosk } from '../../modules/natation/natation-kiosk.js';
import { initNatationKohLantaKiosk } from '../../modules/natation/natation-koh-lanta-kiosk.js';
import { initNatationLongueKiosk } from '../../modules/natation/natation-longue-kiosk.js';
import { initRelaisKiosk, cleanupRelaisKiosk } from '../../modules/relais/relais-kiosk.js';
import { initGrillesKiosk, cleanupGrillesKiosk } from '../../modules/grilles/grilles-kiosk.js';
import { initDemiFondKiosk, cleanupDemiFondKiosk } from '../../modules/demi-fond/demifond-kiosk.js';
import { initSuiviKiosk, cleanupSuiviKiosk } from '../../modules/escalade/escalade-voies-kiosk.js';
import { initContratsKiosk, cleanupContratsKiosk } from '../../modules/escalade/escalade-contrats-kiosk.js';
import { initContratsKiosk as initGymContratsKiosk, cleanupContratsKiosk as cleanupGymContratsKiosk } from '../../modules/gym/gym-contrats-kiosk.js';
import { initContratsKiosk as initCrossTrainingKiosk } from '../../modules/cross-training/cross-training-kiosk.js';
import { initAcrosportKiosk, cleanupAcrosportKiosk } from '../../modules/acrosport/acrosport-kiosk.js';
import { initDanseKiosk, cleanupDanseKiosk } from '../../modules/danse/danse-kiosk.js';
import { afficherPaveCode } from './saisie-code-kiosk.js';

export { db };

let selectedClass = "";
let selectedCode = "";
// Code personnel (codeAutoEval) saisi au pavé, pour les activités individuelles.
let selectedCodeAutoEval = "";
let currentConfig = null;
let currentConfigListener = null;
let arcathlonConfigListener = null;

// ---- Session de classe (facultative) ------------------------------
// Le jeton vient du QR (`?s=…`) ; il est mémorisé pour survivre à un
// rechargement du kiosk en pleine séance (F5 sur un iPad, écran verrouillé).
// La clé est PROPRE à cette page : `eleve.html` et `contrats-eleve.html`
// partagent le même localStorage.
let sessionToken = '';
let sessionListener = null;
let sessionVerrouillee = false;

const classSelect = document.getElementById('class-select');
const waitingScreen = document.getElementById('waiting-screen');
const loginScreen = document.getElementById('login-screen');
const activityScreen = document.getElementById('activity-screen');
const codeList = document.getElementById('code-list');
const activityTitle = document.getElementById('activity-title');
const escaladeModule = document.getElementById('escalade-module');
const coModule = document.getElementById('co-module');
const multiModule = document.getElementById('multi-module');
const osModule = document.getElementById('orientshow-module');
const badmintonModule = document.getElementById('badminton-module');
const natationModule = document.getElementById('natation-module');
const relaisModule = document.getElementById('relais-module');
const grillesModule = document.getElementById('grilles-module');
const demiFondModule = document.getElementById('demi-fond-module');
const suiviModule = document.getElementById('suivi-module');
const contratsModule = document.getElementById('contrats-module');
const gymContratsModule = document.getElementById('gym-contrats-module');
const crossTrainingModule = document.getElementById('cross-training-module');
const acrosportModule = document.getElementById('acrosport-module');
const danseModule = document.getElementById('danse-module');
const codeInfo = document.getElementById('code-info');
const btnQuit = document.getElementById('btn-quit');
const btnBackTerrain = document.getElementById('btn-back-terrain');

export async function initApp() {
    // ✅ DÉTECTION MODE CROSS KIOSK (URL paramétrée)
    const params = new URLSearchParams(window.location.search);
    // Jumelage éventuel de l'iPad (compte de groupe). Doit précéder la lecture
    // de l'espace : si le compte en apporte un, il n'y a rien à saisir.
    await preparerSessionGroupe();
    // Compatibilité : ne fait plus rien (l'espace ne dépend plus du RNE).
    await assurerRNE();
    const mode = params.get('mode');
    if (mode && mode.startsWith('cross-')) {
        console.log('[eleve] Mode cross kiosk détecté :', mode);
        import('../../modules/cross/cross-kiosk.js').then(m => {
            m.initCrossKiosk(mode, params);
        }).catch(err => {
            console.error('Erreur chargement kiosk cross :', err);
        });
        return;  // on ne continue PAS le flux normal
    }

    if (mode === 'scan-camera') {
        console.log('[eleve] Mode scan caméra détecté :', mode);
        import('../../modules/scan-camera/scan-camera-kiosk.js').then(m => {
            m.initScanCameraKiosk(mode, params);
        }).catch(err => {
            console.error('Erreur chargement kiosk scan caméra :', err);
        });
        return;  // on ne continue PAS le flux normal
    }

    // ---- Session de classe (QR « ?s=… ») ---------------------------
    // Un jeton connu prend la main : c'est lui qui désigne l'espace et la
    // classe, et c'est lui qui verrouillera le kiosk en fin de séance.
    const jetonUrl = normaliserTokenSession(params.get('s'));
    if (jetonUrl) memoriserSession(jetonUrl);
    sessionToken = jetonUrl || lireSessionMemorisee();

    let sessionClasse = '';
    let sessionEspace = '';
    if (sessionToken) {
        const session = await lireSessionFirebase(sessionToken);
        if (session === null) {
            // Jeton inconnu (session purgée, faute de frappe, autre base) : on
            // repart en kiosk ordinaire plutôt que de rester bloqué. Une
            // lecture IMPOSSIBLE (`undefined` : hors ligne) garde le jeton.
            oublierSession();
            sessionToken = '';
        } else if (session) {
            if (!estSessionActive(session)) {
                afficherSessionFinie('Cette session est déjà terminée. Demande le nouveau QR au professeur.');
                return;
            }
            sessionClasse = String(session.classe || '').trim();
            sessionEspace = String(session.espace || '').trim();
        }
    }

    currentConfig = null;
    showWaiting();

    const profCodeInput = document.getElementById('profCodeInput');
    // La session désigne elle-même l'espace : c'est le seul chemin qui
    // n'ouvre pas la porte à un élève saisissant un autre uid.
    let profCode = sessionEspace
        || (profCodeInput ? profCodeInput.value.trim() : '')
        || localStorage.getItem('eps_arena_profCode')
        || 'DEFAULT';
    if (profCodeInput) {
        profCodeInput.value = profCode;
        profCodeInput.addEventListener('change', () => {
            localStorage.setItem('eps_arena_profCode', profCodeInput.value.trim());
            location.reload();
        });
    }
    localStorage.setItem('eps_arena_profCode', profCode);
    console.log('[eleve] profCode utilisé :', profCode);

    const activeClassesRef = ref(db, `${getEtab()}/profs/${profCode}/active_classes`);
    onValue(activeClassesRef, (snap) => {
        const data = snap.val() || {};
        classSelect.innerHTML = '<option value="">-- Choisir la classe --</option>' + 
            Object.keys(data).map(c => `<option value="${c}">${c}</option>`).join('');
    });

    classSelect.addEventListener('change', () => chargerClasse(classSelect.value));

    // Un QR de session court-circuite le sélecteur : la classe est imposée.
    if (sessionClasse) activerModeSession(sessionClasse, chargerClasse);

    /**
     * Branche le kiosk sur une classe : c'est ici que la config arrive et
     * décide de l'écran. Extraite du `change` pour être appelable par la
     * session (QR), qui n'a aucun sélecteur à manipuler.
     */
    function chargerClasse(classe) {
        selectedClass = String(classe || '').trim();
        if (!selectedClass) return;

        if (currentConfigListener) {
            currentConfigListener();
            currentConfigListener = null;
        }
        if (arcathlonConfigListener) {
            arcathlonConfigListener();
            arcathlonConfigListener = null;
        }

        const configRef = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/config`);
        currentConfigListener = onValue(configRef, (snap) => {
            const config = snap.val();
            console.log('[eleve] Config principale reçue :', config);
            if (config && config.activite) {
                currentConfig = config;
                if (config.activite === 'arcathlon') {
                    console.log('[eleve] Activité Arcathlon détectée (config principale)');
                    showLoginArcathlon();
                } else if (config.activite === 'natation') {
                    console.log('[eleve] Activité Natation détectée');
                    masquerElementsCO();
                    showLoginNatation();
                } else if (config.activite === 'relais') {
                    console.log('[eleve] Activité Relais détectée');
                    masquerElementsCO();
                    showLoginRelais();
                } else if (config.activite === 'grilles') {
    console.log('[eleve] Activité Auto-évaluation détectée');
    masquerElementsCO();
    showLoginGrilles();
} else if (config.activite === 'demi-fond') {
    console.log('[eleve] Activité 1/2 Fond détectée');
    masquerElementsCO();
    showLoginDemiFond();
} else if (config.activite === 'escalade-suivi') {
    console.log('[eleve] Activité Suivi des réalisations détectée');
    masquerElementsCO();
    showLoginSuivi();
} else if (config.activite === 'escalade-contrats') {
    console.log('[eleve] Activité Contrats escalade détectée');
    masquerElementsCO();
    showLoginContrats();
} else if (config.activite === 'gym-contrats') {
    console.log('[eleve] Activité Gym – Contrats détectée');
    masquerElementsCO();
    showLoginGym();
} else if (config.activite === 'cross-training') {
    console.log('[eleve] Activité Cross Training – Contrats détectée');
    masquerElementsCO();
    showLoginCrossTraining();
} else if (config.activite === 'danse') {
    console.log('[eleve] Activité Danse détectée');
    masquerElementsCO();
    showLoginDanse();
} else if (config.activite === 'acrosport') {
    console.log('[eleve] Activité Acrosport détectée');
    masquerElementsCO();
    showLoginAcrosport();
} else if (config.activite === 'escalade' && Array.isArray(config.sousModules) && config.sousModules.length > 1) {
    console.log('[eleve] Escalade multi-ateliers détectée', config.sousModules);
    currentConfig = config;
    afficherChoixAtelier();
} else if (config.activite === 'ppg') {
    console.log('[eleve] Activité PPG détectée');
    masquerElementsCO();
    showLoginPPG();
} else if (['escalade', 'co', 'orientshow', 'badminton', 'multi', 'tournoi', 'bloccontest'].includes(config.activite)) {
                    currentConfig = config;
                    afficherElementsCO();
                    showLogin();
                } else {
                    showWaiting();
                }
            } else {
                const arcConfigRef = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/arcathlon/config`);
                if (arcathlonConfigListener) arcathlonConfigListener();
                arcathlonConfigListener = onValue(arcConfigRef, (snap) => {
                    const arcConfig = snap.val();
                    console.log('[eleve] Config Arcathlon (sous-chemin) reçue :', arcConfig ? 'présente' : 'absente');
                    if (arcConfig && Object.keys(arcConfig).length > 0) {
                        currentConfig = { activite: 'arcathlon' };
                        console.log('[eleve] Activité Arcathlon détectée via sous-chemin');
                        showLoginArcathlon();
                    } else {
                        showWaiting();
                    }
                }, { onlyOnce: true });
            }
        });
    }

    showWaiting();
}

// ============================================================
// SESSION DE CLASSE (QR « ?s=… »)
// ============================================================
function memoriserSession(jeton) {
    try { localStorage.setItem(CLE_SESSION_KIOSK_GENERIQUE, jeton); } catch (e) { /* stockage refusé */ }
}

function lireSessionMemorisee() {
    try {
        return normaliserTokenSession(localStorage.getItem(CLE_SESSION_KIOSK_GENERIQUE));
    } catch (e) {
        return '';
    }
}

function oublierSession() {
    try { localStorage.removeItem(CLE_SESSION_KIOSK_GENERIQUE); } catch (e) { /* noop */ }
}

/**
 * L'iPad est ouvert par le QR de session : on entre directement dans la
 * classe désignée par le serveur, sans rien demander à l'élève.
 *
 * Le sélecteur de classe et le champ « Espace (uid) » disparaissent : ce
 * sont eux qui permettraient de sortir de la séance (autre classe, autre
 * espace), et c'est le professeur qui pilote l'ouverture.
 */
function activerModeSession(classe, charger) {
    sessionVerrouillee = false;

    const bandeau = document.getElementById('session-bandeau');
    if (bandeau) {
        const libelle = bandeau.querySelector('[data-session-classe]');
        if (libelle) libelle.textContent = classe;
        bandeau.classList.remove('hidden');
    }

    ['class-select', 'profCodeInput'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    ecouterVerrouillageSession();
    if (typeof charger === 'function') charger(classe);
}

/** Verrouillage temps réel : la session écoutée ne doit jamais rester ouverte. */
function ecouterVerrouillageSession() {
    if (sessionListener) { sessionListener(); sessionListener = null; }
    sessionListener = ecouterSessionFirebase(sessionToken, (maj) => {
        if (!estSessionActive(maj)) verrouillerSession('Le professeur a terminé la session.');
    }, (erreur) => {
        console.warn('[eleve] Suivi de session indisponible :', erreur);
    });
}

/**
 * Bloque le kiosk : plus aucun module, plus aucune saisie. L'élève rend
 * l'iPad ; le jeton est oublié pour qu'un rechargement ne rouvre rien.
 */
function verrouillerSession(message) {
    if (sessionVerrouillee) return;
    sessionVerrouillee = true;

    if (sessionListener) { sessionListener(); sessionListener = null; }
    if (currentConfigListener) { currentConfigListener(); currentConfigListener = null; }
    if (arcathlonConfigListener) { arcathlonConfigListener(); arcathlonConfigListener = null; }

    // Le jeton est CONSERVÉ (contrairement à la page Contrats) : un
    // rechargement de l'iPad — ou un élève qui appuie sur « Quitter » —
    // relit la même session, la trouve fermée, et retrouve cet écran de
    // verrouillage. Le prochain QR en apportera un nouveau.
    const bandeau = document.getElementById('session-bandeau');
    if (bandeau) bandeau.classList.add('hidden');

    afficherSessionFinie(message);
}

/** Écran « session terminée » : ni classe, ni code, ni retour en arrière. */
function afficherSessionFinie(message) {
    ['waiting-screen', 'login-screen', 'activity-screen'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    ['class-select', 'profCodeInput'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    const bandeau = document.getElementById('session-bandeau');
    if (bandeau) bandeau.classList.add('hidden');

    const fin = document.getElementById('session-finie');
    if (!fin) {
        // Page mise en cache avant l'ajout de l'écran : plutôt qu'une page
        // blanche, on dit clairement à l'élève que la séance est close.
        alert(message || 'Session terminée. Demande le nouveau QR au professeur.');
        return;
    }
    const zone = fin.querySelector('[data-session-message]');
    if (zone && message) zone.textContent = message;
    fin.classList.remove('hidden');
}

// ============================================================
// MASQUAGE / AFFICHAGE DES ÉLÉMENTS CO
// ============================================================
function masquerElementsCO() {
    if (codeInfo) codeInfo.style.display = 'none';
    if (btnQuit) btnQuit.style.display = 'none';
    if (btnBackTerrain) btnBackTerrain.style.display = 'none';
}

function afficherElementsCO() {
    if (codeInfo) codeInfo.style.display = '';
    if (btnQuit) btnQuit.style.display = '';
    if (btnBackTerrain) btnBackTerrain.style.display = 'none';
}

function masquerTousLesModules() {
    // Modules dont l'affichage force aussi `style.display = 'block'`.
    // Il faut donc réinitialiser l'inline display, sinon la classe .hidden est
    // écrasée par le style inline et l'écran reste visible (empilement).
    [
        'orientshow-module', 'co-module', 'natation-module', 'relais-module',
        'grilles-module', 'suivi-module', 'contrats-module', 'gym-contrats-module', 'cross-training-module', 'acrosport-module', 'danse-module', 'atelier-module',
        'demi-fond-module', 'ppg-module', 'bloc-kiosk-container'
    ].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden');
            el.style.display = 'none';
        }
    });

    // Modules gérés uniquement par la classe .hidden (affichage sans style inline).
    [
        'escalade-module', 'escalade-cordee-gate', 'multi-module', 'badminton-module',
        'arcathlon-module', 'tournoi-module'
    ].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
}

// ============================================================
// ÉCRANS
// ============================================================
function showWaiting() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.add('hidden');
    waitingScreen.classList.remove('hidden');
    afficherElementsCO();
}

// ============================================================
// ESCALADE CLASSIQUE — saisie par code personnel (pavé)
// ============================================================
// Construit un index { codePersonnel: {...} } à partir de la config transmise.
//  - Format actuel : { activite:'escalade', codes:['1234','5678', …] }.
//    Les cordées, elles, se composent au kiosk (/escalade/groupees).
//  - Ancien format : { A:['code1','code2'], … } (groupes letterés + rôles).
// Renvoie null si la config est au format historique (nombres = effectifs) ou
// ne contient aucun code.
function extraireIndexCodesEscalade(cfg) {
    if (!cfg) return null;
    const index = {};

    // Format actuel : liste plate des codes personnels (aucun groupe transmis).
    if (Array.isArray(cfg.codes)) {
        cfg.codes.forEach(code => {
            const c = String(code ?? '').trim();
            if (c) index[c] = { code: c };
        });
        if (Object.keys(index).length) return index;
    }

    // Ancien format : groupes letterés dont les valeurs sont des tableaux de codes.
    let aDesCodes = false;
    Object.keys(cfg).forEach(cle => {
        if (cle === 'activite' || cle === 'sousModules' || cle === 'codes') return;
        const val = cfg[cle];
        if (!Array.isArray(val)) return;
        val.forEach((code, i) => {
            const c = String(code ?? '').trim();
            if (!c) return;
            index[c] = { groupe: cle, role: i + 1 };
            aDesCodes = true;
        });
    });
    return aDesCodes ? index : null;
}

// Lance le kiosque escalade classique avec le code PERSONNEL de l'élève.
// C'est ce code qui identifie l'élève partout ensuite (cordée, montées, exports).
function selectionnerEscalade(codePersonnel) {
    selectedCode = codePersonnel;
    selectedCodeAutoEval = codePersonnel;
    document.getElementById('selected-code').innerText = codePersonnel;
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    masquerTousLesModules();
    codeInfo.classList.remove('hidden');
    if (escaladeModule) {
        // initEscaladeKiosk décide : cordée déjà composée -> formulaire de montée,
        // sinon -> écran de composition de la cordée (cf. escalade-kiosk.js).
        initEscaladeKiosk(selectedClass, codePersonnel);
    }
}

// Affiche le pavé de saisie du code personnel de l'escalade classique.
function renderPaveEscalade(index) {
    const renderPave = (erreur) => {
        activityTitle.innerText = 'Escalade — code personnel';
        codeInfo.classList.add('hidden');
        btnQuit.classList.remove('hidden');
        codeList.className = 'block';
        afficherPaveCode(codeList, {
            titre: 'Escalade classique',
            sousTitre: 'Entre ton numéro personnel',
            emoji: '🧗',
            maxLength: 4,
            prefixe: 'esc',
            erreur,
            onValider: (numero) => {
                if (!index[numero]) {
                    renderPave(`Code ${numero} inconnu. Vérifie auprès de ton prof.`);
                    return;
                }
                selectionnerEscalade(numero);
            }
        });
    };
    renderPave('');
}

// Grille de secours (config historique : effectifs par groupe).
function renderGrilleEscalade(cfg) {
    codeList.className = 'grid grid-cols-3 gap-3';
    codeList.innerHTML = '';
    Object.keys(cfg).forEach(cle => {
        if (cle === 'activite' || cle === 'sousModules' || cle === 'codes') return;
        const val = cfg[cle];
        const count = typeof val === 'number' ? val : (Array.isArray(val) ? val.length : 0);
        for (let i = 0; i < count; i++) {
            const code = `${cle}${i + 1}`;
            const btn = document.createElement('button');
            btn.className = "bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform";
            btn.innerText = code;
            btn.onclick = () => selectionnerEscalade(code);
            codeList.appendChild(btn);
        }
    });
}

// Prépare l'écran de login de l'escalade classique.
// Renvoie true si l'écran a été pris en charge.
function showLoginEscaladeClassique(config) {
    // 1) Codes déjà présents dans la config principale.
    const indexDirect = extraireIndexCodesEscalade(config);
    if (indexDirect) {
        renderPaveEscalade(indexDirect);
        return true;
    }

    // 2) Config historique (effectifs) → on laisse la grille générique exister.
    const aDesEffectifs = Object.keys(config).some(
        cle => cle !== 'activite' && cle !== 'sousModules' && typeof config[cle] === 'number'
    );
    if (aDesEffectifs) return false;

    // 3) Config stockée dans le nœud escalade/config (transmission classique).
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const cfgRef = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/escalade/config`);
    onValue(cfgRef, (snap) => {
        const data = snap.val() || {};
        const index = extraireIndexCodesEscalade(data);
        // Une config réduite à { activite, codes:[] } ne contient aucun code :
        // elle ne doit pas faire apparaître une grille vide.
        const aDesGroupes = Object.keys(data).some(
            cle => cle !== 'activite' && cle !== 'sousModules' && cle !== 'codes'
        );
        if (index) {
            renderPaveEscalade(index);
        } else if (aDesGroupes) {
            renderGrilleEscalade(data);
        } else {
            codeList.className = 'grid grid-cols-3 gap-3';
            codeList.innerHTML = '<p class="text-slate-400 text-center py-6">⏳ Aucun code transmis pour l\'instant.<br>Demande à ton prof de transmettre la configuration, puis recharge la page.</p>';
        }
    }, { onlyOnce: true });
    return true;
}

function showLogin() {
    setContainerWidth(false);
    afficherElementsCO();
    
    loginScreen.classList.remove('hidden');
    activityScreen.classList.add('hidden');
    waitingScreen.classList.add('hidden');
    codeList.innerHTML = '';
    codeList.className = 'grid grid-cols-3 gap-3';
    const config = currentConfig;
    activityTitle.innerText = "Choisis ton code";
    
    if (!config || Object.keys(config).length === 0) {
        codeList.innerHTML = '<p class="text-red-400 text-center">Aucune activité transmise.<br>Veuillez patienter...</p>';
        return;
    }

    // SPÉCIAL ESCALADE CLASSIQUE — saisie par code personnel (pavé numérique)
    if (config.activite === 'escalade' && showLoginEscaladeClassique(config)) {
        return;
    }

        // SPÉCIAL GRILLES
    if (config.activite === 'grilles') {
        showLoginGrilles();
        return;
    }

    // SPÉCIAL BADMINTON
    if (config.activite === 'badminton') {
        setContainerWidth(true);
        loginScreen.classList.add('hidden');
        activityScreen.classList.remove('hidden');
        masquerTousLesModules();
        codeInfo.classList.add('hidden');
        btnQuit.classList.add('hidden');
        btnBackTerrain.classList.remove('hidden');
        document.getElementById('main-container').classList.remove('max-w-md');
        document.getElementById('main-container').classList.add('max-w-7xl');
        badmintonModule.classList.remove('hidden');
        console.log('Lancement Badminton pour classe :', selectedClass);
        initBadmintonKiosk(selectedClass);
        return;
    }

    // SPÉCIAL TOURNOI
    if (config.activite === 'tournoi') {
        setContainerWidth(true);
        loginScreen.classList.add('hidden');
        activityScreen.classList.remove('hidden');
        masquerTousLesModules();
        codeInfo.classList.add('hidden');
        btnQuit.classList.add('hidden');
        btnBackTerrain.classList.add('hidden');
        document.getElementById('main-container').classList.remove('max-w-md');
        document.getElementById('main-container').classList.add('max-w-7xl');

        let tournoiModule = document.getElementById('tournoi-module');
        if (!tournoiModule) {
            tournoiModule = document.createElement('div');
            tournoiModule.id = 'tournoi-module';
            tournoiModule.className = 'space-y-4 module';
            activityScreen.appendChild(tournoiModule);
        }
        tournoiModule.classList.remove('hidden');
        console.log('🏆 Lancement Tournoi pour classe :', selectedClass);
        initTournoi(selectedClass, config.mode || 'elimination');
        return;
    }

    // SPÉCIAL BLOC CONTEST
    if (config.activite === 'bloccontest') {
        loginScreen.classList.remove('hidden');
        activityScreen.classList.add('hidden');
        waitingScreen.classList.add('hidden');
        codeList.innerHTML = '';
        activityTitle.innerText = "Choisis ton code";

        const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
        const blocConfigRef = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/bloccontest/config`);
        onValue(blocConfigRef, (snap) => {
            const blocConfig = snap.val();
            if (blocConfig && blocConfig.groupes) {
                const groupes = blocConfig.groupes;
                Object.keys(groupes).forEach(lettre => {
                    const membres = groupes[lettre] || [];
                    membres.forEach((eleveId, index) => {
                        const code = `${lettre}${index + 1}`;
                        const btn = document.createElement('button');
                        btn.className = "bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform";
                        btn.innerText = code;
                        btn.onclick = () => {
                            selectedCode = code;
                            document.getElementById('selected-code').innerText = code;
                            loginScreen.classList.add('hidden');
                            activityScreen.classList.remove('hidden');
                            masquerTousLesModules();
                            let blocContainer = document.getElementById('bloc-kiosk-container');
                            if (!blocContainer) {
                                blocContainer = document.createElement('div');
                                blocContainer.id = 'bloc-kiosk-container';
                                blocContainer.className = 'space-y-4 module';
                                activityScreen.appendChild(blocContainer);
                            }
                            blocContainer.style.display = 'block';
                            blocContainer.classList.remove('hidden');
                            import('../../modules/escalade/escalade-kiosk-blocs.js').then(module => {
                                module.initBlocKiosk(selectedClass, code);
                            }).catch(err => {
                                console.error('Erreur chargement Bloc Kiosk :', err);
                                blocContainer.innerHTML = `<div class="text-center py-10 text-red-400"><p>❌ Erreur de chargement du module.</p></div>`;
                            });
                        };
                        codeList.appendChild(btn);
                    });
                });
            } else {
                codeList.innerHTML = '<p class="text-slate-400 text-center">⏳ En attente de la configuration du professeur...</p>';
            }
        }, { onlyOnce: true });
        return;
    }


    // SPÉCIAL ORIENTSHOW
    if (config.activite === 'orientshow') {
        loginScreen.classList.remove('hidden');
        activityScreen.classList.add('hidden');
        waitingScreen.classList.add('hidden');
        codeList.innerHTML = '';
        activityTitle.innerText = "Choisis ton code";

        const couleurs = ['NOIR', 'ROUGE', 'BLEU', 'VERT', 'JAUNE'];
        const colorMap = {
            NOIR: 'bg-black text-white border-slate-600',
            ROUGE: 'bg-red-600 text-white border-red-900',
            BLEU: 'bg-blue-600 text-white border-blue-900',
            VERT: 'bg-green-600 text-white border-green-900',
            JAUNE: 'bg-yellow-500 text-black border-yellow-700'
        };
        let hasCodes = false;
        couleurs.forEach(couleur => {
            const count = config[couleur];
            if (count && typeof count === 'number' && count > 0) {
                hasCodes = true;
                const colorClass = colorMap[couleur] || 'bg-slate-700 text-white border-slate-600';
                for (let i = 1; i <= count; i++) {
                    const code = `${couleur}_${i}`;
                    const btn = document.createElement('button');
                    btn.className = `w-16 h-16 rounded-full border-2 ${colorClass} font-black text-2xl flex items-center justify-center transition-transform active:scale-95 hover:scale-105`;
                    btn.textContent = i;
                    btn.dataset.code = code;
                    btn.onclick = () => {
                        selectedCode = code;
                        document.getElementById('selected-code').innerText = code;
                        loginScreen.classList.add('hidden');
                        activityScreen.classList.remove('hidden');
                        masquerTousLesModules();
                        if (osModule) {
                            osModule.classList.remove('hidden');
                            osModule.style.display = 'block';
                            import('../../modules/eleve/orientshow-kiosk.js').then(module => {
                                module.initOrientShowKiosk(selectedClass, code, currentConfig);
                            }).catch(err => {
                                console.error('Erreur chargement OrientShow Kiosk :', err);
                                osModule.innerHTML = `<div class="text-center py-10 text-red-400"><p>❌ Erreur de chargement du module.</p></div>`;
                            });
                        }
                    };
                    codeList.appendChild(btn);
                }
            }
        });
        if (!hasCodes) {
            codeList.innerHTML = '<p class="text-slate-400 text-center">⏳ En attente de la configuration du professeur...</p>';
        }
        return;
    }

    // SPÉCIAL CO
    if (config.activite === 'co') {
        loginScreen.classList.remove('hidden');
        activityScreen.classList.add('hidden');
        waitingScreen.classList.add('hidden');
        codeList.innerHTML = '';
        activityTitle.innerText = "Choisis ton code";

        const letters = ['A','B','C','D','E','F'];
        letters.forEach(l => {
            for (let i = 1; i <= 6; i++) {
                const code = `${l}${i}`;
                const btn = document.createElement('button');
                btn.className = "bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform";
                btn.innerText = code;
                btn.onclick = () => {
                    selectedCode = code;
                    document.getElementById('selected-code').innerText = code;
                    loginScreen.classList.add('hidden');
                    activityScreen.classList.remove('hidden');
                    masquerTousLesModules();
                    coModule.classList.remove('hidden');
                    coModule.style.display = 'block';
                    import('../../modules/co/co-kiosk.js').then(module => {
                        module.initCoKiosk(selectedClass, code);
                    }).catch(err => {
                        console.error('Erreur CO kiosk :', err);
                        coModule.innerHTML = `<div class="text-center py-10 text-red-400"><p>❌ Erreur de chargement du module.</p></div>`;
                    });
                };
                codeList.appendChild(btn);
            }
        });
        return;
    }

    // AUTRES ACTIVITÉS (escalade, multi)
    masquerTousLesModules();
    codeInfo.classList.remove('hidden');
    btnQuit.classList.remove('hidden');
    btnBackTerrain.classList.add('hidden');

    const ignoreKeys = ['activite', 'matrice', 'startTime', 'endTime', 'matrix', 'nbCircuits', 'nbCouleurs'];
    Object.keys(config).forEach(key => {
        if (ignoreKeys.includes(key)) return;
        let count = 0;
        if (typeof config[key] === 'number') count = config[key];
        else if (Array.isArray(config[key])) count = config[key].length;
        for (let i = 0; i < count; i++) {
            const code = `${key}${i + 1}`;
            const btn = document.createElement('button');
            btn.className = "bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform";
            btn.innerText = code;
            btn.onclick = () => selectCode(code);
            codeList.appendChild(btn);
        }
    });
}

// ============================================================
// SPÉCIAL NATATION
// ============================================================
function showLoginNatation() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (natationModule) {
        natationModule.classList.remove('hidden');
        natationModule.style.display = 'block';
        const mode = currentConfig && currentConfig.mode;
        if (mode === 'koh-lanta') {
            initNatationKohLantaKiosk(selectedClass);
        } else if (mode === 'longue') {
            initNatationLongueKiosk(selectedClass);
        } else {
            initNatationKiosk(selectedClass);
        }
    } else {
        console.warn('Conteneur natation-module introuvable');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL RELAIS
// ============================================================
function showLoginRelais() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (relaisModule) {
        relaisModule.classList.remove('hidden');
        relaisModule.style.display = 'block';
        initRelaisKiosk(selectedClass, '');
    } else {
        console.warn('Conteneur relais-module introuvable');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL GRILLES (auto-évaluation)
// ============================================================
function showLoginGrilles() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (grillesModule) {
        grillesModule.classList.remove('hidden');
        grillesModule.style.display = 'block';
        initGrillesKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur grilles-module introuvable !');
    }

    masquerElementsCO();
}
// ============================================================
// SPÉCIAL SUIVI DES RÉALISATIONS
// ============================================================
function showLoginSuivi() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (suiviModule) {
        suiviModule.classList.remove('hidden');
        suiviModule.style.display = 'block';
        initSuiviKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur suivi-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL CONTRATS ESCALADE
// ============================================================
function showLoginContrats() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (contratsModule) {
        contratsModule.classList.remove('hidden');
        contratsModule.style.display = 'block';
        initContratsKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur contrats-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL GYM – CONTRATS
// ============================================================
function showLoginGym() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (gymContratsModule) {
        gymContratsModule.classList.remove('hidden');
        gymContratsModule.style.display = 'block';
        initGymContratsKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur gym-contrats-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL CROSS TRAINING – CONTRATS
// ============================================================
function showLoginCrossTraining() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (crossTrainingModule) {
        crossTrainingModule.classList.remove('hidden');
        crossTrainingModule.style.display = 'block';
        initCrossTrainingKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur cross-training-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL DANSE (La Phrase)
// ============================================================
function showLoginDanse() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (danseModule) {
        danseModule.classList.remove('hidden');
        danseModule.style.display = 'block';
        initDanseKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur danse-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL ACROSPORT
// ============================================================
function showLoginAcrosport() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (acrosportModule) {
        acrosportModule.classList.remove('hidden');
        acrosportModule.style.display = 'block';
        initAcrosportKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur acrosport-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// ESCALADE — CHOIX DE L'ATELIER (multi-sous-modules)
// ============================================================
const ATELIERS_ESCALADE = {
    contrats: { label: 'Contrats (évaluation par contrats)', emoji: '⛰️' },
    suivi: { label: 'Suivi des réalisations', emoji: '🏔️' },
    bloc: { label: 'Bloc Contest', emoji: '🧗' },
    classique: { label: 'Escalade classique', emoji: '🧗' }
};

function afficherChoixAtelier() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');
    setContainerWidth(true);
    masquerTousLesModules();

    let el = document.getElementById('atelier-module');
    if (!el) {
        el = document.createElement('div');
        el.id = 'atelier-module';
        el.className = 'space-y-4';
        activityScreen.appendChild(el);
    }
    el.classList.remove('hidden');
    el.style.display = 'block';

    const sousModules = currentConfig.sousModules || [];
    const boutons = sousModules.map(sm => {
        const a = ATELIERS_ESCALADE[sm] || { label: sm, emoji: '🎯' };
        return `<button onclick="window.choisirAtelier('${sm}')" class="w-full bg-slate-700 hover:bg-slate-600 py-10 px-6 rounded-2xl font-black text-2xl leading-snug text-white active:scale-95 transition-transform"><span class="block text-5xl mb-3">${a.emoji}</span><span class="block whitespace-normal break-words">${a.label}</span></button>`;
    }).join('');

    el.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Choisis ton atelier</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">Classe : ${selectedClass}</p>
            <div class="space-y-3">${boutons}</div>
        </div>
    `;
}

window.choisirAtelier = function(sm) {
    const atelierEl = document.getElementById('atelier-module');
    if (atelierEl) {
        atelierEl.style.display = 'none';
        atelierEl.innerHTML = '';
    }
    if (sm === 'contrats') {
        showLoginContrats();
    } else if (sm === 'suivi') {
        showLoginSuivi();
    } else if (sm === 'bloc') {
        currentConfig = { ...currentConfig, activite: 'bloccontest' };
        showLogin();
    } else if (sm === 'classique') {
        currentConfig = { ...currentConfig, activite: 'escalade' };
        showLogin();
    }
};

// ============================================================
// SPÉCIAL 1/2 FOND
// ============================================================
function showLoginDemiFond() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    if (demiFondModule) {
        demiFondModule.classList.remove('hidden');
        demiFondModule.style.display = 'block';
        initDemiFondKiosk(selectedClass);
    } else {
        console.error('[eleve] Conteneur demi-fond-module introuvable !');
    }

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL PPG
// ============================================================
function showLoginPPG() {
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');

    setContainerWidth(true);
    masquerTousLesModules();

    let ppgModule = document.getElementById('ppg-module');
    if (!ppgModule) {
        ppgModule = document.createElement('div');
        ppgModule.id = 'ppg-module';
        ppgModule.className = 'space-y-4 module';
        activityScreen.appendChild(ppgModule);
    }
    ppgModule.classList.remove('hidden');
    ppgModule.style.display = 'block';

    import('../../modules/ppg/ppg-kiosk.js')
        .then(m => m.initPPGKiosk(selectedClass))
        .catch(err => {
            console.error('Erreur chargement PPG Kiosk :', err);
            ppgModule.innerHTML = '<p class="text-red-400 text-center py-10">❌ Erreur de chargement du module PPG.</p>';
        });

    masquerElementsCO();
}

// ============================================================
// SPÉCIAL ARCATHLON
// ============================================================
function showLoginArcathlon() {
    waitingScreen.classList.add('hidden');
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');

    masquerTousLesModules();
    codeInfo.classList.add('hidden');
    btnQuit.classList.add('hidden');
    btnBackTerrain.classList.remove('hidden');

    let arcModule = document.getElementById('arcathlon-module');
    if (!arcModule) {
        arcModule = document.createElement('div');
        arcModule.id = 'arcathlon-module';
        arcModule.className = 'space-y-4 module';
        activityScreen.appendChild(arcModule);
    }
    arcModule.classList.remove('hidden');

    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const arcConfigRef = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/arcathlon/config`);
    onValue(arcConfigRef, (snap) => {
        const arcConfig = snap.val();
        const equipes = arcConfig?.equipes || {};

        // Index code personnel → code interne (`${eqId}_${maillot}`).
        // Disponible dès que la config a été (re)transmise avec `codeAutoEval`.
        const parCode = {};
        for (const [eqId, eqData] of Object.entries(equipes)) {
            (eqData.membres || []).forEach(m => {
                if (m.absent || m.inapte) return;
                const num = String(m.codeAutoEval ?? '').trim();
                if (!num) return;
                parCode[num] = `${eqId}_${m.maillot}`;
            });
        }

        if (Object.keys(parCode).length > 0) {
            const renderPave = (erreur) => {
                afficherPaveCode(arcModule, {
                    titre: 'Arcathlon',
                    sousTitre: 'Entre ton code personnel',
                    emoji: '🏹',
                    maxLength: 4,
                    prefixe: 'arc',
                    erreur,
                    onValider: (numero) => {
                        const code = parCode[numero];
                        if (!code) {
                            renderPave(`Code ${numero} inconnu. Vérifie auprès de ton prof.`);
                            return;
                        }
                        window.selectMaillotArcathlon(code);
                    }
                });
            };
            renderPave('');
            return;
        }

        // Repli (ancienne config sans codeAutoEval) : sélection par équipe.
        let html = `<div class="text-center py-6"><h2 class="text-2xl font-black text-white mb-4">Choisis ton équipe</h2><div class="grid grid-cols-2 md:grid-cols-3 gap-4 max-w-md mx-auto">`;
        let hasEquipes = false;
        for (const [eqId, eqData] of Object.entries(equipes)) {
            const membres = eqData.membres || [];
            const presents = membres.filter(m => !m.absent && !m.inapte);
            if (presents.length === 0) continue;
            hasEquipes = true;
            html += `<button class="bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform" onclick="window.selectEquipeArcathlon('${eqId}')">${eqId}</button>`;
        }
        if (!hasEquipes) {
            html = '<p class="text-red-400 text-center">Aucune équipe disponible avec des membres présents.</p>';
        } else {
            html += '</div></div>';
        }
        arcModule.innerHTML = html;
    }, { onlyOnce: true });

    window.selectEquipeArcathlon = (equipeId) => {
        const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
        const arcConfigRef2 = ref(db, `${getEtab()}/profs/${profCode}/${selectedClass}/arcathlon/config`);
        onValue(arcConfigRef2, (snap) => {
            const arcConfig = snap.val();
            const equipes = arcConfig?.equipes || {};
            const eqData = equipes[equipeId];
            if (!eqData) { alert('Équipe introuvable.'); return; }
            const pin = eqData.pin || '000';
            arcModule.innerHTML = `
                <div class="text-center py-6">
                    <h2 class="text-2xl font-black text-white mb-2">Équipe ${equipeId}</h2>
                    <p class="text-sm text-slate-400 mb-4">Entrez le code PIN (3 chiffres)</p>
                    <div id="pinDisplay" class="bg-slate-950 border-2 border-slate-700 w-48 h-14 rounded-xl flex items-center justify-center text-3xl font-mono tracking-[0.6em] mb-4 text-emerald-400 shadow-inner mx-auto"></div>
                    <div class="grid grid-cols-3 gap-3 max-w-xs mx-auto">
                        ${[1,2,3,4,5,6,7,8,9].map(n => `<button onclick="window.addPinArcathlon(${n})" class="bg-slate-800 w-16 h-16 rounded-xl text-2xl font-black active:bg-blue-600">${n}</button>`).join('')}
                        <button onclick="window.clearPinArcathlon()" class="bg-red-950 text-red-400 w-16 h-16 rounded-xl text-xs font-black uppercase border border-red-800 active:bg-red-800">Effacer</button>
                        <button onclick="window.addPinArcathlon(0)" class="bg-slate-800 w-16 h-16 rounded-xl text-2xl font-black active:bg-blue-600">0</button>
                        <button onclick="window.validatePinArcathlon('${equipeId}')" class="bg-emerald-600 text-white w-16 h-16 rounded-xl text-xs font-black uppercase border-2 border-emerald-400 active:bg-emerald-700">OK</button>
                    </div>
                    <button onclick="window.retourChoixEquipeArcathlon()" class="mt-6 bg-slate-700 px-6 py-3 rounded-xl font-black text-sm text-white active:scale-95">
                        ← Changer d'équipe
                    </button>
                </div>
            `;

            let inputPin = '';
            window.addPinArcathlon = (num) => {
                if (inputPin.length < 3) {
                    inputPin += num;
                    document.getElementById('pinDisplay').textContent = '•'.repeat(inputPin.length);
                }
            };
            window.clearPinArcathlon = () => {
                inputPin = '';
                document.getElementById('pinDisplay').textContent = '';
            };
            window.validatePinArcathlon = (eqId) => {
                if (inputPin === pin) {
                    const membres = eqData.membres || [];
                    const presents = membres.filter(m => !m.absent && !m.inapte);
                    let html = `<div class="text-center py-6"><h2 class="text-2xl font-black text-white mb-4">Choisis ton maillot</h2><div class="grid grid-cols-2 md:grid-cols-3 gap-4 max-w-md mx-auto">`;
                    presents.forEach(m => {
                        const code = `${eqId}_${m.maillot}`;
                        html += `<button class="bg-blue-600 p-4 rounded-xl font-black text-white text-xl active:scale-95 transition-transform" onclick="window.selectMaillotArcathlon('${code}')">${m.maillot}</button>`;
                    });
                    if (presents.length === 0) {
                        html = '<p class="text-red-400 text-center">Aucun maillot disponible.</p>';
                    } else {
                        html += '</div></div>';
                    }
                    arcModule.innerHTML = html;
                } else {
                    alert('❌ Code PIN incorrect.');
                    window.clearPinArcathlon();
                }
            };
            window.retourChoixEquipeArcathlon = () => { showLoginArcathlon(); };
        }, { onlyOnce: true });
    };

    window.selectMaillotArcathlon = (code) => {
        selectedCode = code;
        arcModule.innerHTML = '<div class="text-center py-10 text-slate-400"><p>Chargement...</p></div>';
        import('../../modules/arcathlon/arcathlon-kiosk.js')
            .then(m => { m.initArcathlonKiosk(selectedClass, selectedCode); })
            .catch(err => {
                console.error('Erreur chargement Arcathlon :', err);
                arcModule.innerHTML = `
                    <div class="text-center py-10 text-red-400">
                        <p>❌ Erreur de chargement du module.</p>
                        <p class="text-xs text-slate-500 mt-2">${err.message}</p>
                        <button onclick="window.retourClasseArcathlon()" class="mt-4 bg-slate-700 px-6 py-3 rounded-xl font-black text-sm text-white active:scale-95">
                            ← Retour
                        </button>
                    </div>
                `;
            });
    };

    window.retourClasseArcathlon = () => {
        activityScreen.classList.add('hidden');
        loginScreen.classList.remove('hidden');
        if (arcModule) arcModule.classList.add('hidden');
        showLogin();
    };
}

// ============================================================
// SÉLECTION D'UN CODE
// ============================================================
function selectCode(code) {
    selectedCode = code;
    selectedCodeAutoEval = '';
    document.getElementById('selected-code').innerText = code;
    loginScreen.classList.add('hidden');
    activityScreen.classList.remove('hidden');

    masquerTousLesModules();

    if (currentConfig.activite === 'escalade') {
        // initEscaladeKiosk gère lui-même l'affichage (cordée / composition).
        initEscaladeKiosk(selectedClass, selectedCode);
    }
    else if (currentConfig.activite === 'co') {
        coModule.classList.remove('hidden');
        console.log('CO kiosk à implémenter');
    }
    else if (currentConfig.activite === 'orientshow') {
        if (osModule) {
            osModule.classList.remove('hidden');
            osModule.style.display = 'block';
            import('../../modules/eleve/orientshow-kiosk.js').then(module => {
                module.initOrientShowKiosk(selectedClass, code, currentConfig);
            }).catch(err => {
                console.error('Erreur chargement OrientShow Kiosk :', err);
                osModule.innerHTML = `<div class="text-center py-10 text-red-400"><p>❌ Erreur de chargement du module.</p></div>`;
            });
        }
    }
    else if (currentConfig.activite === 'arcathlon') {
        let arcModule = document.getElementById('arcathlon-module');
        if (!arcModule) {
            arcModule = document.createElement('div');
            arcModule.id = 'arcathlon-module';
            arcModule.className = 'hidden space-y-4 module';
            activityScreen.appendChild(arcModule);
        }
        arcModule.classList.remove('hidden');
        arcModule.innerHTML = '<div class="text-center py-10 text-slate-400"><p>Chargement...</p></div>';
        import('../../modules/arcathlon/arcathlon-kiosk.js')
            .then(m => { m.initArcathlonKiosk(selectedClass, selectedCode); })
            .catch(err => {
                console.error('Erreur chargement Arcathlon :', err);
                arcModule.innerHTML = `
                    <div class="text-center py-10 text-red-400">
                        <p>❌ Erreur de chargement du module.</p>
                        <button onclick="window.resetToLogin()" class="mt-4 bg-slate-700 px-6 py-3 rounded-xl font-black text-sm text-white active:scale-95">
                            ← Retour
                        </button>
                    </div>
                `;
            });
    }
    else if (currentConfig.activite === 'bloccontest') {
        let blocContainer = document.getElementById('bloc-kiosk-container');
        if (!blocContainer) {
            blocContainer = document.createElement('div');
            blocContainer.id = 'bloc-kiosk-container';
            blocContainer.className = 'space-y-4 module';
            activityScreen.appendChild(blocContainer);
        }
        blocContainer.style.display = 'block';
        blocContainer.classList.remove('hidden');
        import('../../modules/escalade/escalade-kiosk-blocs.js').then(module => {
            module.initBlocKiosk(selectedClass, code);
        }).catch(err => {
            console.error('Erreur chargement Bloc Kiosk :', err);
            blocContainer.innerHTML = `<div class="text-center py-10 text-red-400"><p>❌ Erreur de chargement du module.</p></div>`;
        });
    }
    else if (currentConfig.activite === 'natation') {
        if (natationModule) {
            natationModule.classList.remove('hidden');
            natationModule.style.display = 'block';
            masquerElementsCO();
            const mode = currentConfig && currentConfig.mode;
            if (mode === 'koh-lanta') {
                initNatationKohLantaKiosk(selectedClass);
            } else if (mode === 'longue') {
                initNatationLongueKiosk(selectedClass);
            } else {
                initNatationKiosk(selectedClass);
            }
        }
    }
    else if (currentConfig.activite === 'relais') {
        if (relaisModule) {
            relaisModule.classList.remove('hidden');
            relaisModule.style.display = 'block';
            masquerElementsCO();
            initRelaisKiosk(selectedClass, '');
        }
    }
    else if (currentConfig.activite === 'grilles') {
        if (grillesModule) {
            grillesModule.classList.remove('hidden');
            grillesModule.style.display = 'block';
            masquerElementsCO();
            initGrillesKiosk(selectedClass);
        }
    }
    else {
        multiModule.classList.remove('hidden');
    }
}

// ============================================================
// EXPOSITION GLOBALE
// ============================================================
window.sendEscalade = sendEscaladeAction;
window.sendBalise = () => { console.log("Balise envoyée"); };
window.startChrono = () => { console.log("Chrono démarré"); };
window.stopChrono = () => { console.log("Chrono arrêté"); };
window.resetToLogin = resetToLogin;

// ============================================================
// EXPORTS
// ============================================================
export function getSelectedClass() { return selectedClass; }
export function getSelectedCode() { return selectedCode; }
export function getSelectedCodeAutoEval() { return selectedCodeAutoEval; }
export function getDB() { return db; }
export function getConfig() { return currentConfig; }

export function resetToLogin() {
    // Session terminée : plus aucun retour possible, même via un module qui
    // appellerait « Quitter » / « Changer de classe ».
    if (sessionVerrouillee) {
        afficherSessionFinie('Le professeur a terminé la session.');
        return;
    }
    setContainerWidth(false);

    selectedCode = '';
    selectedCodeAutoEval = '';
    document.getElementById('selected-code').innerText = '--';

    if (osModule) {
        osModule.style.display = 'none';
        osModule.innerHTML = '';
    }
    if (natationModule) {
        natationModule.style.display = 'none';
        natationModule.innerHTML = '';
    }
    if (relaisModule) {
        relaisModule.style.display = 'none';
        relaisModule.innerHTML = '';
    }
    if (grillesModule) {
        grillesModule.style.display = 'none';
        grillesModule.innerHTML = '';
    }
    if (demiFondModule) {
        demiFondModule.style.display = 'none';
        demiFondModule.innerHTML = '';
    }
    if (suiviModule) {
        suiviModule.style.display = 'none';
        suiviModule.innerHTML = '';
    }
    if (contratsModule) {
        contratsModule.style.display = 'none';
        contratsModule.innerHTML = '';
    }
    if (gymContratsModule) {
        gymContratsModule.style.display = 'none';
        gymContratsModule.innerHTML = '';
    }
    if (danseModule) {
        danseModule.style.display = 'none';
        danseModule.innerHTML = '';
    }
    if (acrosportModule) {
        acrosportModule.style.display = 'none';
        acrosportModule.innerHTML = '';
    }
    const atelierEl = document.getElementById('atelier-module');
    if (atelierEl) {
        atelierEl.style.display = 'none';
        atelierEl.innerHTML = '';
    }

    const ppgModuleEl = document.getElementById('ppg-module');
    if (ppgModuleEl) {
        ppgModuleEl.style.display = 'none';
        ppgModuleEl.innerHTML = '';
    }

    if (typeof cleanupDemiFondKiosk === 'function') cleanupDemiFondKiosk();
    if (typeof cleanupSuiviKiosk === 'function') cleanupSuiviKiosk();
    if (typeof cleanupContratsKiosk === 'function') cleanupContratsKiosk();
    if (typeof cleanupDanseKiosk === 'function') cleanupDanseKiosk();
    if (typeof cleanupAcrosportKiosk === 'function') cleanupAcrosportKiosk();
    if (typeof cleanupGrillesKiosk === 'function') cleanupGrillesKiosk();
    if (typeof cleanupRelaisKiosk === 'function') cleanupRelaisKiosk();

    import('../../modules/eleve/orientshow-kiosk.js').then(module => {
        if (module.cleanupOrientShowKiosk) module.cleanupOrientShowKiosk();
    }).catch(() => {});

    afficherElementsCO();

    if (currentConfig && currentConfig.activite === 'grilles') {
        showLoginGrilles();
        return;
    }

    showLogin();
}

// ============================================================
// GESTION DE LA LARGEUR DU CONTENEUR
// ============================================================
const mainContainer = document.getElementById('main-container');

function setContainerWidth(wide) {
    if (!mainContainer) return;
    if (wide) {
        mainContainer.classList.remove('max-w-md');
        mainContainer.classList.add('max-w-7xl');
        mainContainer.classList.add('w-full');
        mainContainer.classList.add('px-4');
    } else {
        mainContainer.classList.remove('max-w-7xl', 'w-full', 'px-4');
        mainContainer.classList.add('max-w-md');
    }
}