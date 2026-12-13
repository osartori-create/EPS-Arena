// src/js/core/session-classe.js
//
// ════════════════════════════════════════════════════════════════
//  SESSION DE CLASSE — module PUR (toutes activités)
// ════════════════════════════════════════════════════════════════
//
//  Un seul geste du professeur (« 📡 Publier la classe ») doit suffire :
//  la classe est publiée, ET un lien de session est créé. Le kiosk des
//  élèves n'a plus qu'à scanner un QR code pour tomber directement sur
//  la bonne classe. Un second geste (« ⏹ Terminer ») bloque immédiatement
//  tous les kiosks branchés sur ce lien.
//
//  CE MODULE EST GÉNÉRIQUE
//  -----------------------
//  Il a d'abord servi au seul module Escalade – Contrats
//  (contrats/session-contrats.js, qui n'est plus qu'un re-export d'ici).
//  Il porte désormais TOUTES les activités : chaque page appelle
//  `construireLienSession({ base: 'eleve.html', token })` ou
//  `{ base: 'contrats-eleve.html', token }` selon le kiosk visé.
//
//  POURQUOI UN JETON, ET PAS L'UID DU PROFESSEUR
//  ---------------------------------------------
//  Le lien historique `contrats-eleve.html?owner=<uid>&classe=<classe>`
//  est devinable : un élève curieux peut saisir un autre uid ou une autre
//  classe. Le lien de session ne transporte RIEN d'autre qu'un jeton
//  aléatoire (~100 bits) : ni uid, ni classe, ni mot de passe. Le serveur
//  (nœud `sessions/<jeton>`) dit à quelle classe et à quel espace il
//  correspond. Un jeton faux ne désigne rien.
//
//  Ce fichier ne touche ni au DOM, ni au réseau, ni à Firebase : il est
//  donc testable avec `node --test` (tests/session-contrats.test.js).
//  Tout le format du jeton et du lien vit ici, en un seul endroit.
// ════════════════════════════════════════════════════════════════

import { normaliserBaseJumelage, BASE_JUMELAGE_DEFAUT } from './groupe-identifiants.js';

/** Préfixe du jeton : le reconnaître d'un coup d'œil dans une URL. */
export const PREFIXE_SESSION = 's';

/** Longueur du jeton, préfixe exclu. 20 × log2(32) = 100 bits. */
export const LONGUEUR_JETON = 20;

// Alphabet sans caractères ambigus à l'oral ou recopiés à la main :
// ni l / I / 1, ni O / o / 0. 32 symboles ⇒ 5 bits par caractère.
const ALPHABET_SESSION = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Durée de sécurité d'une session : au-delà, elle est réputée fermée. */
export const DUREE_SESSION_MS = 8 * 60 * 60 * 1000;

/** Clé de l'iPad : jeton de la session en cours (survit au rechargement). */
export const CLE_SESSION_KIOSK = 'eps_arena_contrats_session';

/**
 * Clé de l'iPad du kiosk GÉNÉRIQUE (`eleve.html`, toutes activités).
 *
 * Elle DOIT différer de `CLE_SESSION_KIOSK` : les deux pages partagent la
 * même origine, donc le même `localStorage`. Avec une clé commune, un iPad
 * qui aurait suivi une séance Contrats repartirait sur le jeton de cette
 * séance au prochain rechargement d'`eleve.html` — et inversement.
 */
export const CLE_SESSION_KIOSK_GENERIQUE = 'eps_arena_session_kiosk';

/** Page ouverte par le lien de session (même défaut que le jumelage). */
export const BASE_SESSION_DEFAUT = BASE_JUMELAGE_DEFAUT;

/** Page du kiosk générique (toutes activités). */
export const BASE_SESSION_GENERIQUE = 'eleve.html';

function tirerIndex(alphabet, aleatoire) {
    const valeur = aleatoire();
    const borne = Math.min(Math.max(valeur, 0), 0.999999999);
    return Math.floor(borne * alphabet.length);
}

/**
 * Jeton de session : « s » + 20 caractères (~100 bits).
 *
 * `aleatoire` est injecté dans les tests (comme `creerGid`) : sans cela,
 * la forme exacte du jeton ne serait pas vérifiable de façon déterministe.
 *
 * @param {() => number} [aleatoire] - générateur dans [0, 1)
 * @returns {string}
 */
export function creerTokenSession(aleatoire = Math.random) {
    let sortie = PREFIXE_SESSION;
    for (let i = 0; i < LONGUEUR_JETON; i++) {
        sortie += ALPHABET_SESSION[tirerIndex(ALPHABET_SESSION, aleatoire)];
    }
    return sortie;
}

/**
 * Vrai si la valeur a exactement la forme d'un jeton de session.
 *
 * Le contrôle est strict (longueur, préfixe, alphabet) : un jeton venu
 * d'une URL tordue ne doit jamais devenir un chemin Firebase.
 *
 * @param {*} token
 * @returns {boolean}
 */
