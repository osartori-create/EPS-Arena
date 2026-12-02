// src/js/modules/escalade/escalade-cordees.js
// Logique PURE de la composition des CORDÉES par les élèves (kiosk).
// Transposition du mécanisme Acrosport « groupes composés », sans les figures :
// une cordée est une simple liste de codes anonymes (2 à 4 grimpeurs).
//
// SOURCE UNIQUE : les cordées composées par les élèves au kiosk
// (nœud /escalade/groupees, temps réel). Le professeur peut les corriger, y
// ajouter/retirer un élève ou les dissoudre depuis son onglet Cordées.
//
// Aucun RÔLE n'est géré ici : grimpeur / assureur / contre-assureur tournent
// naturellement au fil des montées. L'ordre des codes n'a donc aucune
// signification fonctionnelle.
//
// ⚠️ RGPD : ne manipulent que des codes personnels (numéros). La résolution
// code -> nom est faite en local par escalade-prof.js.
//
// Aucun import DOM ici : les fonctions restent testables en console / Node.

import {
    listenEscaladeCordees,
    getEscaladeCordeesSnapshot,
    enregistrerCordee,
    supprimerCordee,
    viderCordees
} from './escalade-cordees-firebase.js';

// Palette des cordées composées.
export const COULEURS_CORDEE = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

// Une cordée d'escalade compte 2 à 4 grimpeurs (au-delà, la rotation des rôles
// et le temps de pratique sur chaque voie deviennent ingérables).
export const BORNES_CORDEE = { min: 2, max: 4 };

function listeDe(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return Object.values(v);
    return [];
}

function codePropre(v) {
    return String(v ?? '').trim();
}

function numeroId(id) {
    const n = Number(String(id || '').replace(/^corde-/, ''));
    return Number.isFinite(n) ? n : 0;
}

// Une cordée valide = au moins un code. Le reste est normalisé/toléré
// (listes renvoyées en objets par Firebase, timestamps en chaîne…).
export function normaliserCordee(id, cordee) {
    if (!cordee || typeof cordee !== 'object') return null;
    const codes = Array.from(new Set(listeDe(cordee.codes).map(codePropre).filter(Boolean)));
    if (!codes.length) return null;
    const numero = String(id || '').replace(/^corde-/, '');
    return {
        label: cordee.label || `Cordée ${numero || '?'}`,
        couleur: cordee.couleur || COULEURS_CORDEE[0],
        codes,
        cree: Number(cordee.cree) || Number(cordee.maj) || 0,
        maj: Number(cordee.maj) || 0,
        source: cordee.source === 'prof' ? 'prof' : 'eleve'
    };
}

export function normaliserCordees(data) {
    const base = (data && typeof data === 'object') ? data : {};
    const groupes = {};
    Object.entries(base.groupes && typeof base.groupes === 'object' ? base.groupes : {})
        .forEach(([id, g]) => {
            const propre = normaliserCordee(id, g);
            if (propre) groupes[id] = propre;
        });
    return { maj: Number(base.maj) || 0, groupes };
}

// Liste triée (ordre de composition), chaque entrée portant son `id`.
export function cordeesListe(data) {
    const normalises = normaliserCordees(data);
    return Object.entries(normalises.groupes)
        .map(([id, g]) => ({ id, ...g }))
        .sort((a, b) => (a.cree - b.cree) || (numeroId(a.id) - numeroId(b.id)));
}

// La cordée à laquelle appartient un code (ou null).
export function cordeeDeCode(data, code) {
    const cible = codePropre(code);
    if (!cible) return null;
    return cordeesListe(data).find(g => g.codes.includes(cible)) || null;
}

// Tous les codes déjà engagés dans une cordée.
export function codesEnCordee(data) {
    return cordeesListe(data).flatMap(g => g.codes);
}

export function prochainIdCordee(data) {
    const ids = Object.keys(normaliserCordees(data).groupes).map(numeroId);
    return `corde-${(ids.length ? Math.max(...ids) : 0) + 1}`;
}

function prochaineCouleur(data) {
    const prises = new Set(cordeesListe(data).map(g => g.couleur));
    return COULEURS_CORDEE.find(c => !prises.has(c)) || COULEURS_CORDEE[0];
}

// Bornes de la cordée (2 à 4), surchargeables pour les tests / cas particuliers.
export function bornesCordee(opts = {}) {
    const min = Number(opts.min) || BORNES_CORDEE.min;
    const max = Math.max(min, Number(opts.max) || BORNES_CORDEE.max);
    return { min, max };
}

/**
 * Compose une cordée SANS l'enregistrer (validation pure).
 * @param {Object} data - état courant du nœud /escalade/groupees
 * @param {Array<string|number>} codes - codes des élèves (le premier = soi-même)
 * @param {Object} [opts] - { min, max, label, id, couleur, source }
 *        `id` = cordée à MODIFIER (les codes de cette cordée ne sont plus des conflits).
 * @returns {{ erreur:string } | { id:string, cordee:Object, data:Object }}
 */
