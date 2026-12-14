// src/js/ui/admin/admin-tuiles.js
//
// ════════════════════════════════════════════════════════════════
//  ONGLET ADMINISTRATION — GRILLE DE TUILES (maitre.html)
// ════════════════════════════════════════════════════════════════
//
//  L'onglet Administration empilait cinq grandes cartes : pour voir la
//  dernière, il fallait faire défiler la page — alors que, neuf fois sur
//  dix, on n'en ouvre aucune. La vue devient donc une grille de tuiles qui
//  tient sans défilement. Chaque tuile porte :
//    - un badge d'état  ✅ à jour · 🟡 à compléter · ⬜ outil (sans état) ;
//    - un sous-titre    la valeur courante (« 6 classes », « Ensisheim »…).
//
//  Cliquer une tuile ouvre SON panneau — une seule section à la fois — et
//  re-cliquer la referme. Tout le HTML des panneaux reste dans maitre.html,
//  avec ses ids (`profCode`, `compte-enseignant-corps`, `meteoVille`,
//  `eleveList`, `sync-resume-local`…) : les modules métier (imports,
//  élèves, météo, synchronisation) n'ont pas eu à bouger.
//
//  CE QUI EST TESTABLE, ET COMMENT
//  -------------------------------
//  Les calculs d'état (`lireEtatConfiguration`, `etatCompte`, `etatIdentite`,
//  `etatMeteo`, `etatEleves`) ne touchent ni au DOM ni au réseau et
//  reçoivent leur stockage en paramètre : `node --test` suffit
//  (tests/admin-tuiles.test.js).
//
//  L'identité du compte vient de Firebase : son import est donc PARESSEUX
//  (`await import(...)` dans la mise à jour de la tuile « Compte »). Un
//  import statique rendrait ce fichier inimportable sous Node — et le module
//  deviendrait intestable, précisément là où les états se calculent.
//
//  Les badges ne se mettent pas à jour tout seuls : les écrans qui changent
//  une donnée lue ici (classe ajoutée, élèves importés, ville enregistrée)
//  émettent `admin-etat-change` sur `document`. Ce module l'écoute. Aucun
//  module métier n'importe donc ce fichier : le découplage est total.
// ════════════════════════════════════════════════════════════════

// UID_REPLI est inliné ici : ce module reste importable sous Node (tests),
// sans tirer le SDK Firebase. Même valeur que core/firebase-service.js.
const UID_REPLI = 'DEFAULT';
import { lireEspaceLocal } from '../../core/espace-local.js';

export const CLE_CLASSES = 'eps_arena_classes';
export const CLE_VILLE = 'eps_arena_meteo_ville';
export const PREFIXE_ELEVES = 'eps_arena_eleves_';

/** Événement écouté pour rafraîchir les badges (émis par les écrans). */
export const EVENEMENT_ETAT = 'admin-etat-change';

/** Les cinq tuiles, dans l'ordre d'affichage (= ordre des panneaux). */
export const TUILES = [
    { id: 'identite', icone: '🪪', titre: 'Identité & classes' },
    { id: 'compte', icone: '🔐', titre: 'Compte enseignant' },
    { id: 'meteo', icone: '🌦️', titre: 'Météo' },
    { id: 'eleves', icone: '👥', titre: 'Élèves' },
    { id: 'sync', icone: '🔁', titre: 'Synchronisation' }
];

const IDS_TUILES = TUILES.map(t => t.id);

// ------------------------------------------------------------------
// LECTURE DU STOCKAGE (jamais d'exception remontée)
// ------------------------------------------------------------------

/**
 * Récupère un stockage du navigateur sans jamais lever.
 *
 * `globalThis` plutôt que `localStorage` en direct : le module reste
 * importable sous Node, où ces globaux n'existent pas.
 *
 * @param {'localStorage'} [nom]
 * @returns {Storage|null}
 */
function stockageParDefaut(nom = 'localStorage') {
    try {
        const valeur = typeof globalThis !== 'undefined' ? globalThis[nom] : undefined;
        return valeur && typeof valeur.getItem === 'function' ? valeur : null;
    } catch (erreur) {
        // Un navigateur peut jeter à la simple LECTURE du global.
        return null;
    }
}

function lire(stockage, cle) {
    if (!stockage) return '';
    try {
        return String(stockage.getItem(cle) || '').trim();
    } catch (erreur) {
        return '';
    }
}

function lireListe(stockage, cle) {
    const brut = lire(stockage, cle);
    if (!brut) return [];
    try {
        const valeur = JSON.parse(brut);
        if (!Array.isArray(valeur)) return [];
        return valeur.map(item => String(item ?? '').trim()).filter(Boolean);
    } catch (erreur) {
        return [];
    }
}