export function estTokenSessionValide(token) {
    if (typeof token !== 'string') return false;
    if (token.length !== LONGUEUR_JETON + PREFIXE_SESSION.length) return false;
    if (!token.startsWith(PREFIXE_SESSION)) return false;
    for (let i = PREFIXE_SESSION.length; i < token.length; i++) {
        if (!ALPHABET_SESSION.includes(token[i])) return false;
    }
    return true;
}

/**
 * Ramène une valeur d'URL / de stockage à un jeton valide, ou ''.
 * Ne lève jamais : un `?s=` illisible est simplement ignoré.
 *
 * @param {*} token
 * @returns {string}
 */
export function normaliserTokenSession(token) {
    const valeur = String(token ?? '').trim();
    return estTokenSessionValide(valeur) ? valeur : '';
}

/**
 * Lien élève de la session, prêt à être mis dans un QR code.
 *
 * Avec `urlCourante` (l'adresse de la page professeur), le lien est
 * absolu — indispensable pour qu'un appareil photo puisse le scanner.
 * Sans lui, le lien reste relatif (utile aux tests et au copier-coller).
 *
 * La page cible est validée par `normaliserBaseJumelage` : le lien ne
 * peut pas sortir du site.
 *
 * @param {{base?: string, token?: string, urlCourante?: string}} [options]
 * @returns {string}
 */
export function construireLienSession({ base = BASE_SESSION_DEFAUT, token, urlCourante = '' } = {}) {
    const jeton = normaliserTokenSession(token);
    const chemin = normaliserBaseJumelage(base);

    let page = chemin;
    if (urlCourante) {
        try {
            page = new URL(chemin, String(urlCourante)).href;
        } catch (erreur) {
            page = chemin;
        }
    }

    if (!jeton) return page;
    return `${page}?s=${jeton}`;
}

/**
 * Vrai si la session porte une date d'expiration dépassée.
 * Une session sans `expireAt` n'expire pas d'elle-même.
 *
 * @param {Object|null} session
 * @param {number} [maintenant]
 * @returns {boolean}
 */
export function estSessionExpiree(session, maintenant = Date.now()) {
    const expireAt = Number(session && session.expireAt);
    if (!Number.isFinite(expireAt) || expireAt <= 0) return false;
    return expireAt <= maintenant;
}

/**
 * Vrai si la session accepte encore des kiosks : `active === true` et
 * pas expirée. C'est LA question posée par le kiosk à chaque mise à jour.
 *
 * @param {Object|null} session
 * @param {number} [maintenant]
 * @returns {boolean}
 */
export function estSessionActive(session, maintenant = Date.now()) {
    if (!session || typeof session !== 'object') return false;
    if (session.active !== true) return false;
    return !estSessionExpiree(session, maintenant);
}

/**
 * Photographie lisible de l'état d'une session (badge, tuile, messages).
 *
 * @param {Object|null} session
 * @param {number} [maintenant]
 * @returns {{existe: boolean, active: boolean, terminee: boolean,
 *            expiree: boolean, classe: string, espace: string,
 *            libelle: string}}
 */
export function etatSession(session, maintenant = Date.now()) {
    if (!session || typeof session !== 'object') {
        return {
            existe: false,
            active: false,
            terminee: false,
            expiree: false,
            classe: '',
            espace: '',
            libelle: 'aucune session'
        };
    }

    const classe = String(session.classe || '').trim();
    const espace = String(session.espace || '').trim();
    const expiree = estSessionExpiree(session, maintenant);
    const active = estSessionActive(session, maintenant);

    const suffixe = classe ? ` · ${classe}` : '';
    let libelle;
    if (active) libelle = `active${suffixe}`;
    else if (expiree) libelle = `expirée${suffixe}`;
    else libelle = `terminée${suffixe}`;

    return {
        existe: true,
        active,
        terminee: !active,
        expiree,
        classe,
        espace,
        libelle
    };
}


/**
 * Texte à AirDrop-er (ou à coller dans un carnet) avec le lien de session.
 *
 * @param {{classe?: string, lien?: string, expireLe?: string}} [options]
 * @returns {string}
 */
export function texteLienSession({ classe = '', lien = '', expireLe = '' } = {}) {
    const nom = String(classe || '').trim();
    const adresse = String(lien || '').trim();
    const lignes = [`EPS-Arena — session${nom ? ` de la classe ${nom}` : ''}`];
    if (adresse) lignes.push(`Lien élève : ${adresse}`);
    lignes.push('À scanner sur l’iPad des élèves (ou à ouvrir dans son navigateur).');
    if (expireLe) lignes.push(`Session valable jusqu’à ${expireLe}.`);
    lignes.push('Le professeur peut la fermer à tout moment d’un seul geste.');
    return lignes.join('\n');
}

