// src/js/modules/acrosport/acrosport-firebase.js
// Communication Firebase du module « Acrosport ».
//
// ⚠️ RGPD :
//   - Jamais de nom, prénom, date de naissance, photo, sexe ni identifiant réel.
//   - Seul un CODE ANONYME (codeAutoEval) circule, ainsi que des identifiants
//     de groupe (groupeId) non nominatifs.
//   - La correspondance code -> élève est résolue UNIQUEMENT en local.

import { getEtab } from '../../core/firebase-service.js';
import { db, ref, onValue, push, set, update, remove } from '../../core/firebase-service.js';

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

// Nœud DÉDIÉ à la composition des groupes par les élèves (kiosk).
// Il est volontairement SÉPARÉ de `config` : « Transmettre » réécrit `config`
// en entier (set), ce qui effacerait les groupes composés en direct.
export function getGroupesComposesPath(classe) {
    return `${getBasePath(classe)}/groupees`;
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

// ============================================================
// GROUPES COMPOSÉS PAR LES ÉLÈVES (kiosk, temps réel)
// ============================================================
// Structure (anonyme) :
//   <...>/acrosport/groupees
//     maj: 1700000000000
//     groupes:
//       compo-1: { label:'Groupe 1', couleur:'#22c55e',
//                  codes:['1234','5678','9012'], cree, maj, source:'eleve' }
// ⚠️ Seuls des CODES circulent : aucun nom, prénom, photo ni sexe.
export function listenAcrosportGroupesComposes(classe, callback) {
    return onValue(ref(db, getGroupesComposesPath(classe)), (snap) => callback(snap.val() || {}));
}

export function getAcrosportGroupesComposesSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getGroupesComposesPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

// Écriture CIBLÉE : seul le groupe visé est touché (`update` multi-chemins),
// jamais le nœud entier. Deux tablettes peuvent donc composer en parallèle
// sans qu'une composition écrase l'autre.
export function enregistrerGroupeCompose(classe, id, groupe) {
    const clesAutorisees = ['label', 'couleur', 'codes', 'cree', 'maj', 'source'];
    const sanitized = {};
    clesAutorisees.forEach(k => {
        if (groupe[k] !== undefined) sanitized[k] = groupe[k];
    });
    return update(ref(db, getGroupesComposesPath(classe)), {
        maj: Date.now(),
        [`groupes/${id}`]: sanitized
    });
}

// `null` sur un chemin d'un `update` = suppression de ce seul enfant.
export function supprimerGroupeCompose(classe, id) {
    return update(ref(db, getGroupesComposesPath(classe)), {
        maj: Date.now(),
        [`groupes/${id}`]: null
    });
}

export function viderGroupesComposes(classe) {
    return remove(ref(db, getGroupesComposesPath(classe)));
}