/**
 * Nombre d'élèves enregistrés pour une classe (0 si rien, ou si la valeur
 * stockée est illisible : une classe vide ne doit jamais casser la tuile).
 *
 * @param {Storage|null} stockage
 * @param {string} classe
 * @returns {number}
 */
export function compterEleves(stockage, classe) {
    const nom = String(classe || '').trim();
    if (!nom) return 0;
    const brut = lire(stockage, PREFIXE_ELEVES + nom);
    if (!brut) return 0;
    try {
        const valeur = JSON.parse(brut);
        return Array.isArray(valeur) ? valeur.length : 0;
    } catch (erreur) {
        return 0;
    }
}

/**
 * Photographie de la configuration lue par l'onglet Administration.
 *
 * `classeActive` vient du sélecteur d'en-tête (DOM) : il est donc passé en
 * paramètre, pour que cette fonction reste utilisable hors navigateur.
 *
 * @param {Storage|null} [stockage]   - injecté dans les tests
 * @param {string} [classeActive]     - classe choisie dans l'en-tête
 * @returns {{espace: string, espaceRenseigne: boolean, classes: string[],
 *            nbClasses: number, ville: string, classeActive: string,
 *            eleves: number, totalEleves: number}}
 */
export function lireEtatConfiguration(stockage = stockageParDefaut(), classeActive = '') {
    const espace = lireEspaceLocal(stockage);
    const classes = lireListe(stockage, CLE_CLASSES);
    const ville = lire(stockage, CLE_VILLE);
    const classe = String(classeActive || '').trim();

    return {
        espace,
        // `DEFAULT` est l'uid de repli : il ne désigne aucun espace réel,
        // donc la configuration n'est pas encore faite.
        espaceRenseigne: Boolean(espace) && espace !== UID_REPLI,
        classes,
        nbClasses: classes.length,
        ville,
        classeActive: classe,
        eleves: compterEleves(stockage, classe),
        totalEleves: classes.reduce((total, nom) => total + compterEleves(stockage, nom), 0)
    };
}

// ------------------------------------------------------------------
// ÉTATS DES TUILES — un objet { etat, sousTitre } par tuile
// ------------------------------------------------------------------
//  `etat` vaut 'ok' (✅), 'a-completer' (🟡) ou 'outil' (⬜, aucun état à
//  surveiller : la synchronisation n'a rien à « remplir »).

/** Icône affichée pour un état. Toute valeur inconnue retombe sur ⬜. */
export function iconeEtat(etat) {
    if (etat === 'ok') return '✅';
    if (etat === 'a-completer') return '🟡';
    return '⬜';
}

/**
 * Identité & classes : il faut un espace (uid) ET au moins une classe.
 * C'est le préalable à tout le reste — sans les deux, rien ne se range.
 */
export function etatIdentite(config) {
    const aEspace = Boolean(config && config.espaceRenseigne);
    const nbClasses = Number(config && config.nbClasses) || 0;
    const aClasse = nbClasses > 0;

    if (aEspace && aClasse) {
        return { etat: 'ok', sousTitre: `${nbClasses} classe${nbClasses > 1 ? 's' : ''}` };
    }
    if (!aEspace && !aClasse) return { etat: 'a-completer', sousTitre: 'espace et classes à définir' };
    if (!aEspace) return { etat: 'a-completer', sousTitre: 'espace non défini' };
    return { etat: 'a-completer', sousTitre: 'aucune classe' };
}

/** Météo : une ville suffit (Open-Meteo n'a pas de clé à fournir). */
export function etatMeteo(config) {
    const ville = String((config && config.ville) || '').trim();
    if (ville) return { etat: 'ok', sousTitre: ville };
    return { etat: 'a-completer', sousTitre: 'ville non renseignée' };
}

/**
 * Élèves : on regarde la classe CHOISIE dans l'en-tête — c'est celle que
 * l'onglet affiche et que les activités utilisent.
 *
 * Sans classe choisie, la tuile ne peut pas répondre : elle reste 🟡 et
 * propose le geste (« choisir une classe »), en rappelant l'effectif total
 * quand il y en a un — sinon on croirait qu'il n'y a aucun élève.
 */
export function etatEleves(config) {
    const classe = String((config && config.classeActive) || '').trim();
    const eleves = Number(config && config.eleves) || 0;
    const total = Number(config && config.totalEleves) || 0;

    if (!classe) {
        return {
            etat: 'a-completer',
            sousTitre: total > 0 ? `choisir une classe · ${total} au total` : 'choisir une classe'
        };
    }
    if (eleves > 0) {
        return { etat: 'ok', sousTitre: `${eleves} élève${eleves > 1 ? 's' : ''} · ${classe}` };
    }
    return { etat: 'a-completer', sousTitre: `aucun élève · ${classe}` };
}