export function composerCordee(data, codes, opts = {}) {
    const normalises = normaliserCordees(data);
    const { min, max } = bornesCordee(opts);
    const liste = Array.from(new Set((codes || []).map(codePropre).filter(Boolean)));

    if (!liste.length) return { erreur: 'Aucun code sélectionné.' };

    // `opts.id` = on MODIFIE une cordée existante (bouton « ✏️ Ma cordée » du
    // kiosk) : les codes déjà présents dans CETTE cordée ne sont pas des conflits.
    const existante = opts.id ? (normalises.groupes[opts.id] || null) : null;
    const dejaPlaces = codesEnCordee(normalises)
        .filter(c => !(existante && existante.codes.includes(c)));
    const conflits = liste.filter(c => dejaPlaces.includes(c));
    if (conflits.length) {
        return { erreur: `Déjà dans une cordée : ${conflits.join(', ')}.` };
    }

    if (liste.length < min || liste.length > max) {
        return { erreur: `Une cordée doit compter entre ${min} et ${max} grimpeurs.` };
    }

    const maintenant = Date.now();
    const id = opts.id || prochainIdCordee(normalises);
    const cordee = {
        label: opts.label || (existante && existante.label) || `Cordée ${numeroId(id) || liste.length}`,
        couleur: opts.couleur || (existante && existante.couleur) || prochaineCouleur(normalises),
        codes: liste,
        cree: (existante && existante.cree) || maintenant,
        maj: maintenant,
        source: opts.source === 'prof' ? 'prof' : 'eleve'
    };

    return {
        id,
        cordee,
        data: {
            ...normalises,
            maj: maintenant,
            groupes: { ...normalises.groupes, [id]: cordee }
        }
    };
}

// Ajoute un élève à une cordée (ajustement professeur / filet de sécurité).
export function ajouterCodeCordee(data, id, code, opts = {}) {
    const normalises = normaliserCordees(data);
    const cordee = normalises.groupes[id];
    const cible = codePropre(code);
    if (!cordee) return { erreur: 'Cordée introuvable.' };
    if (!cible) return { erreur: 'Code vide.' };
    if (cordee.codes.includes(cible)) return { erreur: 'Ce code est déjà dans cette cordée.' };
    if (codesEnCordee(normalises).includes(cible)) {
        return { erreur: 'Ce code est déjà dans une autre cordée.' };
    }
    const { max } = bornesCordee(opts);
    if (cordee.codes.length >= max) return { erreur: `La cordée est complète (${max} grimpeurs).` };

    const maj = { ...cordee, codes: cordee.codes.concat([cible]), maj: Date.now() };
    return {
        data: { ...normalises, maj: Date.now(), groupes: { ...normalises.groupes, [id]: maj } },
        cordee: { id, ...maj }
    };
}

// Retire un élève d'une cordée ; cordée vide -> cordée supprimée.
export function retirerCodeCordee(data, id, code) {
    const normalises = normaliserCordees(data);
    const cordee = normalises.groupes[id];
    const cible = codePropre(code);
    if (!cordee || !cible) return normalises;

    const codes = cordee.codes.filter(c => c !== cible);
    const groupes = { ...normalises.groupes };
    if (!codes.length) delete groupes[id];
    else groupes[id] = { ...cordee, codes, maj: Date.now() };

    return { ...normalises, maj: Date.now(), groupes };
}

// ============================================================
// FORMAT D'AFFICHAGE (prof, live, TV)
// ============================================================
// Le professeur affiche des CARTES ÉLÈVES : les cordées sont rendues avec les
// `codes` anonymes que la couche d'affichage résout en nom/photo EN LOCAL
// (jamais dans Firebase).
export function cordeesAffichage(data) {
    return cordeesListe(data).map(g => ({
        id: g.id,
        nom: g.label,
        couleur: g.couleur,
        source: 'eleves',
        membres: g.codes.map(code => ({ code }))
    }));
}

// ============================================================
// LECTURE D'UNE MONTÉE (compatibilité historique)
// ============================================================
// Une montée porte désormais le code personnel de l'élève (`montee.code`).
// Les montées antérieures ne portaient que `groupe` + `role` (format « A1 ») :
// on retombe alors sur la concaténation historique.
export function codeMontee(montee) {
    const code = codePropre(montee && montee.code);
    if (code) return code;
    const groupe = codePropre(montee && montee.groupe);
    const role = montee && montee.role !== undefined && montee.role !== null ? String(montee.role) : '';
    return `${groupe}${role}`;
}

// ============================================================
// ACCÈS FIREBASE (kiosk + prof)
// ============================================================
export const listenCordees = listenEscaladeCordees;
export const lireCordees = async (classe) => normaliserCordees(
    await getEscaladeCordeesSnapshot(classe)
);

export async function enregistrerCordeeClasse(classe, id, cordee) {
    await enregistrerCordee(classe, id, cordee);
    return cordee;
}

export async function dissoudreCordee(classe, id) {
    await supprimerCordee(classe, id);
}

export async function viderCordeesClasse(classe) {
    await viderCordees(classe);
}
