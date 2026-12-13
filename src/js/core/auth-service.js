// src/js/core/auth-service.js
//
// ════════════════════════════════════════════════════════════════
//  AUTHENTIFICATION ENSEIGNANT ET COMPTES DE GROUPE
// ════════════════════════════════════════════════════════════════
//
//  Modèle retenu (« Chemin A ») : un espace par COMPTE, pas par établissement.
//
//    data/profs/<uid>/…        ← données d'un professeur
//    owners/<uid>   = { email, createdAt, groupes }   ← sa fiche
//    grants/<uid>   = { proprio: <uidProf>, gid }     ← compte de groupe (iPad)
//
//  Il n'y a plus ni `claims` ni code prof à revendiquer : créer un compte
//  OUVRE un espace. C'est ce qui supprime le mélange de données sur un iPad
//  partagé — deux professeurs ne peuvent plus viser le même nœud, puisque le
//  nœud porte l'uid de l'un ou de l'autre.
//
//  L'application continue de lire UNE clé dans localStorage
//  (`eps_arena_profCode`), qui contient désormais cet uid : après connexion
//  on l'y réécrit, la page recharge, et aucun module métier ne change.
//
//  Ce fichier est le SEUL endroit qui parle d'authentification. Les règles
//  Realtime Database (database.rules.json) s'appuient sur ces mêmes nœuds.
//
//  VÉRIFICATION DE L'ADRESSE E-MAIL
//  ---------------------------------
//  Un compte créé par `createUserWithEmailAndPassword` n'est PAS vérifié et
//  aucun courriel n'est envoyé spontanément : il faut appeler explicitement
//  `sendEmailVerification()` (fait ici, à la création).
//
//  La vérification n'est PLUS une condition d'accès : les règles de la base
//  ne la regardent jamais (un jeton non rafraîchi y ferait perdre l'accès aux
//  données d'un professeur déjà installé). Elle reste utile et affichée :
//  c'est elle qui garantit qu'un mot de passe oublié pourra être récupéré par
//  courriel. L'interface signale donc l'état, sans jamais bloquer le travail.
// ════════════════════════════════════════════════════════════════

import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    sendPasswordResetEmail,
    sendEmailVerification,
    updatePassword,
    updateEmail,
    verifyBeforeUpdateEmail,
    reauthenticateWithCredential,
    reload,
    EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/9.1.3/firebase-auth.js";
import { auth, db, ref, onValue, set, update, remove } from './firebase-service.js';
import { FIREBASE_CONFIG } from '../config/firebase-config.js';
import {
    creerGid,
    genererMotDePasse,
    deriverEmailGroupe,
    estEmailGroupe,
    normaliserEmail
} from './groupe-identifiants.js';

// Clé historique : elle contient l'UID du propriétaire de l'espace.
export const CLE_PROF = 'eps_arena_profCode';
// Conservée pour l'affichage (RNE de l'établissement) : plus aucun chemin.
export const CLE_RNE = 'eps_arena_etabCode';

// ------------------------------------------------------------------
// LECTURE PONCTUELLE (indépendante de la version du SDK)
// ------------------------------------------------------------------
//  `get()` existe dans le SDK 9, mais `onValue` + désabonnement immédiat
//  donne exactement le même résultat sur la version épinglée (9.1.3),
//  sans dépendre d'une API ajoutée en cours de branche 9.x.
export function lireUneFois(chemin) {
    return new Promise((resolve, reject) => {
        const reference = ref(db, chemin);
        const desabonner = onValue(
            reference,
            (instantane) => { desabonner(); resolve(instantane.val()); },
            (erreur) => { desabonner(); reject(erreur); }
        );
    });
}

