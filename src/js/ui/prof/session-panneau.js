// src/js/ui/prof/session-panneau.js
//
// ════════════════════════════════════════════════════════════════
//  PANNEAU « SESSION DE CLASSE » — côté professeur (maitre.html)
// ════════════════════════════════════════════════════════════════
//
//  UN SEUL bouton dans l'en-tête, qui change de rôle selon l'état :
//    — aucune session : « 📡 Publier la classe ». Il transmet la
//      configuration de l'activité courante
//      (`transmettreDisciplineCourante()`, ui/prof/activities.js), puis
//      ouvre une session (`sessions/<jeton>`) et affiche le QR code qui
//      y mène ;
//    — session ouverte : « ⏹ Terminer la séance ». Il ferme la session
//      ET dépublie la classe : tous les iPads branchés sur ce lien se
//      verrouillent immédiatement, et même un kiosk ouvert par un ancien
//      lien `?owner=…&classe=…` ne peut plus choisir la classe.
//
//  Le QR peut être refermé (✖) sans perdre la main : le bouton d'en-tête
//  reste « ⏹ Terminer la séance » — y compris depuis un autre onglet,
//  voir `majVisibiliteTransmettre()` dans ui/prof/layout.js — et la
//  pastille « 🔗 Session en cours » rouvre le panneau sans créer de
//  nouvelle session.
//
//  Ce panneau est VOLONTAIREMENT identique, dans son comportement, à la
//  tuile « Session » de contrats.html : mêmes gestes, mêmes messages,
//  même sécurité. Seuls le jeton de la page (le QR pointe ici vers
//  `eleve.html`) et la clé de mémorisation changent.
// ════════════════════════════════════════════════════════════════

import {
    BASE_SESSION_GENERIQUE,
    construireLienSession,
    etatSession,
    normaliserTokenSession,
    texteLienSession
} from '../../core/session-classe.js';
import {
    demarrerSessionFirebase,
    terminerSessionFirebase,
    depublierClasseFirebase,
    ecouterSessionFirebase
} from '../../core/session-firebase.js';

const KEY_PROF = 'eps_arena_profCode';

// Session affichée par la page professeur : { token, classe }. Elle survit
// à un rechargement, sinon le QR affiché serait perdu au premier F5.
const KEY_SESSION_PROF = 'eps_arena_session_prof';

let sessionCourante = null;   // { token, classe, espace, active, createdAt… }
let sessionUnsub = null;
// Deux clics rapides sur « Publier » créeraient DEUX sessions : la seconde
// remplacerait le QR affiché et l'autre resterait ouverte dans le vide.
let publicationEnCours = false;
// Même précaution à la fermeture : deux clics sur « Terminer » lanceraient
// deux fermetures concurrentes (et deux `confirm`).
let fermetureEnCours = false;

// Libellés du bouton d'en-tête, par rôle.
const LIBELLE_PUBLIER = '📡 Publier la classe';
const LIBELLE_TERMINER = '⏹ Terminer la séance';
const LIBELLE_PUBLICATION = 'Publication…';
const LIBELLE_FERMETURE = 'Fermeture…';
const LIBELLE_CONNEXION = 'connexion…';

// Classes de couleur échangées sur le bouton (le `hidden` de visibilité
// appartient à layout.js : on ne touche jamais à la liste complète).
const STYLES_BOUTON = {
    vert: ['bg-emerald-600', 'hover:bg-emerald-500', 'border-emerald-400'],
    rouge: ['bg-red-600', 'hover:bg-red-500', 'border-red-400'],
    neutre: ['bg-slate-700', 'hover:bg-slate-600', 'border-slate-500']
};

// Dernière valeur publiée sur le document, pour n'émettre l'événement
// `session-etat-change` que lorsque l'état bascule réellement.
let sessionActivePubliee = false;

// ============================================================
// ACCÈS DOM (aucun élément requis : la page doit rester utilisable)
// ============================================================
function parId(id) {
    return typeof document === 'undefined' ? null : document.getElementById(id);
}

function classeSelectionnee() {
    const select = parId('selectClasse');
    return select ? String(select.value || '').trim() : '';
}

/** Espace de données visé par cet appareil (aligné par compte-enseignant.js). */
function espaceCourant() {
    try {
        return String(localStorage.getItem(KEY_PROF) || '').trim();
    } catch (erreur) {
        return '';
    }
}

