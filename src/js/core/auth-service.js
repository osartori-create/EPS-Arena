// src/js/core/auth-service.js
//
// ════════════════════════════════════════════════════════════════
//  AUTHENTIFICATION ENSEIGNANT ET COMPTES DE GROUPE
// ════════════════════════════════════════════════════════════════
//
//  Modèle retenu (aucune migration de données) :
//
//    etablissements/<RNE>/profs/<code>/…     ← données, INCHANGÉES
//    owners/<uid>   = { rne, codeProf, email, createdAt, groupes }
//    claims/<RNE>/<code> = <uid>             ← premier arrivé, premier servi
//    grants/<uid>   = { rne, codeProf, gid } ← compte de groupe → périmètre
//
//  L'application continue d'adresser ses données par (RNE, code prof) dans
//  localStorage : après connexion, on y réécrit simplement les valeurs du
//  compte, et la page recharge. Aucun module métier n'est modifié.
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
//  La vérification ne conditionne QUE la première revendication d'un code
//  (voir `reclamerCode`) :
//    - aucun `emailVerified` dans les règles de la base — un jeton non rafraîchi
//      y ferait perdre l'accès aux données d'un professeur déjà installé ;
//    - un code DÉJÀ revendiqué reste accessible même si l'adresse n'est pas
//      vérifiée (retour anticipé avant le contrôle), donc aucune régression
//      possible sur une installation existante.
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
    normaliserEmail,
    normaliserRNE,
    normaliserCodeProf
} from './groupe-identifiants.js';

