// src/js/modules/cross-training/cross-training-firebase.js
// Communication Firebase du module « Cross Training – Contrats ».
//
// ⚠️ RGPD : jamais de nom, prénom, photo ni identifiant réel d'élève dans
// Firebase. Seul un CODE ANONYME circule (numéro personnel). La configuration
// (mouvements, niveaux, NO REP) est non personnelle.

import { getEtab } from '../../core/firebase-service.js';
import { db, ref, onValue, push, set, update, remove } from '../../core/firebase-service.js';
import { normaliserConfigContrats } from './cross-training-config.js';

function getBasePath(classe) {
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    return `${getEtab()}/profs/${profCode}/${classe}/cross-training`;
}

export function getConfigPath(classe) {
    return `${getBasePath(classe)}/config`;
}

export function getEvaluationsPath(classe) {
    return `${getBasePath(classe)}/evaluations`;
}

// ============================================================
// CONFIGURATION (non personnelle)
// ============================================================
// La config lue est NORMALISÉE : kiosk, panneau prof, Live et TV voient donc
// exactement la même maquette, même si la classe a été configurée avec une
// version antérieure du module.
export function listenContratsConfig(classe, callback) {
    return onValue(ref(db, getConfigPath(classe)), (snap) => callback(normaliserConfigContrats(snap.val() || {})));
}

export function getContratsConfigSnapshot(classe) {
    return new Promise((resolve) => {
        onValue(ref(db, getConfigPath(classe)), (snap) => {
            const data = snap.val() || null;
            resolve(data ? normaliserConfigContrats(data) : null);
        }, { onlyOnce: true });
    });
}

export function setContratsConfig(classe, configData) {
    return set(ref(db, getConfigPath(classe)), configData);
}

// ============================================================
// ÉVALUATIONS (relais kiosk -> prof, anonymisées par un code)
// ============================================================
export function listenContratsEvaluations(classe, callback) {
    return onValue(ref(db, getEvaluationsPath(classe)), (snap) => callback(snap.val() || {}));
}

// Écriture d'une évaluation.
//
// `id` est la clé d'IDEMPOTENCE du transport « deux vitesses » : le kiosk
// génère un identifiant, l'écrit tel quel dans Firebase ET dans le QR code de
// secours. Si le téléphone « veilleur » rejoue une évaluation que Firebase
// avait déjà reçue (ou si le même QR est scanné deux fois), on réécrit le
// MÊME nœud : aucun doublon dans la progression de l'élève.
export function addContratsEvaluation(classe, data) {
    const clesAutorisees = ['id', 'code', 'role', 'contrat', 'niveau', 'rang', 'mouvements', 'totalNiveaux', 'reps', 'norep', 'temps', 'juge', 'prepa', 'D1', 'D2', 'D3', 'note', 'statut', 'valide', 'valideParProf', 'seance', 'timestamp'];
    const sanitized = {};
    clesAutorisees.forEach(k => {
        if (data[k] !== undefined) sanitized[k] = data[k];
    });

    if (sanitized.id) {
        return set(ref(db, `${getEvaluationsPath(classe)}/${sanitized.id}`), sanitized);
    }
    return push(ref(db, getEvaluationsPath(classe)), sanitized);
}

// ============================================================
// DÉCISION DU PROFESSEUR SUR UNE ÉVALUATION
// ============================================================
//   - ✅ Valider   -> `valideParProf: true`  (confirme l'auto-évaluation) ;
//   - ❌ Invalider -> `valideParProf: false` (le niveau ne compte plus) ;
//   - 🗑 Supprimer -> le nœud est retiré (saisie erronée).
// Une évaluation réussie compte immédiatement (`valideParProf` absent) : seule
// une invalidation explicite la retire de la progression.
export function setDecisionContratsEvaluation(classe, cle, valideParProf) {
    if (!cle) return Promise.resolve();
    return update(ref(db, `${getEvaluationsPath(classe)}/${cle}`), { valideParProf });
}

export function supprimerContratsEvaluation(classe, cle) {
    if (!cle) return Promise.resolve();
    return remove(ref(db, `${getEvaluationsPath(classe)}/${cle}`));
}
