// src/js/ui/prof/compte-enseignant.js
//
// ════════════════════════════════════════════════════════════════
//  BLOC « COMPTE ENSEIGNANT » (Administration, maitre.html)
// ════════════════════════════════════════════════════════════════
//
//  Trois états, un seul conteneur (#compte-enseignant-corps) :
//    1. anonyme      → se connecter OU créer un compte ;
//    2. sans code    → revendiquer (RNE, code prof) ;
//    3. propriétaire → résumé + comptes de groupe pour les iPads.
//
//  Deux blocs transversaux sont insérés dans les états 2 et 3 :
//    - `blocVerification` : état de l'adresse + « Renvoyer le mail » +
//      « J'ai ouvert le lien » (relit le profil via rafraichirUtilisateur) ;
//    - `blocSecurite` : changer le mot de passe / changer d'adresse, avec
//      réauthentification par le mot de passe courant.
//
//  Aucun module métier n'est modifié : une fois le périmètre connu, on
//  réécrit (RNE, code prof) dans localStorage et la page recharge, comme
//  le faisait déjà le champ « Code Prof » de l'administration.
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
    reclamerCode,
    appliquerIdentite,
    identiteCourante,
    creerCompteGroupe,
    supprimerCompteGroupe,
    listerComptesGroupe,
    messageErreurAuth,
    CLE_RNE,
    CLE_PROF
} from '../../core/auth-service.js';
import {
    construireLienJumelage,
    texteIdentifiantsGroupe
} from '../../core/groupe-identifiants.js';

let conteneur = null;
let dernierGroupe = null;

const CLASSES_CHAMP = 'w-full bg-slate-900 border border-slate-600 rounded-xl px-3 py-2 text-sm text-white';
const CLASSES_BOUTON = 'px-4 py-2 rounded-xl font-black text-xs uppercase active:scale-95 transition-transform';

