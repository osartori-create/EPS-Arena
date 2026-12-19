// sw.js — Service worker « deux vitesses » du module Contrats escalade.
//
// Rôle : rendre le kiosk réellement utilisable HORS LIGNE au mur. Sans lui,
// « offline » n'était qu'un mot : chaque rechargement du kiosk exigeait le
// réseau, et le QR code de secours ne pouvait même pas s'afficher (librairie
// QR chargée depuis un CDN).
//
// Stratégie : réseau d'abord, cache en secours. Le premier chargement (en
// salle, avec réseau) remplit le cache ; ensuite le kiosk démarre sans réseau.
// On ne fige pas de liste de fichiers à maintenir : tout ce qui a été chargé
// une fois est resservi, y compris les CDN (tailwind, qrcodejs). En cas de
// mise à jour, le réseau reste prioritaire : la version fraîche gagne toujours.

// v2 : changement de racine des données (data/profs/<uid>) — un cache v1
// resservirait les anciens modules, qui écriraient dans l'ancien nœud.
// v3 : réalignement automatique de l'espace de l'appareil au chargement
// (core/espace-local.js) — un kiosk encore réglé sur un ancien code prof
// doit repartir sur les modules corrigés, pas sur le cache v2.
// v4 : onglet Administration en grille de tuiles (ui/admin/admin-tuiles.js)
// et maitre.html restructuré — un cache v3 resservirait l'ancienne page,
// dont les panneaux empilés ne correspondent plus au nouveau JS.
// v5 : le secours hors ligne ne sert plus la coque du kiosk à N'IMPORTE QUELLE
// navigation. Serveur arrêté, ouvrir contrats.html (poste du professeur)
// rendait la coque du kiosk — ou une copie mise en cache avant l'ajout du
// panneau « Compte enseignant » : la page paraissait périmée alors que le
// fichier livré, lui, était bon. Désormais seules les pages kiosk sont
// interceptées en navigation ; tout le reste vient du réseau, ou échoue
// franchement. Plus aucune page d'une session précédente ne peut se faire
// passer pour la version courante. Le cache v4 est purgé à l'activation.
// v6 : session de classe (contrats/session-contrats.js + session-firebase.js)
// — le QR ouvre `contrats-eleve.html?s=<jeton>` et « ⏹ Terminer » verrouille
// les kiosks. Un cache v5 resservirait un eleve.js SANS session : le kiosk
// resterait ouvert après la fin de la séance.
// v8 : la session de classe est GÉNÉRALISÉE (core/session-classe.js +
// core/session-firebase.js). maitre.html publie désormais le QR et
// `eleve.html?s=<jeton>` se verrouille à « ⏹ Terminer ». Un cache v7
// resservirait un maitre.html sans bouton « Publier la classe » et un
// eleve.html sans verrou : les iPads resteraient ouverts après la séance.
// v9 : le bouton d'en-tête de maitre.html devient UN SEUL bouton
// (« 📡 Publier la classe » ⇄ « ⏹ Terminer la séance ») et une pastille
// « 🔗 Session en cours » rouvre le QR. Un cache v8 resservirait une page
// dont le bouton ne sait pas terminer la séance : impossible de verrouiller
// les kiosks après avoir refermé le panneau.
// v10 : le panneau « Compte enseignant » n'affiche plus le diagnostic
// « compte de groupe » (contrats.html, ui/prof/compte-enseignant.js,
// ui/admin/admin-tuiles.js, contrats/espace-prof.js). Un cache v9 resservirait
// l'ancien écran, avec son adresse technique @gym.invalid et son vocabulaire
// de révocation.
// v11 : module « Gym – Contrats » — page kiosk `gym-contrats-eleve.html`,
// coque par page, et vignettes `assets/gym/niveaux` précachées. Un cache v10
// ne connaîtrait pas la page Gym : elle ne s'ouvrirait jamais hors ligne.
// v12 : ressourcethèque Acrosport (écran kiosk + section Config + GIF
// `assets/Acro/Ressources` mis en cache à la demande). Un cache v11 ne
// connaîtrait pas ces fichiers.
// v13 : Live/TV déplacés dans l'en-tête de maitre.html + ajout des tables
// « Suivi » escalade et du helper live-engine (`resoudreEleveParCode`). Un
// cache v12 resservirait un escalade-prof.js récent qui importe cet export à
// côté d'un live-engine.js ancien qui ne le fournit pas encore → échec
// « importing a module script failed » sur les appareils dont le cache est
// périmé. La purge du cache ne touche NI localStorage (classes/élèves) NI
// IndexedDB (photos).
// v14 : module « Cross Training – Contrats » — page kiosk
// `cross-training-eleve.html`. Un cache v13 ne connaîtrait pas cette page.
// v15 : les mouvements du Cross Training ont des VIGNETTES (découpes du poster
// des 9 mouvements, `assets/cross-training/vignettes`) précachées à côté de
// celles de la gym. Un cache v14 les demanderait au réseau : hors ligne, le
// kiosk retomberait sur l'émoticône de repli.
// v16 : fiche papier « à cases » du Cross Training (cross-training-fiche.js +
// cross-training-scan.js) — `cross-training-eleve.html` charge désormais
// `libs/cv.js` et `libs/aruco.js`. Un cache v15 servirait une page kiosk sans
// ces deux scripts : le bouton « Scanner ma fiche » resterait muet.
// v17 : fiche Cross Training au format TROIS ZONES par page A4 (une zone
// « athlète » par trio, scannée seule) : lireFiche() rend plusieurs
// validations, le kiosk les enregistre d'un coup, le prof imprime
// recto/verso dans un aperçu en calque (plus de fenêtre surgissante), et une
// croix de sortie apparaît sur le kiosk en mode « application installée ».
// Un cache v16 servirait l'ancien format à une seule zone : la fiche imprimée
// ne serait pas relue.
// v18 : fiche Cross Training PAR LEÇON — une page A4 porte DEUX bandes
// identiques (210 × 148,5 mm, la feuille se coupe en deux), chacune avec le
// numéro, le temps du WOD et une ligne par exercice de la leçon (niveau,
// REP 0-199, NO REP 0-9). La lecture compte la FRACTION de points sombres
// d'une case (une croix est acceptée), config.js gagne `fiche`, le kiosk
// envoie reps/norep/temps, et l'onglet Config choisit les exercices de la
// leçon. Un cache v17 servirait l'ancien format à trois zones : la fiche
// imprimée ne serait pas relue.
// v19 : REP ÉCRITS À LA MAIN sur la fiche Cross Training — trois cases de
// 10 mm par exercice + bande de référence « MES CHIFFRES » (modèles gris
// 0 barré · 1 à crochet · 7 barré), lues par cross-training-chiffres.js
// (gabarits = les chiffres écrits par l'élève, modèles imprimés en secours ;
// aucun fichier de poids à télécharger). `config.fiche.reps` choisit « écrit »
// (défaut) ou « cases » ; l'écran de scan fait corriger les REP douteux.
// Un cache v18 servirait une fiche et un scan sans ces cases écrites : la
// fiche imprimée ne serait pas relue.
// v20 : lecture des cases à cocher resserrée (échantillon central 0,52) pour
// que le filet imprimé ne coche plus de cases vides, seuil d'encre 0,55 pour
// lire stylo fin et crayon, affichage stabilisé sur deux trames et chiffres
// écrits douteux qui ne bloquent plus la validation (à vérifier à l'écran).
// Un cache v19 resservirait un scan avec les faux verts et les doutes bloquants.
// v21 : lecture des CHIFFRES écrits nettement améliorée — grille d'échantillonnage
// adaptée à la taille réelle de la case (~1 point par pixel), cases écrites
// relues dans la trame NATIVE de la caméra (1280 px au lieu de 800), classement
// multi-gabarits (écriture de l'élève ET modèle imprimé) avec transformée de
// distance euclidienne exacte, seuil d'encre local par case (ombres), et
// suggestions cliquables de la 2e hypothèse à l'écran de vérification. Un cache
// v20 resservirait l'ancienne lecture des REP écrits (chiffres faux).
// v22 : écran de vérification CLONÉ de la fiche Cross Training
// (cross-training-verif.js) — fiche redessinée aux couleurs des niveaux et
// tambours à trois étages pour corriger numéro, temps, REP et NO REP sur
// place ; le scan n'a plus le pavé numérique ni le bandeau de doutes textuel.
// Un cache v21 resservirait l'ancien cross-training-scan.js, qui importe un
// module absent de sa version en cache → « importing a module script failed ».
// v23 : FICHE NUMÉRIQUE du Cross Training — le pavé du numéro ouvre la fiche
// de l'activité en cours (cross-training-verif.js en mode « saisie » :
// pastilles de niveau, tambours REP / NO REP / temps) au lieu des 9 mouvements,
// qui restent accessibles par « ← Mes rôles » ; numéro sur deux chiffres (1 à
// 99), tambour des dizaines 0-3 jusqu’à 39 puis élargi au numéro au-delà. Un
// cache v22 resservirait l'ancien cross-training-kiosk.js, qui importe
// resultatVierge (absent de la version en cache de cross-training-verif.js) →
// « importing a module script failed ».
const CACHE = 'eps-arena-contrats-v23';
// Coque de secours par page kiosk : la page elle-même, rejouée hors ligne.
// `eleve.html` n'a pas de coque dédiée (il a sa propre page).
const COQUE_PAR_PAGE = {
    'contrats-eleve.html': './contrats-eleve.html',
    'contrats-veilleur.html': './contrats-veilleur.html',
    'gym-contrats-eleve.html': './gym-contrats-eleve.html',
    'cross-training-eleve.html': './cross-training-eleve.html'
};