/**
 * Compte enseignant : ✅ dès que la session est celle d'un PROPRIÉTAIRE
 * d'espace. L'adresse non vérifiée ne bloque rien (elle ne conditionne que
 * la récupération du mot de passe) : elle est donc signalée dans le
 * sous-titre plutôt que de laisser la tuile jaune en permanence.
 *
 * @param {Object|null} identite - retour de `identiteCourante()`
 */
export function etatCompte(identite) {
    if (!identite) return { etat: 'a-completer', sousTitre: 'état inconnu' };
    if (identite.estAnonyme || !identite.email) {
        return { etat: 'a-completer', sousTitre: 'non connecté' };
    }
    if (identite.grant && !identite.proprietaire) {
        // Cas historique (iPad connecté avec un compte de groupe) : la tuile
        // s'affiche comme pour un navigateur neuf. Aucun jargon technique
        // (adresse `@gym.invalid`, uid, révocation) n'est montré ; le panneau
        // ouvert par la tuile propose l'écran de connexion standard.
        return { etat: 'a-completer', sousTitre: 'non connecté' };
    }
    if (!identite.proprietaire) {
        return { etat: 'a-completer', sousTitre: 'espace non ouvert' };
    }
    return {
        etat: 'ok',
        sousTitre: identite.emailVerifie ? identite.email : `${identite.email} · adresse à vérifier`
    };
}

// ------------------------------------------------------------------
// RENDU — GRILLE DE TUILES ET PANNEAUX
// ------------------------------------------------------------------

let branche = false;
let sectionCourante = '';
// Compteur de rendu : une réponse d'identité arrivée en retard ne doit pas
// écrire dans une grille reconstruite depuis (le HTML ciblé n'existe plus).
let versionRendu = 0;