function echapper(valeur) {
    return String(valeur ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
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
//  Ces blocs sont insérés dans les états « sans code » et « propriétaire ».
//  Ils ne dépendent d'aucune règle de la base : la vérification ne bloque que
//  la revendication d'un NOUVEAU code (voir reclamerCode dans auth-service).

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
                (regarde aussi les indésirables). Sans cette vérification, impossible de
                <strong>revendiquer un nouveau code</strong>, et un mot de passe oublié ne pourra
                pas être récupéré par courriel.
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
                        danger. Le code prof déjà revendiqué reste acquis.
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
    if (identite.grant && !identite.proprietaire) { rendreCompteGroupe(identite); return; }
    if (!identite.proprietaire) { rendreSansCode(identite); return; }
    rendreProprietaire(identite);
}

// ------------------------------------------------------------------
// ÉTAT 1 : AUCUN COMPTE
// ------------------------------------------------------------------
function rendreAnonyme() {
    conteneur.innerHTML = `
        <p class="text-xs text-slate-400 mb-4">
            Le compte enseignant protège <strong>tes</strong> séances : lui seul pourra modifier
            <code class="bg-slate-900 px-1 rounded">etablissements/&lt;RNE&gt;/profs/&lt;code&gt;</code>.
            Utilise une <strong>vraie adresse e-mail</strong> : un lien de vérification y sera envoyé
            (il conditionne la revendication du code) et c’est elle qui permet de récupérer un mot
            de passe oublié.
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
                statut('Connecté. Application du périmètre…', 'ok');
                const apres = await identiteCourante();
                if (apres.proprietaire && apres.proprietaire.codeProf) {
                    appliquerIdentite(apres.proprietaire);
                } else {
                    rendre();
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
                await rendre();
                statut(
                    compte.verificationEnvoyee
                        ? `Compte créé. Un lien de vérification part vers ${compte.email} : ` +
                          'ouvre-le avant de revendiquer ton code.'
                        : 'Compte créé. Utilise « Renvoyer le mail » ci-dessous : la vérification ' +
                          'de l’adresse est nécessaire pour revendiquer un code.',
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
// ÉTAT 2 : COMPTE SANS CODE PROF
// ------------------------------------------------------------------
function rendreSansCode(identite) {
    const rneActuel = localStorage.getItem(CLE_RNE) || '';
    const codeActuel = localStorage.getItem(CLE_PROF) || '';

    conteneur.innerHTML = `
        <p class="text-xs text-emerald-300 mb-1">
            Connecté : <strong>${echapper(identite.email)}</strong>
        </p>
        ${blocVerification(identite)}
        <form id="form-claim" class="grid md:grid-cols-4 gap-2 items-end mt-4">
            <div class="md:col-span-1">
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">RNE</label>
                <input id="claim-rne" maxlength="8" value="${echapper(rneActuel)}"
                       placeholder="0680013V" class="${CLASSES_CHAMP} uppercase tracking-widest">
            </div>
            <div class="md:col-span-1">
                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Code prof</label>
                <input id="claim-code" maxlength="24" value="${echapper(codeActuel)}"
                       placeholder="ex : DUPONT" class="${CLASSES_CHAMP} uppercase">
            </div>
            <button type="submit" class="${CLASSES_BOUTON} bg-amber-600 text-white border-2 border-amber-400 md:col-span-2">
                Revendiquer ce code
            </button>
        </form>
        <p class="text-[10px] text-slate-500 mt-3">
            Utilise <strong>le code que tu emploies déjà</strong> : c’est l’adresse de tes données existantes,
            rien n’est déplacé. Un code n’appartient qu’à un seul compte ; en cas de conflit, choisis un autre code.
        </p>
        ${blocSecurite(identite)}
        <button type="button" id="btn-deconnexion"
                class="mt-3 text-[10px] text-slate-400 underline hover:text-slate-200">
            Se déconnecter
        </button>
        ${rendreStatut()}
    `;

    const formulaire = conteneur.querySelector('#form-claim');
    if (formulaire) {
        formulaire.addEventListener('submit', async (evenement) => {
            evenement.preventDefault();
            const rne = conteneur.querySelector('#claim-rne').value;
            const code = conteneur.querySelector('#claim-code').value;
            statut('Revendication…');
            try {
                const resultat = await reclamerCode(rne, code);
                statut(
                    resultat.dejaFait
                        ? `Ce compte possédait déjà ${resultat.rne} / ${resultat.codeProf}.`
                        : `Code ${resultat.rne} / ${resultat.codeProf} revendiqué. Application…`,
                    'ok'
                );
                appliquerIdentite(resultat);
            } catch (erreur) {
                statut(messageErreurAuth(erreur), 'erreur');
            }
        });
    }

    brancherVerification(identite);
    brancherSecurite();
    brancherDeconnexion();
}

// ------------------------------------------------------------------
// ÉTAT 2 bis : LE POSTE EST CONNECTÉ AVEC UN COMPTE DE GROUPE
// ------------------------------------------------------------------
function rendreCompteGroupe(identite) {
    conteneur.innerHTML = `
        <p class="text-xs text-amber-300 mb-2">
            Ce navigateur est connecté avec un <strong>compte de groupe</strong>
            (${echapper(identite.email)}), pas avec ton compte enseignant.
        </p>
        <p class="text-xs text-slate-400">
            Périmètre actif : <strong>${echapper(identite.grant.rne)} / ${echapper(identite.grant.codeProf)}</strong>.
            Déconnecte-toi puis reconnecte-toi avec ton adresse personnelle pour gérer les comptes de groupe.
        </p>
        <p class="text-[10px] text-slate-500 mt-2">
            Compte technique : son adresse <code class="bg-slate-800 px-1 rounded">@gym.invalid</code>
            ne reçoit aucun courriel — ni vérification, ni réinitialisation. Le mot de passe perdu
            se remplace en révoquant le groupe.
        </p>
        <button type="button" id="btn-deconnexion"
                class="mt-3 ${CLASSES_BOUTON} bg-slate-700 text-white border border-slate-500">
            Se déconnecter
        </button>
        ${rendreStatut()}
    `;
    brancherDeconnexion();
}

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
// ÉTAT 3 : PROPRIÉTAIRE D'UN CODE
// ------------------------------------------------------------------
function rendreProprietaire(identite) {
    const proprietaire = identite.proprietaire;
    conteneur.innerHTML = `
        <div class="flex flex-wrap items-center gap-3">
            <p class="text-xs text-emerald-300">Connecté : <strong>${echapper(identite.email)}</strong></p>
            <span class="px-3 py-1 rounded-lg bg-emerald-900/40 border border-emerald-600 text-emerald-300 text-xs font-black">
                ${echapper(proprietaire.rne)} / ${echapper(proprietaire.codeProf)}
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
        ${rendreStatut()}
    `;

    const boutonAppliquer = conteneur.querySelector('#btn-appliquer');
    if (boutonAppliquer) {
        boutonAppliquer.addEventListener('click', () => appliquerIdentite(proprietaire));
    }
    brancherDeconnexion();
    brancherVerification(identite);
    brancherSecurite();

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

    rafraichirGroupes();
}

// ------------------------------------------------------------------
// AFFICHAGE DES IDENTIFIANTS D'UN GROUPE (une seule fois)
// ------------------------------------------------------------------
function lienJumelage(groupe) {
    const base = new URL('contrats-eleve.html', window.location.href).href;
    return construireLienJumelage({
        base,
        rne: groupe.rne,
        codeProf: groupe.codeProf,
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





