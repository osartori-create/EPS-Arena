// src/js/core/session-firebase.js
//
// ════════════════════════════════════════════════════════════════
//  SESSION DE CLASSE — accès Firebase (toutes activités)
// ════════════════════════════════════════════════════════════════
//
//  Le nœud `sessions/<jeton>` vit à la RACINE de la base, pas sous
//  `data/profs/<uid>` : c'est la seule façon de donner au kiosk un droit
//  de LECTURE sur une session sans lui ouvrir l'écriture de l'espace du
//  professeur (les règles laissent une session anonyme écrire sous
//  `data/profs/<uid>`, mais jamais lire un nœud qu'elle ne connaît pas).
//
//  Contenu d'une session :
//
//    sessions/<jeton> = {
//      proprio:   <uid Firebase du professeur>   ← seul autorisé à écrire
//      espace:    <uid de l'espace de données>   ← ce que le kiosk doit lire
//      classe:    "306"
//      active:    true | false
//      createdAt: <ms>
//      closedAt:  <ms>   (à la fermeture)
//      expireAt:  <ms>   (filet de sécurité : 8 h)
//    }
//
//  `proprio` est l'uid d'AUTHENTIFICATION, `espace` l'uid des données :
//  en démonstration (aucun compte), les deux diffèrent — l'appareil écrit
//  alors sous `data/profs/CONTRATS` avec une session anonyme. Le kiosk,
//  lui, n'a besoin que d'`espace` pour construire ses chemins.
// ════════════════════════════════════════════════════════════════

import { auth, db, ref, onValue, update, set, remove, getEtab } from './firebase-service.js';
import { creerTokenSession, normaliserTokenSession, DUREE_SESSION_MS } from './session-classe.js';

/** Délai au-delà duquel une lecture de session est abandonnée (kiosk hors ligne). */
export const DELAI_LECTURE_MS = 5000;

export function getSessionPath(token) {
    const jeton = normaliserTokenSession(token);
    return jeton ? `sessions/${jeton}` : '';
}

// ============================================================
// PROFESSEUR : OUVRIR / FERMER
// ============================================================
/**
 * Crée une session pour une classe et renvoie son jeton.
 *
 * @param {{classe: string, espace: string, dureeMs?: number}} options
 * @returns {Promise<{token: string, session: Object}>}
 */
export async function demarrerSessionFirebase({ classe, espace, dureeMs = DUREE_SESSION_MS } = {}) {
    const nomClasse = String(classe || '').trim();
    const uidEspace = String(espace || '').trim();

    if (!nomClasse) throw new Error('Aucune classe à publier.');
    if (!uidEspace) throw new Error('Aucun espace de données : reconnecte-toi.');

    // Les règles n'acceptent une écriture que si `proprio` est l'uid du
    // compte connecté : on ne peut pas « prêter » la session d'un autre.
    const proprio = auth.currentUser ? String(auth.currentUser.uid || '') : '';
    if (!proprio) throw new Error('Aucune session Firebase : recharge la page.');

    const maintenant = Date.now();
    const token = creerTokenSession();
    const session = {
        proprio,
        espace: uidEspace,
        classe: nomClasse,
        active: true,
        createdAt: maintenant,
        expireAt: maintenant + Math.max(60_000, Number(dureeMs) || DUREE_SESSION_MS)
    };

    await set(ref(db, getSessionPath(token)), session);
    return { token, session };
}

/**
 * Ferme une session : `active` passe à false. Le kiosk, qui écoute ce
 * nœud, se verrouille immédiatement — sans attendre la dépublication.
 *
 * @param {string} token
 * @returns {Promise<void>}
 */
export function terminerSessionFirebase(token) {
    const chemin = getSessionPath(token);
    if (!chemin) return Promise.resolve();
    return update(ref(db, chemin), { active: false, closedAt: Date.now() });
}

// ============================================================
// LECTURE (professeur et kiosk)
// ============================================================
/**
 * Écoute une session en temps réel.
 *
 * @param {string} token
 * @param {(session: Object|null) => void} callback
 * @param {(erreur: Error) => void} [onErreur]
 * @returns {() => void} désabonnement
 */
export function ecouterSessionFirebase(token, callback, onErreur) {
    const chemin = getSessionPath(token);
    if (!chemin) {
        if (typeof callback === 'function') callback(null);
        return () => {};
    }
    return onValue(
        ref(db, chemin),
        (instantane) => { if (typeof callback === 'function') callback(instantane.val() || null); },
        (erreur) => { if (typeof onErreur === 'function') onErreur(erreur); }
    );
}

/**
 * Lit une session une seule fois, avec un délai de garde.
 *
 * Un kiosk hors ligne ne doit JAMAIS rester bloqué sur une lecture.
 *
 * Valeurs de retour — la distinction compte pour le kiosk :
 *   - l'objet session : le nœud existe ;
 *   - `null`          : le nœud n'existe pas (jeton inconnu) → jeton à oublier ;
 *   - `undefined`     : lecture impossible (délai dépassé, erreur réseau) →
 *                       on garde le jeton, il resservira au prochain
 *                       chargement avec réseau.
 *
 * @param {string} token
 * @param {number} [delaiMs]
 * @returns {Promise<Object|null|undefined>}
 */
export function lireSessionFirebase(token, delaiMs = DELAI_LECTURE_MS) {
    const chemin = getSessionPath(token);
    if (!chemin) return Promise.resolve(null);

    return new Promise((resolve) => {
        let termine = false;
        let desabonner = () => {};
        let minuteur = null;

        const finir = (valeur) => {
            if (termine) return;
            termine = true;
            if (minuteur) clearTimeout(minuteur);
            try { desabonner(); } catch (erreur) { /* noop */ }
            resolve(valeur);
        };

        minuteur = setTimeout(() => finir(undefined), Math.max(0, Number(delaiMs) || 0));

        try {
            desabonner = onValue(
                ref(db, chemin),
                (instantane) => finir(instantane.val() || null),
                () => finir(undefined)
            );
        } catch (erreur) {
            finir(undefined);
        }
    });
}

// ============================================================
// PUBLICATION DE LA CLASSE (active_classes)
// ============================================================
// « Terminer » retire la classe de `active_classes` : même un kiosk ouvert
// par un ANCIEN lien `?owner=…&classe=…` (sans jeton de session) ne peut
// plus la choisir. C'est la ceinture en plus des bretelles.
function cheminActiveClasse(espace, classe) {
    const uid = String(espace || '').trim();
    const nom = String(classe || '').trim();
    if (!uid || !nom) return '';
    return `${getEtab()}/profs/${uid}/active_classes/${nom}`;
}

export function publierClasseFirebase(espace, classe) {
    const chemin = cheminActiveClasse(espace, classe);
    if (!chemin) return Promise.resolve();
    return set(ref(db, chemin), true);
}

export function depublierClasseFirebase(espace, classe) {
    const chemin = cheminActiveClasse(espace, classe);
    if (!chemin) return Promise.resolve();
    return remove(ref(db, chemin));
}

/**
 * Écoute la publication d'une classe (secours des kiosks sans session).
 *
 * @param {string} espace
 * @param {string} classe
 * @param {(publiee: boolean) => void} callback
 * @returns {() => void}
 */
export function ecouterPublicationClasse(espace, classe, callback) {
    const chemin = cheminActiveClasse(espace, classe);
    if (!chemin) {
        if (typeof callback === 'function') callback(false);
        return () => {};
    }
    return onValue(ref(db, chemin), (instantane) => {
        if (typeof callback === 'function') callback(instantane.val() === true);
    });
}

