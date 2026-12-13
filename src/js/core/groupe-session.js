// src/js/core/groupe-session.js
//
// ════════════════════════════════════════════════════════════════
//  SESSION DU KIOSK (iPad)
// ════════════════════════════════════════════════════════════════
//
//  Le kiosk n'a plus besoin d'être « libre » : il se connecte une fois avec
//  le compte de groupe remis par le professeur, et la session Firebase
//  persiste dans le navigateur (localStorage). Ensuite, rien ne change : les
//  modules continuent de lire l'uid de l'espace dans localStorage.
//
//  ⚠️ Masqué par défaut (`AFFICHER_COMPTES_GROUPE` dans config/constants.js) :
//  les sessions de classe (« Publier la classe » → lien/QR `?s=…` →
//  « Terminer ») permettent à un iPad de rejoindre une séance sans compte.
//  Quand le drapeau est faux, rien n'est injecté dans la page et les liens de
//  jumelage sont ignorés (leurs secrets sont seulement effacés de l'URL).
//
//  Ce module ne s'affiche pas de lui-même : il installe un bouton discret
//  dans un coin et ouvre son panneau
//    - automatiquement si l'URL porte un jumelage (#e=…&p=… ou ?e=…&p=…),
//    - sur demande (bouton), pour un jumelage via AirDrop ou saisie manuelle.
//  Il n'y a donc aucun risque de masquer l'interface d'un kiosk déjà
//  fonctionnel.
// ════════════════════════════════════════════════════════════════

import { auth } from './firebase-service.js';
import { decoderIdentifiants } from './groupe-identifiants.js';
import { AFFICHER_COMPTES_GROUPE } from '../config/constants.js';
import {
    connecterCompte,
    appliquerIdentite,
    messageErreurAuth,
    CLE_PROF
} from './auth-service.js';

let prepare = false;
let panneauOuvert = false;

/** Forme courte d'un uid, pour l'affichage (un uid complet ne tient pas). */
function uidCourt(uid) {
    const valeur = String(uid || '');
    return valeur ? `${valeur.slice(0, 8)}…` : '—';
}

// ------------------------------------------------------------------
// URL
// ------------------------------------------------------------------
function lireIdentifiantsDansUrl() {
    return decoderIdentifiants(window.location.hash || '')
        || decoderIdentifiants(window.location.search || '');
}

/**
 * Efface immédiatement le secret de l'URL (fragment et paramètres).
 * Le mot de passe ne doit rester ni dans l'historique, ni dans un partage
 * de lien ultérieur.
 */
function oublierSecretsUrl() {
    try {
        const url = new URL(window.location.href);
        url.hash = '';
        ['e', 'p', 'email', 'password', 'mdp'].forEach(cle => url.searchParams.delete(cle));
        // `owner` n'est pas un secret, mais il est inutile une fois la session
        // ouverte : l'espace est en localStorage. On nettoie l'adresse.
        url.searchParams.delete('owner');
        history.replaceState(null, '', `${url.pathname}${url.search}`);
    } catch (e) { /* navigateur ancien : on continue */ }
}

// ------------------------------------------------------------------
// ÉTAT AFFICHÉ
// ------------------------------------------------------------------
function decrireSession() {
    const utilisateur = auth.currentUser;
    const espace = localStorage.getItem(CLE_PROF) || '';
    const cible = espace ? `espace ${uidCourt(espace)}` : 'aucun espace associé';
    if (!utilisateur) return `Aucune session — ${cible}.`;
    if (!utilisateur.email) return `Session anonyme — ${cible}`;
    return `${utilisateur.email} — ${cible}`;
}

