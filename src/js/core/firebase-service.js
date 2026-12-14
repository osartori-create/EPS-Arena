// src/js/core/firebase-service.js
// Service centralisé d'accès à Firebase Realtime Database (temps réel séance).
//
// ════════════════════════════════════════════════════════════════
//  RÈGLE : AUCUN chemin ne doit plus être construit en dur dans les
//  modules. Toujours utiliser getEtab() / getProfBasePath() / getPath().
// ════════════════════════════════════════════════════════════════

import { initializeApp } from "https://www.gstatic.com/firebasejs/9.1.3/firebase-app.js";
import { getDatabase, ref, onValue, push, set, update, remove } from "https://www.gstatic.com/firebasejs/9.1.3/firebase-database.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.1.3/firebase-auth.js";
// ────────────────────────────────────────────────────────────────────
//  CONFIGURATION FIREBASE — INLINE (source de vérité unique)
//  Anciennement définie dans src/js/config/firebase-config.js. Elle est
//  désormais embarquée ICI : le démarrage ne dépend plus d'un fichier
//  séparé. Le CDN de GitHub Pages a déjà servi `firebase-config.js` VIDE
//  — import `FIREBASE_CONFIG` absent → toute l'app restait sur une pastille
//  « Connexion » grise, sans la moindre erreur visible.
//  Le fichier config.local.js (gitignoré) reste honoré via
//  window.EPS_ARENA_CONFIG, exactement comme avant.
// ────────────────────────────────────────────────────────────────────
const DEFAULT_DB_URL = 'https://eps-arena-default-rtdb.europe-west1.firebasedatabase.app/';

// Clé historique conservée : elle contient désormais l'UID du propriétaire
// de l'espace (et non plus un « code prof »).
export const CLE_UID = 'eps_arena_profCode';

// UID de repli : un appareil non jumelé écrit dans un espace neutre.
export const UID_REPLI = 'DEFAULT';

function getLocalConfig() {
    if (typeof window !== 'undefined' && window.EPS_ARENA_CONFIG) {
        return window.EPS_ARENA_CONFIG;
    }
    return {};
}

/** UID du propriétaire de l'espace adressé par cet appareil. */
export function getOwnerUid() {
    if (typeof window === 'undefined') return UID_REPLI;
    try {
        const valeur = localStorage.getItem(CLE_UID);
        return (valeur && valeur.trim()) || UID_REPLI;
    } catch (e) {
        return UID_REPLI;
    }
}

/** RNE de l'établissement : descriptif (archives, affichage), plus aucun chemin. */
export function getRNE() {
    if (typeof window !== 'undefined') {
        try {
            const stocke = localStorage.getItem('eps_arena_etabCode');
            if (stocke) return stocke;
        } catch (e) { /* stockage indisponible */ }
    }
    const cfg = getLocalConfig();
    return cfg.rne || '';
}

/** Racine de tous les chemins de données : « data » (constante). */
export function getEtabPath() {
    return 'data';
}

/** Conservée pour compatibilité ascendante : ne fait plus rien. */
export async function assurerRNE() {
    return null;
}

export const FIREBASE_CONFIG = {
    apiKey: getLocalConfig().apiKey || 'AIzaSyBdngK5H6AgTr9g2nE9JH52e1pbiIoi7GM',
    authDomain: getLocalConfig().authDomain || 'eps-arena.firebaseapp.com',
    databaseURL: getLocalConfig().firebaseDatabaseURL || DEFAULT_DB_URL,
    projectId: getLocalConfig().projectId || 'eps-arena',
    storageBucket: getLocalConfig().storageBucket || 'eps-arena.firebasestorage.app',
    messagingSenderId: getLocalConfig().messagingSenderId || '129576505015',
    appId: getLocalConfig().appId || '1:129576505015:web:9b495488b2ae94ad43c732'
};

const app = initializeApp(FIREBASE_CONFIG);
export const db = getDatabase(app);
export { ref, onValue, push, set, update, remove };

// Instance d'authentification unique du projet. Les autres modules (auth-service,
// groupe-session) l'importent d'ici : un seul getAuth() par page, donc une seule
// session persistée (localStorage de Firebase, clé « firebase:authUser:… »).
export const auth = getAuth(app);

/**
 * Attend le premier état d'authentification (session restaurée depuis le
 * navigateur, ou null si aucune). `onAuthStateChanged` se déclenche une fois la
 * restauration terminée : lire `auth.currentUser` juste après `getAuth()` est
 * trop tôt, la restauration est asynchrone.
 */
function attendreEtatAuthInitial() {
    return new Promise((resolve) => {
        let regle = false;
        const regler = (utilisateur) => {
            if (regle) return;
            regle = true;
            clearTimeout(minuteur);
            desabonner();
            resolve(utilisateur);
        };
        const desabonner = onAuthStateChanged(auth, regler);
        // Garde-fou : un état d'auth qui ne se résout pas (réseau lent, jeton à
        // rafraîchir, backend injoignable) ne doit jamais bloquer le démarrage
        // de toute l'application. On retombe sur une session anonyme.
        const minuteur = setTimeout(() => {
            desabonner();
            regler(null);
        }, 8000);
    });
}

// ════════════════════════════════════════════════════════════════
//  AMORÇAGE DE LA SESSION
// ════════════════════════════════════════════════════════════════
//  1. Une session persistée (enseignant ou compte de groupe) est
//     restaurée : on n'y touche surtout pas. Un signInAnonymously
//     écraserait le compte connecté et couperait l'accès aux données.
//  2. Sinon seulement, on ouvre une session anonyme : c'est le mode
//     historique des kiosks (règles « auth != null »).
//
//  Top-level await : les modules qui importent ce fichier attendent la fin
//  de l'amorçage, ce qui évite les PERMISSION_DENIED transitoires.
const utilisateurPersistant = await attendreEtatAuthInitial();

