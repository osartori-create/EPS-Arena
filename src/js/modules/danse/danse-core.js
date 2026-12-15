// src/js/modules/danse/danse-core.js
// Logique métier pure du module Danse « La Phrase ».
// - Niveau officiel d'un danseur : SON auto-évaluation (le juge confirme ou
//     ajuste). L'archive des séances précédentes est conservée.
// - Score parlant à 2 chiffres (indicateur secondaire, jamais la progression) :
//     exécution      = 1 + contacts tatami (0-2) + tenue du point final (0-2), plafonné à 4
//     interprétation = 1 + contraste (0-2) + espace/organisation (0-2), plafonné à 4
// - Validation d'un contrat (niveaux + exigences).
// - Tirages au sort équilibrés (cartes phrases, procédé temporel, espace).
// Aucun accès Firebase : testable directement en console.

import {
    CARTES_PHRASE,
    CARTE_PAR_N,
    BLOCS_VITESSE,
    ORGANISATIONS,
    ORGANISATION_PAR_ID,
    ESPACE,
    GRILLE_OBSERVATEUR,
    EXIGENCES_DEDUITES,
    CONTRATS_DANSE
} from './danse-config.js';

export const NIVEAU_MAX = 4;

export function clamp(valeur, min, max) {
    return Math.max(min, Math.min(max, valeur));
}

// Ramène une case d'indicateur à 0, 1 ou 2.
export function normaliserNotes(notes = {}) {
    const propre = {};
    GRILLE_OBSERVATEUR.forEach(ind => {
        const brut = parseInt(notes[ind.id], 10);
        propre[ind.id] = Number.isFinite(brut) ? clamp(brut, 0, 2) : 0;
    });
    return propre;
}

// ============================================================
// SCORES
// ============================================================
export function niveauExecution(notes) {
    const n = normaliserNotes(notes);
    return clamp(1 + n.contacts + n.pointFinal, 1, NIVEAU_MAX);
}

export function niveauInterpretation(notes) {
    const n = normaliserNotes(notes);
    return clamp(1 + n.contraste + n.espaceOrg, 1, NIVEAU_MAX);
}

/**
 * Déduit les deux axes du score parlant depuis la grille du juge.
 * @returns {{ execution: number, interpretation: number }}
 */
export function deduireScores(notes) {
    return {
        execution: niveauExecution(notes),
        interpretation: niveauInterpretation(notes)
    };
}

// Compose le score parlant : un chiffre pour l'exécution, un pour l'interprétation.
export function composerScoreParlant(execution, interpretation) {
    const e = clamp(parseInt(execution, 10) || 1, 1, NIVEAU_MAX);
    const i = clamp(parseInt(interpretation, 10) || 1, 1, NIVEAU_MAX);
    return e * 10 + i;
}

export function lireScoreParlant(score) {
    const s = clamp(parseInt(score, 10) || 11, 11, 44);
    return { execution: Math.floor(s / 10), interpretation: s % 10 };
}

export function libelleScoreParlant(score) {
    const { execution, interpretation } = lireScoreParlant(score);
    return `${score} (exécution ${execution} · interprétation ${interpretation})`;
}

// ============================================================
// EXIGENCES D'UN CONTRAT
// ============================================================
/**
 * États des exigences d'un contrat : déduites de la grille si possible,
 * sinon déclarées par le juge/professeur.
 * @returns {Object<string, boolean>}
 */
export function etatsExigences(contrat, notes, declarees = {}) {
    const etats = {};
    const n = normaliserNotes(notes);
    (contrat?.exigences || []).forEach(id => {
        const deduction = EXIGENCES_DEDUITES[id];
        etats[id] = deduction ? !!deduction(n) : declarees[id] === true;
    });
    return etats;
}

/**
 * Évalue une tentative de contrat.
 * @param {Object} contrat
 * @param {Object} notes - { contacts, pointFinal, contraste, espaceOrg } (0-2)
 * @param {Object} [declarees] - exigences non déductibles cochées par le juge
 * @returns {{ valide:boolean, execution:number, interpretation:number,
 *             scoreParlant:number, exigences:Object, manques:string[] }}
 */
export function evaluerContratDanse(contrat, notes, declarees = {}) {
    const { execution, interpretation } = deduireScores(notes);
    const scoreParlant = composerScoreParlant(execution, interpretation);
    const etats = etatsExigences(contrat, notes, declarees);
    const manques = [];

    const cibleExec = contrat?.niveaux?.execution ?? 1;
    const cibleInterp = contrat?.niveaux?.interpretation ?? 1;

    if (execution < cibleExec) {
        manques.push(`Exécution ${execution}/4 (il faut ${cibleExec}/4)`);
    }
    if (interpretation < cibleInterp) {
        manques.push(`Interprétation ${interpretation}/4 (il faut ${cibleInterp}/4)`);
    }
    Object.keys(etats).forEach(id => {
        if (!etats[id]) manques.push(`Exigence non remplie : ${id}`);
    });

    return {
        valide: manques.length === 0,
        execution,
        interpretation,
        scoreParlant,
        exigences: etats,
        manques
    };
}