export const CLE_RNE = 'eps_arena_etabCode';
export const CLE_PROF = 'eps_arena_profCode';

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
 * Décrit la session courante : compte, propriétaire éventuel, périmètre.
 *
 * `emailVerifie` est la valeur du jeton en mémoire : elle peut être périmée
 * (l'utilisateur vient de cliquer sur le lien dans un autre onglet). Utiliser
 * `rafraichirUtilisateur()` avant de s'y fier pour une décision.
 *
 * @returns {Promise<{uid: string|null, email: string, emailVerifie: boolean,
 *                    estAnonyme: boolean, proprietaire: Object|null,
 *                    grant: Object|null}>}
 */
export function identiteCourante() {
    return new Promise((resolve) => {
        const desabonner = onAuthStateChanged(auth, async (utilisateur) => {
            desabonner();
            if (!utilisateur) {
                resolve({
                    uid: null, email: '', emailVerifie: false, estAnonyme: true,
                    proprietaire: null, grant: null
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
            resolve({
                uid: utilisateur.uid,
                email: utilisateur.email || '',
                emailVerifie: utilisateur.emailVerified === true,
                estAnonyme,
                proprietaire,
                grant
            });
        });
    });
}

/** Périmètre (RNE, code prof) effectif de la session, ou null. */
export function perimetreCourant(identite) {
    if (!identite) return null;
    const source = identite.proprietaire || identite.grant;
    if (!source || !source.codeProf) return null;
    return { rne: source.rne || '', codeProf: source.codeProf };
}

// ------------------------------------------------------------------
// CRÉATION / CONNEXION / DÉCONNEXION
// ------------------------------------------------------------------
/**
 * Crée un compte enseignant (e-mail + mot de passe) puis envoie le courriel
 * de vérification.
 *
 * L'adresse doit désormais être une **vraie boîte** : c'est elle qui permet
 * de vérifier le compte (préalable à la revendication d'un code) puis, plus
 * tard, de retrouver un mot de passe perdu sans passer par la console.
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
    return { uid: identifiants.user.uid, email: adresse, verificationEnvoyee };
}

export async function connecterEnseignant(email, motDePasse) {
    const adresse = normaliserEmail(email);
    const identifiants = await signInWithEmailAndPassword(auth, adresse, String(motDePasse || ''));
    return identifiants.user.uid;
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
 * Dans les deux cas, revendiquer un NOUVEAU code reste bloqué jusqu'à la
 * vérification ; un code déjà revendiqué n'est pas concerné.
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
 * Réécrit l'identité (RNE, code prof) dans localStorage puis recharge.
 * Les modules métier ne lisent que ces deux clés : rien d'autre à propager.
 */
export function appliquerIdentite({ rne, codeProf }, { recharger = true } = {}) {
    const rnePropre = normaliserRNE(rne);
    const codePropre = normaliserCodeProf(codeProf);
    if (rnePropre) localStorage.setItem(CLE_RNE, rnePropre);
    if (codePropre) localStorage.setItem(CLE_PROF, codePropre);
    if (recharger) location.reload();
}

// ------------------------------------------------------------------
// REVENDICATION D'UN CODE PROF
// ------------------------------------------------------------------
//  Écriture en deux temps, protégée par les règles :
//    1. claims/<RNE>/<code> = uid   (refusé si déjà occupé par un autre uid)
//    2. owners/<uid> = { rne, codeProf, … }
//  L'étape 1 est la seule course possible : la règle « !data.exists() »
//  la rend atomique côté serveur. Si deux professeurs cliquent en même temps,
//  un seul obtient le code, l'autre reçoit un message clair.
//
//  PRÉALABLE : l'adresse du compte doit être vérifiée (lien reçu par
//  courriel). Ce contrôle est placé APRÈS le retour « déjà revendiqué » :
//  un professeur installé avant l'introduction de la vérification garde
//  donc son code, même si son adresse n'est pas vérifiée.
/**
 * @returns {Promise<{ rne: string, codeProf: string, dejaFait: boolean }>}
 * @throws {Error} code `auth/email-not-verified` tant que l'adresse n'est pas vérifiée
 */
export async function reclamerCode(rne, codeProf) {
    const utilisateur = auth.currentUser;
    if (!utilisateur) throw new Error('Connecte-toi d’abord.');
    if (!utilisateur.email) {
        throw new Error('La session anonyme ne peut pas être propriétaire d’un code prof : crée un compte.');
    }

    const rnePropre = normaliserRNE(rne);
    const codePropre = normaliserCodeProf(codeProf);
    if (rnePropre.length !== 8) throw new Error('Le RNE doit comporter 8 caractères.');
    if (!codePropre) throw new Error('Renseigne un code prof.');

    const dejaReclame = await lireUneFois(`owners/${utilisateur.uid}`);
    if (dejaReclame && dejaReclame.codeProf) {
        return {
            rne: dejaReclame.rne || rnePropre,
            codeProf: dejaReclame.codeProf,
            dejaFait: true
        };
    }

    // Vérification de l'adresse : contrôlée ICI, et nulle part ailleurs.
    // Aucune règle de base ne la mentionne, donc un professeur déjà installé
    // (retour ci-dessus) ne peut pas perdre l'accès à ses données.
    try {
        await reload(utilisateur);
    } catch (erreur) {
        // Réseau capricieux : on se fie au jeton en mémoire, qui suffit
        // largement (l'écriture `claims` reste protégée côté serveur).
        console.warn('[Auth] reload impossible avant revendication :', erreur);
    }
    if (utilisateur.emailVerified !== true) {
        const erreur = new Error(MESSAGES['auth/email-not-verified']);
        erreur.code = 'auth/email-not-verified';
        throw erreur;
    }

    const titulaire = await lireUneFois(`claims/${rnePropre}/${codePropre}`);
    if (titulaire && titulaire !== utilisateur.uid) {
        throw new Error(
            `Le code « ${codePropre} » est déjà revendiqué par un autre compte. ` +
            'Choisis un code différent (ou le même code avec un autre RNE).'
        );
    }

    if (!titulaire) {
        try {
            await set(ref(db, `claims/${rnePropre}/${codePropre}`), utilisateur.uid);
        } catch (erreur) {
            const verif = await lireUneFois(`claims/${rnePropre}/${codePropre}`).catch(() => null);
            if (verif !== utilisateur.uid) {
                throw new Error(
                    `Le code « ${codePropre} » vient d’être revendiqué par un autre compte.`
                );
            }
        }
    }

    // `update` et non `set` : on ne doit pas effacer les comptes de groupe
    // déjà enregistrés sous owners/<uid>/groupes.
    await update(ref(db, `owners/${utilisateur.uid}`), {
        rne: rnePropre,
        codeProf: codePropre,
        email: utilisateur.email || '',
        createdAt: Date.now()
    });

    return { rne: rnePropre, codeProf: codePropre, dejaFait: false };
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
 * Crée un compte de groupe rattaché au périmètre du professeur connecté.
 * Écrit en trois temps :
 *   - compte Firebase Authentication (REST, sans toucher à la session) ;
 *   - grants/<uid>                  → périmètre lu par les règles côté kiosk ;
 *   - owners/<uidProf>/groupes/<gid> → registre lisible par le professeur.
 *
 * @returns {Promise<{gid, uid, email, motDePasse, rne, codeProf, libelle}>}
 */
export async function creerCompteGroupe(libelle = '') {
    const utilisateur = auth.currentUser;
    if (!utilisateur || !utilisateur.email) throw new Error('Connecte-toi avec ton compte enseignant.');

    const proprietaire = await lireUneFois(`owners/${utilisateur.uid}`);
    if (!proprietaire || !proprietaire.codeProf) {
        throw new Error('Revendique d’abord ton code prof : un compte de groupe doit savoir à quelles séances il donne accès.');
    }

    const rne = normaliserRNE(proprietaire.rne);
    const codeProf = normaliserCodeProf(proprietaire.codeProf);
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

    await set(ref(db, `grants/${uid}`), { rne, codeProf, gid, createdAt: Date.now() });
    await update(ref(db, `owners/${utilisateur.uid}/groupes/${gid}`), {
        uid,
        libelle: nom,
        createdAt: Date.now()
    });

    return { gid, uid, email, motDePasse, rne, codeProf, libelle: nom };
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
 * n'a plus AUCUN accès aux données : sans `grants/<uid>`, les règles
 * refusent tout. À nettoyer dans la console si besoin.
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
 * @returns {Promise<{rne: string, codeProf: string}>}
 */
export async function connecterCompte(email, motDePasse) {
    const adresse = normaliserEmail(email);
    if (!adresse) throw new Error('Renseigne l’adresse du compte de groupe.');
    if (!motDePasse) throw new Error('Renseigne le mot de passe du compte de groupe.');

    const identifiants = await signInWithEmailAndPassword(auth, adresse, String(motDePasse));
    const uid = identifiants.user.uid;

    const grant = await lireUneFois(`grants/${uid}`).catch(() => null);
    const proprietaire = grant ? null : await lireUneFois(`owners/${uid}`).catch(() => null);
    const perimetre = grant || proprietaire;

    if (!perimetre || !perimetre.codeProf) {
        throw new Error(
            'Ce compte n’est rattaché à aucun code prof. ' +
            'Demande au professeur de le recréer, ou utilise le lien de jumelage fourni.'
        );
    }

    return { rne: normaliserRNE(perimetre.rne), codeProf: normaliserCodeProf(perimetre.codeProf) };
}




