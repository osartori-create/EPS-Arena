// src/js/modules/danse/danse-firebase.js
// Communication Firebase du module Danse « La Phrase ».
//
// ⚠️ RGPD :
//   - Jamais de nom, prénom, date de naissance, photo, sexe ni identifiant
//     réel d'élève dans Firebase.
//   - Seul un CODE ANONYME circule (codeAutoEval, numéro personnel).
//   - La correspondance code -> nom est résolue UNIQUEMENT en local.
//   - La configuration (contrats, tirages) est NON personnelle.

import { getEtab } from '../../core/firebase-service.js';
import { db, ref, onValue, push, set, update, remove } from '../../core/firebase-service.js';

function getBaseProf() {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}`;
}

function getBasePath(classe) {
    return `${getBaseProf()}/${classe}/danse`;
}

export function getConfigPath(classe) {
    return `${getBasePath(classe)}/config`;
}

export function getTentativesPath(classe) {
    return `${getBasePath(classe)}/tentatives`;
}

export function getTiragesPath(classe) {
    return `${getBasePath(classe)}/tirages`;
}

export function getAutoevalsPath(classe) {
    return `${getBasePath(classe)}/autoevals`;
}

// ============================================================
// CONFIGURATION (non personnelle)
// ============================================================
export function listenDanseConfig(classe, callback) {
    return onValue(ref(db, getConfigPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getDanseConfigSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getConfigPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

export function setDanseConfig(classe, configData) {
    return set(ref(db, getConfigPath(classe)), configData);
}

// ============================================================
// TENTATIVES (relais kiosk -> prof, anonymisées par un code)
// ============================================================
export function listenDanseTentatives(classe, callback) {
    return onValue(ref(db, getTentativesPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getDanseTentativesSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getTentativesPath(classe)), (snap) => resolve(snap.val() || {}), { onlyOnce: true });
    });
}

export function addDanseTentative(classe, data) {
    const clesAutorisees = [
        'code', 'juge', 'contrat', 'contratAnnonce', 'decision', 'notes', 'exigences',
        'execution', 'interpretation', 'scoreParlant', 'valide', 'manques', 'profil',
        'conseil', 'passage', 'seance', 'timestamp', 'valideParProf', 'carte', 'cartes',
        'organisation', 'groupe'
    ];
    const sanitized = {};
    clesAutorisees.forEach(k => {
        if (data[k] !== undefined) sanitized[k] = data[k];
    });
    return push(ref(db, getTentativesPath(classe)), sanitized);
}

// Validation professeur (mode « verrou prof »).
export function validerTentativeDanse(classe, tentativeKey, valideParProf = true) {
    return update(ref(db, `${getTentativesPath(classe)}/${tentativeKey}`), { valideParProf });
}

// ============================================================
// AUTO-ÉVALUATIONS (niveau officiel, anonyme : code + séance)
// ============================================================
// `autoevals/<code>/<seance> = { moi, groupe, source, seance, timestamp }`.
// L'élève écrit (`source: 'eleve'`), le juge confirme ou ajuste le même nœud
// (`source: 'juge'`). Aucune donnée nominative : `moi` est un identifiant de
// contrat, `groupe` aussi.
export function listenDanseAutoevals(classe, callback) {
    return onValue(ref(db, getAutoevalsPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getDanseAutoevalsSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getAutoevalsPath(classe)), (snap) => resolve(snap.val() || {}), { onlyOnce: true });
    });
}

/**
 * Écrit l'auto-évaluation d'une séance. Le timestamp est posé ici : le dernier
 * écrivain (élève puis juge) devient la version courante de la séance.
 * @param {string} classe
 * @param {string|number} code - code personnel anonyme
 * @param {number} seance
 * @param {{moi:string, groupe?:string|null, source?:'eleve'|'juge'}} data
 */
export function setDanseAutoeval(classe, code, seance, data = {}) {
    const codePropre = String(code ?? '').trim();
    const moi = String(data.moi ?? '').trim();
    if (!codePropre) return Promise.reject(new Error('Code danseur manquant.'));
    if (!moi) return Promise.reject(new Error('Contrat manquant.'));

    const numero = Math.max(1, parseInt(seance, 10) || 1);
    const entree = {
        moi,
        source: data.source === 'juge' ? 'juge' : 'eleve',
        groupe: data.groupe ? String(data.groupe) : null,
        seance: numero,
        timestamp: Date.now()
    };
    return set(ref(db, `${getAutoevalsPath(classe)}/${codePropre}/${numero}`), entree);
}

// ============================================================
// TIRAGES DE LA SÉANCE (groupes de passage + héritage individuel)
// ============================================================
export function listenDanseTirages(classe, callback) {
    return onValue(ref(db, getTiragesPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getDanseTiragesSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getTiragesPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

export function setDanseTirages(classe, tirages) {
    return set(ref(db, getTiragesPath(classe)), tirages);
}

// ============================================================
// ÉCRITURE CIBLÉE DES TIRAGES (groupes / cartes individuelles)
// ============================================================
// Contrepartie de `setDanseTirages` (nœud entier). `patch` ne contient que les
// clés modifiées : `groupes/<id>`, `cartes/<code>`, `seance`, `maj`. Deux iPads
// composent ainsi en parallèle sans qu'une écriture écrase l'autre (même
// discipline que l'acrosport). `null` sur un chemin = suppression de l'enfant.
export function majTiragesCible(classe, patch) {
    return update(ref(db, getTiragesPath(classe)), patch);
}

// ============================================================
// TRANSMISSION DE L'ACTIVITÉ (le kiosk élève lit `config.activite`)
// ============================================================
export function publierActiviteDanse(classe) {
    return set(ref(db, `${getBaseProf()}/${classe}/config`), { activite: 'danse' });
}

export function publierClassesActives(classe) {
    return set(ref(db, `${getBaseProf()}/active_classes/${classe}`), true);
}

// ============================================================
// MUSIQUES (boîte à musiques : URL YouTube déposées par les groupes)
// ============================================================
// Non personnel : une URL YouTube + le label du groupe. Aucun nom ni code élève.
export function getMusiquesPath(classe) {
    return `${getBasePath(classe)}/musiques`;
}

export function listenDanseMusiques(classe, callback) {
    return onValue(ref(db, getMusiquesPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getDanseMusiquesSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getMusiquesPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

/**
 * Dépose une musique. L'URL doit déjà être normalisée/validée par le kiosk
 * (normaliserUrlYoutube dans danse-core.js) : on ne stocke qu'une chaîne propre
 * et le label du groupe, avec un horodatage.
 */
export function addDanseMusique(classe, data) {
    const url = String(data?.url ?? '').trim();
    const groupe = String(data?.groupe ?? '').trim();
    if (!url) return Promise.reject(new Error('URL manquante.'));
    return push(ref(db, getMusiquesPath(classe)), {
        url,
        groupe,
        timestamp: Date.now()
    });
}

export function supprimerDanseMusique(classe, key) {
    return remove(ref(db, `${getMusiquesPath(classe)}/${key}`));
}
