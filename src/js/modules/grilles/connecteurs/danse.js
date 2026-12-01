// src/js/modules/grilles/connecteurs/danse.js
// Connecteur : remplit automatiquement les critères de la grille Danse.
// Les tentatives et les auto-évaluations sont anonymes (code personnel), la
// résolution code -> élève se fait en local à partir de l'administration.
// La progression (`danse_contrat`, `danse_badge`) vient du niveau OFFICIEL
// (auto-évaluation de l'élève, ajustée par le juge) ; les axes et le score
// restent issus de la grille d'observation.

import { getEtab } from '../../../core/firebase-service.js';
import { db, ref, onValue } from '../../../core/firebase-service.js';
import { getExistingEleves } from '../../../services/admin-service.js';
import { contratAtteint, niveauOfficiel, libelleContrat } from '../../danse/danse-core.js';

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
        const base = `${getEtab()}/profs/${profCode}/${classe}/danse`;

        let tentatives = {};
        let autoevals = {};
        let recuTentatives = false;
        let recuAutoevals = false;

        const essayer = () => {
            if (!recuTentatives || !recuAutoevals) return;
            const mesTentatives = Object.entries(tentatives)
                .map(([cle, t]) => ({ cle, ...t }))
                .filter(t => t && t.code !== undefined && String(t.code) === code);
            resolve(analyserTentatives(mesTentatives, autoevals, code, contratsDanseur(config), config, options));
        };

        onValue(ref(db, `${base}/tentatives`), (snap) => {
            tentatives = snap.val() || {};
            recuTentatives = true;
            essayer();
        }, { onlyOnce: true });

        onValue(ref(db, `${base}/autoevals`), (snap) => {
            autoevals = snap.val() || {};
            recuAutoevals = true;
            essayer();
        }, { onlyOnce: true });
    });
}

function analyserTentatives(tentatives, autoevals, code, contrats, config, options = {}) {
    const result = {};
    const verrou = !!config?.validationProfRequise;
    const evaluees = (tentatives || []).filter(t => t.valide && (!verrou || t.valideParProf === true));
    const reference = evaluees.length ? evaluees : (tentatives || []);

    // Niveau OFFICIEL : l'auto-évaluation de l'élève (ajustée par le juge).
    const niveau = niveauOfficiel(autoevals, code, contrats);

    if (reference.length) {
        const maxExec = Math.max(...reference.map(t => Number(t.execution) || 1));
        const maxInterp = Math.max(...reference.map(t => Number(t.interpretation) || 1));
        const meilleurScore = Math.max(...reference.map(t => Number(t.scoreParlant) || 11));

        // Niveau global 1..4 : moyenne des deux axes, arrondie au supérieur.
        const global = Math.max(1, Math.min(4, Math.round((maxExec + maxInterp) / 2)));

        result['danse'] = global;
        result['danse_execution'] = Math.max(1, Math.min(4, maxExec));
        result['danse_interpretation'] = Math.max(1, Math.min(4, maxInterp));
        result['danse_score'] = meilleurScore;
    }

    // Repli : contrat validé au score du juge, si aucune auto-évaluation.
    const badge = contratAtteint(evaluees, contrats);
    const progression = niveau ? niveau.contrat : (badge ? badge.contrat : null);
    const rangProgression = niveau ? niveau.index : (badge ? badge.index : -1);

    if (progression) {
        // 15 contrats ramenés sur 1..4.
        result['danse_contrat'] = Math.max(1, Math.min(4, Math.ceil((rangProgression + 1) / 4)));
        result['danse_badge'] = libelleContrat(progression);
    }

    if (!Object.keys(result).length) return result;
    if (result['danse'] === undefined) result['danse'] = result['danse_contrat'] || 1;

    console.log(`[Danse] ${reference.length} observation(s) — exec ${result['danse_execution'] || '—'}, interp ${result['danse_interpretation'] || '—'}, score ${result['danse_score'] || '—'}, niveau ${result['danse_badge'] || 'aucun'} (niveau grille ${options.niveau || '—'})`);
    return result;
}
