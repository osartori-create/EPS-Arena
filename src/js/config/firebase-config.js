// refresh → __Commit changes__
// src/js/config/firebase-config.js
//
// ════════════════════════════════════════════════════════════════
//  CONFIGURATION FIREBASE — RACINE PAR COMPTE (« Chemin A »)
// ════════════════════════════════════════════════════════════════
//
//  Les données ne sont plus rangées par établissement mais par COMPTE :
//
//      data/profs/<uid>/<classe>/<activite>/…
//
//  `<uid>` est l'identifiant Firebase du compte enseignant (stable, jamais
//  l'e-mail : celui-ci peut changer et c'est une donnée personnelle).
//
//  Pourquoi : sur un iPad partagé entre collègues, un espace par RNE + code
//  prof laissait deux professeurs écrire dans le même nœud. Un espace par
//  uid rend le mélange impossible : changer de professeur, c'est changer
//  d'uid — donc de dossier.
//
//  Le segment `profs/` est conservé : il garde à moitié prix tous les
//  chemins déjà écrits dans les modules (`${getEtab()}/profs/${uid}/…`),
//  donc aucune activité n'a eu à être réécrite ni retestée.
//
//  L'URL Firebase se règle à l'exécution :
//  1. window.EPS_ARENA_CONFIG (fichier config.local.js, gitignoré)
//  2. valeur par défaut ci-dessous
// ════════════════════════════════════════════════════════════════

const DEFAULT_DB_URL = 'https://eps-arena-default-rtdb.europe-west1.firebasedatabase.app/';

// Clé historique conservée : elle contient désormais l'UID du propriétaire
// de l'espace (et non plus un « code prof »). La renommer obligerait à
// toucher ~170 lectures réparties dans les modules, pour aucun gain.
export const CLE_UID = 'eps_arena_profCode';

// UID de repli : un appareil non jumelé écrit dans un espace neutre plutôt
// que dans un chemin invalide. Inatteignable tant que le jumelage est fait.
export const UID_REPLI = 'DEFAULT';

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

function getLocalConfig() {
    if (typeof window !== 'undefined' && window.EPS_ARENA_CONFIG) {
        return window.EPS_ARENA_CONFIG;
    }
    return {};
}

// RNE de l'établissement : plus AUCUN chemin ne s'appuie dessus. Conservé
// pour les archives (colonne « établissement ») et l'affichage.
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

// Racine de tous les chemins de données. Constante : ce n'est plus un
// identifiant d'établissement mais le nom du conteneur racine.
export function getEtabPath() {
    return 'data';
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

// ------------------------------------------------------------------
// DB_PATHS : conservé pour compatibilité ascendante.
// Privilégier getEtabPath() / getEtab() pour tout nouveau code.
// ------------------------------------------------------------------
export const DB_PATHS = {
    ETAB: getEtabPath()
};

// ------------------------------------------------------------------
// COMPATIBILITÉ : assurerRNE() n'a plus rien à demander
// ------------------------------------------------------------------
//  La racine des chemins ne dépend plus de l'établissement : elle vaut
//  « data » (voir getEtabPath), et l'espace visé est fixé par le jumelage
//  (uid du propriétaire). La fonction reste exportée parce que toutes les
//  pages l'appellent au démarrage ; elle ne fait simplement plus rien.
export async function assurerRNE() {
    return null;
}