function echapper(valeur) {
    return String(valeur ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function classeSelectionnee() {
    if (typeof document === 'undefined') return '';
    const select = document.getElementById('selectClasse');
    return select && select.value ? String(select.value) : '';
}

/** L'onglet Administration est-il celui qui est affiché ? */
function ongletAdminActif() {
    if (typeof document === 'undefined') return false;
    const vue = document.getElementById('viewAdmin');
    return Boolean(vue) && !vue.classList.contains('hidden');
}

/**
 * Applique la visibilité des panneaux.
 *
 * Le garde `ongletAdminActif()` est indispensable : `#viewSync` n'est PAS
 * dans `#viewAdmin` (il est frère des autres vues). Sans lui, un
 * rafraîchissement déclenché depuis un autre onglet ferait apparaître la
 * synchronisation sous les activités.
 */
function appliquerSections() {
    if (typeof document === 'undefined') return;
    const actif = ongletAdminActif();

    document.querySelectorAll('[data-admin-section]').forEach(section => {
        const ouvert = actif && section.dataset.adminSection === sectionCourante;
        section.classList.toggle('hidden', !ouvert);
    });

    document.querySelectorAll('#admin-tuiles [data-tuile]').forEach(bouton => {
        const selectionne = bouton.dataset.tuile === sectionCourante;
        bouton.classList.toggle('border-blue-500', selectionne);
        bouton.classList.toggle('border-slate-700', !selectionne);
        bouton.setAttribute('aria-expanded', selectionne ? 'true' : 'false');
    });
}

/** Section actuellement ouverte ('' si toutes sont repliées). */
export function sectionOuverteAdmin() {
    return sectionCourante;
}

/**
 * Ouvre (ou referme) le panneau d'une tuile.
 *
 * @param {string} id - identifiant de tuile ('identite', 'compte', 'meteo',
 *                      'eleves', 'sync'). Une valeur inconnue referme tout.
 * @returns {string} la section désormais ouverte
 */
export function ouvrirSectionAdmin(id) {
    const cible = IDS_TUILES.includes(id) ? id : '';
    sectionCourante = sectionCourante === cible ? '' : cible;
    appliquerSections();

    // Le résumé de synchronisation n'est calculé qu'à l'ouverture : inutile
    // de le produire à chaque rafraîchissement de badges.
    if (sectionCourante === 'sync' && typeof window !== 'undefined'
        && typeof window.syncAfficherResume === 'function') {
        try {
            window.syncAfficherResume();
        } catch (erreur) {
            console.warn('[Admin] Résumé de synchronisation indisponible :', erreur);
        }
    }
    return sectionCourante;
}

/**
 * Gabarit HTML d'une tuile.
 *
 * Exporté pour être testable : le sous-titre est échappé, et cela compte —
 * il peut venir d'un nom de ville saisi n'importe comment.
 *
 * @param {{id: string, icone: string, titre: string}} tuile
 * @param {'ok'|'a-completer'|'outil'} etat
 * @param {string} sousTitre
 * @param {boolean} [selectionne] - panneau ouvert sur cette tuile
 * @returns {string}
 */
export function rendreTuileHtml(tuile, etat, sousTitre, selectionne = false) {
    return `
        <button type="button" data-tuile="${tuile.id}"
                aria-expanded="${selectionne ? 'true' : 'false'}"
                title="${echapper(tuile.titre)} — ${echapper(sousTitre)}"
                class="admin-tuile bg-slate-800 border-2 ${selectionne ? 'border-blue-500' : 'border-slate-700'}
                       rounded-2xl p-3 text-left flex flex-col gap-1 min-w-0
                       hover:border-blue-500 active:scale-95 transition-all">
            <span class="flex items-start justify-between gap-1">
                <span class="text-2xl leading-none" aria-hidden="true">${tuile.icone}</span>
                <span class="text-base leading-none" data-badge aria-hidden="true">${iconeEtat(etat)}</span>
            </span>
            <span class="font-black text-[11px] uppercase text-slate-300 leading-tight">${echapper(tuile.titre)}</span>
            <span class="text-[10px] text-slate-400 truncate" data-sous-titre>${echapper(sousTitre)}</span>
        </button>
    `;
}

function brancherTuiles(grille) {
    grille.querySelectorAll('[data-tuile]').forEach(bouton => {
        bouton.addEventListener('click', () => ouvrirSectionAdmin(bouton.dataset.tuile));
    });
}

/**
 * Met à jour la seule tuile « Compte enseignant », une fois Firebase répondu.
 *
 * `version` protège d'une réponse tardive : si un rafraîchissement complet a
 * eu lieu entre-temps, le HTML ciblé n'existe plus et rien n'est écrit.
 */
async function majTuileCompte(grille, version) {
    let identite = null;
    try {
        // Import paresseux : Firebase n'entre pas dans la portée de ce module
        // (sinon `node --test` ne pourrait plus l'importer).
        const module = await import('../../core/auth-service.js');
        identite = await module.identiteCourante();
    } catch (erreur) {
        console.warn('[Admin] Identité indisponible :', erreur);
    }
    if (version !== versionRendu) return;

    const bouton = grille.querySelector('[data-tuile="compte"]');
    if (!bouton) return;

    const etat = etatCompte(identite);
    const badge = bouton.querySelector('[data-badge]');
    const sous = bouton.querySelector('[data-sous-titre]');
    if (badge) badge.textContent = iconeEtat(etat.etat);
    if (sous) {
        sous.textContent = etat.sousTitre;
        bouton.setAttribute('title', `Compte enseignant — ${etat.sousTitre}`);
    }
}

/**
 * Reconstruit la grille et remet les badges à jour.
 *
 * Sans `#admin-tuiles` (pages sans onglet Administration), la fonction ne
 * fait rien et renvoie `false` : elle peut donc être appelée sans condition.
 *
 * @returns {boolean} vrai si une grille a été rendue
 */
export function rafraichirTuilesAdmin() {
    if (typeof document === 'undefined') return false;
    const grille = document.getElementById('admin-tuiles');
    if (!grille) return false;

    const version = ++versionRendu;
    const config = lireEtatConfiguration(undefined, classeSelectionnee());

    const etats = {
        identite: etatIdentite(config),
        // Remplacé dès que Firebase a répondu (voir `majTuileCompte`).
        compte: { etat: 'outil', sousTitre: 'lecture du compte…' },
        meteo: etatMeteo(config),
        eleves: etatEleves(config),
        // La synchronisation est un OUTIL : elle n'a rien à « compléter ».
        sync: { etat: 'outil', sousTitre: 'export / import' }
    };

    grille.innerHTML = TUILES.map(tuile => {
        const etat = etats[tuile.id] || { etat: 'outil', sousTitre: '' };
        return rendreTuileHtml(tuile, etat.etat, etat.sousTitre, tuile.id === sectionCourante);
    }).join('');

    brancherTuiles(grille);
    appliquerSections();
    majTuileCompte(grille, version);
    return true;
}

/**
 * Branche la grille (une seule fois) et l'affiche.
 *
 * @returns {boolean} faux si la page n'a pas de grille de tuiles
 */
export function initTuilesAdmin() {
    if (typeof document === 'undefined') return false;
    const grille = document.getElementById('admin-tuiles');
    if (!grille) return false;

    if (!branche) {
        document.addEventListener(EVENEMENT_ETAT, () => rafraichirTuilesAdmin());
        branche = true;
    }

    try {
        rafraichirTuilesAdmin();
    } catch (erreur) {
        // Filet de sécurité : les panneaux sont repliés dans le HTML, donc
        // sans tuiles RIEN ne serait atteignable. Mieux vaut une page qui
        // défile qu'un onglet Administration vide.
        console.error('[Admin] Grille de tuiles indisponible :', erreur);
        document.querySelectorAll('[data-admin-section]').forEach(section => {
            section.classList.remove('hidden');
        });
        return false;
    }
    return true;
}
