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
import { db, ref, onValue, push, set, update } from '../../core/firebase-service.js';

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
        'code', 'juge', 'contrat', 'notes', 'exigences', 'execution', 'interpretation',
        'scoreParlant', 'valide', 'manques', 'profil', 'conseil', 'passage',
        'seance', 'timestamp', 'valideParProf', 'carte', 'cartes', 'organisation', 'groupe'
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
// TRANSMISSION DE L'ACTIVITÉ (le kiosk élève lit `config.activite`)
// ============================================================
export function publierActiviteDanse(classe) {
    return set(ref(db, `${getBaseProf()}/${classe}/config`), { activite: 'danse' });
}

export function publierClassesActives(classe) {
    return set(ref(db, `${getBaseProf()}/active_classes/${classe}`), true);
}
