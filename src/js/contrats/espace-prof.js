// src/js/contrats/espace-prof.js
//
// ════════════════════════════════════════════════════════════════
//  ESPACE AFFICHÉ PAR « ESCALADE – CONTRATS » — module PUR
// ════════════════════════════════════════════════════════════════
//
//  La page contrats.html doit répondre à une seule question : QUEL espace de
//  données est visé, et d'où vient cette valeur ? Cinq réponses possibles :
//
//    compte   — un compte enseignant est connecté : l'espace est SON uid, et
//               le champ est verrouillé (le changer à la main ferait écrire
//               dans un dossier que les règles Firebase refusent).
//    groupe   — un compte de groupe (iPad) est connecté : l'espace est l'uid
//               du professeur qui a délivré le jumelage (`grants/<uid>`).
//    appareil — aucune session, mais l'appareil porte déjà un uid (lien
//               `?owner=…`, QR code) : on l'affiche, il reste modifiable.
//    demo     — ni compte ni uid : la page travaille dans l'espace de
//               démonstration CONTRATS, pour essayer sans rien mélanger.
//    aucun    — compte connecté mais fiche `owners` absente (cas rare) : on
//               n'invente SURTOUT pas un uid. C'est exactement le bug
//               historique : « CONTRATS » écrit par-dessus l'uid du compte,
//               puis des écritures silencieusement refusées par les règles.
//
//  Aucun DOM, aucun Firebase, aucun stockage : testable avec `node --test`
//  (tests/contrats-espace.test.js), comme `espace-local.js`.
// ════════════════════════════════════════════════════════════════

/** Espace de démonstration : le seul uid « auto-attribué » autorisé. */
export const VALEUR_DEMO = 'CONTRATS';

/** Forme courte d'un uid, pour l'affichage (un uid Firebase fait 28 caractères). */
export function uidCourt(uid) {
    const valeur = String(uid || '');
    return valeur ? `${valeur.slice(0, 8)}…` : '—';
}

/**
 * Décrit ce que la page doit afficher dans son champ « Espace (uid) ».
 *
 * `verrouille` dit si le champ doit être en lecture seule ; `persister` dit si
 * la valeur affichée doit être recopiée dans `localStorage` (uniquement en
 * démonstration : c'est elle, et elle seule, qui n'est pas déjà enregistrée).
 *
 * L'uid n'est jamais normalisé en casse : Firebase distingue « AbC » de
 * « abc », donc les deux désignent deux dossiers différents.
 *
 * @param {{espaceLocal?: string, identite?: Object|null, valeurDemo?: string}} [options]
 * @returns {{valeur: string, source: 'compte'|'groupe'|'appareil'|'demo'|'aucun',
 *            verrouille: boolean, persister: boolean, libelle: string,
 *            adresse: string}}
 */
export function etatEspace({ espaceLocal = '', identite = null, valeurDemo = VALEUR_DEMO } = {}) {
    const demo = String(valeurDemo || VALEUR_DEMO);
    const local = String(espaceLocal || '').trim();
    // Une session est « nommée » dès qu'elle porte un compte : un iPad élève
    // (session anonyme) ne doit jamais verrouiller le champ du professeur.
    const nomme = !!(identite && identite.estAnonyme !== true && (identite.uid || identite.email));

    if (nomme) {
        const ownerUid = String(identite.ownerUid || '').trim();
        const adresse = String(identite.email || '');

        if (!ownerUid) {
            return {
                valeur: '',
                source: 'aucun',
                verrouille: true,
                persister: false,
                libelle: 'espace du compte introuvable — reconnecte-toi',
                adresse
            };
        }

        const groupe = !!(identite.grant && identite.grant.proprio);
        return {
            valeur: ownerUid,
            source: groupe ? 'groupe' : 'compte',
            verrouille: true,
            persister: false,
            //  Un compte de groupe (iPad d'avant les sessions de classe) n'a pas
            //  d'adresse affichable : son adresse technique `@gym.invalid` n'est
            //  pas une information pour l'utilisateur. Le badge reste donc
            //  neutre — même formulation qu'un compte ordinaire, sans adresse.
            libelle: groupe
                ? `espace ${uidCourt(ownerUid)} · connecté`
                : `${adresse || 'compte connecté'} · espace ${uidCourt(ownerUid)}`,
            adresse
        };
    }

    if (local && local !== demo) {
        return {
            valeur: local,
            source: 'appareil',
            verrouille: false,
            persister: false,
            libelle: `espace de cet appareil · ${uidCourt(local)}`,
            adresse: ''
        };
    }

    return {
        valeur: demo,
        source: 'demo',
        verrouille: false,
        persister: local !== demo,
        libelle: 'démonstration — aucun compte connecté',
        adresse: ''
    };
}
