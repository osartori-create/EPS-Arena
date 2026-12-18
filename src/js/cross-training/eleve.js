// src/js/cross-training/eleve.js
// Coque légère de la version autonome « Cross Training – Contrats » (côté élève / kiosk).
// Réutilise intégralement cross-training-kiosk.js (aucune modification).
// Transport : Firebase (config + évaluations anonymes par code personnel).

import { db, ref, onValue, getEtab } from '../core/firebase-service.js';
import { initContratsKiosk, cleanupContratsKiosk } from '../modules/cross-training/cross-training-kiosk.js';
import { preparerSessionGroupe } from '../core/groupe-session.js';
import { identiteCourante } from '../core/auth-service.js';
import {
    CLE_SESSION_KIOSK,
    normaliserTokenSession,
    estSessionActive
} from '../contrats/session-contrats.js';
import {
    lireSessionFirebase,
    ecouterSessionFirebase,
    ecouterPublicationClasse
} from '../contrats/session-firebase.js';

const KEY_PROF = 'eps_arena_profCode';
const KEY_CLASSES = 'eps_arena_classes';
const DEFAULT_PROF_CODE = 'CONTRATS';

let profCode = DEFAULT_PROF_CODE;
let classesFirebase = {};
let classesListener = null;

// ---- Session de classe (facultative) ------------------------------
// Le jeton vient du QR (`?s=…`) ; il est mémorisé pour survivre à un
// rechargement du kiosk en pleine séance (F5 sur un iPad, écran verrouillé).
let sessionToken = '';
let sessionListener = null;
let publicationListener = null;
let classeSession = '';
// La classe a-t-elle déjà été vue PUBLIÉE ? Sans cela, une classe jamais
// publiée déclencherait un verrou immédiat au premier instantané « absent ».
let classePublieeVue = false;
let sessionVerrouillee = false;