// ------------------------------------------------------------------
// TRADUCTION DES ERREURS FIREBASE
// ------------------------------------------------------------------
const MESSAGES = {
    'auth/invalid-email': 'Cette adresse e-mail est mal formée.',
    'auth/missing-email': 'Renseigne une adresse e-mail.',
    'auth/user-not-found': 'Aucun compte avec cette adresse (ou mot de passe erroné).',
    'auth/wrong-password': 'Mot de passe incorrect.',
    'auth/invalid-login-credentials': 'Adresse ou mot de passe incorrect.',
    'auth/email-already-in-use': 'Cette adresse possède déjà un compte. Utilise « Se connecter ».',
    'auth/weak-password': 'Mot de passe trop court : 6 caractères minimum.',
    'auth/too-many-requests': 'Trop de tentatives. Patiente quelques minutes.',
    'auth/network-request-failed': 'Réseau indisponible : vérifie la connexion.',
    'auth/operation-not-allowed': 'Le fournisseur « E-mail/Mot de passe » n’est pas activé dans la console Firebase.',
    'auth/requires-recent-login': 'Reconnecte-toi avant de refaire cette opération.',
    'auth/email-not-verified': 'Vérifie d’abord ton adresse e-mail : ouvre le lien reçu (ou « Renvoyer le mail de vérification »).',
    'auth/user-disabled': 'Ce compte a été désactivé dans la console Firebase.',
    'auth/user-token-expired': 'Session expirée : reconnecte-toi, puis recommence.',
    'auth/provider-already-linked': 'Cette adresse est déjà rattachée à un autre compte.',
    'PERMISSION_DENIED': 'Les règles de la base refusent cette opération (droits insuffisants).'
};

export function messageErreurAuth(erreur) {
    if (!erreur) return 'Erreur inconnue.';
    const code = erreur.code || (erreur.message && erreur.message.match(/auth\/[\w-]+/)?.[0]) || '';
    if (MESSAGES[code]) return MESSAGES[code];
    if (String(erreur.message || '').includes('PERMISSION_DENIED')) return MESSAGES['PERMISSION_DENIED'];
    return erreur.message || 'Erreur inconnue.';
}

// ------------------------------------------------------------------
// ÉTAT COURANT
// ------------------------------------------------------------------
/**
 * Décrit la session courante : compte, espace visé, droits éventuels.
 *
 * `ownerUid` est l'uid de l'espace de données que CETTE session peut viser :
 * le sien si c'est un compte enseignant, celui du professeur qui a délivré le
 * jumelage si c'est un compte de groupe. C'est la seule valeur dont les
 * modules ont besoin pour trouver les séances.
 *
 * `emailVerifie` est la valeur du jeton en mémoire : elle peut être périmée
 * (l'utilisateur vient de cliquer sur le lien dans un autre onglet). Utiliser
 * `rafraichirUtilisateur()` avant de s'y fier pour une décision.
 *
 * @returns {Promise<{uid: string|null, email: string, emailVerifie: boolean,
 *                    estAnonyme: boolean, proprietaire: Object|null,
 *                    grant: Object|null, ownerUid: string|null}>}
 */
export function identiteCourante() {
    return new Promise((resolve) => {
        const desabonner = onAuthStateChanged(auth, async (utilisateur) => {
            desabonner();
            if (!utilisateur) {
                resolve({
                    uid: null, email: '', emailVerifie: false, estAnonyme: true,
                    proprietaire: null, grant: null, ownerUid: null
                });
                return;
            }
            const estAnonyme = !utilisateur.email;
            let proprietaire = null;
            let grant = null;
            if (!estAnonyme) {
                try { proprietaire = await lireUneFois(`owners/${utilisateur.uid}`); } catch (e) { /* droits absents */ }
                if (!proprietaire) {
                    try { grant = await lireUneFois(`grants/${utilisateur.uid}`); } catch (e) { /* droits absents */ }
                }
            }
            const perimetre = perimetreCourant({ uid: utilisateur.uid, proprietaire, grant });
            resolve({
                uid: utilisateur.uid,
                email: utilisateur.email || '',
                emailVerifie: utilisateur.emailVerified === true,
                estAnonyme,
                proprietaire,
                grant,
                ownerUid: perimetre ? perimetre.ownerUid : null
            });
        });
    });
}

/**
 * Espace de données visé par la session, ou null si elle n'en a aucun.
 *
 * Un compte de groupe n'a pas de fiche `owners` : son droit de lecture porte
 * sur l'espace de son propriétaire (`grants/<uid>/proprio`). C'est là toute
 * l'isolation du modèle — un iPad de Dupont ne peut structurellement pas
 * viser l'espace de Martin.
 *
 * @returns {{ownerUid: string}|null}
 */
export function perimetreCourant(identite) {
    if (!identite) return null;
    if (identite.grant && identite.grant.proprio) return { ownerUid: identite.grant.proprio };
    if (identite.proprietaire && identite.uid) return { ownerUid: identite.uid };
    return null;
}