// ============================================================
// MÉMOIRE DE LA SESSION AFFICHÉE
// ============================================================
function lireSessionMemorisee() {
    try {
        const valeur = JSON.parse(localStorage.getItem(KEY_SESSION_PROF) || 'null');
        if (!valeur || typeof valeur !== 'object') return null;
        const token = normaliserTokenSession(valeur.token);
        return token ? { token, classe: String(valeur.classe || '') } : null;
    } catch (erreur) {
        return null;
    }
}

function memoriserSession(token, classe) {
    try {
        localStorage.setItem(KEY_SESSION_PROF, JSON.stringify({ token, classe }));
    } catch (erreur) { /* stockage refusé : la session reste affichée jusqu'au rechargement */ }
}

function oublierSessionMemorisee() {
    try { localStorage.removeItem(KEY_SESSION_PROF); } catch (erreur) { /* noop */ }
}

// ============================================================
// INITIALISATION
// ============================================================
/**
 * Branche le panneau. Appelé une fois par `initActivities()`.
 * Sans les éléments dans la page, la fonction ne fait rien.
 */
export function initPanneauSession() {
    const btnEntete = parId('btnTransmettre');
    if (btnEntete && !btnEntete.dataset.sessionBranchee) {
        // Le bouton du bandeau portait `onclick="transmettreConfig()"` :
        // on le débranche pour que le clic passe par la session.
        btnEntete.removeAttribute('onclick');
        btnEntete.addEventListener('click', surClicBoutonEntete);
        btnEntete.dataset.sessionBranchee = '1';
    }

    const actions = [
        ['btnPublierClasseSession', publierClasseSession],
        ['btnTerminerSession', terminerSession],
        ['btnCopierLienSession', copierLienSession],
        ['btnOuvrirKioskSession', ouvrirKioskSession],
        ['btnFermerPanneauSession', fermerPanneau],
        ['btnRouvrirSession', rouvrirPanneau]
    ];
    actions.forEach(([id, gestionnaire]) => {
        const el = parId(id);
        if (el && !el.dataset.sessionBranchee) {
            el.addEventListener('click', gestionnaire);
            el.dataset.sessionBranchee = '1';
        }
    });

    restaurerSession();
    rendre();
}

// Exposé pour `maitre.html` (bouton d'en-tête) et pour les tests manuels.
window.publierClasseSession = publierClasseSession;
window.terminerSessionClasse = terminerSession;

/**
 * Un seul bouton pour toute la séance : il publie quand rien n'est ouvert,
 * termine quand une session court. Le libellé affiché par `rendre()` dit
 * toujours lequel des deux le clic déclenchera.
 *
 * Cas « connexion… » (jeton mémorisé, état Firebase pas encore revenu) :
 * on ouvre le panneau plutôt que de publier — créer une seconde session
 * alors que la première est peut-être encore ouverte verrouillerait des
 * iPads sans prévenir.
 */
function surClicBoutonEntete() {
    if (publicationEnCours || fermetureEnCours) return;
    if (sessionCourante && sessionCourante.active === true) {
        terminerSession();
        return;
    }
    if (sessionCourante && typeof sessionCourante.active !== 'boolean') {
        // État inconnu (jeton restauré, Firebase pas encore répondu).
        rouvrirPanneau();
        return;
    }
    publierClasseSession();
}

/** Ramène le QR de la session en cours, sans rien créer ni fermer. */
function rouvrirPanneau() {
    if (!sessionCourante) return;
    ouvrirPanneau();
}


// ============================================================
// OUVRIR / FERMER LA SESSION
// ============================================================
/**
 * « 📡 Publier la classe » : transmet la configuration PUIS ouvre la
 * session. L'ordre compte — un kiosk qui ouvrirait la session avant la
 * publication afficherait l'activité par défaut le temps d'un aller-retour.
 */
