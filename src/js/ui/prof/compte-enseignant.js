// src/js/ui/prof/compte-enseignant.js
//
// ════════════════════════════════════════════════════════════════
//  BLOC « COMPTE ENSEIGNANT » (Administration, maitre.html)
// ════════════════════════════════════════════════════════════════
//
//  Trois états, un seul conteneur (#compte-enseignant-corps) :
//    1. anonyme      → se connecter OU créer un compte ;
//    2. sans espace  → la fiche `owners/<uid>` manque (cas rare) : la créer ;
//    3. propriétaire → résumé (+ comptes de groupe pour les iPads si le
//      drapeau `AFFICHER_COMPTES_GROUPE` est vrai ; masqué par défaut, les
//      sessions de classe remplaçant le compte de groupe sur un iPad).
//
//  PAS d'écran « compte de groupe ». Un navigateur encore connecté avec un
//  compte technique d'iPad (`grants/<uid>`, adresse `@gym.invalid`) est rendu
//  comme un navigateur neuf : l'écran de connexion de l'état 1. Ce cas rare ne
//  doit laisser filtrer aucun jargon (adresse technique, uid, révocation) —
//  se reconnecter avec sa propre adresse suffit à reprendre la main.
//
//  Deux blocs transversaux sont insérés dans les états 2 et 3 :
//    - `blocVerification` : état de l'adresse + « Renvoyer le mail » +
//      « J'ai ouvert le lien » (relit le profil via rafraichirUtilisateur) ;
//    - `blocSecurite` : changer le mot de passe / changer d'adresse, avec
//      réauthentification par le mot de passe courant.
//
//  Aucun module métier n'est modifié : une fois l'espace connu, on réécrit
//  l'uid dans localStorage et la page recharge, comme le faisait déjà le
//  champ « Code Prof » de l'administration.
// ════════════════════════════════════════════════════════════════

import {
    creerCompteEnseignant,
    connecterEnseignant,
    deconnecterEnseignant,
    reinitialiserMotDePasse,
    renvoyerVerification,
    rafraichirUtilisateur,
    changerMotDePasse,
    changerEmail,
    appliquerIdentite,
    assurerEspaceProprietaire,
    identiteCourante,
    creerCompteGroupe,
    supprimerCompteGroupe,
    listerComptesGroupe,
    messageErreurAuth
} from '../../core/auth-service.js';
import {
    construireLienJumelage,
    texteIdentifiantsGroupe,
    PAGES_JUMELAGE,
    lireBaseJumelage,
    ecrireBaseJumelage
} from '../../core/groupe-identifiants.js';
import { alignerEspaceLocal } from '../../core/espace-local.js';
import { AFFICHER_COMPTES_GROUPE } from '../../config/constants.js';

let conteneur = null;
let dernierGroupe = null;
// Bloc d'alerte inséré en tête de l'état « propriétaire » quand l'appareil
// n'a pas pu être réaligné sur l'espace du compte (voir `rendre`).
let avertissementEspace = '';

const CLASSES_CHAMP = 'w-full bg-slate-900 border border-slate-600 rounded-xl px-3 py-2 text-sm text-white';
const CLASSES_BOUTON = 'px-4 py-2 rounded-xl font-black text-xs uppercase active:scale-95 transition-transform';

