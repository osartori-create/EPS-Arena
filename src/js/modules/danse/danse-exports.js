// src/js/modules/danse/danse-exports.js
// Exports du module Danse « La Phrase » : Excel multi-feuilles + archivage Grist.
// RGPD : la correspondance code -> nom est faite en LOCAL (jamais dans Firebase).

import { getExistingEleves } from '../../services/admin-service.js';
import { exporterVersExcel, col } from '../../services/export-service.js';
import { archiver } from '../../services/archive-service.js';
import {
    getDanseConfigSnapshot,
    getDanseTentativesSnapshot,
    getDanseTiragesSnapshot,
    getDanseAutoevalsSnapshot
} from './danse-firebase.js';
import {
    contratAtteint,
    libelleCarte,
    libellePlace,
    pairesCodeCarte,
    signatureCarte,
    resoudreCarte,
    lignesCarte,
    libelleContrat,
    autoevalsDuCode,
    niveauOfficiel,
    autoevalPrecedente,
    contratDepuisAutoeval
} from './danse-core.js';
import { normaliserTirages } from './danse-tirages.js';
import { ORGANISATION_PAR_ID } from './danse-config.js';

function contratLabel(contrats, id) {
    const c = (contrats || []).find(x => x.id === id);
    return c ? `${c.label} ${c.numero}` : (id || '');
}

// « Jaune N°2 » : même étiquette que dans les interfaces.
function contratLisible(contrats, id) {
    const c = (contrats || []).find(x => x.id === id);
    return c ? libelleContrat(c) : (id || '');
}

// Référence de carte -> libellé lisible : « AB » ou « SUR MESURE ».
// Garde-fou : une valeur illisible ne doit jamais finir en `[object Object]`
// dans Excel (les cartes sur mesure sont des objets complets).
function libelleRef(ref) {
    return resoudreCarte(ref) ? libelleCarte(ref) : '';
}

// Index code -> plan du danseur (groupe, place, carte) : c'est la réponse
// nominative à « qui a quelle carte ? » dans le classeur Excel.
function planDanseurs(tiragesNorm) {
    const plan = {};
    Object.values(tiragesNorm?.groupes || {}).forEach(g => {
        pairesCodeCarte(g).forEach(p => {
            if (!p.code) return;
            plan[p.code] = {
                groupe: g.label || '',
                place: libellePlace(p.index),
                carte: libelleRef(p.ref),
                carte_signature: p.carte ? signatureCarte(p.carte) : ''
            };
        });
    });
    return plan;
}

function contratsDuRole(config, roleId = 'danseur') {
    const role = (config?.roles || []).find(r => r && r.id === roleId);
    return (role?.contrats || []).filter(c => c && c.id);
}

/**
 * Transforme les tentatives anonymes en lignes nominatives (local uniquement).
 * @returns {Array<object>}
 */
export function normaliserDanse(classe, tentatives, eleves, contrats) {
    const parCode = {};
    (eleves || []).forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) {
            parCode[String(e.codeAutoEval)] = e;
        }
    });

    return Object.entries(tentatives || {})
        .map(([cle, t]) => ({ cle, ...t }))
        .filter(t => t && t.code !== undefined && t.code !== null)
        .map(t => {
            const eleve = parCode[String(t.code)] || null;
            return {
                eleve_id: eleve ? eleve.id : null,
                nom: eleve ? (eleve.nom || '') : '',
                prenom: eleve ? (eleve.prenom || '') : '',
                code: String(t.code),
                juge: t.juge ? String(t.juge) : '',
                contrat: contratLabel(contrats, t.contrat),
                contrat_id: t.contrat || '',
                contrat_annonce: t.contratAnnonce ? contratLabel(contrats, t.contratAnnonce) : '',
                decision: t.decision === 'ajuster' ? 'ajusté' : (t.decision === 'confirmer' ? 'confirmé' : ''),
                passage: t.passage ?? '',
                seance: t.seance ?? '',
                contacts: t.notes?.contacts ?? '',
                point_final: t.notes?.pointFinal ?? '',
                contraste: t.notes?.contraste ?? '',
                espace_org: t.notes?.espaceOrg ?? '',
                execution: t.execution ?? '',
                interpretation: t.interpretation ?? '',
                score_parlant: t.scoreParlant ?? '',
                valide: t.valide ? 'OUI' : 'NON',
                valide_prof: t.valideParProf === false ? 'EN ATTENTE' : 'OUI',
                profil: t.profil ?? '',
                conseil: t.conseil || '',
                carte: libelleRef(t.carte),
                organisation: t.organisation || '',
                manques: t.manques || '',
                horodatage: new Date(t.timestamp || Date.now()).toISOString()
            };
        })
        .sort((a, b) => a.horodatage.localeCompare(b.horodatage));
}

