// src/js/modules/danse/danse-tirages.js
// Tirage et persistance des cartes « La Phrase » pour une classe.
// Structure Firebase (anonyme, sous /danse/tirages) :
// {
//   seance: 1,
//   maj: 1700000000000,
//   groupes: {
//     "groupe-1": {
//       label: 'Groupe 1',
//       codes: ['1234','5678','9012'],   // 3 à 6 codes (1 seul = solo)
//       cartes: [7, 22, { perso:true, ... }], // 1 carte par code, alignées ;
//                                         // numéro du catalogue OU carte sur mesure
//       organisation: 'vague',           // null pour un solo
//       espace: { formation, distance, orientation },
//       cree: 1700000000000, maj: 1700000000000
//     }
//   },
//   cartes: { "1234": { cartes:[n], organisation, espace, timestamp } } // héritage
// }
// ⚠️ RGPD : seuls les codes personnels (numéros) sont stockés.
//
// Les cartes d'un groupe sont LA source de vérité : aucun tirage individuel
// n'est écrit en mode groupe. `cartes[code]` ne sert plus qu'au solo historique.

import {
    tirerCartesPhrase,
    tirerOrganisation,
    tirerEspace,
    validerTirageTrio,
    validerGroupe,
    resoudreCarte,
    normaliserRefCarte,
    numeroCarte,
    libelleCarte,
    libelleCode,
    textePhrase
} from './danse-core.js';
import { ORGANISATION_PAR_ID, CARTES_PHRASE } from './danse-config.js';
import { getDanseTiragesSnapshot, setDanseTirages, listenDanseTirages, majTiragesCible } from './danse-firebase.js';

function normaliserGroupe(id, groupe) {
    if (!groupe || typeof groupe !== 'object') return null;
    const numero = String(id || '').replace(/^groupe-/, '');
    return {
        label: groupe.label || `Groupe ${numero || '?'}`,
        codes: Array.from(new Set((groupe.codes || []).map(c => String(c).trim()).filter(Boolean))),
        // Numéros du catalogue et cartes sur mesure (objets `perso`) cohabitent.
        cartes: (groupe.cartes || []).map(normaliserRefCarte).filter(c => c !== null),
        organisation: groupe.organisation || null,
        espace: groupe.espace && typeof groupe.espace === 'object' ? groupe.espace : null,
        cree: Number(groupe.cree) || Number(groupe.maj) || 0,
        maj: Number(groupe.maj) || 0
    };
}

// `trios` (ancien format) est migré silencieusement vers `groupes`.
export function normaliserTirages(data) {
    const base = data && typeof data === 'object' ? data : {};
    const bruts = base.groupes && typeof base.groupes === 'object'
        ? base.groupes
        : (base.trios && typeof base.trios === 'object' ? base.trios : {});

    const groupes = {};
    Object.entries(bruts).forEach(([id, groupe]) => {
        const propre = normaliserGroupe(id, groupe);
        if (propre && propre.codes.length) groupes[id] = propre;
    });

    return {
        seance: Number(base.seance) || 1,
        maj: Number(base.maj) || 0,
        cartes: base.cartes && typeof base.cartes === 'object' ? { ...base.cartes } : {},
        groupes
    };
}

export function codesTires(tirages) {
    return Object.keys(normaliserTirages(tirages).cartes || {});
}

// Toutes les cartes du CATALOGUE déjà attribuées (groupes + héritage individuel).
// Les cartes sur mesure n'appartiennent pas au paquet de 30 : elles ne sont
// jamais « prises » et peuvent être réutilisées.
export function cartesUtilisees(tirages) {
    const normalises = normaliserTirages(tirages);
    const utilisees = new Set();
    const ajouter = (refs) => (refs || []).forEach(ref => {
        const n = numeroCarte(ref);
        if (n) utilisees.add(n);
    });
    Object.values(normalises.cartes).forEach(t => ajouter(t?.cartes));
    Object.values(normalises.groupes).forEach(g => ajouter(g?.cartes));
    return Array.from(utilisees);
}

// Numéros de cartes encore libres dans la classe.
export function cartesLibres(tirages) {
    const pris = new Set(cartesUtilisees(tirages));
    return CARTES_PHRASE.filter(c => !pris.has(c.n)).map(c => c.n);
}

