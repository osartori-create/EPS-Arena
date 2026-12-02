// src/js/modules/acrosport/acrosport-groupes.js
// Logique PURE de la composition des groupes PAR LES ÉLÈVES (kiosk).
// Transposition du mécanisme Danse « La Phrase » (tirages groupés), sans les
// cartes ni la roue : ici un groupe est une simple liste de codes anonymes.
//
// SOURCE UNIQUE : les groupes composés par les élèves au kiosk
// (nœud /acrosport/groupees, temps réel). Le professeur peut les corriger,
// en créer un à la main ou les dissoudre depuis son onglet Groupes.
//
// ⚠️ RGPD : ne manipulent que des codes personnels (numéros). La résolution
// code -> nom/photo est faite en local par acrosport-prof.js.
//
// Aucun import Firebase ici : les fonctions restent testables en console.

import {
    listenAcrosportGroupesComposes,
    getAcrosportGroupesComposesSnapshot,
    enregistrerGroupeCompose,
    supprimerGroupeCompose,
    viderGroupesComposes
} from './acrosport-firebase.js';

// Palette des groupes composés.
export const COULEURS_GROUPE = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

export const BORNES_DEFAUT = { min: 3, max: 6 };
export const BORNE_MINIMALE = 2;
export const BORNE_MAXIMALE = 8;

// Bornes du groupe composé, lues dans la config du professeur.
export function bornesGroupeCompose(config = {}) {
    const min = Math.max(BORNE_MINIMALE, Math.min(BORNE_MAXIMALE, Number(config?.groupeMin) || BORNES_DEFAUT.min));
    const max = Math.max(min, Math.min(BORNE_MAXIMALE, Number(config?.groupeMax) || BORNES_DEFAUT.max));
    return { min, max };
}

function listeDe(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return Object.values(v);
    return [];
}

function codePropre(v) {
    return String(v ?? '').trim();
}

function numeroId(id) {
    const n = Number(String(id || '').replace(/^compo-/, ''));
    return Number.isFinite(n) ? n : 0;
}

// Un groupe valide = au moins un code. Le reste est normalisé/toléré
// (listes renvoyées en objets par Firebase, timestamps en chaîne…).
export function normaliserGroupeCompose(id, groupe) {
    if (!groupe || typeof groupe !== 'object') return null;
    const codes = Array.from(new Set(listeDe(groupe.codes).map(codePropre).filter(Boolean)));
    if (!codes.length) return null;
    const numero = String(id || '').replace(/^compo-/, '');
    return {
        label: groupe.label || `Groupe ${numero || '?'}`,
        couleur: groupe.couleur || COULEURS_GROUPE[0],
        codes,
        cree: Number(groupe.cree) || Number(groupe.maj) || 0,
        maj: Number(groupe.maj) || 0,
        source: groupe.source === 'prof' ? 'prof' : 'eleve'
    };
}

export function normaliserGroupesComposes(data) {
    const base = (data && typeof data === 'object') ? data : {};
    const groupes = {};
    Object.entries(base.groupes && typeof base.groupes === 'object' ? base.groupes : {})
        .forEach(([id, g]) => {
            const propre = normaliserGroupeCompose(id, g);
            if (propre) groupes[id] = propre;
        });
    return { maj: Number(base.maj) || 0, groupes };
}

// Liste triée (ordre de composition), chaque entrée portant son `id`.
export function groupesComposesListe(data) {
    const normalises = normaliserGroupesComposes(data);
    return Object.entries(normalises.groupes)
        .map(([id, g]) => ({ id, ...g }))
        .sort((a, b) => (a.cree - b.cree) || (numeroId(a.id) - numeroId(b.id)));
}

// Le groupe composé auquel appartient un code (ou null).
export function groupeComposeDeCode(data, code) {
    const cible = codePropre(code);
    if (!cible) return null;
    return groupesComposesListe(data).find(g => g.codes.includes(cible)) || null;
}

// Tous les codes déjà engagés dans un groupe composé.
export function codesEnGroupeCompose(data) {
    return groupesComposesListe(data).flatMap(g => g.codes);
}

export function prochainIdGroupeCompose(data) {
    const ids = Object.keys(normaliserGroupesComposes(data).groupes).map(numeroId);
    return `compo-${(ids.length ? Math.max(...ids) : 0) + 1}`;
}

function prochaineCouleur(data) {
    const prises = new Set(groupesComposesListe(data).map(g => g.couleur));
    return COULEURS_GROUPE.find(c => !prises.has(c)) || COULEURS_GROUPE[0];
}