/**
 * Lignes « contrat atteint » par élève (une ligne par élève).
 * Le niveau officiel est l'auto-évaluation ; le contrat validé au score du juge
 * reste en colonne pour comparer les deux regards.
 */
export function lignesContratsAtteints(tentatives, eleves, contrats, config, autoevals = {}) {
    const parCode = {};
    Object.entries(tentatives || {}).forEach(([cle, t]) => {
        if (!t || t.code === undefined || t.code === null) return;
        const code = String(t.code);
        if (!parCode[code]) parCode[code] = [];
        parCode[code].push({ cle, ...t });
    });

    const verrou = !!config?.validationProfRequise;
    const seance = Math.max(1, parseInt(config?.seance, 10) || 1);

    return (eleves || []).map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code ? (parCode[code] || []) : [];
        const valides = evs.filter(x => x.valide && (!verrou || x.valideParProf === true));
        const badge = contratAtteint(valides, contrats);
        const niveau = code ? niveauOfficiel(autoevals, code, contrats) : null;
        const precedent = code ? contratDepuisAutoeval(autoevalPrecedente(autoevals, code, seance), contrats) : null;
        const groupeId = niveau ? niveau.autoeval.groupe : null;
        const scores = evs.map(x => Number(x.scoreParlant)).filter(n => Number.isFinite(n) && n > 0);
        const enAttente = evs.some(x => x.valide && x.valideParProf === false) ? 'OUI' : 'NON';

        return {
            eleve_id: e.id,
            nom: e.nom || '',
            prenom: e.prenom || '',
            code: code || '',
            niveau_auto: niveau ? `${niveau.label}${niveau.suffixe}` : '',
            niveau_source: niveau ? (niveau.autoeval.source === 'juge' ? 'juge' : 'élève') : '',
            niveau_groupe: groupeId ? contratLisible(contrats, groupeId) : '',
            niveau_precedent: precedent ? `${precedent.label}${precedent.suffixe}` : '',
            contrat_atteint: badge ? `${badge.label}${badge.suffixe}` : '',
            couleur: niveau ? niveau.couleur : (badge ? badge.couleur : ''),
            meilleur_score: scores.length ? Math.max(...scores) : '',
            nb_tentatives: evs.length,
            nb_valides: valides.length,
            en_attente_verrou: enAttente
        };
    });
}

/**
 * Une ligne par auto-évaluation enregistrée (code × séance), la plus ancienne
 * d'abord : c'est l'archive « qui déclarait quoi, quand ».
 */
export function lignesAutoevals(autoevals, eleves, contrats) {
    const parCode = {};
    (eleves || []).forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) {
            parCode[String(e.codeAutoEval)] = e;
        }
    });

    const lignes = [];
    Object.keys(autoevals || {}).forEach(code => {
        autoevalsDuCode(autoevals, code).forEach(ev => {
            const eleve = parCode[String(code)] || null;
            const contrat = (contrats || []).find(c => c.id === ev.moi);
            lignes.push({
                nom: eleve ? (eleve.nom || '') : '',
                prenom: eleve ? (eleve.prenom || '') : '',
                code: String(code),
                seance: ev.seance,
                niveau: contrat ? libelleContrat(contrat) : ev.moi,
                niveau_id: ev.moi,
                couleur: contrat ? (contrat.couleur || '') : '',
                source: ev.source === 'juge' ? 'juge' : 'élève',
                niveau_groupe: ev.groupe ? contratLisible(contrats, ev.groupe) : '',
                horodatage: ev.timestamp ? new Date(ev.timestamp).toISOString() : ''
            });
        });
    });

    return lignes.sort((a, b) =>
        a.code.localeCompare(b.code) || (a.seance - b.seance) || a.horodatage.localeCompare(b.horodatage));
}