export function tirageDuCode(tirages, code) {
    const normalises = normaliserTirages(tirages);
    return normalises.cartes[String(code)] || null;
}

/**
 * Construit un tirage aléatoire (cartes + procédé temporel + espace).
 * @param {Object} [opts]
 * @param {number} [opts.tailleTrio=3]
 * @param {Array<number>} [opts.exclues] - cartes déjà utilisées
 */
export function construireTirage(opts = {}) {
    const taille = Math.max(1, opts.tailleTrio || 3);
    const cartes = tirerCartesPhrase(taille, opts.exclues || []);
    const organisation = tirerOrganisation(Math.random, opts.organisationsExclues || []);
    return {
        cartes: cartes.map(c => c.n),
        organisation: organisation.id,
        organisationNom: organisation.nom,
        espace: tirerEspace(),
        timestamp: Date.now()
    };
}

/**
 * Enregistre (ou remplace) le tirage d'un code donné.
 * @returns {Promise<Object>} les tirages à jour
 */
export async function enregistrerTirageCode(classe, code, tirage, seance) {
    const patch = {
        maj: Date.now(),
        [`cartes/${String(code)}`]: {
            cartes: (tirage.cartes || []).map(Number),
            organisation: tirage.organisation || null,
            organisationNom: tirage.organisationNom || '',
            espace: tirage.espace || null,
            timestamp: tirage.timestamp || Date.now()
        }
    };
    if (seance) patch.seance = seance;
    await majTiragesCible(classe, patch);
    return normaliserTirages(await getDanseTiragesSnapshot(classe));
}

/**
 * Récupère le tirage d'un code, ou en crée un nouveau s'il n'existe pas.
 * @param {string} classe
 * @param {string} code
 * @param {Object} [opts] - { tailleTrio, seance, forcerNouveau }
 */
export async function obtenirOuCreerTirage(classe, code, opts = {}) {
    const tirages = normaliserTirages(await getDanseTiragesSnapshot(classe));
    const existant = tirages.cartes[String(code)];
    if (existant && !opts.forcerNouveau) return { tirage: existant, tirages };

    const tirage = construireTirage({
        tailleTrio: opts.tailleTrio || 3,
        exclues: cartesUtilisees(tirages)
    });
    const maj = await enregistrerTirageCode(classe, code, tirage, opts.seance);
    return { tirage, tirages: maj };
}

// ============================================================
// GROUPES (constitution des groupes de passage)
// ============================================================
export function groupesTires(tirages) {
    return Object.values(normaliserTirages(tirages).groupes);
}

// Le groupe auquel appartient un code (ou null).
export function groupeDeCode(tirages, code) {
    const cible = String(code);
    const normalises = normaliserTirages(tirages);
    const entree = Object.entries(normalises.groupes).find(([, g]) => g.codes.includes(cible));
    return entree ? { id: entree[0], ...entree[1] } : null;
}

// Tous les codes déjà engagés dans un groupe.
export function codesEnGroupe(tirages) {
    return groupesTires(tirages).flatMap(g => g.codes);
}

function prochainIdGroupe(tirages) {
    const ids = Object.keys(normaliserTirages(tirages).groupes)
        .map(id => Number(String(id).replace(/^groupe-/, '')))
        .filter(n => Number.isFinite(n));
    return `groupe-${(ids.length ? Math.max(...ids) : 0) + 1}`;
}

// Procédés déjà utilisés dans la séance (pour varier les tirages).
export function organisationsUtilisees(tirages) {
    return groupesTires(tirages).map(g => g.organisation).filter(Boolean);
}

/**
 * Compose un groupe SANS l'enregistrer (la roue décide ensuite).
 * Tire une carte distincte par danseur parmi les cartes libres de la classe.
 * @param {Object} tirages - tirages actuels de la classe
 * @param {Array<string|number>} codes - codes des danseurs (1 = solo)
 * @param {Object} [opts] - { min, max, soloAutorise, organisationsExclues, label, id }
 * @returns {{ id?:string, groupe?:Object, erreur?:string, rebattu?:boolean }}
 */