// Pages kiosk : les seules interceptées en navigation, donc les seules à
// pouvoir se rouvrir hors ligne. `eleve.html` en fait partie (c'est la page
// élève, proposée par les liens de jumelage) : il n'enregistre pas lui-même
// le service worker, il comptait donc sur celui-ci pour tenir sans réseau.
// contrats.html, maitre.html, index.html et gym-contrats.html n'y figurent pas
// exprès : ce sont des postes de travail, ils exigent le réseau.
const PAGES_KIOSK = ['contrats-eleve.html', 'contrats-veilleur.html', 'gym-contrats-eleve.html', 'cross-training-eleve.html', 'eleve.html'];

// Vignettes du module Gym – Contrats : précachées pour que le gymnase soit
// utilisable hors ligne dès la première séance (un élève doit voir l'élément
// à réaliser même sans réseau).
const VIGNETTES_GYM = ['roulade_avt', 'roulade_arr', 'sauter', 'sauter_tourner', 'roue', 'equilibre']
    .flatMap(f => [1, 2, 3, 4].map(n => `./assets/gym/niveaux/${f}-${n}.jpg`));

// Vignettes du module Cross Training : une par mouvement (découpes du poster
// des 9 mouvements). Précachées pour les mêmes raisons que celles de la gym.
const VIGNETTES_CROSS = ['jumping-jack', 'mountain-climber', 'air-squat', 'lunges', 'plank',
    'superman', 'push-up', 'crunch', 'burpees'].map(m => `./assets/cross-training/vignettes/${m}.jpg`);

