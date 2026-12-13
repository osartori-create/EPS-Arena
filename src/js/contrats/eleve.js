// src/js/contrats/eleve.js
// Coque légère de la version autonome « Escalade – Contrats » (côté élève / kiosk).
// Réutilise intégralement escalade-contrats-kiosk.js (aucune modification).
// Transport v0 : Firebase (config + évaluations anonymes par code personnel).

import { db, ref, onValue, getEtab } from '../core/firebase-service.js';
import { initContratsKiosk, cleanupContratsKiosk } from '../modules/escalade/escalade-contrats-kiosk.js';
import { preparerSessionGroupe } from '../core/groupe-session.js';
import { identiteCourante } from '../core/auth-service.js';

const KEY_PROF = 'eps_arena_profCode';
const KEY_CLASSES = 'eps_arena_classes';
const DEFAULT_PROF_CODE = 'CONTRATS';

let profCode = DEFAULT_PROF_CODE;
let classesFirebase = {};
let classesListener = null;

// ============================================================
// POINT D'ENTRÉE
// ============================================================
export async function initContratsElevePage() {
    // Jumelage éventuel de l'iPad (?owner=…#e=…&p=…) : si un compte
    // de groupe est consommé, la page recharge et l'on ne va pas plus loin.
    await preparerSessionGroupe();

    const params = new URLSearchParams(window.location.search);

    // `owner` (uid) remplace l'ancien `prof`. `prof` reste accepté : des QR
    // déjà imprimés circulent peut-être encore dans les classeurs.
    profCode = String(
        params.get('owner') || params.get('prof') || localStorage.getItem(KEY_PROF) || DEFAULT_PROF_CODE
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
        statut('Aucune classe publiée. Le professeur doit d’abord cliquer sur « Transmettre ».');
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
    const moduleEl = document.getElementById('contrats-module');
    const label = document.getElementById('kiosk-classe-label');

    if (setup) setup.classList.add('hidden');
    if (screen) screen.classList.remove('hidden');
    if (label) label.textContent = classe;
    if (moduleEl) {
        moduleEl.classList.remove('hidden');
        moduleEl.innerHTML = '';
    }

    initContratsKiosk(classe);
}

function retourChoix() {
    try { cleanupContratsKiosk(); } catch (e) { /* noop */ }

    const moduleEl = document.getElementById('contrats-module');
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