// ============================================================
// EXPORT EXCEL (3 feuilles)
// ============================================================
export async function exporterDanseExcel(classe, elevesFournis = null) {
    if (!classe) { alert('Sélectionnez une classe.'); return; }

    const [config, tentatives, tirages, autoevals] = await Promise.all([
        getDanseConfigSnapshot(classe),
        getDanseTentativesSnapshot(classe),
        getDanseTiragesSnapshot(classe),
        getDanseAutoevalsSnapshot(classe)
    ]);
    const eleves = elevesFournis || getExistingEleves(classe);
    const contrats = contratsDuRole(config, 'danseur');
    const tiragesNorm = normaliserTirages(tirages);

    const lignesTentatives = normaliserDanse(classe, tentatives, eleves, contrats);
    const lignesAuto = lignesAutoevals(autoevals, eleves, contrats);
    if (!lignesTentatives.length && !lignesAuto.length && !eleves.length) {
        alert('Aucune donnée danse pour cette classe.');
        return;
    }

    const lignesAtteints = lignesContratsAtteints(tentatives, eleves, contrats, config, autoevals);
    // Chaque élève reçoit ici son groupe, sa place (D1…) et SA carte : c'est la
    // feuille nominative qui répond à « quelle carte danse ce code ? ».
    const plan = planDanseurs(tiragesNorm);
    lignesAtteints.forEach(l => {
        const p = l.code ? plan[String(l.code)] : null;
        l.groupe_danse = p ? p.groupe : '';
        l.place_danse = p ? p.place : '';
        l.carte_danseur = p ? p.carte : '';
        l.carte_signature = p ? p.carte_signature : '';
    });

    // Détail des 5 contraintes, carte par carte (indispensable pour les cartes
    // sur mesure, qui n'ont pas de numéro de catalogue).
    const detailCartes = (refs) => (refs || [])
        .map(ref => {
            const carte = resoudreCarte(ref);
            if (!carte) return '';
            const lignes = lignesCarte(carte).map(l => `${l.titre}: ${l.texte}`).join(' | ');
            return `${libelleCarte(ref)} → ${lignes}`;
        })
        .filter(Boolean)
        .join(' || ');

    const lignesTirages = Object.entries(tiragesNorm.cartes).map(([code, t]) => ({
        code,
        place: '—',
        groupe: '(individuel)',
        carte_danseur: (t.cartes || []).map(libelleRef).filter(Boolean).join(' + '),
        carte_signature: '',
        cartes: (t.cartes || []).map(libelleRef).filter(Boolean).join(' + '),
        detail_cartes: detailCartes(t.cartes),
        nb_cartes: (t.cartes || []).length,
        organisation: t.organisationNom || t.organisation || '',
        formation: t.espace?.formation?.label || '',
        distance: t.espace?.distance?.label || '',
        orientation: t.espace?.orientation?.label || ''
    }));

    // Une ligne par danseur, avec SA carte (les cartes du groupe restent en
    // colonne « Cartes du groupe » pour le contexte).
    Object.entries(tiragesNorm.groupes).forEach(([id, g]) => {
        const procedure = ORGANISATION_PAR_ID[g.organisation];
        const cartesGroupe = (g.cartes || []).map(libelleCarte).join(' + ');
        pairesCodeCarte(g).forEach(p => {
            lignesTirages.push({
                code: p.code,
                place: libellePlace(p.index),
                groupe: g.label || id,
                carte_danseur: libelleRef(p.ref),
                carte_signature: p.carte ? signatureCarte(p.carte) : '',
                cartes: cartesGroupe,
                detail_cartes: detailCartes(g.cartes),
                nb_cartes: (g.cartes || []).length,
                organisation: procedure ? procedure.nom : 'Solo',
                formation: g.espace?.formation?.label || '',
                distance: g.espace?.distance?.label || '',
                orientation: g.espace?.orientation?.label || ''
            });
        });
    });

    const feuilles = [
        {
            nom: 'Tentatives',
            colonnes: [
                col('Nom', 'nom'), col('Prénom', 'prenom'), col('Code', 'code'),
                col('Contrat', 'contrat'), col('Niveau annoncé', 'contrat_annonce'),
                col('Décision juge', 'decision'),
                col('Passage', 'passage'), col('Séance', 'seance'),
                col('Contacts', 'contacts'), col('Point final', 'point_final'),
                col('Contraste', 'contraste'), col('Espace/Org', 'espace_org'),
                col('Exécution /4', 'execution'), col('Interprétation /4', 'interpretation'),
                col('Score parlant', 'score_parlant'), col('Validé', 'valide'),
                col('Validation prof', 'valide_prof'), col('Profil', 'profil'),
                col('Conseil', 'conseil'), col('Carte', 'carte'), col('Procédé', 'organisation'),
                col('Il manque', 'manques'), col('Juge', 'juge'), col('Horodatage', 'horodatage')
            ],
            donnees: lignesTentatives
        },
        {
            nom: 'Contrats atteints',
            colonnes: [
                col('Nom', 'nom'), col('Prénom', 'prenom'), col('Code', 'code'),
                // Niveau officiel = auto-évaluation de l'élève (ajustée ou non par le juge).
                col('Niveau auto-évalué', 'niveau_auto'), col('Source du niveau', 'niveau_source'),
                col('Niveau du groupe', 'niveau_groupe'), col('Niveau séance précédente', 'niveau_precedent'),
                col('Groupe danse', 'groupe_danse'), col('Place (D)', 'place_danse'),
                col('Carte du danseur', 'carte_danseur'), col('Signature carte', 'carte_signature'),
                // Repli / comparaison : ce que le score des observations a validé.
                col('Contrat validé au score', 'contrat_atteint'), col('Meilleur score', 'meilleur_score'),
                col('Observations', 'nb_tentatives'), col('Validées', 'nb_valides'),
                col('Verrou en attente', 'en_attente_verrou')
            ],
            donnees: lignesAtteints
        },
        {
            nom: 'Auto-évaluations',
            colonnes: [
                col('Nom', 'nom'), col('Prénom', 'prenom'), col('Code', 'code'),
                col('Séance', 'seance'), col('Niveau déclaré', 'niveau'),
                col('Identifiant du contrat', 'niveau_id'), col('Source', 'source'),
                col('Niveau du groupe', 'niveau_groupe'), col('Horodatage', 'horodatage')
            ],
            donnees: lignesAuto
        },
        {
            nom: 'Tirages',
            colonnes: [
                col('Code', 'code'), col('Place (D)', 'place'), col('Groupe', 'groupe'),
                col('Carte du danseur', 'carte_danseur'), col('Signature carte', 'carte_signature'),
                col('Cartes du groupe', 'cartes'),
                col('Détail des cartes', 'detail_cartes'), col('Nb cartes', 'nb_cartes'),
                col('Procédé', 'organisation'), col('Formation', 'formation'),
                col('Distance', 'distance'), col('Orientation', 'orientation')
            ],
            donnees: lignesTirages
        }
    ];

    exporterVersExcel('Danse-La-Phrase', classe, feuilles);
}

// ============================================================
// ARCHIVAGE GRIST (avec repli Excel local)
// ============================================================
export async function archiverDanse(classe) {
    if (!classe) { alert('Sélectionnez une classe.'); return; }
    const [config, tentatives] = await Promise.all([
        getDanseConfigSnapshot(classe),
        getDanseTentativesSnapshot(classe)
    ]);
    const eleves = getExistingEleves(classe);
    const contrats = contratsDuRole(config, 'danseur');
    const lignes = normaliserDanse(classe, tentatives, eleves, contrats);

    if (!lignes.length) {
        alert('Aucune tentative danse à archiver.');
        return;
    }
    lignes.forEach(l => { l.activite = 'danse'; });

    const resultat = await archiver('Danse', classe, lignes);
    alert(resultat.cible === 'grist'
        ? `✅ ${resultat.nb} tentative(s) archivée(s) vers Grist.`
        : `💾 Grist indisponible : export local de ${resultat.nb} tentative(s).`);
    return resultat;
}