// ============================================================
// PROGRESSION DANS LES CONTRATS
// ============================================================
function rangContrat(contrats, contratId) {
    return (contrats || []).findIndex(c => c.id === contratId);
}

/**
 * Fiche d'un contrat prête à afficher : pastille colorée + numéro dans sa
 * couleur. Source unique de vérité, partagée par `contratAtteint()` (score du
 * juge, secondaire) et par l'auto-évaluation (niveau officiel).
 * @returns {{contrat:Object, index:number, numero:number, suffixe:string,
 *            couleur:string, label:string}|null}
 */
export function infoContrat(contrat, contrats) {
    if (!contrat || !contrat.id) return null;
    const liste = contrats || [];
    // Un contrat absent de la liste fournie n'a pas de rang exploitable : on
    // préfère `null` à une pastille classée -1 (aucun badge inventé).
    if (liste.length && !liste.some(c => c.id === contrat.id)) return null;
    const memeCouleur = liste.filter(c => c.label === contrat.label);
    const numero = memeCouleur.findIndex(c => c.id === contrat.id) + 1;
    return {
        contrat,
        index: rangContrat(liste, contrat.id),
        numero,
        suffixe: memeCouleur.length > 1 ? ` N°${numero}` : '',
        couleur: contrat.couleur || '#64748b',
        label: contrat.label
    };
}

// « Jaune N°2 » : l'étiquette lisible d'un contrat, partout (kiosk, prof,
// Live, TV, exports). Jamais un simple numéro 1-3, qui se confondrait avec
// la place du danseur (D2) ou son code personnel.
export function libelleContrat(contrat) {
    if (!contrat) return '';
    return contrat.numero ? `${contrat.label} N°${contrat.numero}` : String(contrat.label || contrat.id || '');
}

/**
 * Dernier contrat validé d'un danseur (score du juge).
 * @param {Array} evaluations - [{ contrat, valide, scoreParlant, timestamp }]
 * @param {Array} contrats - contrats du rôle (ordre croissant de difficulté)
 */
export function contratAtteint(evaluations, contrats) {
    const valides = (evaluations || []).filter(e => e && e.valide);
    if (!valides.length) return null;
    const meilleur = valides.reduce((acc, ev) => {
        const rang = rangContrat(contrats, ev.contrat);
        return rang > acc.rang ? { rang, ev } : acc;
    }, { rang: -1, ev: null });
    if (!meilleur.ev) return null;
    return infoContrat((contrats || []).find(c => c.id === meilleur.ev.contrat), contrats);
}

/**
 * Prochain contrat à tenter.
 * En mode « verrou prof », une tentative validée mais pas encore entérinée par
 * le professeur laisse le danseur sur le même contrat.
 */
export function contratSuivant(evaluations, contrats, options = {}) {
    const liste = contrats || [];
    if (!liste.length) return null;
    const atteint = contratAtteint(evaluations, liste);
    if (!atteint) return liste[0];

    if (options.verrouProf) {
        const enAttente = (evaluations || []).some(e =>
            e && e.contrat === atteint.contrat.id && e.valide && e.valideParProf !== true
        );
        if (enAttente) return atteint.contrat;
    }
    return liste[Math.min(atteint.index + 1, liste.length - 1)];
}

// ============================================================
// AUTO-ÉVALUATION (le niveau officiel du danseur)
// ============================================================
// Modèle anonyme : `autoevals[code][seance] = { moi, groupe, source, seance,
// timestamp }`. `moi` = identifiant du contrat que l'élève estime avoir atteint ;
// `groupe` = contrat estimé pour le groupe entier (facultatif) ; `source`
// distingue la déclaration de l'élève (`eleve`) de l'ajustement du juge (`juge`).
// Le juge écrit dans le MÊME nœud : sa décision remplace la déclaration de la
// séance, et la déclaration de l'élève reste consultable dans l'historique des
// autres séances.
export const SOURCE_AUTOEVAL_ELEVE = 'eleve';
export const SOURCE_AUTOEVAL_JUGE = 'juge';