/**
 * Compose un groupe SANS l'enregistrer (validation pure).
 * @param {Object} data - état courant du nœud /acrosport/groupees
 * @param {Array<string|number>} codes - codes des élèves (le premier = soi-même)
 * @param {Object} [opts] - { min, max, label, id, couleur, source }
 * @returns {{ erreur:string } | { id:string, groupe:Object, data:Object }}
 */
export function composerGroupeCompose(data, codes, opts = {}) {
    const normalises = normaliserGroupesComposes(data);
    const { min, max } = bornesGroupeCompose(opts);
    const liste = Array.from(new Set((codes || []).map(codePropre).filter(Boolean)));

    if (!liste.length) return { erreur: 'Aucun code sélectionné.' };

    const dejaPlaces = codesEnGroupeCompose(normalises);
    const conflits = liste.filter(c => dejaPlaces.includes(c));
    if (conflits.length) {
        return { erreur: `Déjà dans un groupe : ${conflits.join(', ')}.` };
    }

    if (liste.length < min || liste.length > max) {
        return { erreur: `Un groupe doit compter entre ${min} et ${max} élèves.` };
    }

    const maintenant = Date.now();
    const id = opts.id || prochainIdGroupeCompose(normalises);
    const groupe = {
        label: opts.label || `Groupe ${numeroId(id) || liste.length}`,
        couleur: opts.couleur || prochaineCouleur(normalises),
        codes: liste,
        cree: maintenant,
        maj: maintenant,
        source: opts.source === 'prof' ? 'prof' : 'eleve'
    };

    return {
        id,
        groupe,
        data: {
            ...normalises,
            maj: maintenant,
            groupes: { ...normalises.groupes, [id]: groupe }
        }
    };
}

// Ajoute un élève à un groupe composé (ajustement professeur / filet de sécurité).
export function ajouterCodeGroupeCompose(data, id, code, opts = {}) {
    const normalises = normaliserGroupesComposes(data);
    const groupe = normalises.groupes[id];
    const cible = codePropre(code);
    if (!groupe) return { erreur: 'Groupe introuvable.' };
    if (!cible) return { erreur: 'Code vide.' };
    if (groupe.codes.includes(cible)) return { erreur: 'Ce code est déjà dans ce groupe.' };
    if (codesEnGroupeCompose(normalises).includes(cible)) {
        return { erreur: 'Ce code est déjà dans un autre groupe.' };
    }
    const { max } = bornesGroupeCompose(opts);
    if (groupe.codes.length >= max) return { erreur: `Le groupe est complet (${max} élèves).` };

    const maj = { ...groupe, codes: groupe.codes.concat([cible]), maj: Date.now() };
    return {
        data: { ...normalises, maj: Date.now(), groupes: { ...normalises.groupes, [id]: maj } },
        groupe: { id, ...maj }
    };
}

// Retire un élève d'un groupe composé ; groupe vide -> groupe supprimé.
export function retirerCodeGroupeCompose(data, id, code) {
    const normalises = normaliserGroupesComposes(data);
    const groupe = normalises.groupes[id];
    const cible = codePropre(code);
    if (!groupe || !cible) return normalises;

    const codes = groupe.codes.filter(c => c !== cible);
    const groupes = { ...normalises.groupes };
    if (!codes.length) delete groupes[id];
    else groupes[id] = { ...groupe, codes, maj: Date.now() };

    return { ...normalises, maj: Date.now(), groupes };
}

// ============================================================
// FORMAT D'AFFICHAGE (prof, live, TV)
// ============================================================
// Le professeur affiche des CARTES ÉLÈVES : les groupes composés sont rendus
// avec les `codes` anonymes que la couche d'affichage résout en nom/photo
// EN LOCAL (jamais dans Firebase).
export function groupesComposesAffichage(data) {
    return groupesComposesListe(data).map(g => ({
        id: g.id,
        nom: g.label,
        couleur: g.couleur,
        source: 'eleves',
        membres: g.codes.map(code => ({ code }))
    }));
}

// ============================================================
// ACCÈS FIREBASE (kiosk + prof)
// ============================================================
export const listenGroupesComposes = listenAcrosportGroupesComposes;
export const lireGroupesComposes = async (classe) => normaliserGroupesComposes(
    await getAcrosportGroupesComposesSnapshot(classe)
);

export async function enregistrerGroupeComposeClasse(classe, id, groupe) {
    await enregistrerGroupeCompose(classe, id, groupe);
    return groupe;
}

export async function dissoudreGroupeCompose(classe, id) {
    await supprimerGroupeCompose(classe, id);
}

export async function viderGroupesComposesClasse(classe) {
    await viderGroupesComposes(classe);
}