// ------------------------------------------------------------------
// CRÉATION / CONNEXION / DÉCONNEXION
// ------------------------------------------------------------------
/**
 * Crée un compte enseignant (e-mail + mot de passe) puis envoie le courriel
 * de vérification.
 *
 * L'adresse doit désormais être une **vraie boîte** : c'est elle qui permet
 * de retrouver un mot de passe perdu sans passer par la console, et c'est le
 * seul moyen de prouver que le compte est bien tenu par un humain.
 *
 * L'envoi du courriel est tenté sans jamais faire échouer la création :
 * le compte existe déjà côté Firebase, l'utilisateur peut redemander l'envoi
 * (quota atteint, réseau capricieux…).
 *
 * @returns {Promise<{uid: string, email: string, verificationEnvoyee: boolean}>}
 */
export async function creerCompteEnseignant(email, motDePasse) {
    const adresse = normaliserEmail(email);
    if (!adresse) throw new Error('Renseigne une adresse e-mail.');
    const identifiants = await createUserWithEmailAndPassword(auth, adresse, String(motDePasse || ''));
    const verificationEnvoyee = await envoyerVerification(identifiants.user);
    // L'espace est ouvert immédiatement : il n'y a plus de code à revendiquer,
    // donc plus de fenêtre pendant laquelle le compte existe sans endroit où
    // écrire. Un échec ici n'annule pas le compte (déjà créé côté Firebase) :
    // la fiche sera recréée à la prochaine connexion par assurerEspaceProprietaire.
    let espaceOuvert = true;
    try {
        await assurerEspaceProprietaire();
    } catch (erreur) {
        espaceOuvert = false;
        console.warn('[Auth] Espace non créé à l’inscription :', erreur);
    }
    return { uid: identifiants.user.uid, email: adresse, verificationEnvoyee, espaceOuvert };
}

export async function connecterEnseignant(email, motDePasse) {
    const adresse = normaliserEmail(email);
    const identifiants = await signInWithEmailAndPassword(auth, adresse, String(motDePasse || ''));
    return identifiants.user.uid;
}

/**
 * Garantit que le compte connecté possède sa fiche `owners/<uid>`.
 *
 * C'est cette fiche qui matérialise l'espace : sans elle, l'interface ne sait
 * pas que le compte est « propriétaire ». Elle est créée à l'inscription ;
 * cette fonction rattrape les comptes antérieurs (créés du temps où il fallait
 * revendiquer un code) et une fiche supprimée par erreur.
 *
 * `update` plutôt que `set` : on ne doit jamais effacer les comptes de groupe
 * déjà enregistrés sous `owners/<uid>/groupes`.
 *
 * @returns {Promise<{email: string, createdAt?: number}|null>}
 */
export async function assurerEspaceProprietaire() {
    const utilisateur = auth.currentUser;
    if (!utilisateur || !utilisateur.email) return null;

    const existante = await lireUneFois(`owners/${utilisateur.uid}`).catch(() => null);
    if (existante) {
        if (existante.email !== utilisateur.email) {
            try {
                await update(ref(db, `owners/${utilisateur.uid}`), { email: utilisateur.email });
            } catch (erreur) {
                // Confort d'affichage seulement : ne pas bloquer la connexion.
                console.warn('[Auth] owners/<uid>/email non mis à jour :', erreur);
            }
            return { ...existante, email: utilisateur.email };
        }
        return existante;
    }

    const fiche = { email: utilisateur.email, createdAt: Date.now() };
    await set(ref(db, `owners/${utilisateur.uid}`), fiche);
    return fiche;
}

/**
 * Ferme la session. La page doit ensuite être rechargée : les écouteurs
 * Firebase ouverts avec l'ancien compte reçoivent PERMISSION_DENIED.
 */
export async function deconnecterEnseignant() {
    await signOut(auth);
}

export async function reinitialiserMotDePasse(email) {
    await sendPasswordResetEmail(auth, normaliserEmail(email));
}

// ------------------------------------------------------------------
// VÉRIFICATION DE L'ADRESSE
// ------------------------------------------------------------------
//  `sendEmailVerification` est limité par un quota (Firebase répond
//  « auth/too-many-requests ») : les erreurs sont donc remontées telles
//  quelles, sauf pendant la création où elles sont absorbées.
async function envoyerVerification(utilisateur) {
    try {
        await sendEmailVerification(utilisateur);
        return true;
    } catch (erreur) {
        console.warn('[Auth] Envoi du mail de vérification impossible :', erreur);
        return false;
    }
}