function numeroSeance(valeur) {
    const n = parseInt(valeur, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Auto-évaluations d'un code, la plus récente d'abord (timestamp, puis séance).
 * @param {Object} autoevals - arbre `autoevals` du module
 * @param {string|number} code - code personnel anonyme
 * @returns {Array<{seance:number, moi:string, groupe:string|null, source:string, timestamp:number}>}
 */
export function autoevalsDuCode(autoevals, code) {
    if (code === null || code === undefined || code === '') return [];
    const brut = (autoevals || {})[String(code)];
    if (!brut || typeof brut !== 'object') return [];

    return Object.keys(brut)
        .map(cle => {
            const ev = brut[cle];
            if (!ev || typeof ev !== 'object' || !ev.moi) return null;
            return {
                seance: numeroSeance(ev.seance) || numeroSeance(cle) || 1,
                moi: String(ev.moi),
                groupe: ev.groupe ? String(ev.groupe) : null,
                source: ev.source === SOURCE_AUTOEVAL_JUGE ? SOURCE_AUTOEVAL_JUGE : SOURCE_AUTOEVAL_ELEVE,
                timestamp: Number(ev.timestamp) || 0
            };
        })
        .filter(Boolean)
        .sort((a, b) => (b.timestamp - a.timestamp) || (b.seance - a.seance));
}

// Dernière auto-évaluation connue (toutes séances confondues).
export function derniereAutoeval(autoevals, code) {
    return autoevalsDuCode(autoevals, code)[0] || null;
}

// Auto-évaluation d'une séance précise (le nœud que le juge réécrit).
export function autoevalDeSeance(autoevals, code, seance) {
    const cible = numeroSeance(seance);
    if (!cible) return null;
    return autoevalsDuCode(autoevals, code).find(ev => ev.seance === cible) || null;
}

/**
 * Auto-évaluation de la séance PRÉCÉDENTE la plus proche : c'est le rappel
 * affiché à l'élève (« la séance dernière, tu étais Vert N°1 ») et la colonne
 * « niveau précédent » des exports.
 */
export function autoevalPrecedente(autoevals, code, seance) {
    const limite = numeroSeance(seance);
    const historique = autoevalsDuCode(autoevals, code);
    const anterieures = limite ? historique.filter(ev => ev.seance < limite) : historique.slice(1);
    return anterieures
        .sort((a, b) => (b.seance - a.seance) || (b.timestamp - a.timestamp))[0] || null;
}

/**
 * Fiche du contrat auto-déclaré (pastille prête à afficher).
 * @param {Object|null} autoeval
 * @param {Array} contrats
 */
export function contratDepuisAutoeval(autoeval, contrats) {
    if (!autoeval || !autoeval.moi) return null;
    const info = infoContrat((contrats || []).find(c => c.id === autoeval.moi), contrats);
    return info ? { ...info, autoeval } : null;
}

/**
 * Niveau OFFICIEL d'un danseur : sa dernière auto-évaluation (ou le dernier
 * ajustement du juge, qui vit dans le même nœud). `null` tant qu'il ne s'est
 * jamais évalué : les écrans retombent alors sur `contratSuivant()`.
 * @returns {{contrat:Object, label:string, suffixe:string, couleur:string,
 *            index:number, numero:number, autoeval:Object}|null}
 */
export function niveauOfficiel(autoevals, code, contrats) {
    return contratDepuisAutoeval(derniereAutoeval(autoevals, code), contrats);
}

// ============================================================
// PROFIL ET CONSEIL
// ============================================================
export function profilDuTrio(notes) {
    const n = normaliserNotes(notes);
    if (n.contacts + n.pointFinal <= 1) return 1;
    if (n.contraste + n.espaceOrg <= 1) return 2;
    return 3;
}

// Alias explicite pour les groupes de 3 à 6 : même barème que le trio.
export const profilDuGroupe = profilDuTrio;

export function conseilPrioritaire(notes) {
    const n = normaliserNotes(notes);
    if (n.contacts <= 1) return 'passage-sol';
    if (n.contraste <= 1) return 'difference-vitesse';
    return 'regard-statue';
}

// ============================================================
// TIRAGES AU SORT
// ============================================================
/**
 * Tire une carte « La Phrase » en évitant les numéros déjà utilisés.
 * Si toutes les cartes sont prises, le paquet est rebattu.
 */
export function tirerCartePhrase(exclues = [], alea = Math.random) {
    const pris = new Set((exclues || []).map(Number));
    const dispo = CARTES_PHRASE.filter(c => !pris.has(c.n));
    const paquet = dispo.length ? dispo : CARTES_PHRASE;
    return paquet[Math.floor(alea() * paquet.length)];
}

/**
 * Tire `nb` cartes distinctes, en évitant d'avoir deux cartes du même bloc
 * de vitesse lorsque c'est possible (répartition équilibrée du paquet).
 */
export function tirerCartesPhrase(nb = 3, exclues = [], alea = Math.random) {
    const pris = (exclues || []).map(Number);
    const restantes = CARTES_PHRASE.filter(c => !pris.includes(c.n));
    const paquet = restantes.length >= nb ? restantes : CARTES_PHRASE.slice();
    const melange = paquet.slice();
    for (let i = melange.length - 1; i > 0; i--) {
        const j = Math.floor(alea() * (i + 1));
        [melange[i], melange[j]] = [melange[j], melange[i]];
    }

    const choisies = [];
    const blocsUtilises = new Set();
    for (const carte of melange) {
        if (choisies.length >= nb) break;
        if (blocsUtilises.has(carte.qualites.vitesse)) continue;
        choisies.push(carte);
        blocsUtilises.add(carte.qualites.vitesse);
    }
    for (const carte of melange) {
        if (choisies.length >= nb) break;
        if (!choisies.includes(carte)) choisies.push(carte);
    }
    return choisies;
}

export function tirerOrganisation(alea = Math.random, exclues = []) {
    const dispo = ORGANISATIONS.filter(o => !(exclues || []).includes(o.id));
    const paquet = dispo.length ? dispo : ORGANISATIONS;
    return paquet[Math.floor(alea() * paquet.length)];
}

export function tirerEspace(alea = Math.random) {
    const choisir = (liste) => liste[Math.floor(alea() * liste.length)];
    return {
        formation: choisir(ESPACE.formations.options),
        distance: choisir(ESPACE.distances.options),
        orientation: choisir(ESPACE.orientations.options)
    };
}

// Vérifie qu'un tirage de trio est cohérent (3 cartes distinctes + procédé).
// Conservé pour les tirages individuels historiques (`/danse/tirages/cartes`).
export function validerTirageTrio(tirage) {
    const numeros = (tirage?.cartes || []).map(n => Number(n));
    return numeros.length === 3
        && new Set(numeros).size === 3
        && !!ORGANISATION_PAR_ID[tirage?.organisation];
}

/**
 * Vérifie la cohérence d'un groupe de passage :
 *  - 1 code  → solo, 1 carte, pas de procédé ;
 *  - 3 à 6 codes → autant de cartes distinctes + un procédé connu.
 * @param {Object} groupe - { codes, cartes, organisation }
 * @param {Object} [opts] - { min, max }
 */
export function validerGroupe(groupe, opts = {}) {
    const min = Math.max(1, Number(opts.min) || 3);
    const max = Math.max(min, Number(opts.max) || 6);
    const codes = (groupe?.codes || []).map(String).filter(Boolean);
    const cartes = groupe?.cartes || [];

    if (!codes.length) return false;
    if (new Set(codes).size !== codes.length) return false;
    if (!refsCarteValides(cartes, codes.length)) return false;
    if (codes.length === 1) return true; // solo : pas de procédé collectif
    if (codes.length < min || codes.length > max) return false;
    return !!ORGANISATION_PAR_ID[groupe?.organisation];
}

// Nombre de danseurs d'un groupe (borné 1…6 pour la génération des ordres).
export function tailleGroupe(groupe) {
    const codes = (groupe?.codes || []).length;
    const cartes = (groupe?.cartes || []).length;
    return clamp(Math.max(codes, cartes, 1), 1, 6);
}

// ============================================================
// PROCÉDÉS TEMPORELS PARAMÉTRÉS (n = 1 à 6 danseurs)
// ============================================================
// Décale circulairement une séquence : rotation([1,2,3], 1) → [2,3,1].
export function rotation(liste, decalage = 0) {
    const arr = (liste || []).slice();
    if (arr.length < 2) return arr;
    const k = ((decalage % arr.length) + arr.length) % arr.length;
    return arr.slice(k).concat(arr.slice(0, k));
}

// Paires de miroir : n=5 → [[1,5],[2,4],[3]] (le danseur du milieu danse seul).
export function pairesMiroir(n) {
    const total = clamp(Math.floor(Number(n) || 0), 1, 6);
    const paires = [];
    for (let i = 1; i <= Math.floor(total / 2); i++) paires.push([i, total + 1 - i]);
    if (total % 2 === 1) paires.push([Math.ceil(total / 2)]);
    return paires;
}

function interpoler(gabarit, valeurs) {
    return String(gabarit || '').replace(/\{(\w+)\}/g, (tout, cle) =>
        Object.prototype.hasOwnProperty.call(valeurs, cle) ? String(valeurs[cle]) : tout
    );
}

/**
 * Ordres de passage par danseur, généralisés à n danseurs.
 * `sequence` = cartes du groupe dans l'ordre où le danseur les exécute
 * (1 = carte du danseur D1, 2 = carte de D2, etc.).
 * @returns {Array<{ danseur:number, sequence:number[], detail?:string }>}
 */
export function genererOrdres(id, n) {
    const total = clamp(Math.floor(Number(n) || 1), 1, 6);
    const commune = Array.from({ length: total }, (_, i) => i + 1);

    switch (id) {
        case 'decalage':
            return commune.map(i => ({
                danseur: i,
                sequence: rotation(commune, i - 1),
                detail: `commence sur la carte de D${i}`
            }));

        case 'canon':
            return commune.map((i, index) => ({
                danseur: i,
                sequence: commune.slice(),
                detail: index === 0
                    ? 'part en premier'
                    : `part quand D${index} attaque sa carte`
            }));

        case 'unisson':
            return commune.map(i => ({
                danseur: i,
                sequence: commune.slice(),
                detail: 'exactement avec les autres'
            }));

        case 'vague':
            return commune.map(i => ({
                danseur: i,
                sequence: [i].concat(commune),
                detail: total > 1
                    ? `seul sur sa carte (les ${total - 1} autres en statue), puis tous ensemble`
                    : 'seul sur ta carte, puis reprise'
            }));

        case 'miroir': {
            const paires = pairesMiroir(total);
            return commune.map(i => {
                const paire = paires.find(p => p.includes(i)) || [i];
                const partenaire = paire.find(x => x !== i) || null;
                return {
                    danseur: i,
                    sequence: [i].concat(commune),
                    detail: partenaire
                        ? `répond à D${partenaire} en miroir, puis tous ensemble`
                        : 'au centre, seul, puis tous ensemble'
                };
            });
        }

        default:
            return commune.map(i => ({ danseur: i, sequence: commune.slice() }));
    }
}

/**
 * Timeline du procédé (les « temps » de la chorégraphie collective).
 * @returns {Array<{ titre:string, detail:string }>}
 */
export function genererPhases(id, n, dureePointFinal = 4) {
    const total = clamp(Math.floor(Number(n) || 1), 1, 6);
    const pf = Math.max(1, Number(dureePointFinal) || 4);
    const commune = Array.from({ length: total }, (_, i) => i + 1);
    const arrivee = { titre: 'Arrêt final', detail: `Tous figent la statue ${pf} s en même temps.` };

    switch (id) {
        case 'decalage':
            return [
                { titre: 'Temps 1 — Départ groupé', detail: `Les ${total} danseurs entrent ensemble, chacun sur une carte différente.` },
                arrivee
            ];

        case 'canon':
            return commune.map((i, index) => ({
                titre: `Entrée ${index + 1} — D${i}`,
                detail: index === 0 ? 'D1 part en premier' : `D${i} part quand D${index} attaque sa carte`
            })).concat([{
                titre: 'Arrêt final',
                detail: `Chacun fige en attendant le dernier, puis statue commune de ${pf} s.`
            }]);

        case 'unisson':
            return [
                { titre: 'Phrase commune', detail: `Les ${total} cartes du groupe exactement ensemble, dans l'ordre D1 → D${total}.` },
                arrivee
            ];

        case 'vague':
            return commune.map(i => ({
                titre: `Vague ${i} — D${i}`,
                detail: `D${i} danse seul sa carte ; les autres tiennent une statue.`
            })).concat([{
                titre: 'Final — Tous ensemble',
                detail: `Le groupe entier reprend les cartes des danseurs, dans l'ordre D1 → D${total}.`
            }]);

        case 'miroir': {
            const paires = pairesMiroir(total);
            const temps = paires.map((paire, index) => ({
                titre: paire.length > 1
                    ? `Temps ${index + 1} — D${paire[0]} ↔ D${paire[1]}`
                    : `Temps ${index + 1} — D${paire[0]} au centre`,
                detail: paire.length > 1
                    ? 'Les deux partenaires se répondent en miroir, les autres tiennent la statue.'
                    : 'Seul au centre, les autres tiennent la statue.'
            }));
            return temps.concat([{
                titre: 'Final — Tous ensemble',
                detail: `Le groupe entier reprend les cartes des danseurs, dans l'ordre D1 → D${total}.`
            }]);
        }

        default:
            return [
                { titre: 'Phrase commune', detail: `Les cartes des ${total} danseurs.` },
                arrivee
            ];
    }
}

/**
 * Procédé complet prêt à afficher : contenu éditorial + ordres + timeline,
 * interpolés pour n danseurs.
 * @param {string} id - 'decalage' | 'canon' | 'unisson' | 'vague' | 'miroir'
 * @param {number} n - nombre de danseurs
 * @param {Object} [opts] - { dureePointFinal }
 */
export function genererProcede(id, n, opts = {}) {
    const modele = ORGANISATION_PAR_ID[id] || ORGANISATIONS[0];
    const total = clamp(Math.floor(Number(n) || 1), 1, 6);
    const pf = Math.max(1, Number(opts.dureePointFinal) || 4);
    const valeurs = { n: total, nmoins1: Math.max(total - 1, 1), pf };

    return {
        id: modele.id,
        nom: modele.nom,
        emoji: modele.emoji,
        principe: interpoler(modele.principe, valeurs),
        regle: interpoler(modele.regle, valeurs),
        exigence: interpoler(modele.exigence, valeurs),
        ordres: genererOrdres(modele.id, total),
        phases: genererPhases(modele.id, total, pf)
    };
}

// ============================================================
// RENDU TEXTE D'UNE CARTE (kiosk, TV, exports)
// ============================================================
export function lignesCarte(carte) {
    if (!carte) return [];
    return [
        { n: 1, titre: 'Majuscule', texte: `${carte.majuscule.partie} (amplitude ${carte.majuscule.amplitude})` },
        { n: 2, titre: 'Verbe', texte: `${carte.verbe.label} (par ${carte.verbe.par})` },
        { n: 3, titre: 'Qualités', texte: `${carte.qualites.vitesse} • ${carte.qualites.energie}` },
        { n: 4, titre: 'Espace', texte: `${carte.espace.direction} • ${carte.espace.forme}` },
        { n: 5, titre: 'Point final', texte: `${carte.pointFinal} ${carte.dureePointFinal} s` }
    ];
}

// ============================================================
// CARTES : CATALOGUE (numéro) OU SUR MESURE (objet `perso`)
// ============================================================
// Une carte du catalogue est désignée par son numéro (`7`, `22`…).
// Une carte sur mesure est un objet de MÊME FORME que CARTES_PHRASE,
// avec `n: 0` et `perso: true` : elle traverse donc sans adaptation
// lignesCarte(), couleurCarte(), la roue, les exports et la TV.
// Les deux formes cohabitent dans `groupe.cartes`.

export const DUREE_POINT_FINAL_DEFAUT = 4;

const valeursUniques = (valeurs) => Array.from(new Set((valeurs || []).filter(Boolean)));

// Vocabulaire autorisé, dérivé du catalogue : aucune liste à maintenir en double.
export const VOCABULAIRE_CARTE = {
    parties: valeursUniques(CARTES_PHRASE.map(c => c.majuscule.partie)),
    verbes: valeursUniques(CARTES_PHRASE.map(c => c.verbe.label)),
    cibles: valeursUniques(CARTES_PHRASE.map(c => c.verbe.par)),
    vitesses: BLOCS_VITESSE.slice(),
    energies: valeursUniques(CARTES_PHRASE.map(c => c.qualites.energie)),
    directions: valeursUniques(CARTES_PHRASE.map(c => c.espace.direction)),
    formes: valeursUniques(CARTES_PHRASE.map(c => c.espace.forme)),
    postures: valeursUniques(CARTES_PHRASE.map(c => c.pointFinal))
};

function valeurAutorisee(valeur, liste, defaut) {
    const texte = String(valeur ?? '').trim();
    return liste.includes(texte) ? texte : defaut;
}

/**
 * Normalise une carte sur mesure (objet `perso`).
 * @returns {Object|null} carte complète, ou null si l'objet n'en est pas une.
 */
export function normaliserCartePerso(brut) {
    if (!brut || typeof brut !== 'object') return null;
    if (!brut.majuscule && !brut.verbe && !brut.qualites && !brut.espace && !brut.pointFinal) return null;

    const v = VOCABULAIRE_CARTE;
    const duree = Number(brut.dureePointFinal);
    return {
        n: 0,
        perso: true,
        majuscule: {
            partie: valeurAutorisee(brut.majuscule?.partie, v.parties, v.parties[0]),
            amplitude: String(brut.majuscule?.amplitude || 'max')
        },
        verbe: {
            label: valeurAutorisee(brut.verbe?.label, v.verbes, v.verbes[0]),
            par: valeurAutorisee(brut.verbe?.par, v.cibles, v.cibles[0])
        },
        qualites: {
            vitesse: valeurAutorisee(brut.qualites?.vitesse, v.vitesses, v.vitesses[0]),
            energie: valeurAutorisee(brut.qualites?.energie, v.energies, v.energies[0])
        },
        espace: {
            direction: valeurAutorisee(brut.espace?.direction, v.directions, v.directions[0]),
            forme: valeurAutorisee(brut.espace?.forme, v.formes, v.formes[0])
        },
        pointFinal: valeurAutorisee(brut.pointFinal, v.postures, v.postures[0]),
        dureePointFinal: Number.isFinite(duree) && duree > 0 ? duree : DUREE_POINT_FINAL_DEFAUT
    };
}

/**
 * Ramène une référence de carte à sa forme canonique :
 * numéro du catalogue (`7`) ou carte sur mesure normalisée.
 * Accepte aussi une carte complète du catalogue (objet avec `n`) et renvoie
 * alors son numéro, pour que `libelleCarte(resoudreCarte(ref))` reste correct.
 * @returns {number|Object|null}
 */
export function normaliserRefCarte(ref) {
    if (ref === null || ref === undefined || ref === '') return null;
    if (typeof ref === 'object') {
        const n = Number(ref.n);
        if (!ref.perso && Number.isFinite(n) && CARTE_PAR_N[n]) return n;
        return normaliserCartePerso(ref);
    }
    const n = Number(ref);
    if (!Number.isFinite(n) || !CARTE_PAR_N[n]) return null;
    return n;
}

export function estCartePerso(ref) {
    const propre = normaliserRefCarte(ref);
    return propre !== null && typeof propre === 'object';
}

// Numéro de catalogue d'une référence (null pour une carte sur mesure).
export function numeroCarte(ref) {
    const propre = normaliserRefCarte(ref);
    return typeof propre === 'number' ? propre : null;
}

// Carte complète (catalogue ou sur mesure) à partir d'une référence.
export function resoudreCarte(ref) {
    const propre = normaliserRefCarte(ref);
    if (propre === null) return null;
    return typeof propre === 'number' ? (CARTE_PAR_N[propre] || null) : propre;
}

// Étiquette d'une carte sur mesure. « PERSO » se lisait « ma carte
// personnelle » alors que CHAQUE danseur a une carte personnelle : on dit
// donc ce que la carte est, pas à qui elle appartient.
export const LIBELLE_CARTE_LIBRE = 'SUR MESURE';

/**
 * Lettre d'une carte du catalogue : A…Z pour les 26 premières, puis AA, AB…
 * (notation des colonnes de tableur, qui va jusqu'à AD pour les 30 cartes).
 * Une carte ne s'affiche donc jamais par un nombre : « 28 » se confondrait
 * avec le code personnel de l'élève (« code élève : 1115 ») ou avec sa place
 * (« D5 »).
 * @param {number} numero - numéro du catalogue (1 à 30)
 * @returns {string} lettre (« A », « H », « AB »…), ou '' hors catalogue
 */
export function lettreCarte(numero) {
    let n = Math.floor(Number(numero));
    if (!Number.isFinite(n) || n < 1) return '';
    let lettres = '';
    while (n > 0) {
        lettres = String.fromCharCode(65 + ((n - 1) % 26)) + lettres;
        n = Math.floor((n - 1) / 26);
    }
    return lettres;
}

// Étiquette courte d'une carte : sa lettre (« H »), ou « SUR MESURE ».
export function libelleCarte(ref) {
    const n = numeroCarte(ref);
    return n ? lettreCarte(n) : LIBELLE_CARTE_LIBRE;
}

// Vocabulaire affiché : trois repères qui ne peuvent pas se confondre.
//   code élève : 1115 -> numéro personnel anonyme du danseur (4 chiffres)
//   H                 -> lettre de la carte dans le catalogue (A à AD pour 30 cartes)
//   D5                -> place du danseur dans le groupe (ordre du procédé)
// « code élève : » (et non « élève 1115 ») : l'élève ne doit pas se lire comme
// un rang, la notation de place (D5) restant le seul ordinal des écrans.
export function libelleCode(code) {
    return `code élève : ${String(code ?? '').trim()}`;
}

export function libellePlace(index) {
    return `D${Number(index) + 1}`;
}

// « carte H » / « carte sur mesure » : forme longue, pour les phrases.
export function libelleCarteLongue(ref) {
    return estCartePerso(ref) ? 'carte sur mesure' : `carte ${libelleCarte(ref)}`;
}

// Signature courte d'une carte : le verbe suffit à distinguer deux cartes
// sur mesure différentes (« SUR MESURE » seul ne dit rien).
export function signatureCarte(ref) {
    const carte = resoudreCarte(ref);
    if (!carte) return '';
    return `${carte.verbe.label} · ${carte.qualites.vitesse} • ${carte.qualites.energie}`;
}

// Couleur de texte lisible SUR un fond donné. Un badge de carte est toujours
// écrit SUR la couleur de la carte : on ne peut donc pas figer la couleur du
// texte. On compare les deux candidats (blanc / anthracite) au lieu d'un seuil
// fixe, car sur un orange ou un vert vif c'est l'anthracite qui contraste le
// mieux. Même intention que `texteLisible()` du kiosk escalade, en plus robuste.
const LUMINANCE_ANTHRACITE = 0.0146; // luminance relative de #0f172a

function luminanceRelative(couleur) {
    const hex = String(couleur || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    const canal = (valeur) => {
        const c = parseInt(valeur, 16) / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * canal(hex.slice(0, 2))
        + 0.7152 * canal(hex.slice(2, 4))
        + 0.0722 * canal(hex.slice(4, 6));
}

export function texteSurFond(fond) {
    const l = luminanceRelative(fond);
    if (l === null) return '#ffffff';
    return (l + 0.05) / (LUMINANCE_ANTHRACITE + 0.05) >= 1.05 / (l + 0.05)
        ? '#0f172a'
        : '#ffffff';
}

// Même besoin, mais pour une couleur utilisée comme TEXTE sur un fond sombre
// (grand chiffre d'un contrat sur le mur de la TV) : une teinte trop sombre
// (contrat « Noir », couleur inconnue) disparaîtrait, on la remplace par un
// gris clair au lieu de la coder en dur à un seul endroit.
export function teinteSurFondSombre(couleur, repli = '#e2e8f0') {
    const l = luminanceRelative(couleur);
    if (l === null || l < 0.2) return repli;
    return couleur;
}

// Pastille « code NNNN » : volontairement neutre (jamais la couleur d'une
// carte) et en style inline, pour ne dépendre d'aucune teinte récente du CDN.
export const STYLE_BADGE_CODE = 'background:#0f172a; color:#ffffff; border:1px solid #64748b';

/**
 * Apparie chaque danseur à SA carte, sans jamais décaler les index :
 * une référence invalide laisse un trou (carte = null) au lieu de faire
 * glisser les cartes des danseurs suivants.
 * @returns {Array<{place:number, index:number, code:string,
 *                  ref:number|Object|null, carte:Object|null}>}
 */
export function pairesCodeCarte(groupe) {
    const codes = (groupe && Array.isArray(groupe.codes) ? groupe.codes : [])
        .map(c => String(c ?? '').trim());
    const refs = groupe && Array.isArray(groupe.cartes) ? groupe.cartes : [];
    const total = Math.max(codes.length, refs.length);
    const paires = [];
    for (let i = 0; i < total; i++) {
        const ref = i < refs.length ? normaliserRefCarte(refs[i]) : null;
        paires.push({
            place: i + 1,
            index: i,
            code: codes[i] || '',
            ref,
            carte: ref === null ? null : resoudreCarte(ref)
        });
    }
    return paires;
}

/**
 * Vérifie une liste de références de cartes : toutes valides, de la bonne
 * longueur, et sans doublon parmi les cartes du catalogue
 * (une carte sur mesure peut être réutilisée).
 */
export function refsCarteValides(refs, attendu = null) {
    const propres = (refs || []).map(normaliserRefCarte);
    if (propres.some(r => r === null)) return false;
    if (attendu !== null && propres.length !== attendu) return false;
    const numeros = propres.filter(r => typeof r === 'number');
    return new Set(numeros).size === numeros.length;
}

// Conservé pour les anciens appels (cartes du catalogue uniquement).
export function carteDepuisNumero(n) {
    return CARTE_PAR_N[Number(n)] || null;
}

export function textePhrase(refs, separateur = ' + ') {
    return (refs || []).map(libelleCarte).join(separateur);
}

export function blocsVitesseDisponibles(utilisees = []) {
    const pris = new Set((utilisees || []).map(Number));
    return BLOCS_VITESSE.filter(bloc => CARTES_PHRASE.some(c => c.qualites.vitesse === bloc && !pris.has(c.n)));
}

export { CONTRATS_DANSE };

// ============================================================
// MUSIQUES — normalisation des URL YouTube
// ============================================================
// Seules les URL YouTube de VIDÉO sont acceptées : on extrait l'identifiant
// (11 caractères) et on reconstruit une URL canonique de lecture, sans liste
// de lecture ni paramètres de suivi. Aucune donnée personnelle : l'URL est le
// seul texte libre autorisé côté kiosk, toujours validé ici avant écriture.

const MOTIFS_URL_YOUTUBE = [
    /youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})/,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
    /youtu\.be\/([A-Za-z0-9_-]{11})/
];

/**
 * Normalise une URL YouTube en URL canonique (`https://www.youtube.com/watch?v=<id>`),
 * ou renvoie `null` si l'URL n'est pas une URL YouTube de vidéo reconnaissable.
 * Accepte « www.youtube.com/watch?v=… », « youtu.be/… », « youtube.com/shorts/… »,
 * ainsi que les variantes mobiles (`m.`, `music.`) et les liens sans « https:// ».
 * @param {string} url
 * @returns {string|null}
 */
export function normaliserUrlYoutube(url) {
    if (typeof url !== 'string') return null;
    let brut = url.trim();
    if (!brut) return null;

    // Colle un schéma manquant (ex. « youtu.be/xyz » collé sans « https:// »).
    if (!/^https?:\/\//i.test(brut)) {
        brut = 'https://' + brut.replace(/^\/\//, '');
    }

    let id = null;
    for (const motif of MOTIFS_URL_YOUTUBE) {
        const m = brut.match(motif);
        if (m && m[1]) { id = m[1]; break; }
    }
    if (!id) return null;

    return `https://www.youtube.com/watch?v=${id}`;
}