// ------------------------------------------------------------------
// PANNEAU (styles en ligne : les pages kiosk redéfinissent Tailwind)
// ------------------------------------------------------------------
function construirePanneau(message = '', erreur = false) {
    const voile = document.createElement('div');
    voile.id = 'eps-panneau-compte';
    voile.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:2147483000',
        'background:rgba(15,23,42,.88)', 'display:flex',
        'align-items:center', 'justify-content:center', 'padding:1rem'
    ].join(';');

    voile.innerHTML = `
        <div style="width:100%;max-width:32rem;background:#fff;color:#0f172a;border-radius:1.25rem;padding:1.25rem;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:system-ui,sans-serif">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:.75rem;margin-bottom:.5rem">
                <h2 style="margin:0;font-size:1.05rem;font-weight:900">🔑 Compte du groupe</h2>
                <button type="button" data-eps-fermer
                        style="background:#e2e8f0;border:0;border-radius:.75rem;padding:.35rem .7rem;font-weight:900;cursor:pointer">✖</button>
            </div>
            <p style="margin:.25rem 0 .75rem;font-size:.78rem;line-height:1.35;color:#475569">
                Colle le <strong>lien de jumelage</strong> reçu par AirDrop, ou recopie les deux lignes
                <em>e-mail</em> et <em>mot de passe</em>. Une seule fois par iPad : la session reste ensuite ouverte.
            </p>
            <p style="margin:0 0 .75rem;font-size:.72rem;color:#64748b">${decrireSession()}</p>
            <textarea data-eps-saisie rows="4" spellcheck="false" autocomplete="off"
                placeholder="contrats-eleve.html?owner=&lt;uid&gt;#e=g-xxxxxxx@gym.invalid&amp;p=MotDePasse"
                style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:.75rem;padding:.65rem;font-size:.8rem;font-family:ui-monospace,monospace;color:#0f172a;background:#f8fafc"></textarea>
            <p data-eps-statut style="min-height:1.1rem;margin:.5rem 0 0;font-size:.78rem;font-weight:700;color:${erreur ? '#b91c1c' : '#0369a1'}">${message}</p>
            <div style="display:flex;gap:.5rem;margin-top:.75rem">
                <button type="button" data-eps-connecter
                        style="flex:1;background:#2563eb;color:#fff;border:0;border-radius:.9rem;padding:.85rem;font-weight:900;font-size:.9rem;cursor:pointer">
                    Se connecter
                </button>
                <button type="button" data-eps-fermer
                        style="background:#e2e8f0;color:#0f172a;border:0;border-radius:.9rem;padding:.85rem 1rem;font-weight:900;font-size:.9rem;cursor:pointer">
                    Plus tard
                </button>
            </div>
        </div>
    `;
    return voile;
}

/**
 * Ouvre le panneau de jumelage.
 * @param {string} message - message initial (erreur éventuelle)
 * @param {boolean} erreur - true pour un message d'erreur
 */
export function ouvrirPanneauCompte(message = '', erreur = false) {
    if (panneauOuvert) return;
    panneauOuvert = true;

    const voile = construirePanneau(message, erreur);
    document.body.appendChild(voile);

    const saisie = voile.querySelector('[data-eps-saisie]');
    const statut = voile.querySelector('[data-eps-statut]');
    const bouton = voile.querySelector('[data-eps-connecter]');

    const fermer = () => {
        voile.remove();
        panneauOuvert = false;
    };
    voile.querySelectorAll('[data-eps-fermer]').forEach(el => { el.onclick = fermer; });
    voile.addEventListener('click', (e) => { if (e.target === voile) fermer(); });

    if (saisie) {
        saisie.focus();
        saisie.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) bouton?.click();
        });
    }

    if (bouton) {
        bouton.onclick = async () => {
            const identifiants = decoderIdentifiants(saisie ? saisie.value : '');
            if (!identifiants) {
                if (statut) {
                    statut.style.color = '#b91c1c';
                    statut.textContent = 'Format non reconnu : colle le lien complet ou les deux lignes e-mail / mot de passe.';
                }
                return;
            }

            bouton.disabled = true;
            bouton.textContent = 'Connexion…';
            if (statut) {
                statut.style.color = '#0369a1';
                statut.textContent = 'Vérification du compte…';
            }

            try {
                const perimetre = await connecterCompte(identifiants.email, identifiants.motDePasse);
                if (statut) {
                    statut.style.color = '#047857';
                    statut.textContent = `Connecté : espace ${perimetre.ownerUid}. Rechargement…`;
                }
                appliquerIdentite(perimetre);
            } catch (erreurConnexion) {
                bouton.disabled = false;
                bouton.textContent = 'Se connecter';
                if (statut) {
                    statut.style.color = '#b91c1c';
                    statut.textContent = messageErreurAuth(erreurConnexion);
                }
            }
        };
    }
}