export function composerGroupe(tirages, codes, opts = {}) {
    const normalises = normaliserTirages(tirages);
    const min = Math.max(1, Number(opts.min) || 3);
    const max = Math.max(min, Number(opts.max) || 6);
    const soloAutorise = opts.soloAutorise !== false;

    const liste = Array.from(new Set((codes || []).map(c => String(c).trim()).filter(Boolean)));
    if (!liste.length) return { erreur: 'Aucun code sélectionné.' };

    const dejaPlaces = codesEnGroupe(normalises);
    const conflits = liste.filter(c => dejaPlaces.includes(c));
    if (conflits.length) {
        return { erreur: `Déjà dans un groupe : ${conflits.join(', ')}.` };
    }

    if (liste.length === 1 && !soloAutorise) {
        return { erreur: `Il faut entre ${min} et ${max} danseurs (le solo est désactivé).` };
    }
    if (liste.length > 1 && (liste.length < min || liste.length > max)) {
        return { erreur: `Un groupe doit compter entre ${min} et ${max} danseurs.` };
    }

    const libres = cartesLibres(normalises);
    const rebattu = libres.length < liste.length;
    const cartes = tirerCartesPhrase(liste.length, cartesUtilisees(normalises));
    const solo = liste.length === 1;
    const organisation = solo
        ? null
        : tirerOrganisation(Math.random, opts.organisationsExclues || []).id;
    const maintenant = Date.now();
    const id = opts.id || prochainIdGroupe(normalises);

    return {
        id,
        rebattu,
        groupe: {
            label: opts.label || `Groupe ${String(id).replace(/^groupe-/, '')}`,
            codes: liste,
            cartes: cartes.map(c => c.n),
            organisation,
            espace: tirerEspace(),
            cree: maintenant,
            maj: maintenant
        }
    };
}

/**
 * Enregistre (ou remplace) un groupe déjà composé.
 * @returns {Promise<Object>} les tirages à jour
 */
export async function enregistrerGroupe(classe, id, groupe, seance) {
    const propre = normaliserGroupe(id, groupe);
    const patch = {
        maj: Date.now(),
        [`groupes/${id}`]: { ...propre, maj: Date.now() }
    };
    if (seance) patch.seance = seance;
    await majTiragesCible(classe, patch);
    return normaliserTirages(await getDanseTiragesSnapshot(classe));
}

// Ajoute un danseur et lui tire une carte libre supplémentaire.
export function ajouterMembreGroupe(tirages, groupeId, code, opts = {}) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    const cible = String(code || '').trim();
    if (!groupe || !cible) return normalises;
    if (groupe.codes.includes(cible)) return normalises;
    if (codesEnGroupe(normalises).includes(cible)) return normalises;

    const max = Math.max(1, Number(opts.max) || 6);
    if (groupe.codes.length >= max) return normalises;

    const nouvelle = tirerCartesPhrase(1, cartesUtilisees(normalises))[0];
    const codes = groupe.codes.concat([cible]);
    const cartes = groupe.cartes.concat(nouvelle ? [nouvelle.n] : []);
    const organisation = codes.length > 1
        ? (groupe.organisation || tirerOrganisation().id)
        : null;

    return majGroupe(normalises, groupeId, { codes, cartes, organisation });
}

// Retire un danseur et SA carte (au même index). Groupe vide → supprimé.
export function retirerMembreGroupe(tirages, groupeId, code) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    const cible = String(code || '').trim();
    if (!groupe) return normalises;

    const index = groupe.codes.indexOf(cible);
    if (index < 0) return normalises;

    const codes = groupe.codes.filter(c => c !== cible);
    const cartes = groupe.cartes.filter((_, i) => i !== index);

    if (!codes.length) return supprimerGroupe(normalises, groupeId);
    return majGroupe(normalises, groupeId, {
        codes,
        cartes,
        organisation: codes.length > 1 ? groupe.organisation : null
    });
}

export function supprimerGroupe(tirages, groupeId) {
    const normalises = normaliserTirages(tirages);
    const groupes = { ...normalises.groupes };
    delete groupes[groupeId];
    return { ...normalises, maj: Date.now(), groupes };
}