// Bibliothèques du scan de la fiche papier (détection ArUco) : précachées
// pour que « Scanner ma fiche » fonctionne hors ligne dès la première séance.
const LIBS_SCAN = ['./libs/cv.js', './libs/aruco.js'];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // Précache « au mieux » : un fichier absent ne doit pas empêcher
        // l'installation du service worker.
        const pages = [...new Set([...Object.values(COQUE_PAR_PAGE), ...PAGES_KIOSK.map((page) => `./${page}`), ...VIGNETTES_GYM, ...VIGNETTES_CROSS, ...LIBS_SCAN])];
        await Promise.allSettled(pages.map((url) => cache.add(url)));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const noms = await caches.keys();
        await Promise.all(noms.filter(n => n !== CACHE).map(n => caches.delete(n)));
        await self.clients.claim();
    })());
});

function nomDeFichier(url) {
    const morceaux = String(url.pathname || '').split('/');
    return (morceaux[morceaux.length - 1] || 'index.html').toLowerCase();
}

/** Vrai si l'URL est une page kiosk, seule à pouvoir s'ouvrir hors ligne. */
function estPageKiosk(url) {
    return PAGES_KIOSK.includes(nomDeFichier(url));
}

/** Vrai si cette page accepte la coque du kiosk comme dernier recours. */
function accepteCoque(url) {
    return COQUE_PAR_PAGE[nomDeFichier(url)] || null;
}

async function reseauPuisCache(requete, url) {
    const cache = await caches.open(CACHE);

    try {
        // Une navigation relit TOUJOURS le serveur (ETag → 304). Sans cela le
        // cache HTTP du navigateur peut figer une page d'une session
        // précédente : on croit alors à un bug invisible côté code.
        const reponse = requete.mode === 'navigate'
            ? await fetch(requete, { cache: 'no-cache' })
            : await fetch(requete);
        // Les réponses opaques (CDN sans CORS) sont stockables et rejouables
        // telles quelles pour une balise <script>.
        if (reponse && (reponse.ok || reponse.type === 'opaque')) {
            cache.put(requete, reponse.clone()).catch(() => { /* quota plein */ });
        }
        return reponse;
    } catch (erreur) {
        // Hors ligne : la page demandée, si on l'a déjà vue. `ignoreSearch` en
        // navigation, parce que `?owner=…&classe=…` ne change pas le fichier
        // servi : la page lit ses paramètres à l'exécution.
        const cachee = await cache.match(requete, { ignoreSearch: requete.mode === 'navigate' });
        if (cachee) return cachee;

        // Dernier recours, pour les pages kiosk SEULEMENT : la coque de la
        // page (elle-même), qui sait reconstruire son état depuis localStorage.
        const coqueCible = requete.mode === 'navigate' ? accepteCoque(url) : null;
        if (coqueCible) {
            const coque = await cache.match(coqueCible, { ignoreSearch: true });
            if (coque) return coque;
        }
        throw erreur;
    }
}

self.addEventListener('fetch', (event) => {
    const requete = event.request;
    if (requete.method !== 'GET') return;

    let url;
    try {
        url = new URL(requete.url);
    } catch (e) {
        return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // Navigation vers un poste de travail (contrats.html, maitre.html,
    // index.html…) : le service worker s'efface complètement. Pas de copie
    // hors ligne, donc jamais de page périmée, et jamais la coque du kiosk
    // servie à la place du poste du professeur.
    if (requete.mode === 'navigate' && !estPageKiosk(url)) return;

    event.respondWith(reseauPuisCache(requete, url));
});
