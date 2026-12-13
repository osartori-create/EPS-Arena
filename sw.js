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
const CACHE = 'eps-arena-contrats-v5';
const COQUE_KIOSK = './contrats-eleve.html';

// Pages kiosk : les seules interceptées en navigation, donc les seules à
// pouvoir se rouvrir hors ligne. `eleve.html` en fait partie (c'est la page
// élève, proposée par les liens de jumelage) : il n'enregistre pas lui-même
// le service worker, il comptait donc sur celui-ci pour tenir sans réseau.
// contrats.html, maitre.html et index.html n'y figurent pas exprès : ce sont
// des postes de travail, ils exigent le réseau et ne doivent jamais être
// remplacés par une copie de secours.
const PAGES_KIOSK = ['contrats-eleve.html', 'contrats-veilleur.html', 'eleve.html'];

// Pages qui acceptent la coque du kiosk en dernier recours. `eleve.html` a sa
// propre page : lui servir la coque Contrats afficherait le mauvais écran.
const PAGES_AVEC_COQUE = ['contrats-eleve.html', 'contrats-veilleur.html'];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // Précache « au mieux » : un fichier absent ne doit pas empêcher
        // l'installation du service worker.
        const pages = [...new Set([COQUE_KIOSK, ...PAGES_KIOSK.map((page) => `./${page}`)])];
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
    return PAGES_AVEC_COQUE.includes(nomDeFichier(url));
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

        // Dernier recours, pour les pages Contrats SEULEMENT : la coque du
        // kiosk, qui sait reconstruire son état depuis localStorage (espace,
        // classe).
        if (requete.mode === 'navigate' && accepteCoque(url)) {
            const coque = await cache.match(COQUE_KIOSK, { ignoreSearch: true });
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