export async function publierClasseSession() {
    if (publicationEnCours || fermetureEnCours) return false;

    const classe = classeSelectionnee();
    if (!classe) {
        alert('Sélectionne une classe d’abord.');
        return false;
    }

    const espace = espaceCourant();
    if (!espace) {
        alert('Aucun espace de données : reconnecte-toi, puis réessaie.');
        return false;
    }

    publicationEnCours = true;
    // `rendre()` désactive le bouton et affiche « Publication… » : un seul
    // endroit décide de son libellé, sinon un rendu Firebase concurrent
    // pourrait le rétablir au milieu de la publication.
    rendre();
    statut(`Publication de « ${classe} »…`);

    try {
        // 1. Configuration de l'activité courante (le seul geste métier).
        if (typeof window.transmettreDisciplineCourante !== 'function') {
            throw new Error('La transmission de l’activité n’est pas encore chargée.');
        }
        await window.transmettreDisciplineCourante();

        // 2. Une seule session à la fois : republier ferme la précédente.
        //    Sans cela, son QR resterait valide jusqu'à l'expiration (8 h) et
        //    « ⏹ Terminer » ne verrouillerait que la nouvelle session.
        if (sessionCourante && sessionCourante.token) {
            await terminerSessionFirebase(sessionCourante.token).catch(() => null);
        }

        // 3. Session : c'est elle qui porte le lien et le verrouillage.
        const { token } = await demarrerSessionFirebase({ classe, espace });

        memoriserSession(token, classe);
        ecouterSession(token);
        ouvrirPanneau();
        statut(`Classe « ${classe} » publiée : session ouverte.`);
        return true;
    } catch (erreur) {
        console.error('[Session] Publication impossible :', erreur);
        statut('Publication impossible : ' + erreur.message, true);
        alert('❌ Publication impossible : ' + erreur.message);
        return false;
    } finally {
        publicationEnCours = false;
        // Le bouton redevient « ⏹ Terminer la séance » : la session vient
        // d'être ouverte, le geste suivant est forcément de la fermer.
        rendre();
    }
}

/**
 * « ⏹ Terminer » : ferme la session PUIS dépublie la classe.
 * Fermer d'abord est volontaire : le kiosk se verrouille sur le nœud de
 * session, sans attendre que la dépublication arrive.
 */
export async function terminerSession() {
    if (fermetureEnCours || publicationEnCours) return;
    if (!sessionCourante || !sessionCourante.token) return;

    const classe = String(sessionCourante.classe || classeSelectionnee() || '');
    const question = classe
        ? `Terminer la session de « ${classe} » ?\n\nLes iPads branchés sur le QR seront bloqués immédiatement.`
        : 'Terminer la session ?\n\nLes iPads branchés sur le QR seront bloqués immédiatement.';
    if (!confirm(question)) return;

    const espace = String(sessionCourante.espace || espaceCourant());
    const jeton = sessionCourante.token;
    fermetureEnCours = true;
    rendre();
    statut('Fermeture de la session…');

    try {
        await terminerSessionFirebase(jeton);
        if (classe && espace) await depublierClasseFirebase(espace, classe);
        oublierSessionMemorisee();
        // Hors réseau, l'écouteur ne renverra peut-être jamais l'état fermé :
        // on le pose localement pour que le bouton repasse tout de suite à
        // « Publier » (une session fermée ne doit plus proposer « Terminer »).
        if (sessionCourante && sessionCourante.token === jeton) {
            sessionCourante = { ...sessionCourante, active: false };
        }
        statut('Session terminée : les kiosks sont bloqués.');
    } catch (erreur) {
        console.error('[Session] Fermeture impossible :', erreur);
        statut('Fermeture impossible : ' + erreur.message, true);
    } finally {
        fermetureEnCours = false;
        // L'écouteur met aussi l'affichage à jour ; on force un rendu même
        // hors réseau, pour ne jamais laisser le bouton bloqué sur
        // « Fermeture… ».
        rendre();
    }
}

/** Suit la session en temps réel (elle peut expirer ou être fermée ailleurs). */
function ecouterSession(token) {
    if (sessionUnsub) { sessionUnsub(); sessionUnsub = null; }

    const memorisee = lireSessionMemorisee();
    sessionCourante = {
        token,
        classe: memorisee && memorisee.classe ? memorisee.classe : classeSelectionnee()
    };
    rendre();

    sessionUnsub = ecouterSessionFirebase(token, (session) => {
        sessionCourante = session ? { token, ...session } : null;
        if (!session) oublierSessionMemorisee();
        rendre();
        if (session && !etatSession(session).active) oublierSessionMemorisee();
    }, (erreur) => {
        console.warn('[Session] Suivi indisponible :', erreur);
    });
}

