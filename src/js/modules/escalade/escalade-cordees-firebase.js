// src/js/modules/escalade/escalade-cordees-firebase.js
// Communication Firebase des CORDÉES d'escalade composées PAR LES ÉLÈVES (kiosk).
//
// ⚠️ RGPD :
//   - Jamais de nom, prénom, date de naissance, photo, sexe ni identifiant réel.
//   - Seul un CODE PERSONNEL anonyme (codeAutoEval) circule, ainsi qu'un
//     identifiant de cordée non nominatif (`corde-1`, `corde-2`…).
//   - La correspondance code -> élève est résolue UNIQUEMENT en local (prof).

import { getEtab } from '../../core/firebase-service.js';
import { db, ref, onValue, update, remove } from '../../core/firebase-service.js';

function getBasePath(classe) {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}/${classe}/escalade`;
}

// Nœud DÉDIÉ à la composition des cordées par les élèves (kiosk).
// Il est volontairement SÉPARÉ de `config` : « Transmettre » réécrit `config`
// en entier (set), ce qui effacerait les cordées composées en direct.
export function getCordeesPath(classe) {
    return `${getBasePath(classe)}/groupees`;
}

// ============================================================
// CORDÉES COMPOSÉES PAR LES ÉLÈVES (kiosk, temps réel)
// ============================================================
// Structure (anonyme) :
//   <...>/escalade/groupees
//     maj: 1700000000000
//     groupes:
//       corde-1: { label:'Cordée 1', couleur:'#22c55e',
//                  codes:['1234','5678'], cree, maj, source:'eleve' }
// ⚠️ Seuls des CODES circulent : aucun nom, prénom, photo ni sexe.
export function listenEscaladeCordees(classe, callback, onErreur) {
    // Le 3e argument est le callback d'erreur Firebase : sans lui, une lecture
    // refusée/hors ligne laisserait le kiosk bloqué sur « Chargement… ».
    return onValue(
        ref(db, getCordeesPath(classe)),
        (snap) => callback(snap.val() || {}),
        (err) => {
            console.warn('[escalade] Cordées illisibles :', err && err.message ? err.message : err);
            if (typeof onErreur === 'function') onErreur(err);
        }
    );
}

export function getEscaladeCordeesSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getCordeesPath(classe)), (snap) => resolve(snap.val() || null), { onlyOnce: true });
    });
}

// Écriture CIBLÉE : seule la cordée visée est touchée (`update` multi-chemins),
// jamais le nœud entier. Deux tablettes peuvent donc composer en parallèle
// sans qu'une composition écrase l'autre.
export function enregistrerCordee(classe, id, cordee) {
    const clesAutorisees = ['label', 'couleur', 'codes', 'cree', 'maj', 'source'];
    const sanitized = {};
    clesAutorisees.forEach(k => {
        if (cordee[k] !== undefined) sanitized[k] = cordee[k];
    });
    return update(ref(db, getCordeesPath(classe)), {
        maj: Date.now(),
        [`groupes/${id}`]: sanitized
    });
}

// `null` sur un chemin d'un `update` = suppression de ce seul enfant.
export function supprimerCordee(classe, id) {
    return update(ref(db, getCordeesPath(classe)), {
        maj: Date.now(),
        [`groupes/${id}`]: null
    });
}

export function viderCordees(classe) {
    return remove(ref(db, getCordeesPath(classe)));
}