if (utilisateurPersistant) {
    console.log('[Firebase] Session restaurée :', utilisateurPersistant.email ? 'compte enseignant/groupe' : 'compte anonyme');
} else {
    try {
        await signInAnonymously(auth);
        console.log('[Firebase] Connexion anonyme réussie');
    } catch (err) {
        console.warn('[Firebase] Connexion anonyme impossible :', err);
    }
}

/** Vrai si la session courante est un vrai compte (enseignant ou groupe). */
export function estCompteNomme() {
    return !!(auth.currentUser && auth.currentUser.email);
}

// Les helpers de configuration (getRNE, getEtabPath, assurerRNE, getOwnerUid,
// CLE_UID, UID_REPLI, FIREBASE_CONFIG) sont désormais définis EN HAUT de ce
// fichier : plus aucune dépendance à config/firebase-config.js au démarrage.

// ------------------------------------------------------------------
// HELPERS DE CHEMINS — source de vérité unique
// ------------------------------------------------------------------

/**
 * Racine des données : "data" (constante).
 *
 * Le nom est historique : ce n'est plus un identifiant d'établissement, et
 * c'est justement le but — deux professeurs du même établissement ont
 * désormais deux espaces distincts, indexés par leur uid.
 */
export function getEtab() {
    return getEtabPath();
}

/**
 * UID du professeur propriétaire de l'espace adressé par cet appareil
 * (défini par le jumelage / la connexion, stocké en localStorage).
 *
 * Le nom est historique : la clé `eps_arena_profCode` contient l'uid, pas
 * un « code prof ». On la garde pour ne pas toucher aux ~170 lectures
 * réparties dans les modules.
 */
export function getProfCode() {
    return getOwnerUid();
}

/**
 * Racine de l'espace du professeur : "data/profs/<uid>" (ou .../<classe>).
 * @param {string} classe  - optionnel : ajoute le segment de classe.
 */
export function getProfBasePath(classe) {
    const base = `${getEtab()}/profs/${getProfCode()}`;
    return classe ? `${base}/${classe}` : base;
}

/**
 * Construit un chemin complet à partir de segments.
 * @param {...string} segments - ex: getPath('live', 'passages')
 */
export function getPath(...segments) {
    return [getProfBasePath(), ...segments].join('/');
}

// ------------------------------------------------------------------
// HELPERS D'ACCÈS MÉTIER (chemins connus et stables)
// ------------------------------------------------------------------

/** Chemin unifié hiérarchique pour les performances d'escalade. */
export function getPerformancePath(classe, activite) {
    return `${getProfBasePath()}/${classe}/${activite}/montees`;
}

/** Écoute des données élèves (escalade + orientshow). */
export function listenToActivityData(classe, callback) {
    const refEscalade = ref(db, getPerformancePath(classe, 'escalade'));
    const refOrientShow = ref(db, getOrientShowPassagesPath(classe));

    const unsubEscalade = onValue(refEscalade, (snap) => callback('escalade', snap.val() || {}));
    const unsubOrientShow = onValue(refOrientShow, (snap) => callback('orientshow', snap.val() || {}));

    return () => {
        unsubEscalade();
        unsubOrientShow();
    };
}

/** Écoute de la configuration (avec la classe en paramètre). */
export function listenConfig(classe, callback) {
    const refConfig = ref(db, `${getProfBasePath()}/${classe}/config`);
    return onValue(refConfig, (snapshot) => callback(snapshot.val() || {}));
}

// ------------------------------------------------------------------
// FONCTIONS STANDARD (live / passages)
// ------------------------------------------------------------------

export function listenPassages(callback) {
    const refPassages = ref(db, getPath('live', 'passages'));
    return onValue(refPassages, (snapshot) => callback(snapshot.val() || {}));
}

export function sendPassage(passageData) {
    const refPassages = ref(db, getPath('live', 'passages'));
    return push(refPassages, passageData);
}

// ------------------------------------------------------------------
// CHEMIN ORIENTSHOW
// ------------------------------------------------------------------

export function getOrientShowConfigPath(classe) {
    return `${getProfBasePath()}/${classe}/orientshow/config`;
}

export function getOrientShowPassagesPath(classe) {
    return `${getProfBasePath()}/${classe}/orientshow/passages`;
}

export function sendOrientShowPassage(classe, passageData) {
    const refPassages = ref(db, getOrientShowPassagesPath(classe));
    return push(refPassages, passageData);
}

export function listenOrientShowPassages(classe, callback) {
    const refPassages = ref(db, getOrientShowPassagesPath(classe));
    return onValue(refPassages, (snapshot) => callback(snapshot.val() || {}));
}

export function listenOrientShowConfig(classe, callback) {
    const refConfig = ref(db, getOrientShowConfigPath(classe));
    return onValue(refConfig, (snapshot) => callback(snapshot.val() || {}));
}

export function setOrientShowConfig(classe, configData) {
    const refConfig = ref(db, getOrientShowConfigPath(classe));
    return set(refConfig, configData);
}

// ------------------------------------------------------------------
// CHEMIN BADMINTON
// ------------------------------------------------------------------

export function getBadmintonResultsPath(classe) {
    return `${getProfBasePath()}/${classe}/badminton/results`;
}