export function majGroupe(tirages, groupeId, champs = {}) {
    const normalises = normaliserTirages(tirages);
    if (!normalises.groupes[groupeId]) return normalises;
    return {
        ...normalises,
        maj: Date.now(),
        groupes: {
            ...normalises.groupes,
            [groupeId]: { ...normalises.groupes[groupeId], ...champs, maj: Date.now() }
        }
    };
}

// Remplace la carte d'une place par une carte libre du catalogue (index conservé).
export function remplacerCarteAleatoire(tirages, groupeId, index) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    if (!groupe) return normalises;

    const place = Number(index);
    if (!Number.isInteger(place) || place < 0 || place >= groupe.codes.length) return normalises;

    const remplacante = tirerCartesPhrase(1, cartesUtilisees(normalises))[0];
    if (!remplacante) return normalises;

    const cartes = groupe.cartes.slice();
    cartes[place] = remplacante.n;
    return majGroupe(normalises, groupeId, { cartes });
}

// Remplace une carte du groupe par une carte libre (recherche par numéro).
export function retirerCarteGroupe(tirages, groupeId, numero) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    if (!groupe) return normalises;

    const cible = Number(numero);
    const index = groupe.cartes.findIndex(ref => numeroCarte(ref) === cible);
    if (index < 0) return normalises;

    return remplacerCarteAleatoire(normalises, groupeId, index);
}

/**
 * Affecte une carte PRÉCISE (numéro du catalogue ou carte sur mesure) à un
 * danseur du groupe. L'ancienne carte de cette place redevient libre.
 * @param {Object} tirages
 * @param {string} groupeId
 * @param {number} index - place du danseur (alignée avec `codes`)
 * @param {number|Object} ref - numéro de carte ou carte sur mesure
 * @returns {{ tirages: Object, erreur: string }}
 */
export function affecterCarteGroupe(tirages, groupeId, index, ref) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    if (!groupe) return { tirages: normalises, erreur: 'Groupe introuvable.' };

    const place = Number(index);
    if (!Number.isInteger(place) || place < 0 || place >= groupe.codes.length) {
        return { tirages: normalises, erreur: 'Place de danseur invalide.' };
    }

    const carte = normaliserRefCarte(ref);
    if (carte === null) return { tirages: normalises, erreur: 'Carte inconnue.' };

    const numero = numeroCarte(carte);
    if (numero) {
        const autreGroupe = Object.entries(normalises.groupes)
            .find(([id, g]) => id !== groupeId && g.cartes.some(r => numeroCarte(r) === numero));
        if (autreGroupe) {
            return { tirages: normalises, erreur: `La carte ${libelleCarte(numero)} est déjà prise par ${autreGroupe[1].label}.` };
        }

        const autrePlace = groupe.cartes.findIndex((r, i) => i !== place && numeroCarte(r) === numero);
        if (autrePlace >= 0) {
            return { tirages: normalises, erreur: `La carte ${libelleCarte(numero)} est déjà sur ${libelleCode(groupe.codes[autrePlace])}.` };
        }
    }

    const cartes = groupe.cartes.slice();
    cartes[place] = carte;

    return { tirages: majGroupe(normalises, groupeId, { cartes }), erreur: '' };
}

// Re-tire toutes les cartes du groupe (les anciennes redeviennent libres).
export function retirerCartesGroupe(tirages, groupeId) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    if (!groupe || !groupe.codes.length) return normalises;

    const exclues = cartesUtilisees(normalises).filter(n => !groupe.cartes.includes(n));
    const cartes = tirerCartesPhrase(groupe.codes.length, exclues).map(c => c.n);
    return majGroupe(normalises, groupeId, { cartes });
}

// Re-tire le procédé temporel (le groupe garde ses cartes).
export function tirerProcedeGroupe(tirages, groupeId, exclues = []) {
    const normalises = normaliserTirages(tirages);
    const groupe = normalises.groupes[groupeId];
    if (!groupe) return normalises;
    if (groupe.codes.length <= 1) return majGroupe(normalises, groupeId, { organisation: null });

    const dejaPris = organisationsUtilisees(normalises)
        .filter(id => id !== groupe.organisation)
        .concat(exclues);
    const organisation = tirerOrganisation(Math.random, dejaPris).id;
    return majGroupe(normalises, groupeId, { organisation });
}

