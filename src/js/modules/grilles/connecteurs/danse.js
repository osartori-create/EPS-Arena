// src/js/modules/grilles/connecteurs/danse.js
// Connecteur : remplit automatiquement les critères de la grille Danse.
// Les tentatives sont anonymes (code personnel), la résolution code -> élève
// se fait en local à partir de l'administration des élèves.

import { getEtab } from '../../../core/firebase-service.js';
import { db, ref, onValue } from '../../../core/firebase-service.js';
import { getExistingEleves } from '../../../services/admin-service.js';
import { contratAtteint } from '../../danse/danse-core.js';

function contratsDanseur(config) {
    const role = (config?.roles || []).find(r => r && r.id === 'danseur');
    return (role?.contrats || []).filter(c => c && c.id);
}

function codeDeLEleve(classe, eleveId) {
    const eleves = getExistingEleves(classe) || [];
    const eleve = eleves.find(e => String(e.id) === String(eleveId));
    if (!eleve || eleve.codeAutoEval === undefined || eleve.codeAutoEval === null) return null;
    return String(eleve.codeAutoEval);
}

/**
 * Calcule les niveaux automatiques d'un élève en Danse.
 * @param {string} classe
 * @param {string} eleveId
 * @param {Object} config - Config Firebase Danse
 * @param {Object} options - { niveau: 'C3' | 'C4' }
 * @returns {Promise<Object>} { [cle]: niveau 1..4 }
 */
export function calculerNiveauxDanse(classe, eleveId, config, options = {}) {
    return new Promise((resolve) => {
        const code = codeDeLEleve(classe, eleveId);
        if (!code) {
            console.log(`[Danse] Code personnel absent pour l'élève ${eleveId}`);
            resolve({});
            return;
        }

        const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
        const path = `${getEtab()}/profs/${profCode}/${classe}/danse/tentatives`;

        onValue(ref(db, path), (snap) => {
            const toutes = snap.val() || {};
            const mesTentatives = Object.entries(toutes)
                .map(([cle, t]) => ({ cle, ...t }))
                .filter(t => t && t.code !== undefined && String(t.code) === code);

            resolve(analyserTentatives(mesTentatives, contratsDanseur(config), config, options));
        }, { onlyOnce: true });
    });
}

function analyserTentatives(tentatives, contrats, config, options = {}) {
    const result = {};
    if (!tentatives.length) return result;

    const verrou = !!config?.validationProfRequise;
    const evaluees = tentatives.filter(t => t.valide && (!verrou || t.valideParProf === true));
    const reference = evaluees.length ? evaluees : tentatives;

    const maxExec = Math.max(...reference.map(t => Number(t.execution) || 1));
    const maxInterp = Math.max(...reference.map(t => Number(t.interpretation) || 1));
    const meilleurScore = Math.max(...reference.map(t => Number(t.scoreParlant) || 11));
    const badge = contratAtteint(evaluees, contrats);

    // Niveau global 1..4 : moyenne des deux axes, arrondie au supérieur.
    const global = Math.max(1, Math.min(4, Math.round((maxExec + maxInterp) / 2)));
    // Niveau contrat : 15 contrats ramenés sur 1..4.
    const niveauContrat = badge ? Math.max(1, Math.min(4, Math.ceil((badge.index + 1) / 4))) : 1;

    result['danse'] = global;
    result['danse_execution'] = Math.max(1, Math.min(4, maxExec));
    result['danse_interpretation'] = Math.max(1, Math.min(4, maxInterp));
    result['danse_contrat'] = niveauContrat;
    result['danse_score'] = meilleurScore;
    if (badge) result['danse_badge'] = `${badge.label}${badge.suffixe}`;

    console.log(`[Danse] ${tentatives.length} tentative(s) — exec ${maxExec}, interp ${maxInterp}, score ${meilleurScore}, badge ${badge ? badge.label : 'aucun'} (niveau grille ${options.niveau || '—'})`);
    return result;
}
