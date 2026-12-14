// src/js/core/espace-local.js
//
// ════════════════════════════════════════════════════════════════
//  ESPACE ADRESSÉ PAR CET APPAREIL — module PUR
// ════════════════════════════════════════════════════════════════
//
//  Toute l'application n'adresse son espace de données qu'avec UNE clé de
//  localStorage : `eps_arena_profCode` (voir CLE_UID), qui contient l'uid du
//  propriétaire de l'espace. Les liens la recopient en clair
//  (`contrats-eleve.html?owner=<uid>`), ce qui rend l'appareil explicite.
//
//  LE PIÈGE QUE CE MODULE FERME
//  -----------------------------
//  Au chargement, Firebase restaure la session tout seul : aucun code ne
//  repassait par la case « connexion », donc la clé n'était JAMAIS réécrite.
//  Un appareil qui avait conservé l'ancien code prof (« 1 ») après la
//  migration continuait de viser `data/profs/1/…`, un dossier qui n'existe
//  plus. Symptôme le plus coûteux qui soit : un module vide, sans la moindre
//  erreur — rien à cliquer, rien à lire dans la console.
//
//  `alignerEspaceLocal` compare donc l'espace du COMPTE CONNECTÉ à celui que
//  l'appareil adresse, réécrit la clé si nécessaire, puis recharge la page.
//  C'est exactement le chemin d'une connexion explicite.
//
//  Aucun DOM, aucun réseau, aucun Firebase : testable avec `node --test`
//  (tests/espace-local.test.js), comme `groupe-identifiants.js`.
// ════════════════════════════════════════════════════════════════

// CLE_UID est inliné ici : ce module reste PUR (aucun Firebase importé),
// donc testable sous Node. Même valeur que core/firebase-service.js.
const CLE_UID = 'eps_arena_profCode';

// Marque « cet onglet a déjà été réaligné pour cet uid ». Elle vit en
// sessionStorage : elle survit au rechargement (donc casse une éventuelle
// boucle) mais disparaît à la fermeture de l'onglet, si bien qu'une session
// ultérieure peut réessayer.
export const CLE_ALIGNEMENT = 'eps_arena_espace_aligne';

/**
 * Récupère un stockage du navigateur sans jamais lever.
 *
 * On passe par `globalThis` plutôt que par `localStorage` en direct : le
 * module reste importable sous Node (tests), où ces globaux n'existent pas.
 *
 * @param {'localStorage'|'sessionStorage'} nom
 * @returns {Storage|null}
 */
function stockageParDefaut(nom) {
    try {
        const valeur = typeof globalThis !== 'undefined' ? globalThis[nom] : undefined;
        return valeur && typeof valeur.getItem === 'function' ? valeur : null;
    } catch (erreur) {
        // Un navigateur peut jeter à la simple LECTURE du global
        // (cookies bloqués) : ce n'est pas une raison pour casser la page.
        return null;
    }
}

/**
 * Espace actuellement adressé par l'appareil ('' s'il n'y en a aucun).
 *
 * La valeur n'est pas normalisée en casse : un uid Firebase la distingue,
 * donc « AbC » et « abc » désignent deux dossiers différents — et seul l'un
 * des deux contient les séances.
 *
 * @param {Storage|null} [stockage] - injecté dans les tests
 * @returns {string}
 */
export function lireEspaceLocal(stockage = stockageParDefaut('localStorage')) {
    if (!stockage) return '';
    try {
        return String(stockage.getItem(CLE_UID) || '').trim();
    } catch (erreur) {
        return '';
    }
}

function lireTentative(memoire) {
    if (!memoire) return '';
    try {
        return String(memoire.getItem(CLE_ALIGNEMENT) || '').trim();
    } catch (erreur) {
        return '';
    }
}

function oublierTentative(memoire) {
    if (!memoire) return;
    try {
        memoire.removeItem(CLE_ALIGNEMENT);
    } catch (erreur) {
        // Sans importance : au pire une nouvelle tentative sera faite.
    }
}

function rechargerParDefaut() {
    if (typeof location === 'undefined' || typeof location.reload !== 'function') return null;
    return () => location.reload();
}

/**
 * Aligne l'espace adressé par l'appareil sur `ownerUid`.
 *
 * Actions possibles :
 *   - `aucune`   : rien à faire (déjà aligné, ou aucune session nommée) ;
 *   - `recharge` : la clé a été réécrite et la page a été rechargée ;
 *   - `bloque`   : la correction n'a pas pu être enregistrée (stockage refusé,
 *                  ou déjà tentée sans effet dans cet onglet). L'appelant doit
 *                  le DIRE à l'utilisateur : sinon l'écran resterait vide.
 *
 * `ownerUid` nul (session anonyme : iPad élève) ne déclenche rien — c'est
 * l'iPad qui porte son espace dans l'URL, pas un compte.
 *
 * @param {string|null} ownerUid - espace visé par la session connectée
 * @param {{stockage?: Storage|null, memoire?: Storage|null,
 *          recharger?: Function|null}} [options] - injectables pour les tests
 * @returns {{action: 'aucune'|'recharge'|'bloque', raison: string,
 *            cible: string, actuel: string}}
 */
export function alignerEspaceLocal(ownerUid, options = {}) {
    const cible = String(ownerUid || '').trim();
    const stockage = options.stockage === undefined
        ? stockageParDefaut('localStorage')
        : options.stockage;
    const memoire = options.memoire === undefined
        ? stockageParDefaut('sessionStorage')
        : options.memoire;

    if (!cible) {
        return { action: 'aucune', raison: 'aucun-espace', cible: '', actuel: lireEspaceLocal(stockage) };
    }

    const actuel = lireEspaceLocal(stockage);

    if (actuel === cible) {
        // Aligné : la marque anti-boucle n'a plus lieu d'être, pour qu'un
        // changement de compte plus tard puisse encore réaligner la page.
        oublierTentative(memoire);
        return { action: 'aucune', raison: 'deja', cible, actuel };
    }

    // Anti-boucle : marque posée avant un rechargement, valeur toujours
    // différente après → la réécriture ne tient pas. On s'arrête là, sans
    // recharger une deuxième fois (sinon l'onglet boucle indéfiniment).
    if (lireTentative(memoire) === cible) {
        return { action: 'bloque', raison: 'echec-ecriture', cible, actuel };
    }

    if (!stockage) {
        return { action: 'bloque', raison: 'stockage-indisponible', cible, actuel };
    }

    try {
        stockage.setItem(CLE_UID, cible);
    } catch (erreur) {
        // Quota dépassé, navigation privée saturée, cookies bloqués…
        return { action: 'bloque', raison: 'stockage-refuse', cible, actuel };
    }

    if (memoire) {
        try {
            memoire.setItem(CLE_ALIGNEMENT, cible);
        } catch (erreur) {
            // Sans marque, un échec d'écriture pourrait boucler : on préfère
            // ne pas recharger du tout.
            return { action: 'bloque', raison: 'memoire-refusee', cible, actuel };
        }
    }

    const recharger = options.recharger === undefined ? rechargerParDefaut() : options.recharger;
    if (typeof recharger === 'function') recharger();

    return {
        action: 'recharge',
        raison: actuel ? 'espace-different' : 'espace-absent',
        cible,
        actuel
    };
}