// Alias de compatibilité (ancien vocabulaire « trios »).
export const ajouterTrio = (tirages, trio) => majGroupe(
    tirages,
    trio.id || prochainIdGroupe(tirages),
    { label: trio.label, codes: trio.codes, cartes: trio.cartes, organisation: trio.organisation, espace: trio.espace }
);
export const supprimerTrio = supprimerGroupe;
export const majTrio = majGroupe;

// Calcule le patch d'écriture CIBLÉE entre deux états de tirages : ne retourne
// que les clés modifiées (`groupes/<id>`, `cartes/<code>`, `seance`). `null` sur
// un chemin = suppression. Utilisé par le prof pour ne jamais réécrire le nœud
// entier (deux iPads composent en parallèle sans qu'une écriture écrase l'autre).
export function diffTirages(avant, apres) {
    const a = normaliserTirages(avant);
    const b = normaliserTirages(apres);
    const patch = {};

    const ids = new Set([...Object.keys(a.groupes), ...Object.keys(b.groupes)]);
    ids.forEach(id => {
        const av = a.groupes[id];
        const ap = b.groupes[id];
        if (!ap) patch[`groupes/${id}`] = null;
        else if (!av || JSON.stringify(av) !== JSON.stringify(ap)) patch[`groupes/${id}`] = ap;
    });

    const codes = new Set([...Object.keys(a.cartes || {}), ...Object.keys(b.cartes || {})]);
    codes.forEach(code => {
        const av = a.cartes?.[code];
        const ap = b.cartes?.[code];
        if (!ap) patch[`cartes/${code}`] = null;
        else if (!av || JSON.stringify(av) !== JSON.stringify(ap)) patch[`cartes/${code}`] = ap;
    });

    if (b.seance !== a.seance) patch.seance = b.seance;

    return patch;
}

export async function sauvegarderTirages(classe, tirages) {
    const normalises = normaliserTirages(tirages);
    await setDanseTirages(classe, { ...normalises, maj: Date.now() });
    return normalises;
}

// ============================================================
// RÉSUMÉ LISIBLE (TV, exports, prof)
// ============================================================
export function resumeTirage(tirage) {
    if (!tirage) return { phrase: '—', cartes: [], organisation: '—', espace: '—', valide: false };
    const refs = (tirage.cartes || []).map(normaliserRefCarte).filter(c => c !== null);
    return {
        phrase: textePhrase(refs) || '—',
        cartes: refs.map(resoudreCarte).filter(Boolean),
        organisation: tirage.organisationNom || tirage.organisation || '—',
        espace: tirage.espace
            ? `${tirage.espace.formation?.label || '—'} · ${tirage.espace.distance?.label || '—'} · ${tirage.espace.orientation?.label || '—'}`
            : '—',
        valide: validerTirageTrio(tirage)
    };
}

/**
 * Résumé lisible d'un groupe de passage (prof, TV, kiosk).
 * @returns {{ phrase:string, cartes:Array, numeros:number[], organisation:string,
 *             procede:string, espace:string, valide:boolean, nb:number }}
 */
export function resumeGroupe(groupe) {
    const vide = {
        phrase: '—', cartes: [], numeros: [], organisation: '—', procede: '',
        espace: '—', valide: false, nb: 0
    };
    if (!groupe) return vide;

    const refs = (groupe.cartes || []).map(normaliserRefCarte).filter(c => c !== null);
    const numeros = refs.map(numeroCarte).filter(Boolean);
    const procedure = ORGANISATION_PAR_ID[groupe.organisation] || null;
    const esp = groupe.espace;

    return {
        phrase: textePhrase(refs) || '—',
        cartes: refs.map(resoudreCarte).filter(Boolean),
        numeros,
        organisation: procedure ? procedure.nom : '—',
        procede: procedure ? `${procedure.emoji} ${procedure.nom}` : '',
        espace: esp
            ? `${esp.formation?.label || '—'} · ${esp.distance?.label || '—'} · ${esp.orientation?.label || '—'}`
            : '—',
        valide: validerGroupe(groupe),
        nb: (groupe.codes || []).length
    };
}

export { listenDanseTirages };