// ============================================================
// POINT D'ENTRÉE
// ============================================================
export async function initCrossTrainingElevePage() {
    // Jumelage éventuel de l'iPad (?owner=…#e=…&p=…) : si un compte
    // de groupe est consommé, la page recharge et l'on ne va pas plus loin.
    await preparerSessionGroupe();

    const params = new URLSearchParams(window.location.search);

    // ---- Session de classe (QR « ?s=… ») ---------------------------
    // Le jeton est mémorisé : un rechargement en pleine séance ne doit pas
    // renvoyer l'iPad sur l'écran « choisis ta classe ».
    const jetonUrl = normaliserTokenSession(params.get('s'));
    if (jetonUrl) memoriserSession(jetonUrl);
    sessionToken = jetonUrl || lireSessionMemorisee();

    const session = sessionToken ? await lireSessionFirebase(sessionToken) : null;
    if (sessionToken && session === null) {
        // Jeton inconnu (session purgée, faute de frappe, autre base) : on
        // repart en kiosk ordinaire plutôt que de rester bloqué. Une lecture
        // IMPOSSIBLE (undefined : hors ligne) garde le jeton pour plus tard.
        oublierSession();
        sessionToken = '';
    }
    const sessionOuverte = !!session && estSessionActive(session);

    // `owner` (uid) remplace l'ancien `prof`. `prof` reste accepté : des QR
    // déjà imprimés circulent peut-être encore dans les classeurs.
    // Le lien de session, lui, ne porte AUCUN uid : c'est la session qui
    // désigne l'espace de données à lire.
    profCode = String(
        (sessionOuverte && session.espace ? session.espace : '')
        || params.get('owner') || params.get('prof')
        || localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE
    ).trim() || DEFAULT_PROF_CODE;
    localStorage.setItem(KEY_PROF, profCode);

    const profInput = document.getElementById('profCodeInput');
    if (profInput) {
        profInput.value = profCode;
        profInput.addEventListener('change', () => {
            // Pas de majuscules : un uid Firebase y est sensible.
            const valeur = profInput.value.trim() || DEFAULT_PROF_CODE;
            localStorage.setItem(KEY_PROF, valeur);
            location.reload();
        });
    }

    const select = document.getElementById('class-select');
    if (select) select.addEventListener('change', () => majBoutonStart());

    const btnStart = document.getElementById('btnStart');
    if (btnStart) {
        btnStart.addEventListener('click', () => {
            const classe = select ? select.value : '';
            if (!classe) return alert('Choisis ta classe.');
            demarrer(classe);
        });
    }

    const btnRefresh = document.getElementById('btnRefreshClasses');
    if (btnRefresh) {
        btnRefresh.addEventListener('click', () => {
            ecouterClasses();
            statut('Liste des classes actualisée.');
        });
    }

    const btnChange = document.getElementById('btnChangeClass');
    if (btnChange) btnChange.addEventListener('click', retourChoix);

    // Utilisé par escalade-contrats-kiosk.js quand l'élève clique « Quitter ».
    window.resetToLogin = retourChoix;

    ecouterClasses();

    // Un iPad jumelé (compte de groupe) ne doit pas proposer « Professeur » :
    // ce lien mène à l'administration de l'espace, sur un appareil qui n'est
    // pas celui du professeur. Un kiosk non jumelé le garde (dépannage).
    masquerLienProfesseurSiJumelle();
    preparerSortieStandalone();

    // ---- Pilotage par la session ----------------------------------
    // Une session connue prend la main : l'élève n'a rien à choisir, et le
    // kiosk se verrouille dès que le professeur clique « Terminer ».
    if (sessionToken && session) {
        ecouterVerrouillageSession();
        if (sessionOuverte) {
            entrerEnModeSession(session);
            return;
        }
        afficherSessionFinie('Cette session est déjà terminée. Demande le nouveau QR au professeur.');
        return;
    }

    // Lien direct (QR / favori) : contrats-eleve.html?prof=XXX&classe=306
    const classeParam = (params.get('classe') || '').trim();
    if (classeParam) {
        setTimeout(() => {
            const sel = document.getElementById('class-select');
            if (!sel) return;
            if (![...sel.options].some(o => o.value === classeParam)) {
                const opt = document.createElement('option');
                opt.value = classeParam;
                opt.textContent = classeParam;
                sel.appendChild(opt);
            }
            sel.value = classeParam;
            majBoutonStart();
            demarrer(classeParam);
        }, 150);
    }
}

// ============================================================
// LIEN « PROFESSEUR » (masqué sur un kiosk jumelé)
// ============================================================
/**
 * Cache le lien vers contrats.html quand cet iPad est jumelé.
 *
 * Un compte de groupe (`grants/<uid>`) n'est pas le compte du professeur :
 * la page d'administration lui est inutile, et elle exposerait l'espace
 * entier sur un appareil qui circule entre les mains des élèves.
 * Un kiosk sans jumelage garde le lien : c'est le chemin de dépannage.
 */
async function masquerLienProfesseurSiJumelle() {
    const lien = document.getElementById('lienProfesseur');
    if (!lien) return;
    try {
        const identite = await identiteCourante();
        if (identite && identite.grant) lien.classList.add('hidden');
    } catch (err) {
        // Session illisible : on ne cache rien, le lien reste le dépannage.
        console.warn('[Contrats] État du compte illisible :', err);
    }
}