function echapper(valeur) {
    return String(valeur ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Forme courte d'un uid : un uid Firebase fait 28 caractères. */
function uidCourt(uid) {
    const valeur = String(uid || '');
    return valeur ? `${valeur.slice(0, 8)}…` : '—';
}

function statut(message, type = 'info') {
    const el = conteneur ? conteneur.querySelector('#compte-statut') : null;
    if (!el) return;
    const couleurs = { info: 'text-sky-300', ok: 'text-emerald-300', erreur: 'text-red-300' };
    el.className = `text-xs font-bold ${couleurs[type] || couleurs.info} min-h-[1rem] mt-3`;
    el.textContent = message || '';
}

function rendreStatut() {
    return '<p id="compte-statut" class="text-xs font-bold text-sky-300 min-h-[1rem] mt-3"></p>';
}

// ------------------------------------------------------------------
// BLOCS PARTAGÉS : VÉRIFICATION DE L'ADRESSE ET SÉCURITÉ DU COMPTE
// ------------------------------------------------------------------
//  Ces blocs sont insérés dans les états « sans espace » et « propriétaire ».
//  Ils ne dépendent d'aucune règle de la base : la vérification ne conditionne
//  plus aucun accès (elle garantit seulement la récupération par courriel).

function blocVerification(identite) {
    if (identite.emailVerifie) {
        return `
            <p class="text-[11px] text-emerald-300 mt-2">
                ✅ Adresse vérifiée — la récupération du mot de passe par courriel fonctionne.
            </p>
        `;
    }
    return `
        <div class="bg-amber-950/60 border-2 border-amber-500 rounded-2xl p-3 mt-3">
            <p class="text-[11px] font-black text-amber-300 uppercase">Adresse non vérifiée</p>
            <p class="text-[11px] text-amber-100 mt-1">
                Un lien de vérification a été envoyé à <strong>${echapper(identite.email)}</strong>
                (regarde aussi les indésirables). La vérification ne bloque rien : elle
                garantit seulement qu’un mot de passe oublié pourra être récupéré par courriel.
            </p>
            <div class="flex flex-wrap gap-2 mt-2">
                <button type="button" id="btn-renvoyer-verif"
                        class="${CLASSES_BOUTON} bg-amber-600 text-white border-2 border-amber-400">
                    📧 Renvoyer le mail
                </button>
                <button type="button" id="btn-jai-verifie"
                        class="${CLASSES_BOUTON} bg-slate-700 text-white border border-slate-500">
                    ✅ J’ai ouvert le lien
                </button>
            </div>
        </div>
    `;
}

function brancherVerification(identite) {
    const boutonRenvoyer = conteneur.querySelector('#btn-renvoyer-verif');
    if (boutonRenvoyer) {
        boutonRenvoyer.addEventListener('click', async () => {
            statut('Envoi du mail de vérification…');
            try {
                const envoye = await renvoyerVerification();
                if (!envoye) {
                    await rendre();
                    statut('Cette adresse est déjà vérifiée.', 'ok');
                    return;
                }
                statut(
                    `Mail renvoyé à ${identite.email}. Ouvre-le, puis clique sur « J’ai ouvert le lien ».`,
                    'ok'
                );
            } catch (erreur) {
                statut(
                    messageErreurAuth(erreur) +
                    ' — en cas de blocage, la vérification se fait dans la console Firebase.',
                    'erreur'
                );
            }
        });
    }

    const boutonVerifie = conteneur.querySelector('#btn-jai-verifie');
    if (boutonVerifie) {
        boutonVerifie.addEventListener('click', async () => {
            statut('Relecture du compte…');
            try {
                const etat = await rafraichirUtilisateur();
                if (etat && etat.emailVerifie) {
                    await rendre();
                    statut('Adresse vérifiée.', 'ok');
                    return;
                }
                statut(
                    'Toujours pas vérifiée : ouvre le lien du dernier mail reçu, puis réessaie.',
                    'erreur'
                );
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }
}

function blocSecurite(identite) {
    return `
        <details class="mt-4 bg-slate-900/60 border border-slate-700 rounded-xl p-3">
            <summary class="cursor-pointer text-[11px] font-black uppercase text-slate-300">
                🔧 Sécurité du compte (mot de passe, adresse)
            </summary>
            <div class="grid md:grid-cols-2 gap-4 mt-3">
                <form id="form-mdp" class="space-y-2">
                    <h5 class="font-black text-sky-400 uppercase text-[10px]">Changer le mot de passe</h5>
                    <input type="password" id="mdp-actuel" autocomplete="current-password" required
                           placeholder="Mot de passe actuel" class="${CLASSES_CHAMP}">
                    <input type="password" id="mdp-nouveau" autocomplete="new-password" required minlength="6"
                           placeholder="Nouveau mot de passe (6 min.)" class="${CLASSES_CHAMP}">
                    <input type="password" id="mdp-nouveau2" autocomplete="new-password" required minlength="6"
                           placeholder="Confirmer le nouveau mot de passe" class="${CLASSES_CHAMP}">
                    <button type="submit" class="${CLASSES_BOUTON} w-full bg-sky-600 text-white border-2 border-sky-400">
                        Enregistrer
                    </button>
                </form>
                <form id="form-email" class="space-y-2">
                    <h5 class="font-black text-sky-400 uppercase text-[10px]">Changer d’adresse e-mail</h5>
                    <input type="password" id="email-actuel" autocomplete="current-password" required
                           placeholder="Mot de passe actuel" class="${CLASSES_CHAMP}">
                    <input type="email" id="email-nouveau" autocomplete="email" required
                           placeholder="Nouvelle adresse" class="${CLASSES_CHAMP}">
                    <button type="submit" class="${CLASSES_BOUTON} w-full bg-slate-700 text-white border border-slate-500">
                        Changer l’adresse
                    </button>
                    <p class="text-[10px] text-slate-500">
                        Un lien de confirmation part vers la nouvelle adresse : elle ne remplace
                        l’actuelle qu’une fois ce lien ouvert, donc une faute de frappe est sans
                        danger. Tes séances ne bougent pas : elles sont rangées sous ton identifiant
                        de compte, pas sous ton adresse.
                    </p>
                </form>
            </div>
            <p class="text-[10px] text-slate-500 mt-3">
                Adresse de ce compte : <strong class="text-slate-300">${echapper(identite.email)}</strong>
                ${identite.emailVerifie ? '· vérifiée' : '· non vérifiée'}
            </p>
        </details>
    `;
}

function brancherSecurite() {
    const formulaireMdp = conteneur.querySelector('#form-mdp');
    if (formulaireMdp) {
        formulaireMdp.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const actuel = conteneur.querySelector('#mdp-actuel').value;
            const nouveau = conteneur.querySelector('#mdp-nouveau').value;
            const confirmation = conteneur.querySelector('#mdp-nouveau2').value;
            if (nouveau !== confirmation) {
                statut('Les deux nouveaux mots de passe ne correspondent pas.', 'erreur');
                return;
            }
            statut('Changement du mot de passe…');
            try {
                await changerMotDePasse(actuel, nouveau);
                formulaireMdp.reset();
                statut('Mot de passe changé. Note-le : il n’est stocké nulle part.', 'ok');
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    const formulaireEmail = conteneur.querySelector('#form-email');
    if (formulaireEmail) {
        formulaireEmail.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const actuel = conteneur.querySelector('#email-actuel').value;
            const nouveau = conteneur.querySelector('#email-nouveau').value;
            statut('Changement d’adresse…');
            try {
                const resultat = await changerEmail(actuel, nouveau);
                await rendre();
                if (resultat.mode === 'confirmation') {
                    statut(
                        `Lien de confirmation envoyé à ${resultat.email}. L’adresse du compte ` +
                        'ne changera qu’une fois ce lien ouvert.',
                        'ok'
                    );
                    return;
                }
                statut(
                    resultat.verificationEnvoyee
                        ? `Adresse changée pour ${resultat.email} : ouvre le mail de vérification.`
                        : `Adresse changée pour ${resultat.email} : renvoie le mail de vérification.`,
                    'ok'
                );
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }
}

// ------------------------------------------------------------------
// POINT D'ENTRÉE
// ------------------------------------------------------------------
export function initCompteEnseignant() {
    conteneur = document.getElementById('compte-enseignant-corps');
    if (!conteneur) return;
    rendre();
}

async function rendre() {
    if (!conteneur) return;
    conteneur.innerHTML = '<p class="text-xs text-slate-400">Lecture du compte…</p>';

    let identite;
    try {
        identite = await identiteCourante();
    } catch (erreur) {
        conteneur.innerHTML = `<p class="text-xs text-red-300">${echapper(messageErreurAuth(erreur))}</p>`;
        return;
    }

    if (identite.estAnonyme || !identite.email) { rendreAnonyme(); return; }
    //  Un poste encore connecté avec un compte de groupe (iPads d'avant les
    //  sessions de classe) n'a plus d'écran propre : il voit l'écran de
    //  connexion standard, exactement comme un navigateur neuf. C'est
    //  volontaire — ce cas rare ne doit laisser filtrer aucun jargon (adresse
    //  technique, uid, révocation). Se connecter avec sa propre adresse
    //  remplace la session et reprend la main.
    if (identite.grant && !identite.proprietaire) { rendreAnonyme(); return; }
    if (!identite.proprietaire) { rendreSansCode(identite); return; }

    // ── Réalignement de l'appareil sur l'espace du compte ──────────────
    //  Firebase restaure la session sans repasser par « Se connecter » :
    //  sans ce contrôle, un appareil ayant gardé l'ancien code prof (ou
    //  l'espace d'un autre compte) continuait de viser un dossier qui
    //  n'existe plus — modules vides, sans aucune erreur affichée.
    //  La correction passe par `location.reload()` : on ne rend donc rien.
    const alignement = alignerEspaceLocal(identite.ownerUid);
    if (alignement.action === 'recharge') return;
    avertissementEspace = alignement.action === 'bloque'
        ? blocEspaceBloque(alignement, identite)
        : '';

    rendreProprietaire(identite);
}

// ------------------------------------------------------------------
// ÉTAT 1 : AUCUN COMPTE
// ------------------------------------------------------------------
function rendreAnonyme() {
    conteneur.innerHTML = `
        <p class="text-xs text-slate-400 mb-4">
            Ton compte enseignant ouvre <strong>ton</strong> espace de travail personnel
            (<code class="bg-slate-900 px-1 rounded">data/profs/&lt;ton identifiant&gt;</code>) :
            deux professeurs ne partagent donc jamais le même dossier, même sur un iPad commun.
            Utilise une <strong>vraie adresse e-mail</strong> : un lien de vérification y sera
            envoyé, et c’est elle qui permet de récupérer un mot de passe oublié.
        </p>
        <div class="grid md:grid-cols-2 gap-4">
            <form id="form-connexion" class="space-y-2">
                <h4 class="font-black text-emerald-400 uppercase text-xs">Se connecter</h4>
                <input type="email" id="connexion-email" autocomplete="username" required
                       placeholder="prenom.nom@ac-strasbourg.fr" class="${CLASSES_CHAMP}">
                <input type="password" id="connexion-mdp" autocomplete="current-password" required
                       placeholder="Mot de passe" class="${CLASSES_CHAMP}">
                <button type="submit" class="${CLASSES_BOUTON} w-full bg-emerald-600 text-white border-2 border-emerald-400">
                    Se connecter
                </button>
                <button type="button" id="btn-oubli"
                        class="w-full text-[10px] text-slate-400 underline hover:text-slate-200">
                    Mot de passe oublié
                </button>
            </form>
            <form id="form-creation" class="space-y-2">
                <h4 class="font-black text-blue-400 uppercase text-xs">Créer un compte</h4>
                <input type="email" id="creation-email" autocomplete="username" required
                       placeholder="Adresse e-mail" class="${CLASSES_CHAMP}">
                <input type="password" id="creation-mdp" autocomplete="new-password" required minlength="6"
                       placeholder="Mot de passe (6 caractères min.)" class="${CLASSES_CHAMP}">
                <input type="password" id="creation-mdp2" autocomplete="new-password" required minlength="6"
                       placeholder="Confirmer le mot de passe" class="${CLASSES_CHAMP}">
                <button type="submit" class="${CLASSES_BOUTON} w-full bg-blue-600 text-white border-2 border-blue-400">
                    Créer mon compte
                </button>
            </form>
        </div>
        ${rendreStatut()}
    `;

    const formulaireConnexion = conteneur.querySelector('#form-connexion');
    const formulaireCreation = conteneur.querySelector('#form-creation');

    if (formulaireConnexion) {
        formulaireConnexion.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const email = conteneur.querySelector('#connexion-email').value;
            const motDePasse = conteneur.querySelector('#connexion-mdp').value;
            statut('Connexion…');
            try {
                await connecterEnseignant(email, motDePasse);
                statut('Connecté. Ouverture de ton espace…', 'ok');
                // Crée la fiche si elle manque (compte antérieur à ce modèle),
                // puis pointe cet appareil sur l’espace du compte.
                await assurerEspaceProprietaire().catch(() => null);
                const apres = await identiteCourante();
                if (apres.ownerUid) {
                    appliquerIdentite({ ownerUid: apres.ownerUid });
                } else {
                    await rendre();
                    statut('Connecté, mais ton espace n’a pas pu être ouvert. Vérifie les règles de la base.', 'erreur');
                }
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    if (formulaireCreation) {
        formulaireCreation.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const email = conteneur.querySelector('#creation-email').value;
            const motDePasse = conteneur.querySelector('#creation-mdp').value;
            const confirmation = conteneur.querySelector('#creation-mdp2').value;
            if (motDePasse !== confirmation) {
                statut('Les deux mots de passe ne correspondent pas.', 'erreur');
                return;
            }
            statut('Création du compte…');
            try {
                const compte = await creerCompteEnseignant(email, motDePasse);
                if (!compte.espaceOuvert) {
                    await rendre();
                    statut(
                        'Compte créé, mais son espace n’a pas pu être ouvert. ' +
                        'Utilise « Créer mon espace » ci-dessous.',
                        'erreur'
                    );
                    return;
                }
                const apres = await identiteCourante();
                if (apres.ownerUid) {
                    statut('Compte créé. Ouverture de ton espace…', 'ok');
                    appliquerIdentite({ ownerUid: apres.ownerUid });
                    return;
                }
                await rendre();
                statut(
                    compte.verificationEnvoyee
                        ? `Compte créé. Un lien de vérification part vers ${compte.email}.`
                        : 'Compte créé. Utilise « Renvoyer le mail » ci-dessous.',
                    'ok'
                );
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    const boutonOubli = conteneur.querySelector('#btn-oubli');
    if (boutonOubli) {
        boutonOubli.addEventListener('click', async () => {
            const email = conteneur.querySelector('#connexion-email').value;
            if (!email) { statut('Saisis d’abord ton adresse e-mail.', 'erreur'); return; }
            try {
                await reinitialiserMotDePasse(email);
                statut('Lien de réinitialisation envoyé (vérifie la boîte mail).', 'ok');
            } catch (erreur) {
                statut(
                    messageErreurAuth(erreur) +
                    ' — sans boîte mail réelle, la réinitialisation se fait dans la console Firebase.',
                    'erreur'
                );
            }
        });
    }
}

// ------------------------------------------------------------------
// ÉTAT 2 : COMPTE SANS ESPACE (fiche `owners/<uid>` absente)
// ------------------------------------------------------------------
//  Cas rare : la fiche n'a pas été créée (règles refusées, coupure réseau
//  pendant l'inscription). Comme l'espace n'est plus lié à un code prof, il
//  suffit de la (re)créer — plus rien à « revendiquer ».
function rendreSansCode(identite) {
    conteneur.innerHTML = `
        <p class="text-xs text-emerald-300 mb-1">
            Connecté : <strong>${echapper(identite.email)}</strong>
        </p>
        <div class="bg-amber-950/60 border-2 border-amber-500 rounded-2xl p-3 mt-3">
            <p class="text-[11px] font-black text-amber-300 uppercase">Espace non ouvert</p>
            <p class="text-[11px] text-amber-100 mt-1">
                La fiche de ton espace est absente de la base. Elle se crée en un clic : tes séances
                seront rangées sous <code class="bg-slate-900 px-1 rounded">data/profs/${echapper(uidCourt(identite.uid))}</code>.
            </p>
            <button type="button" id="btn-ouvrir-espace"
                    class="${CLASSES_BOUTON} bg-amber-600 text-white border-2 border-amber-400 mt-3">
                Créer mon espace
            </button>
        </div>
        ${blocVerification(identite)}
        ${blocSecurite(identite)}
        <button type="button" id="btn-deconnexion"
                class="mt-3 text-[10px] text-slate-400 underline hover:text-slate-200">
            Se déconnecter
        </button>
        ${rendreStatut()}
    `;

    const boutonEspace = conteneur.querySelector('#btn-ouvrir-espace');
    if (boutonEspace) {
        boutonEspace.addEventListener('click', async () => {
            boutonEspace.disabled = true;
            statut('Création de l’espace…');
            try {
                await assurerEspaceProprietaire();
                const apres = await identiteCourante();
                if (apres.ownerUid) {
                    statut('Espace ouvert. Application à cet appareil…', 'ok');
                    appliquerIdentite({ ownerUid: apres.ownerUid });
                    return;
                }
                boutonEspace.disabled = false;
                statut('Espace toujours absent : vérifie les règles de la base.', 'erreur');
            } catch (erreur) {
                boutonEspace.disabled = false;
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    brancherVerification(identite);
    brancherSecurite();
    brancherDeconnexion();
}

// ------------------------------------------------------------------
// DÉCONNEXION (partagée par les états 2 et 3)
// ------------------------------------------------------------------
function brancherDeconnexion() {
    const bouton = conteneur.querySelector('#btn-deconnexion');
    if (!bouton) return;
    bouton.addEventListener('click', async () => {
        if (!confirm('Se déconnecter ? La page va recharger et repasser en session anonyme.')) return;
        try {
            await deconnecterEnseignant();
            location.reload();
        } catch (erreur) {
            statut(messageErreurAuth(erreur), 'erreur');
        }
    });
}

// ------------------------------------------------------------------
// ÉTAT 3 : PROPRIÉTAIRE D'UN ESPACE
// ------------------------------------------------------------------
/**
 * Avertissement affiché quand le réalignement automatique a échoué.
 *
 * Sans ce bloc, l'utilisateur verrait un espace VIDE sans savoir pourquoi :
 * c'est précisément le symptôme qui a coûté une soirée après la migration.
 * On y montre les deux valeurs, parce que la comparaison suffit à comprendre.
 */
function blocEspaceBloque(alignement, identite) {
    const raison = alignement.raison === 'echec-ecriture'
        ? 'La correction a déjà été tentée mais n’a pas tenu : le navigateur réécrit la valeur.'
        : 'Le navigateur a refusé d’enregistrer la correction (navigation privée ou stockage plein).';
    return `
        <div class="bg-red-950/60 border-2 border-red-500 rounded-2xl p-3 mb-4">
            <p class="text-[11px] font-black text-red-300 uppercase">⚠️ Espace non aligné</p>
            <p class="text-[11px] text-red-100 mt-1">
                Cet appareil adresse encore
                <code class="bg-slate-900 px-1 rounded break-all">${echapper(alignement.actuel || '(vide)')}</code>
                alors que ton compte est
                <code class="bg-slate-900 px-1 rounded break-all">${echapper(identite.ownerUid || '')}</code> :
                les séances affichées ne sont donc pas les tiennes.
            </p>
            <p class="text-[11px] text-red-100 mt-2">${echapper(raison)}</p>
            <p class="text-[11px] text-red-100 mt-2">
                Ouvre EPS-Arena dans une fenêtre normale, puis clique
                « ↻ Réappliquer à cet appareil ».
            </p>
        </div>
    `;
}

// ------------------------------------------------------------------
// COMPTES DE GROUPE (masqués par défaut → AFFICHER_COMPTES_GROUPE)
// ------------------------------------------------------------------
/**
 * Bloc « 📱 Comptes de groupe (iPads) » du rendu propriétaire.
 *
 * Depuis les sessions de classe (« Publier la classe » → lien/QR `?s=…` →
 * « Terminer »), un iPad rejoint une séance sans aucun compte : le bloc est
 * donc masqué par défaut. Son câblage vit dans `brancherComptesGroupe()`,
 * appelé seulement si le drapeau est vrai.
 *
 * Rien n'est supprimé : repasser `AFFICHER_COMPTES_GROUPE` à `true` suffit
 * à rouvrir l'ensemble (formulaire, QR, liste, révocation).
 */
function blocComptesGroupe() {
    if (!AFFICHER_COMPTES_GROUPE) return '';
    return `
        <div class="mt-5 pt-4 border-t border-slate-700">
            <h4 class="font-black text-fuchsia-400 uppercase text-xs mb-2">📱 Comptes de groupe (iPads)</h4>
            <p class="text-xs text-slate-400 mb-3">
                Un compte de groupe donne à un iPad l’accès en écriture à <strong>tes seules séances</strong>.
                Transmets le lien par <strong>AirDrop</strong> (ou pose le fichier dans Nextcloud) :
                le mot de passe voyage dans le fragment de l’URL, jamais affiché en classe.
            </p>
            <form id="form-groupe" class="flex flex-wrap gap-2 items-end">
                <div class="flex-1 min-w-[12rem]">
                    <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Libellé (facultatif)</label>
                    <input id="groupe-libelle" maxlength="40" placeholder="ex : iPad 1 – 6eA" class="${CLASSES_CHAMP}">
                </div>
                <div class="min-w-[12rem]">
                    <label for="groupe-page" class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Page ouverte par le lien</label>
                    <select id="groupe-page" class="${CLASSES_CHAMP}">
                        ${PAGES_JUMELAGE.map(page =>
                            `<option value="${echapper(page.valeur)}">${echapper(page.libelle)}</option>`
                        ).join('')}
                    </select>
                </div>
                <button type="submit" class="${CLASSES_BOUTON} bg-fuchsia-600 text-white border-2 border-fuchsia-400">
                    Créer un compte de groupe
                </button>
            </form>
            <p class="text-[10px] text-amber-300 mt-2">
                ⚠️ Le mot de passe n’est affiché <strong>qu’une seule fois</strong> (il n’est jamais stocké).
                Perdu ? Révoque le groupe et recrée-le.
            </p>
            <div id="groupes-nouveau" class="mt-4"></div>
            <div id="groupes-liste" class="mt-4"></div>
        </div>
    `;
}

function rendreProprietaire(identite) {
    conteneur.innerHTML = `
        ${avertissementEspace}
        <div class="flex flex-wrap items-center gap-3">
            <p class="text-xs text-emerald-300">Connecté : <strong>${echapper(identite.email)}</strong></p>
            <span class="px-3 py-1 rounded-lg bg-emerald-900/40 border border-emerald-600 text-emerald-300 text-xs font-black"
                  title="Espaces de données : data/profs/${echapper(identite.uid)}">
                espace ${echapper(uidCourt(identite.uid))}
            </span>
            <span class="text-[10px] font-black uppercase ${identite.emailVerifie ? 'text-emerald-300' : 'text-amber-300'}">
                ${identite.emailVerifie ? '✅ adresse vérifiée' : '⚠️ adresse non vérifiée'}
            </span>
        </div>
        <div class="flex flex-wrap gap-2 mt-3">
            <button type="button" id="btn-appliquer"
                    class="${CLASSES_BOUTON} bg-slate-700 text-white border border-slate-500">
                ↻ Réappliquer à cet appareil
            </button>
            <button type="button" id="btn-deconnexion"
                    class="${CLASSES_BOUTON} bg-slate-700 text-white border border-slate-500">
                Se déconnecter
            </button>
        </div>
        ${blocVerification(identite)}
        ${blocSecurite(identite)}

        ${blocComptesGroupe()}
        ${rendreStatut()}
    `;

    const boutonAppliquer = conteneur.querySelector('#btn-appliquer');
    if (boutonAppliquer) {
        boutonAppliquer.addEventListener('click', () => appliquerIdentite({ ownerUid: identite.uid }));
    }
    brancherDeconnexion();
    brancherVerification(identite);
    brancherSecurite();

    // Comptes de groupe : masqués par défaut (AFFICHER_COMPTES_GROUPE).
    if (AFFICHER_COMPTES_GROUPE) brancherComptesGroupe();
}

// ------------------------------------------------------------------
// AFFICHAGE DES IDENTIFIANTS D'UN GROUPE (une seule fois)
// ------------------------------------------------------------------
/**
 * Lien de jumelage d'un iPad.
 *
 * `ownerUid` est l'uid du professeur : c'est ce qui rend le lien lisible et
 * permet de vérifier, d'un coup d'œil, qu'un iPad est bien réglé sur SON
 * espace. Le droit lui-même vient de `grants/<uid>/proprio`, côté serveur.
 */
function lienJumelage(groupe) {
    // Page choisie dans le panneau (défaut : contrats-eleve.html). Le choix
    // est mémorisé sur l'appareil du professeur : tous les liens suivants
    // ouvrent la même page.
    const base = new URL(lireBaseJumelage(), window.location.href).href;
    return construireLienJumelage({
        base,
        ownerUid: groupe.ownerUid,
        email: groupe.email,
        motDePasse: groupe.motDePasse
    });
}

function telechargerFichier(nom, contenu) {
    const blob = new Blob([contenu], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = nom;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function afficherNouveauGroupe(groupe) {
    const zone = conteneur.querySelector('#groupes-nouveau');
    if (!zone) return;

    const lien = lienJumelage(groupe);
    const nomFichier = `EPS-Arena_groupe_${groupe.gid}.txt`;

    zone.innerHTML = `
        <div class="bg-slate-900 border-2 border-fuchsia-500 rounded-2xl p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0">
                    <h5 class="font-black text-fuchsia-300 uppercase text-xs mb-1">
                        Identifiants du groupe ${echapper(groupe.libelle || groupe.gid)}
                    </h5>
                    <p class="text-[11px] text-slate-300 break-all"><strong>E-mail :</strong> ${echapper(groupe.email)}</p>
                    <p class="text-[11px] text-slate-300 break-all"><strong>Mot de passe :</strong> <code class="bg-slate-800 px-1 rounded">${echapper(groupe.motDePasse)}</code></p>
                    <p class="text-[10px] text-slate-500 mt-2 break-all">Lien : ${echapper(lien)}</p>
                </div>
                <div id="groupe-qr" class="bg-white p-2 rounded-xl shrink-0"></div>
            </div>
            <div class="flex flex-wrap gap-2 mt-3">
                <button type="button" id="btn-telecharger-groupe"
                        class="${CLASSES_BOUTON} bg-emerald-600 text-white border-2 border-emerald-400">
                    💾 Fichier à AirDrop-er
                </button>
                <button type="button" id="btn-copier-lien"
                        class="${CLASSES_BOUTON} bg-slate-700 text-white border border-slate-500">
                    📋 Copier le lien
                </button>
            </div>
        </div>
    `;

    const boutonTelecharger = zone.querySelector('#btn-telecharger-groupe');
    if (boutonTelecharger) {
        boutonTelecharger.addEventListener('click', () => {
            telechargerFichier(nomFichier, texteIdentifiantsGroupe({ ...groupe, lien }));
        });
    }

    const boutonCopier = zone.querySelector('#btn-copier-lien');
    if (boutonCopier) {
        boutonCopier.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(lien);
                statut('Lien copié dans le presse-papiers.', 'ok');
            } catch (erreur) {
                alert(`Copie impossible. Lien à recopier :\n\n${lien}`);
            }
        });
    }

    // QR facultatif : qrcodejs n'est pas indispensable au fonctionnement.
    const cibleQr = zone.querySelector('#groupe-qr');
    if (cibleQr && typeof window.QRCode === 'function') {
        try {
            new window.QRCode(cibleQr, {
                text: lien,
                width: 168,
                height: 168,
                correctLevel: window.QRCode.CorrectLevel.M
            });
        } catch (erreur) {
            cibleQr.remove();
        }
    } else if (cibleQr) {
        cibleQr.remove();
    }
}

/**
 * Câblage du bloc « Comptes de groupe » : formulaire de création, choix de la
 * page ouverte par les liens, affichage du lien + QR, liste et révocation.
 *
 * Séparé de `rendreProprietaire` pour rester inerte tant que
 * `AFFICHER_COMPTES_GROUPE` est faux (aucun `getElementById` sur des nœuds
 * absents, aucun appel réseau).
 */
function brancherComptesGroupe() {
    const formulaire = conteneur.querySelector('#form-groupe');
    if (formulaire) {
        formulaire.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const libelle = conteneur.querySelector('#groupe-libelle').value;
            statut('Création du compte de groupe…');
            try {
                const groupe = await creerCompteGroupe(libelle);
                dernierGroupe = groupe;
                statut('Compte de groupe créé.', 'ok');
                conteneur.querySelector('#groupe-libelle').value = '';
                afficherNouveauGroupe(groupe);
                rafraichirGroupes();
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    // Page que les liens de jumelage ouvriront : le professeur la choisit une
    // fois (iPad d'une autre activité, téléphone veilleur…).
    const selectPage = conteneur.querySelector('#groupe-page');
    if (selectPage) {
        selectPage.value = lireBaseJumelage();
        selectPage.addEventListener('change', () => {
            const page = ecrireBaseJumelage(selectPage.value);
            selectPage.value = page;
            // Le lien déjà affiché suit le choix : pas besoin de recréer un groupe.
            if (dernierGroupe) afficherNouveauGroupe(dernierGroupe);
            statut(`Les prochains liens de jumelage ouvriront « ${page} ».`, 'ok');
        });
    }

    rafraichirGroupes();
}

// ------------------------------------------------------------------
// LISTE DES COMPTES DE GROUPE
// ------------------------------------------------------------------
async function rafraichirGroupes() {
    const zone = conteneur.querySelector('#groupes-liste');
    if (!zone) return;

    let groupes = {};
    try {
        groupes = await listerComptesGroupe();
    } catch (erreur) {
        zone.innerHTML = `<p class="text-xs text-red-300">${echapper(messageErreurAuth(erreur))}</p>`;
        return;
    }

    const cles = Object.keys(groupes).sort((a, b) => {
        const da = groupes[a]?.createdAt || 0;
        const db = groupes[b]?.createdAt || 0;
        return db - da;
    });

    if (!cles.length) {
        zone.innerHTML = '<p class="text-xs text-slate-500">Aucun compte de groupe pour l’instant.</p>';
        return;
    }

    zone.innerHTML = `
        <ul class="space-y-2">
            ${cles.map(gid => {
                const groupe = groupes[gid] || {};
                const date = groupe.createdAt ? new Date(groupe.createdAt).toLocaleDateString('fr-FR') : '—';
                return `
                    <li class="flex flex-wrap items-center gap-3 bg-slate-900/60 border border-slate-700 rounded-xl px-3 py-2">
                        <span class="text-xs font-black text-slate-200">${echapper(groupe.libelle || gid)}</span>
                        <span class="text-[10px] text-slate-500 font-mono">${echapper(gid)}</span>
                        <span class="text-[10px] text-slate-500">créé le ${echapper(date)}</span>
                        <button type="button" data-revoquer="${echapper(gid)}"
                                class="ml-auto text-[10px] font-black uppercase text-red-300 underline hover:text-red-200">
                            Révoquer
                        </button>
                    </li>
                `;
            }).join('')}
        </ul>
    `;

    zone.querySelectorAll('[data-revoquer]').forEach(bouton => {
        bouton.addEventListener('click', async () => {
            const gid = bouton.getAttribute('data-revoquer');
            if (!confirm(`Révoquer le groupe « ${gid} » ?\nL’iPad concerné perdra immédiatement l’accès aux données.`)) return;
            try {
                await supprimerCompteGroupe(gid);
                if (dernierGroupe && dernierGroupe.gid === gid) {
                    dernierGroupe = null;
                    const zoneNouveau = conteneur.querySelector('#groupes-nouveau');
                    if (zoneNouveau) zoneNouveau.innerHTML = '';
                }
                statut('Compte de groupe révoqué.', 'ok');
                rafraichirGroupes();
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    });
}