/** Rouvre le panneau sur la session en cours après un rechargement. */
function restaurerSession() {
    const memorisee = lireSessionMemorisee();
    if (!memorisee) return;
    ecouterSession(memorisee.token);
    // Sans cela, un F5 en pleine séance perdrait le QR affiché : le
    // professeur devrait recliquer « Publier » (et créer une 2e session).
    ouvrirPanneau();
}

// ============================================================
// LIEN, QR, ACTIONS
// ============================================================
function lienSessionCourant() {
    if (!sessionCourante || !sessionCourante.token) return '';
    return construireLienSession({
        base: BASE_SESSION_GENERIQUE,
        token: sessionCourante.token,
        urlCourante: window.location.href
    });
}

async function copierLienSession() {
    const lien = lienSessionCourant();
    if (!lien) return;
    try {
        await navigator.clipboard.writeText(lien);
        statut('Lien de session copié.');
    } catch (erreur) {
        alert(`Copie impossible. Lien à recopier :\n\n${lien}`);
    }
}

function ouvrirKioskSession() {
    const lien = lienSessionCourant();
    if (!lien) return;
    window.open(lien, '_blank', 'noopener');
}

function ouvrirPanneau() {
    const panneau = parId('panneau-session');
    if (!panneau) {
        // Page mise en cache avant l'ajout du panneau : plutôt qu'un silence
        // total, on donne le lien à recopier sur les iPads.
        const lien = lienSessionCourant();
        if (lien) {
            alert(`Session ouverte. Lien élève à ouvrir sur les iPads :\n\n${lien}\n\nRecharge la page pour retrouver le QR code.`);
        }
        return;
    }
    panneau.classList.remove('hidden');
}

function fermerPanneau() {
    const panneau = parId('panneau-session');
    if (panneau) panneau.classList.add('hidden');
}

// ============================================================
// RENDU
// ============================================================
/**
 * Reflète l'état de la session : badge, boutons, mode d'emploi ou QR.
 * Appelé à chaque mise à jour Firebase, donc aussi quand la session
 * expire ou est fermée depuis un autre appareil.
 */
