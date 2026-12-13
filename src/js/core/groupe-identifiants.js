// src/js/core/groupe-identifiants.js
//
// ════════════════════════════════════════════════════════════════
//  IDENTIFIANTS DES COMPTES DE GROUPE — module PUR
// ════════════════════════════════════════════════════════════════
//
//  Un « compte de groupe » est un compte Firebase Authentication
//  e-mail / mot de passe dérivé, créé PAR le professeur pour un iPad
//  de kiosk. Il ne sert qu'à obtenir un `auth.uid` auquel les règles
//  associent l'espace d'un professeur via `grants/<uid>/proprio`.
//
//  Ce fichier ne touche ni au DOM, ni au réseau, ni à Firebase :
//  il est donc testable avec `node --test` (tests/groupe-identifiants.test.js).
//  Toute la logique « format des identifiants » vit ici, en un seul endroit.
//
//  Domaine e-mail : `gym.invalid`. La RFC 2606 réserve `.invalid` — aucune
//  adresse réelle ne peut exister dans ce domaine, et Firebase Authentication
//  n'exige qu'une syntaxe valide (aucun envoi de courriel n'est effectué).
// ════════════════════════════════════════════════════════════════

export const DOMAINE_GROUPE = 'gym.invalid';
export const PREFIXE_GID = 'g';

// Alphabet sans caractères ambigus à l'oral ou à la lecture :
// ni l / I / 1, ni O / o / 0.
const ALPHABET_GID = 'abcdefghijkmnpqrstuvwxyz23456789';
const ALPHABET_MDP = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function tirerIndex(alphabet, aleatoire) {
    const valeur = aleatoire();
    const borne = Math.min(Math.max(valeur, 0), 0.999999999);
    return Math.floor(borne * alphabet.length);
}

function tirerChaine(alphabet, longueur, aleatoire) {
    let sortie = '';
    for (let i = 0; i < longueur; i++) sortie += alphabet[tirerIndex(alphabet, aleatoire)];
    return sortie;
}

/**
 * Identifiant court et lisible d'un groupe : « g » + 7 caractères.
 * 8 caractères en base32 ⇒ ~40 bits : les collisions sont improbables,
 * et le code les traite de toute façon (nouvel essai sur EMAIL_EXISTS).
 */
export function creerGid(aleatoire = Math.random) {
    return PREFIXE_GID + tirerChaine(ALPHABET_GID, 7, aleatoire);
}

/**
 * Mot de passe généré côté professeur. 14 caractères d'un alphabet de 54
 * symboles ⇒ ~80 bits : très au-delà du besoin, et impossible à deviner
 * depuis un QR photographié de loin.
 */
export function genererMotDePasse(longueur = 14, aleatoire = Math.random) {
    return tirerChaine(ALPHABET_MDP, Math.max(8, longueur), aleatoire);
}

/** Adresse Firebase dérivée du gid. */
export function deriverEmailGroupe(gid) {
    return `${String(gid || '').trim().toLowerCase()}@${DOMAINE_GROUPE}`;
}

/** Vrai si l'adresse appartient au domaine des comptes de groupe. */
export function estEmailGroupe(email) {
    return normaliserEmail(email).endsWith(`@${DOMAINE_GROUPE}`);
}

// ------------------------------------------------------------------
// NORMALISATION (une seule définition pour tout le projet)
// ------------------------------------------------------------------

