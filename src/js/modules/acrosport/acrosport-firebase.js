// src/js/modules/acrosport/acrosport-firebase.js
// Communication Firebase du module « Acrosport ».
//
// ⚠️ RGPD :
//   - Jamais de nom, prénom, date de naissance, photo, sexe ni identifiant réel.
//   - Seul un CODE ANONYME (codeAutoEval) circule, ainsi que des identifiants
//     de groupe (groupeId) non nominatifs.
//   - La correspondance code -> élève est résolue UNIQUEMENT en local.

import { getEtab } from '../../core/firebase-service.js';
import { db, ref, onValue, push, set } from '../../core/firebase-service.js';

function getBasePath(classe) {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}/${classe}/acrosport`;
}

export function getConfigPath(classe) {
    return `${getBasePath(classe)}/config`;
}

export function getPerformancesPath(classe) {
    return `${getBasePath(classe)}/performances`;
}

// ============================================================
// CONFIGURATION (non personnelle)
// ============================================================
export function listenAcrosportConfig(classe, callback) {
    return onValue(ref(db, getConfigPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getAcrosportConfigSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getConfigPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

export function setAcrosportConfig(classe, configData) {
    return set(ref(db, getConfigPath(classe)), configData);
}

// ============================================================
// PERFORMANCES (relais kiosk/prof, anonymisées)
// ============================================================
export function listenAcrosportPerformances(classe, callback) {
    return onValue(ref(db, getPerformancesPath(classe)), (snap) => callback(snap.val() || {}));
}

export function addAcrosportPerformance(classe, data) {
    const clesAutorisees = [
        'groupeId', 'code', 'palier', 'valide', 'enchainement', 'rubrique',
        'manques', 'timestamp', 'seance', 'source'
    ];
    const sanitized = {};
    clesAutorisees.forEach(k => {
        if (data[k] !== undefined) sanitized[k] = data[k];
    });
    return push(ref(db, getPerformancesPath(classe)), sanitized);
}