function rendre() {
    const etat = etatSession(sessionCourante);
    // Juste après un rechargement, on connaît le jeton mais pas encore
    // l'état du nœud : afficher « terminée » ferait croire à une fermeture.
    const enAttente = !!sessionCourante && typeof sessionCourante.active !== 'boolean';
    // Une session « en attente » compte comme ouverte : le bouton d'en-tête
    // doit rester visible (layout.js lit cette valeur) au lieu de clignoter
    // le temps que Firebase réponde.
    const occupe = publicationEnCours || fermetureEnCours;

    publierEtatSession(etat.active || enAttente);
    majBoutonEntete(etat, enAttente, occupe);

    const badge = parId('sessionBadge');
    if (badge) {
        badge.textContent = enAttente ? 'connexion…' : (etat.existe ? etat.libelle : 'Aucune session');
        badge.className = 'text-[11px] font-black uppercase px-3 py-1 rounded-full '
            + (enAttente
                ? 'bg-slate-700 text-slate-300'
                : (etat.active
                    ? 'bg-emerald-600 text-white'
                    : (etat.existe ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300')));
    }

    const vide = parId('session-vide');
    const bloc = parId('session-active');
    if (vide) vide.classList.toggle('hidden', enAttente || etat.active);
    if (bloc) bloc.classList.toggle('hidden', enAttente || !etat.active);

    const btnTerminer = parId('btnTerminerSession');
    if (btnTerminer) btnTerminer.disabled = occupe || enAttente || !etat.active;

    // Pastille d'en-tête : elle ne sert qu'à retrouver le QR d'une session
    // déjà ouverte (le ✖ du panneau, lui, ne ferme rien).
    const btnRouvrir = parId('btnRouvrirSession');
    if (btnRouvrir) btnRouvrir.classList.toggle('hidden', !(etat.active || enAttente));

    const classeEl = document.querySelector('#panneau-session [data-session-classe]');
    if (classeEl && etat.classe) classeEl.textContent = etat.classe;

    const heureEl = document.querySelector('#panneau-session [data-session-heure]');
    if (heureEl) {
        const debut = Number(sessionCourante && sessionCourante.createdAt);
        heureEl.textContent = Number.isFinite(debut) && debut > 0
            ? new Date(debut).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
            : '—';
    }

    const zone = parId('session-finie-message');
    if (zone) {
        zone.textContent = etat.existe && !etat.active
            ? (etat.expiree
                ? 'Cette session a expiré. Publie à nouveau la classe pour la séance suivante.'
                : 'Cette session est terminée : les iPads sont bloqués.')
            : '';
    }

    if (etat.active) afficherQr();
    else viderQr();
}

function afficherQr() {
    const lien = lienSessionCourant();
    const champ = parId('session-lien');
    if (champ) champ.textContent = lien;

    const zone = parId('session-qr');
    if (!zone || !lien) return;

    // Le QR n'est régénéré que si le lien change : chaque rendu Firebase
    // ne doit pas faire clignoter l'image sous les yeux du professeur.
    if (zone.dataset.signature === lien) return;
    zone.dataset.signature = lien;
    zone.innerHTML = '';

    if (typeof window.QRCode === 'function') {
        try {
            new window.QRCode(zone, {
                text: lien,
                width: 208,
                height: 208,
                correctLevel: window.QRCode.CorrectLevel.M
            });
        } catch (erreur) {
            zone.textContent = 'QR indisponible';
        }
    } else {
        zone.innerHTML = '<p class="text-[10px] text-slate-500 p-2 text-center">QR indisponible<br>(librairie absente)</p>';
    }

    zone.title = texteLienSession({
        classe: sessionCourante && sessionCourante.classe,
        lien,
        expireLe: sessionCourante && sessionCourante.expireAt
            ? new Date(sessionCourante.expireAt).toLocaleString('fr-FR')
            : ''
    });
}

function viderQr() {
    const zone = parId('session-qr');
    if (zone) {
        zone.innerHTML = '';
        delete zone.dataset.signature;
    }
    const champ = parId('session-lien');
    if (champ) champ.textContent = '';
}

// ============================================================
// HELPERS UI
// ============================================================

/**
 * Publie l'état « une session court » pour le reste de la page.
 * `layout.js` s'en sert pour garder le bouton d'en-tête visible depuis
 * n'importe quel onglet : une session ouverte doit toujours pouvoir être
 * terminée, même si le professeur a refermé le QR.
 */
function publierEtatSession(active) {
    window.epsArenaSessionActive = !!active;
    if (sessionActivePubliee === !!active) return;
    sessionActivePubliee = !!active;
    if (typeof document === 'undefined') return;
    document.dispatchEvent(new CustomEvent('session-etat-change', {
        detail: { active: !!active }
    }));
}

/** Libellé, couleur et disponibilité du bouton unique de l'en-tête. */
function majBoutonEntete(etat, enAttente, occupe) {
    const bouton = parId('btnTransmettre');
    if (!bouton) return;

    let libelle;
    let style;
    if (publicationEnCours) {
        libelle = LIBELLE_PUBLICATION; style = 'neutre';
    } else if (fermetureEnCours) {
        libelle = LIBELLE_FERMETURE; style = 'neutre';
    } else if (etat.active) {
        libelle = LIBELLE_TERMINER; style = 'rouge';
    } else if (enAttente) {
        libelle = LIBELLE_CONNEXION; style = 'neutre';
    } else {
        libelle = LIBELLE_PUBLIER; style = 'vert';
    }

    if (bouton.textContent !== libelle) bouton.textContent = libelle;
    bouton.disabled = occupe || enAttente;
    bouton.title = etat.active
        ? 'Fermer la session : tous les iPads branchés sur le QR se verrouillent.'
        : 'Publier la classe et afficher le QR de la session.';
    stylerBouton(bouton, style);
}

/** Échange les classes de couleur sans jamais toucher au `hidden`. */
function stylerBouton(bouton, style) {
    Object.keys(STYLES_BOUTON).forEach((nom) => {
        STYLES_BOUTON[nom].forEach((classe) => bouton.classList.remove(classe));
    });
    (STYLES_BOUTON[style] || []).forEach((classe) => bouton.classList.add(classe));
}

function statut(message, erreur = false) {
    const el = parId('sessionStatut');
    if (!el) return;
    el.textContent = message;
    el.className = `text-xs font-bold ${erreur ? 'text-red-400' : 'text-slate-400'}`;
    clearTimeout(statut.minuteur);
    statut.minuteur = setTimeout(() => { el.textContent = ''; }, 8000);
}