/** Renvoie le courriel de vérification au compte connecté (bouton dédié). */
export async function renvoyerVerification() {
    const utilisateur = auth.currentUser;
    if (!utilisateur || !utilisateur.email) {
        throw new Error('Connecte-toi avec ton compte enseignant.');
    }
    if (utilisateur.emailVerified === true) return false; // rien à faire
    await sendEmailVerification(utilisateur);
    return true;
}

/**
 * Recharge le profil depuis le serveur (`reload`) et renvoie son état.
 *
 * Indispensable après avoir cliqué sur le lien de vérification dans un autre
 * onglet : l'objet `User` en mémoire garde sinon `emailVerified === false`
 * jusqu'au prochain rechargement de la page.
 *
 * @returns {Promise<{uid: string, email: string, emailVerifie: boolean}|null>}
 */
export async function rafraichirUtilisateur() {
    const utilisateur = auth.currentUser;
    if (!utilisateur) return null;
    await reload(utilisateur);
    return {
        uid: utilisateur.uid,
        email: utilisateur.email || '',
        emailVerifie: utilisateur.emailVerified === true
    };
}

// ------------------------------------------------------------------
// ENTRETIEN DU COMPTE (mot de passe / adresse)
// ------------------------------------------------------------------
//  Les deux opérations exigent une connexion récente : on redemande donc le
//  mot de passe courant et on réauthentifie explicitement. C'est aussi la
//  seule manière d'offrir un secours quand l'adresse est une coquille.
async function reauthentifier(motDePasseActuel) {
    const utilisateur = auth.currentUser;
    if (!utilisateur || !utilisateur.email) {
        throw new Error('Connecte-toi avec ton compte enseignant.');
    }
    if (!motDePasseActuel) throw new Error('Saisis ton mot de passe actuel.');
    const identifiant = EmailAuthProvider.credential(utilisateur.email, String(motDePasseActuel));
    await reauthenticateWithCredential(utilisateur, identifiant);
    return utilisateur;
}

/** Change le mot de passe du compte connecté (6 caractères minimum). */
export async function changerMotDePasse(motDePasseActuel, nouveauMotDePasse) {
    const nouveau = String(nouveauMotDePasse || '');
    if (nouveau.length < 6) throw new Error('Le nouveau mot de passe doit comporter 6 caractères minimum.');
    const utilisateur = await reauthentifier(motDePasseActuel);
    await updatePassword(utilisateur, nouveau);
}

/**
 * Change l'adresse du compte connecté, en deux temps.
 *
 * 1. `verifyBeforeUpdateEmail` envoie un lien de confirmation à la NOUVELLE
 *    adresse : celle-ci ne devient celle du compte qu'une fois le lien
 *    ouvert. Une faute de frappe ne peut donc pas éjecter du compte — sinon
 *    le mot de passe serait le seul chemin de retour.
 * 2. Si le projet Firebase refuse ce mode (`accounts:sendOobCode` bloqué),
 *    repli sur `updateEmail` : changement immédiat, adresse repassée en
 *    « non vérifiée », courriel de vérification envoyé.
 *
 * Dans les deux cas l'espace de travail ne bouge pas : il est indexé par
 * l'uid, donc changer d'adresse ne déplace aucune donnée.
 *
 * @returns {Promise<{email: string, mode: 'confirmation'|'applique', verificationEnvoyee: boolean}>}
 */
