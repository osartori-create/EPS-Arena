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
const CACHE = 'eps-arena-contrats-v4';
const COQUE_KIOSK = './contrats-eleve.html';

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // Précache « au mieux » : un fichier absent ne doit pas empêcher
        // l'installation du service worker.
        await Promise.allSettled([COQUE_KIOSK].map((url) => cache.add(url)));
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

async function reseauPuisCache(requete) {
    const cache = await caches.open(CACHE);

    try {
        const reponse = await fetch(requete);
        // Les réponses opaques (CDN sans CORS) sont stockables et rejouables
        // telles quelles pour une balise <script>.
        if (reponse && (reponse.ok || reponse.type === 'opaque')) {
            cache.put(requete, reponse.clone()).catch(() => { /* quota plein */ });
        }
        return reponse;
    } catch (erreur) {
        const cachee = await cache.match(requete, { ignoreSearch: false });
        if (cachee) return cachee;

        // Navigation hors ligne : on ressert la coque du kiosk, qui sait
        // reconstruire son état depuis localStorage (RNE, code prof, classe).
        if (requete.mode === 'navigate') {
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

    event.respondWith(reseauPuisCache(requete));
});