// ------------------------------------------------------------------
// BOUTON DISCRET
// ------------------------------------------------------------------
function installerBouton() {
    if (document.getElementById('eps-bouton-compte')) return;

    const bouton = document.createElement('button');
    bouton.id = 'eps-bouton-compte';
    bouton.type = 'button';
    bouton.title = 'Compte du groupe (jumelage de cet iPad)';
    bouton.textContent = '🔑';
    bouton.style.cssText = [
        'position:fixed', 'right:.6rem', 'bottom:.6rem', 'z-index:2147482000',
        'width:2.4rem', 'height:2.4rem', 'border-radius:999px', 'border:1px solid rgba(255,255,255,.35)',
        'background:rgba(15,23,42,.55)', 'color:#fff', 'font-size:1rem', 'line-height:1',
        'cursor:pointer', 'opacity:.55'
    ].join(';');
    bouton.addEventListener('click', () => ouvrirPanneauCompte());
    document.body.appendChild(bouton);
}

// ------------------------------------------------------------------
// POINT D'ENTRÉE
// ------------------------------------------------------------------
/**
 * À appeler au tout début du script de chaque page kiosk.
 * Consomme un éventuel jumelage présent dans l'URL, sinon installe le bouton.
 * @returns {Promise<{ownerUid: string}|null>} espace visé si un jumelage vient
 *          d'être appliqué (la page est alors en cours de rechargement).
 */
export async function preparerSessionGroupe() {
    if (prepare) return null;
    prepare = true;

    // ── Comptes de groupe masqués (`AFFICHER_COMPTES_GROUPE`) ──────────
    //  Un iPad rejoint désormais une séance avec le lien/QR de session
    //  (`?s=…`, voir src/js/contrats/session-firebase.js) : aucun compte,
    //  donc plus de jumelage ni de bouton 🔑 sur les pages kiosk.
    //  Les secrets d'un ancien lien sont tout de même effacés de l'adresse
    //  (ils ne doivent rester ni dans l'historique ni dans un partage).
    if (!AFFICHER_COMPTES_GROUPE) {
        if (lireIdentifiantsDansUrl()) {
            oublierSecretsUrl();
            console.info(
                '[Compte] Comptes de groupe masqués : lien de jumelage ignoré. '
                + 'Utilise « Publier la classe » pour ouvrir une session sur cet iPad.'
            );
        }
        return null;
    }

    const identifiants = lireIdentifiantsDansUrl();
    if (identifiants) {
        oublierSecretsUrl();
        try {
            const perimetre = await connecterCompte(identifiants.email, identifiants.motDePasse);
            appliquerIdentite(perimetre); // recharge la page
            return perimetre;
        } catch (erreur) {
            console.warn('[Compte] Jumelage automatique impossible :', erreur);
            const ouvrir = () => ouvrirPanneauCompte(messageErreurAuth(erreur), true);
            if (document.body) ouvrir();
            else document.addEventListener('DOMContentLoaded', ouvrir);
            return null;
        }
    }

    const poserBouton = () => installerBouton();
    if (document.body) poserBouton();
    else document.addEventListener('DOMContentLoaded', poserBouton);

    return null;
}

// Accès manuel (dépannage en classe, sans console de développement).
//  Masqué avec les comptes de groupe : `AFFICHER_COMPTES_GROUPE` rouvre
//  à la fois le bouton 🔑 et cet accès.
if (typeof window !== 'undefined' && AFFICHER_COMPTES_GROUPE) {
    window.epsArenaCompte = { ouvrir: ouvrirPanneauCompte };
}

