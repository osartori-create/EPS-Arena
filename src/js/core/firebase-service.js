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
import { FIREBASE_CONFIG, getRNE, getEtabPath, assurerRNE, getOwnerUid } from "../config/firebase-config.js";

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
        const desabonner = onAuthStateChanged(auth, (utilisateur) => {
            desabonner();
            resolve(utilisateur);
        });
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

// Ré-export des helpers de configuration (source unique de l'uid et du RNE).
export { getRNE, getEtabPath, assurerRNE, getOwnerUid };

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