// ============================================================
// SORTIE — APPLICATION PLEIN ÉCRAN (display-mode: standalone)
// ============================================================
// Lancée depuis l'écran d'accueil de l'iPad, la page n'a plus de barre de
// navigateur : ni flèche « retour », ni onglet à fermer. On affiche donc une
// croix de sortie dans l'en-tête, réservée à ce mode : un navigateur classique
// a déjà ses propres commandes.
function preparerSortieStandalone() {
    const autonome = (typeof window.matchMedia === 'function'
            && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
    const btn = document.getElementById('btnSortieStandalone');
    if (!btn || !autonome) return;

    btn.classList.remove('hidden');
    btn.addEventListener('click', () => {
        // Une application installée n'est pas toujours refermable par un
        // script : on tente window.close(), sinon retour à l'accueil du hub.
        try { window.close(); } catch (e) { /* ignoré */ }
        setTimeout(() => {
            if (!window.closed) window.location.href = './maitre.html';
        }, 250);
    });
}

// ============================================================
// CLASSES DISPONIBLES (Firebase active_classes + classes locales)
// ============================================================
function ecouterClasses() {
    if (classesListener) { classesListener(); classesListener = null; }

    classesListener = onValue(ref(db, `${getEtab()}/profs/${profCode}/active_classes`), (snap) => {
        classesFirebase = snap.val() || {};
        renderClasses();
    });
}

function lireClassesLocales() {
    try {
        const liste = JSON.parse(localStorage.getItem(KEY_CLASSES) || '[]');
        return Array.isArray(liste) ? liste : [];
    } catch (e) {
        return [];
    }
}

function renderClasses() {
    const select = document.getElementById('class-select');
    if (!select) return;

    const valeur = select.value;
    const noms = [...new Set([
        ...Object.keys(classesFirebase || {}),
        ...lireClassesLocales()
    ])].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));

    select.innerHTML = '<option value="">-- Choisir la classe --</option>'
        + noms.map(c => `<option value="${echapper(c)}">${echapper(c)}</option>`).join('');

    if (valeur && noms.includes(valeur)) select.value = valeur;

    majBoutonStart();

    if (noms.length === 0) {
        statut('Aucune classe publiée. Le professeur doit d’abord cliquer sur « 📡 Publier la classe ».');
    } else {
        statut(`${noms.length} classe(s) disponible(s).`);
    }
}

function majBoutonStart() {
    const btn = document.getElementById('btnStart');
    const select = document.getElementById('class-select');
    if (!btn || !select) return;
    const pret = !!select.value;
    btn.disabled = !pret;
    btn.style.opacity = pret ? '1' : '0.45';
    btn.style.cursor = pret ? 'pointer' : 'not-allowed';
}

// ============================================================
// KIOSK
// ============================================================
function demarrer(classe) {
    if (!classe) return;

    const setup = document.getElementById('kiosk-setup');
    const screen = document.getElementById('activity-screen');
    const moduleEl = document.getElementById('cross-training-module');
    const label = document.getElementById('kiosk-classe-label');

    if (setup) setup.classList.add('hidden');
    if (screen) screen.classList.remove('hidden');
    if (label) label.textContent = classe;
    if (moduleEl) {
        moduleEl.classList.remove('hidden');
        moduleEl.innerHTML = '';
    }

    initContratsKiosk(classe);

    // Secours : même ouvert par un ANCIEN lien (`?owner=…&classe=…`, sans
    // jeton de session), un « Terminer » retire la classe de
    // `active_classes` et le kiosk se ferme.
    surveillerPublicationClasse(classe);
}

function retourChoix() {
    // En mode session, l'iPad ne permet pas de changer de classe : c'est le
    // professeur qui ouvre et ferme la séance.
    if (classeSession) {
        alert(`Cette tablette suit la session de la classe ${classeSession}.\nC'est le professeur qui la termine.`);
        return;
    }

    try { cleanupContratsKiosk(); } catch (e) { /* noop */ }

    const moduleEl = document.getElementById('cross-training-module');
    if (moduleEl) {
        moduleEl.innerHTML = '';
        moduleEl.classList.add('hidden');
    }
    const screen = document.getElementById('activity-screen');
    if (screen) screen.classList.add('hidden');
    const setup = document.getElementById('kiosk-setup');
    if (setup) setup.classList.remove('hidden');
}

// ============================================================
// SESSION DE CLASSE (QR « ?s=… »)
// ============================================================
function memoriserSession(jeton) {
    try { localStorage.setItem(CLE_SESSION_KIOSK, jeton); } catch (e) { /* stockage refusé */ }
}