export async function changerEmail(motDePasseActuel, nouvelEmail) {
    const adresse = normaliserEmail(nouvelEmail);
    if (!adresse) throw new Error('Renseigne la nouvelle adresse e-mail.');
    const utilisateur = await reauthentifier(motDePasseActuel);
    if (adresse === normaliserEmail(utilisateur.email)) {
        throw new Error('C’est déjà l’adresse de ce compte.');
    }

    try {
        await verifyBeforeUpdateEmail(utilisateur, adresse);
        return { email: adresse, mode: 'confirmation', verificationEnvoyee: true };
    } catch (erreur) {
        // Seuls les refus de CONFIGURATION justifient le repli : une adresse
        // déjà prise ou une session trop ancienne doivent rester visibles.
        const code = erreur && erreur.code;
        const reessayerAutrement = code === 'auth/operation-not-allowed'
            || code === 'auth/unauthorized-continue-uri'
            || code === 'auth/invalid-continue-uri'
            || code === 'auth/missing-continue-uri';
        if (!reessayerAutrement) throw erreur;
        console.warn('[Auth] verifyBeforeUpdateEmail indisponible, repli sur updateEmail :', erreur);
    }

    await updateEmail(utilisateur, adresse);
    const verificationEnvoyee = await envoyerVerification(auth.currentUser || utilisateur);
    try {
        await update(ref(db, `owners/${utilisateur.uid}`), { email: adresse });
    } catch (erreur) {
        // La fiche `owners` est un confort (retrouver son code), pas un droit :
        // un échec ici ne doit pas invalider le changement d'adresse réussi.
        console.warn('[Auth] owners/<uid>/email non mis à jour :', erreur);
    }
    return { email: adresse, mode: 'applique', verificationEnvoyee };
}

/**
 * Réécrit l'ESPACE adressé par cet appareil, puis recharge.
 *
 * Les modules métier ne lisent qu'une clé (`eps_arena_profCode`) : y poser
 * l'uid suffit pour que toutes les activités pointent au bon endroit.
 *
 * `ownerUid` n'est JAMAIS passé en majuscules : un uid Firebase est sensible
 * à la casse, et le transformer enverrait les écritures dans un dossier
 * inexistant — sans erreur visible, ce qui rendrait la panne très coûteuse.
 */
export function appliquerIdentite({ ownerUid }, { recharger = true } = {}) {
    const propre = String(ownerUid || '').trim();
    if (!propre) throw new Error('Espace de travail introuvable : reconnecte-toi.');
    try {
        localStorage.setItem(CLE_PROF, propre);
    } catch (erreur) {
        console.warn('[Auth] localStorage indisponible :', erreur);
    }
    if (recharger) location.reload();
    return propre;
}

// ------------------------------------------------------------------
// COMPTES DE GROUPE (iPad de kiosk)
// ------------------------------------------------------------------
//  Pourquoi l'API REST et pas createUserWithEmailAndPassword() ?
//  Parce que la fonction du SDK CONNECTE immédiatement le nouvel
//  utilisateur : le professeur se retrouverait déconnecté de son propre
//  compte au moment de créer un compte de groupe. L'appel REST
//  `accounts:signUp` crée le compte sans toucher à la session courante
//  (on demande `returnSecureToken: false`, donc aucun jeton n'est émis).
const URL_INSCRIPTION = 'https://identitytoolkit.googleapis.com/v1/accounts:signUp';