/** RNE : 8 caractères alphanumériques, en majuscules. */
export function normaliserRNE(valeur) {
    return String(valeur ?? '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** Code prof : majuscules, sans espace ni caractère de chemin Firebase. */
export function normaliserCodeProf(valeur) {
    return String(valeur ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^0-9A-Z_-]/g, '')
        .slice(0, 24);
}

export function normaliserEmail(valeur) {
    return String(valeur ?? '').trim().toLowerCase();
}

// ------------------------------------------------------------------
// TRANSPORT : lien de jumelage + texte AirDrop
// ------------------------------------------------------------------
//  Le secret voyage dans le FRAGMENT (#…) : jamais envoyé au serveur,
//  jamais présent dans l'en-tête Referer, jamais dans un journal d'accès.
//  C'est ce qui permet d'AirDrop-er un lien sans exposer le mot de passe.

/** Fragment d'identifiants : « e=…&p=… ». */
export function encoderIdentifiants({ email, motDePasse }) {
    const e = encodeURIComponent(normaliserEmail(email));
    const p = encodeURIComponent(String(motDePasse ?? ''));
    return `e=${e}&p=${p}`;
}

/**
 * Lien de jumelage d'un iPad.
 *
 * `owner` porte l'uid du professeur propriétaire de l'espace. Il ne DÉCIDE
 * de rien — le droit vient de `grants/<uid>/proprio`, côté serveur — mais il
 * rend le lien explicite et permet de distinguer deux iPads d'un coup d'œil.
 * Le secret, lui, reste dans le fragment : jamais envoyé au serveur.
 *
 * L'uid n'est pas normalisé : Firebase le distingue à la casse.
 *
 * @param {string} base       - ex. « contrats-eleve.html » (sans query ni ancre)
 * @param {string} ownerUid   - uid du professeur propriétaire de l'espace
 * @param {string} email      - adresse du compte de groupe
 * @param {string} motDePasse - mot de passe du compte de groupe
 */
export function construireLienJumelage({ base = 'contrats-eleve.html', ownerUid, email, motDePasse }) {
    const requete = [];
    if (ownerUid) requete.push(`owner=${encodeURIComponent(String(ownerUid).trim())}`);
    const chemin = String(base).split(/[?#]/)[0];
    const suffixe = requete.length ? `?${requete.join('&')}` : '';
    return `${chemin}${suffixe}#${encoderIdentifiants({ email, motDePasse })}`;
}

/**
 * Contenu du fichier texte à AirDrop-er (ou à poser dans Nextcloud).
 * Le format est volontairement très simple : il doit rester lisible
 * et recopiable à la main si l'AirDrop échoue.
 */
// ------------------------------------------------------------------
// PAGE OUVERTE PAR LE LIEN DE JUMELAGE
// ------------------------------------------------------------------
//  Le lien n'ouvrait jusqu'ici qu'une seule page (contrats-eleve.html). Un
//  professeur qui jumelle un iPad pour une autre activité — ou un téléphone
//  comme veilleur — choisit désormais la page une fois pour toutes : les
//  liens suivants, recopiés ou AirDrop-és, ouvrent la page choisie.
//
//  SÉCURITÉ : le mot de passe du groupe voyage dans ce lien. Une base qui
//  sortirait du site l'enverrait à un tiers — on n'accepte donc qu'un chemin
//  de page LOCAL (relatif, sans schéma ni `//hôte`).

export const CLE_BASE_JUMELAGE = 'eps_arena_lien_jumelage_base';
export const BASE_JUMELAGE_DEFAUT = 'contrats-eleve.html';

/** Pages capables de consommer un jumelage (elles appellent preparerSessionGroupe). */
export const PAGES_JUMELAGE = [
    { valeur: 'contrats-eleve.html', libelle: 'Kiosk Escalade – Contrats (par défaut)' },
    { valeur: 'eleve.html', libelle: 'Kiosk EPS-Arena (toutes activités)' },
    { valeur: 'contrats-veilleur.html', libelle: 'Veilleur (téléphone qui scanne les QR)' }
];

function stockageLocalParDefaut() {
    try {
        const valeur = typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined;
        return valeur && typeof valeur.getItem === 'function' ? valeur : null;
    } catch (erreur) {
        return null;
    }
}

/**
 * Ramène une base proposée à un chemin de page local acceptable.
 * Tout le reste retombe sur la page par défaut (jamais d'exception).
 *
 * @param {string} base
 * @returns {string}
 */
export function normaliserBaseJumelage(base) {
    const valeur = String(base || '').trim().split(/[?#]/)[0];
    if (!valeur) return BASE_JUMELAGE_DEFAUT;
    // `//hôte/…` (protocol-relative) et `https://…` sortent du site.
    if (valeur.startsWith('//') || valeur.includes(':')) return BASE_JUMELAGE_DEFAUT;
    if (!/^[\w./-]+\.html$/i.test(valeur)) return BASE_JUMELAGE_DEFAUT;
    return valeur;
}

/**
 * Page de jumelage choisie sur cet appareil (défaut : contrats-eleve.html).
 *
 * @param {Storage|null} [stockage] - injecté dans les tests
 * @returns {string}
 */
export function lireBaseJumelage(stockage = stockageLocalParDefaut()) {
    if (!stockage) return BASE_JUMELAGE_DEFAUT;
    try {
        return normaliserBaseJumelage(stockage.getItem(CLE_BASE_JUMELAGE));
    } catch (erreur) {
        return BASE_JUMELAGE_DEFAUT;
    }
}

/**
 * Mémorise la page de jumelage et renvoie la valeur réellement retenue
 * (une base refusée retombe sur le défaut).
 *
 * @param {string} base
 * @param {Storage|null} [stockage]
 * @returns {string}
 */
export function ecrireBaseJumelage(base, stockage = stockageLocalParDefaut()) {
    const valeur = normaliserBaseJumelage(base);
    if (!stockage) return valeur;
    try {
        if (valeur === BASE_JUMELAGE_DEFAUT) stockage.removeItem(CLE_BASE_JUMELAGE);
        else stockage.setItem(CLE_BASE_JUMELAGE, valeur);
    } catch (erreur) {
        // Stockage refusé (navigation privée) : le défaut s'appliquera.
    }
    return valeur;
}

export function texteIdentifiantsGroupe({ libelle, gid, email, motDePasse, lien }) {
    const lignes = [
        `EPS-Arena — compte de groupe${libelle ? ` « ${libelle} »` : ''}`,
        `Identifiant : ${gid}`,
        `E-mail : ${normaliserEmail(email)}`,
        `Mot de passe : ${motDePasse}`
    ];
    if (lien) lignes.push('', 'Lien de jumelage (à ouvrir sur l’iPad) :', lien);
    lignes.push('', 'Ce compte ne donne accès qu’aux séances de ce professeur.');
    return lignes.join('\n');
}

// ------------------------------------------------------------------
// LECTURE TOLÉRANTE D'UN LIEN OU D'UN TEXTE COLLÉ
// ------------------------------------------------------------------
//  L'iPad peut recevoir les identifiants de trois manières :
//   1. lien de jumelage ouvert directement (dans le fragment) ;
//   2. lien collé dans le champ de saisie ;
//   3. deux lignes recopiées à la main (« E-mail : … / Mot de passe : … »).
//  Les trois passent par la même fonction, donc par les mêmes tests.

const MOTIF_EMAIL = /[\w.+-]+@[\w.-]+\.\w+/;

function nettoyerValeur(valeur) {
    return String(valeur ?? '').replace(/^[\s:=]+/, '').replace(/[\s;,]+$/, '').trim();
}

function dernierJeton(texte) {
    const jetons = nettoyerValeur(texte).split(/\s+/).filter(Boolean);
    return jetons.length ? jetons[jetons.length - 1] : '';
}

/** Extrait la zone « e=…&p=… » d'une ligne (query, fragment, ou ligne nue). */
function zoneParametres(ligne) {
    const texte = String(ligne || '');
    const iDiese = texte.indexOf('#');
    const iInterro = texte.indexOf('?');
    const i = iDiese >= 0 ? iDiese : iInterro;
    const zone = i >= 0 ? texte.slice(i + 1) : texte;
    return /^\s*(e|email)=/i.test(zone) ? zone : null;
}

function extraireMotDePasse(reste) {
    const texte = nettoyerValeur(reste);
    if (!texte) return '';
    const etiquette = texte.match(/(?:mot\s*de\s*passe|mdp|password|pass)\s*[:=]?\s*(.+)$/i);
    return dernierJeton(etiquette ? etiquette[1] : texte);
}

/**
 * Décode un lien, un fragment ou un texte collé en { email, motDePasse }.
 * @returns {{ email: string, motDePasse: string } | null} null si illisible
 */
export function decoderIdentifiants(texte) {
    if (typeof texte !== 'string') return null;
    const lignes = texte.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lignes.length) return null;

    // 1) Un lien (paramètres d'accès) est prioritaire.
    for (const ligne of lignes) {
        const zone = zoneParametres(ligne);
        if (!zone) continue;
        const params = new URLSearchParams(zone);
        const email = params.get('e') || params.get('email');
        const motDePasse = params.get('p') || params.get('password') || params.get('mdp');
        if (email && motDePasse) return { email: normaliserEmail(email), motDePasse };
    }

    // 2) Sinon : une ligne porte l'e-mail, le mot de passe suit.
    for (let i = 0; i < lignes.length; i++) {
        const email = (lignes[i].match(MOTIF_EMAIL) || [])[0];
        if (!email) continue;
        const apres = extraireMotDePasse(lignes[i].slice(lignes[i].indexOf(email) + email.length));
        const motDePasse = apres || extraireMotDePasse(lignes[i + 1] || '');
        if (!motDePasse) continue;
        return { email: normaliserEmail(email), motDePasse };
    }

    return null;
}