function lireSessionMemorisee() {
    try {
        return normaliserTokenSession(localStorage.getItem(CLE_SESSION_KIOSK));
    } catch (e) {
        return '';
    }
}

function oublierSession() {
    try { localStorage.removeItem(CLE_SESSION_KIOSK); } catch (e) { /* noop */ }
}

/**
 * L'iPad est ouvert par le QR de session : on entre directement dans la
 * classe désignée par le serveur, sans rien demander à l'élève.
 */
function entrerEnModeSession(session) {
    const classe = String(session.classe || '').trim();
    if (!classe) {
        afficherSessionFinie('Session sans classe : demande le QR au professeur.');
        return;
    }

    classeSession = classe;
    sessionVerrouillee = false;

    const bandeau = document.getElementById('session-bandeau');
    if (bandeau) {
        const libelle = bandeau.querySelector('[data-session-classe]');
        if (libelle) libelle.textContent = classe;
        bandeau.classList.remove('hidden');
    }

    // Ni changement de classe ni retour : tout est piloté depuis le poste
    // du professeur (le lien « Professeur » resterait un accès admin).
    ['btnChangeClass', 'lienProfesseur'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    const setup = document.getElementById('kiosk-setup');
    if (setup) setup.classList.add('hidden');

    demarrer(classe);
}

/** Verrouillage temps réel : la session écoutée ne doit jamais rester ouverte. */
function ecouterVerrouillageSession() {
    if (sessionListener) { sessionListener(); sessionListener = null; }
    sessionListener = ecouterSessionFirebase(sessionToken, (maj) => {
        if (!estSessionActive(maj)) verrouillerSession('Le professeur a terminé la session.');
    }, (erreur) => {
        console.warn('[Contrats] Suivi de session indisponible :', erreur);
    });
}

/**
 * Surveille la publication de la classe (secours des liens sans jeton).
 * On n'agit qu'après avoir VU la classe publiée : sinon une classe jamais
 * publiée déclencherait un verrou au premier instantané « absent ».
 */
function surveillerPublicationClasse(classe) {
    if (publicationListener) { publicationListener(); publicationListener = null; }
    classePublieeVue = false;

    publicationListener = ecouterPublicationClasse(profCode, classe, (publiee) => {
        if (publiee) { classePublieeVue = true; return; }
        if (classePublieeVue) verrouillerSession('Le professeur a fermé cette classe.');
    });
}

/**
 * Bloque le kiosk : plus aucun module, plus aucune saisie. L'élève rend
 * l'iPad ; le jeton est oublié pour qu'un rechargement ne rouvre rien.
 */
function verrouillerSession(message) {
    if (sessionVerrouillee) return;
    sessionVerrouillee = true;

    try { cleanupContratsKiosk(); } catch (e) { /* noop */ }
    if (sessionListener) { sessionListener(); sessionListener = null; }
    if (publicationListener) { publicationListener(); publicationListener = null; }

    const moduleEl = document.getElementById('cross-training-module');
    if (moduleEl) {
        moduleEl.innerHTML = '';
        moduleEl.classList.add('hidden');
    }

    oublierSession();
    sessionToken = '';
    afficherSessionFinie(message);
}

/** Écran « session terminée » : ni classe, ni code, ni retour en arrière. */
function afficherSessionFinie(message) {
    const setup = document.getElementById('kiosk-setup');
    if (setup) setup.classList.add('hidden');
    const screen = document.getElementById('activity-screen');
    if (screen) screen.classList.add('hidden');

    const fin = document.getElementById('session-finie');
    if (!fin) return;
    const zone = fin.querySelector('[data-session-message]');
    if (zone && message) zone.textContent = message;
    fin.classList.remove('hidden');
}


// ============================================================
// HELPERS
// ============================================================
function statut(message) {
    const el = document.getElementById('kioskStatus');
    if (el) el.textContent = message;
}

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