async function creerCompteAuthGroupe(email, motDePasse) {
    let reponse;
    try {
        reponse = await fetch(`${URL_INSCRIPTION}?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password: motDePasse, returnSecureToken: false })
        });
    } catch (erreur) {
        throw new Error('Réseau indisponible : impossible de créer le compte de groupe.');
    }

    const donnees = await reponse.json().catch(() => ({}));
    if (!reponse.ok) {
        const message = donnees?.error?.message || `HTTP ${reponse.status}`;
        const erreur = new Error(message);
        erreur.code = message.split(' ')[0]; // ex. « EMAIL_EXISTS »
        throw erreur;
    }
    if (!donnees.localId) throw new Error('Création du compte de groupe impossible (réponse inattendue).');
    return donnees.localId;
}

/**
 * Crée un compte de groupe rattaché à l'espace du professeur connecté.
 * Écrit en trois temps :
 *   - compte Firebase Authentication (REST, sans toucher à la session) ;
 *   - grants/<uid>                    → `proprio` : l'espace visé par le kiosk ;
 *   - owners/<uidProf>/groupes/<gid>  → registre lisible par le professeur.
 *
 * @returns {Promise<{gid, uid, email, motDePasse, ownerUid, libelle}>}
 */
export async function creerCompteGroupe(libelle = '') {
    const utilisateur = auth.currentUser;
    if (!utilisateur || !utilisateur.email) throw new Error('Connecte-toi avec ton compte enseignant.');

    // Un compte de groupe ne donne accès qu'à UN espace : celui de son
    // créateur. Aucun réglage de RNE ni de code n'intervient donc ici.
    const ownerUid = utilisateur.uid;
    const motDePasse = genererMotDePasse(14);

    // 40 bits de gid : une collision est improbable, mais on réessaie
    // proprement si Firebase répond EMAIL_EXISTS.
    let gid = '';
    let uid = '';
    let email = '';
    for (let essai = 0; essai < 4 && !uid; essai++) {
        gid = creerGid();
        email = deriverEmailGroupe(gid);
        try {
            uid = await creerCompteAuthGroupe(email, motDePasse);
        } catch (erreur) {
            if (erreur.code === 'EMAIL_EXISTS') continue;
            if (erreur.code === 'OPERATION_NOT_ALLOWED') {
                throw new Error('Le fournisseur « E-mail/Mot de passe » n’est pas activé dans la console Firebase.');
            }
            if (erreur.code === 'WEAK_PASSWORD') {
                throw new Error('Mot de passe généré refusé par Firebase (trop faible).');
            }
            throw erreur;
        }
    }
    if (!uid) throw new Error('Impossible de générer un identifiant de groupe libre. Réessaie.');

    const nom = String(libelle || '').trim().slice(0, 40);

    await set(ref(db, `grants/${uid}`), { proprio: ownerUid, gid, createdAt: Date.now() });
    await update(ref(db, `owners/${utilisateur.uid}/groupes/${gid}`), {
        uid,
        libelle: nom,
        createdAt: Date.now()
    });

    return { gid, uid, email, motDePasse, ownerUid, libelle: nom };
}

/** Liste des comptes de groupe du professeur connecté (objet gid → infos). */
export async function listerComptesGroupe() {
    const utilisateur = auth.currentUser;
    if (!utilisateur) return {};
    const proprietaire = await lireUneFois(`owners/${utilisateur.uid}`).catch(() => null);
    return (proprietaire && proprietaire.groupes) || {};
}

/**
 * Révoque un compte de groupe.
 * ⚠️ Le compte Firebase Authentication lui-même ne peut pas être supprimé
 * depuis le navigateur (cela exige le SDK Admin). Il reste donc créé mais
 * n'a plus AUCUN accès en écriture : les règles n'acceptent, pour un compte
 * nommé, que son propre espace ou un `grants` valide — donc plus rien.
 * À nettoyer dans la console si besoin.
 */
export async function supprimerCompteGroupe(gid) {
    const utilisateur = auth.currentUser;
    if (!utilisateur) throw new Error('Connecte-toi d’abord.');
    const registre = await lireUneFois(`owners/${utilisateur.uid}/groupes/${gid}`).catch(() => null);
    if (!registre || !registre.uid) throw new Error('Compte de groupe introuvable.');
    await remove(ref(db, `grants/${registre.uid}`));
    await remove(ref(db, `owners/${utilisateur.uid}/groupes/${gid}`));
}

// ------------------------------------------------------------------
// CONNEXION DU KIOSK
// ------------------------------------------------------------------
/**
 * Connecte un iPad avec un compte de groupe (ou un compte enseignant).
 * Ne recharge pas : l'appelant décide (il affiche d'abord le succès).
 * @returns {Promise<{ownerUid: string}>}
 */
export async function connecterCompte(email, motDePasse) {
    const adresse = normaliserEmail(email);
    if (!adresse) throw new Error('Renseigne l’adresse du compte de groupe.');
    if (!motDePasse) throw new Error('Renseigne le mot de passe du compte de groupe.');

    const identifiants = await signInWithEmailAndPassword(auth, adresse, String(motDePasse));
    const uid = identifiants.user.uid;

    // Compte de groupe : l'espace visé est celui de son propriétaire, jamais
    // le sien. C'est ce qui rend le mélange impossible sur un iPad partagé.
    const grant = await lireUneFois(`grants/${uid}`).catch(() => null);
    if (grant && grant.proprio) return { ownerUid: grant.proprio };

    // Compte de groupe sans droit : surtout ne pas se rabattre sur son propre
    // uid — le travail partirait dans un espace fantôme, donc serait perdu.
    if (estEmailGroupe(adresse)) {
        throw new Error(
            'Ce compte de groupe n’a plus d’accès : son jumelage a été révoqué. ' +
            'Demande un nouveau lien au professeur.'
        );
    }

    // Compte enseignant appairé sur un appareil : il travaille dans son espace.
    return { ownerUid: uid };
}




