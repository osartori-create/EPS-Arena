// src/js/modules/escalade/escalade-contrats-core.js
// Logique métier pure du module « Contrats » escalade.
// - Score parlant : nombre composé de chiffres juxtaposés
//   (ex. 59 = 5 dégaines + 0 erreur ; 551 = 5 dégaines + cotation 5a).
// - Validation d'un contrat à partir de la saisie.
// - Compteur de réussites d'un sous-niveau (3 par défaut, grimpeur).
// Aucun accès Firebase : testable directement en console.

import { COTATION_LETTRES, NB_REUSSITES_DEFAUT } from './escalade-contrats-config.js';

export function valeurLettre(lettre) {
    return COTATION_LETTRES[lettre] || 0;
}

// Score erreur = 9 - nb erreurs (0 erreur -> 9, 1 -> 8, ..., 9 -> 0).
export function scoreErreur(nbErreurs) {
    const n = Math.max(0, Math.min(9, parseInt(nbErreurs, 10) || 0));
    return 9 - n;
}

// Depuis V1.1 : un seul scoreur d'erreurs au kiosk -> un seul compteur (0..9).
export function nbErreursSaisie(saisie) {
    return Math.max(0, Math.min(9, parseInt(saisie.erreurs, 10) || 0));
}

/**
 * Compose le « score parlant » d'une épreuve à partir de la saisie.
 * @param {Object} saisie - { degaines, erreurs, cotationChiffre, cotationLettre }
 * @param {Object} epreuve - { type, ... }
 * @returns {number}
 */
export function composerScoreParlant(saisie, epreuve) {
    const degaines = parseInt(saisie.degaines, 10) || 0;
    const erreurs = nbErreursSaisie(saisie);
    const cotChiffre = parseInt(saisie.cotationChiffre, 10) || 0;
    const cotLettre = valeurLettre(saisie.cotationLettre);

    switch (epreuve.type) {
        case 'degaines':
            return degaines;
        case 'degaines-erreurs':
            return degaines * 10 + scoreErreur(erreurs);
        case 'degaines-cotation':
            return degaines * 100 + cotChiffre * 10 + cotLettre;
        case 'degaines-cotation-erreurs':
            return degaines * 1000 + cotChiffre * 100 + cotLettre * 10 + scoreErreur(erreurs);
        default:
            return degaines;
    }
}

/**
 * Évalue une épreuve d'un contrat grimpeur.
 * @returns {{ valide: boolean, scoreParlant: number }}
 */
// Cible « je cherche X » d'une épreuve : le score parlant à atteindre.
export function cibleEpreuve(epreuve, nbDegainesMax) {
    const sommet = epreuve.exigeSommet === false ? (epreuve.cibleDegaines || 0) : nbDegainesMax;
    const scoreErreurCible = 9 - (epreuve.erreursMax ?? 0);
    const cot = (epreuve.cotationChiffre || 0) * 10 + valeurLettre(epreuve.cotationLettre);

    switch (epreuve.type) {
        case 'degaines':
        case 'degaines-moyenne':
            return sommet;
        case 'degaines-erreurs':
            return sommet * 10 + scoreErreurCible;
        case 'degaines-cotation':
            return sommet * 100 + cot;
        case 'degaines-cotation-erreurs':
            return sommet * 1000 + cot * 10 + scoreErreurCible;
        default:
            return sommet;
    }
}

export function evaluerEpreuve(saisie, epreuve, nbDegainesMax, cumul) {
    // Épreuve « régularité » : moyenne des dégaines sur toutes les ascensions.
    if (epreuve.type === 'degaines-moyenne') {
        const totalDegaines = cumul?.totalDegaines ?? 0;
        const nbAscents = cumul?.nbAscents ?? 0;
        const moyenne = nbAscents > 0 ? totalDegaines / nbAscents : 0;
        const arrondi = Math.round(moyenne * 10) / 10;
        return { valide: arrondi >= cibleEpreuve(epreuve, nbDegainesMax), scoreParlant: arrondi };
    }

    const scoreParlant = composerScoreParlant(saisie, epreuve);
    return { valide: scoreParlant >= cibleEpreuve(epreuve, nbDegainesMax), scoreParlant };
}

/**
 * Score total d'une évaluation « échelle » (somme des notes 1-3).
 * Sert à l'affichage (fiche prof, Live) : depuis la règle « toutes les
 * compétences à 3 », la validation ne dépend plus de cette somme.
 */
export function scoreEchelle(notes, contrat) {
    return (contrat.competences || []).reduce((acc, c) => acc + (notes[c.id] || 0), 0);
}

// Note exigée sur CHAQUE compétence d'un contrat « échelle ».
// 3 = « Sans hésitation ». Un contrat sans compétence ne peut pas être validé.
export const NOTE_MAITRISE = 3;

function noteCompetence(notes, id) {
    return parseInt(notes?.[id], 10) || 0;
}

/**
 * Compétences encore à maîtriser (note < 3), dans l'ordre du contrat.
 * @returns {string[]} libellés des compétences à retravailler
 */
export function competencesAValider(notes, contrat) {
    return (contrat.competences || [])
        .filter(c => noteCompetence(notes, c.id) < NOTE_MAITRISE)
        .map(c => c.label);
}

/**
 * Valide une saisie « échelle » (notes 1-3 par compétence) contre un contrat.
 * Règle : TOUTES les compétences du contrat doivent être notées 3.
 */
export function validerContratEchelle(notes, contrat) {
    const competences = contrat.competences || [];
    if (!competences.length) return false;
    return competences.every(c => noteCompetence(notes, c.id) >= NOTE_MAITRISE);
}

/**
 * Valide un contrat quel que soit son mode.
 * @returns {{ valide: boolean, activite?: boolean, score: number, scoreParlant: number|null }}
 */
export function evaluerContrat(saisie, contrat, nbDegainesMax, cumul) {
    if (contrat.mode === 'grimpeur') {
        const epreuves = (contrat.epreuves || []).map(ep => evaluerEpreuve(saisie, ep, nbDegainesMax, cumul));
        const scoreParlant = epreuves.length ? epreuves[0].scoreParlant : null;
        const reussie = epreuves.length > 0 && epreuves.every(e => e.valide);

        // Contrat « activité » (Jaune) : le passage est enregistré (dégaines
        // atteintes) mais il ne valide JAMAIS rien — c'est un niveau de
        // découverte, sans seuil ni compteur de réussites. `reussie` sert au
        // kiosk à encourager l'élève (il a atteint son objectif du jour).
        if (contrat.modeActivite === true) {
            return {
                valide: false,
                activite: true,
                reussie,
                score: scoreParlant,
                scoreParlant,
                epreuves
            };
        }

        return {
            valide: reussie,
            score: scoreParlant,
            scoreParlant,
            epreuves
        };
    }

    const notes = saisie.notes || {};
    return {
        valide: validerContratEchelle(notes, contrat),
        score: scoreEchelle(notes, contrat),
        scoreParlant: null,
        // Compétences à retravailler : sert au kiosk pour dire à l'élève quoi
        // améliorer (et au Live/prof pour expliquer un refus).
        competencesAValider: competencesAValider(notes, contrat)
    };
}

/**
 * Une évaluation compte-t-elle pour la progression ?
 * Règle unique du module (kiosk, prof, Live, TV) :
 *  - une auto-évaluation RÉUSSIE compte immédiatement (le prof n'a rien à
 *    faire : `valideParProf` absent) ;
 *  - seule une invalidation explicite du professeur la retire
 *    (`valideParProf: false`) : le niveau ne compte plus, l'élève doit le
 *    refaire ;
 *  - une évaluation non réussie ne compte jamais.
 * @param {Object} evaluation
 * @returns {boolean}
 */
export function evaluationCompte(evaluation) {
    return !!evaluation && !!evaluation.valide && evaluation.valideParProf !== false;
}

/**
 * Nombre de réussites comptabilisées sur un contrat (sous-niveau) :
 * toutes séances confondues, évaluations invalidées par le professeur exclues.
 * @param {Array} evaluations - [{ contrat, valide, valideParProf }]
 * @param {string} contratId
 * @returns {number}
 */
export function nbReussites(evaluations, contratId) {
    return (evaluations || []).filter(ev => ev && ev.contrat === contratId && evaluationCompte(ev)).length;
}

// Seuil « sûr » : un entier >= 1 (3 par défaut).
function seuilReussites(seuil) {
    const n = parseInt(seuil, 10);
    return n >= 1 ? n : NB_REUSSITES_DEFAUT;
}

/**
 * Le contrat est-il validé (assez de réussites cumulées) ?
 * @param {Array} evaluations
 * @param {string} contratId
 * @param {number} [seuil] - 3 par défaut (`NB_REUSSITES_DEFAUT`)
 */
export function contratValide(evaluations, contratId, seuil = NB_REUSSITES_DEFAUT) {
    return nbReussites(evaluations, contratId) >= seuilReussites(seuil);
}

/**
 * Seuil de réussites d'un contrat :
 *  - contrat « activité » (ex. Jaune) : jamais validé (`Infinity`) ;
 *  - contrat « grimpeur » : `config.nbReussitesRequises` (3 par défaut) ;
 *  - contrat « échelle » : 1 (une auto-évaluation réussie suffit).
 * @param {Object} contrat
 * @param {Object} [config] - config du module (porte `nbReussitesRequises`)
 * @returns {number} seuil, ou `Infinity` pour un contrat « activité »
 */
export function seuilContrat(contrat, config = null) {
    if (!contrat) return 1;
    if (contrat.modeActivite === true) return Infinity;
    if (contrat.mode !== 'grimpeur') return 1;
    return seuilReussites(config?.nbReussitesRequises);
}

/**
 * Nombre de passages enregistrés sur un contrat « activité » : toutes les
 * saisies comptent (réussies ou non), c'est un journal, pas une validation.
 */
export function nbPassages(evaluations, contratId) {
    return (evaluations || []).filter(ev => ev && ev.contrat === contratId).length;
}

/** Meilleure hauteur (dégaines atteintes) enregistrée sur un contrat « activité ». */
export function meilleureDegaines(evaluations, contratId) {
    return (evaluations || []).reduce((max, ev) => {
        if (!ev || ev.contrat !== contratId) return max;
        return Math.max(max, parseInt(ev.degaines, 10) || 0);
    }, 0);
}

/**
 * Fiche d'affichage d'un contrat : couleur, numéro dans sa couleur et suffixe
 * (« Vert N°2 »). Source unique pour le kiosk, le Live, le prof et la TV.
 * @returns {{ contrat:Object, numero:number, suffixe:string, couleur:string, label:string }}
 */
export function ficheContrat(contrats, contrat) {
    const liste = contrats || [];
    const memeCouleur = liste.filter(c => c && contrat && c.label === contrat.label);
    const numero = memeCouleur.findIndex(c => c.id === contrat.id) + 1;
    return {
        contrat,
        numero,
        suffixe: memeCouleur.length > 1 ? ` N°${numero}` : '',
        couleur: contrat?.couleur || '#64748b',
        label: contrat?.label || ''
    };
}

// ============================================================
// RESSOURCES D'AIDE (kiosk) — analyse des liens et ciblage
// ============================================================
// Les compétences « échelle » peuvent porter `aide` (texte court) et `videos`
// (liste de liens). Le kiosk doit savoir afficher chaque lien : une vidéo
// PeerTube ou YouTube s'intègre en iframe, un fichier .mp4 dans une balise
// <video>, et tout le reste s'ouvre dans un onglet. Rien n'est chargé ici :
// ces fonctions sont pures et testables en console.

const ID_PEERTUBE = /^[A-Za-z0-9]{6,}$/;
const ID_YOUTUBE = /^[A-Za-z0-9_-]{6,}$/;

// Identifiant d'une vidéo PeerTube dans le chemin de l'URL :
//   /w/<id> (adresse publique), /videos/watch/<id>, /videos/embed/<id>
function identifiantPeertube(segments) {
    if (segments.length >= 2 && segments[0] === 'w' && ID_PEERTUBE.test(segments[1])) {
        return segments[1];
    }
    if (segments.length >= 3 && segments[0] === 'videos'
        && (segments[1] === 'watch' || segments[1] === 'embed')
        && ID_PEERTUBE.test(segments[2])) {
        return segments[2];
    }
    return '';
}

// Identifiant d'une vidéo YouTube :
//   youtu.be/<id>, /watch?v=<id>, /embed/<id>, /shorts/<id>, /live/<id>
function identifiantYoutube(hote, url, segments) {
    if (hote === 'youtu.be') {
        return (segments[0] && ID_YOUTUBE.test(segments[0])) ? segments[0] : '';
    }
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(hote)) return '';
    const v = url.searchParams.get('v');
    if (v && ID_YOUTUBE.test(v)) return v;
    const prefixes = ['embed', 'shorts', 'live', 'v'];
    if (segments.length >= 2 && prefixes.includes(segments[0]) && ID_YOUTUBE.test(segments[1])) {
        return segments[1];
    }
    return '';
}

/**
 * Analyse un lien de ressource.
 * @param {string} url
 * @returns {{ url:string, type:'peertube'|'youtube'|'video'|'lien', id:string, embedUrl:string|null }|null}
 *   `embedUrl` est l'adresse à mettre dans l'iframe / la balise <video>
 *   (`null` pour un lien à ouvrir dans un onglet). `null` est renvoyé pour une
 *   URL vide.
 */
export function analyserRessource(url) {
    const brut = String(url ?? '').trim();
    if (!brut) return null;

    // Un lien saisi sans schéma (« youtu.be/xxx ») est accepté.
    const absolu = /^[a-z][a-z0-9+.-]*:\/\//i.test(brut) ? brut : `https://${brut}`;
    let u = null;
    try { u = new URL(absolu); } catch (e) { u = null; }
    if (!u) return { url: brut, type: 'lien', id: '', embedUrl: null };

    const hote = u.hostname.replace(/^www\./, '').toLowerCase();
    const segments = u.pathname.split('/').filter(Boolean);

    const idPeertube = identifiantPeertube(segments);
    if (idPeertube) {
        return {
            url: brut,
            type: 'peertube',
            id: idPeertube,
            embedUrl: `${u.protocol}//${u.host}/videos/embed/${idPeertube}`
        };
    }

    const idYoutube = identifiantYoutube(hote, u, segments);
    if (idYoutube) {
        return { url: brut, type: 'youtube', id: idYoutube, embedUrl: `https://www.youtube.com/embed/${idYoutube}` };
    }

    // Fichier vidéo direct : lisible dans une balise <video>.
    if (/\.(mp4|webm|ogv|ogg|m4v)$/i.test(u.pathname)) {
        return { url: brut, type: 'video', id: '', embedUrl: u.href };
    }

    return { url: brut, type: 'lien', id: '', embedUrl: null };
}

/**
 * Ressources d'aide d'une compétence : texte nettoyé, vidéos analysées et
 * documents (liens).
 * Tolère l'ancien champ `video` (une seule URL) et une chaîne isolée dans
 * `videos`. Les doublons d'URL sont retirés.
 * @returns {{ aide:string, videos:Array, documents:Array<{titre:string,url:string}>, aRessource:boolean }}
 */
export function ressourcesCompetence(competence) {
    const aide = typeof competence?.aide === 'string' ? competence.aide.trim() : '';

    const bruts = [];
    if (Array.isArray(competence?.videos)) bruts.push(...competence.videos);
    else if (typeof competence?.videos === 'string') bruts.push(competence.videos);
    if (typeof competence?.video === 'string') bruts.push(competence.video);

    const vues = [];
    const videos = [];
    bruts.forEach(brut => {
        const lien = analyserRessource(brut);
        if (!lien || vues.includes(lien.url)) return;
        vues.push(lien.url);
        videos.push(lien);
    });

    // Documents : `{ titre, url }`. Un lien s'ouvre dans un onglet (le module
    // n'héberge aucun fichier). Un titre vide retombe sur l'URL.
    const urlsVues = [];
    const documents = [];
    (Array.isArray(competence?.documents) ? competence.documents : []).forEach(doc => {
        const lien = analyserRessource(doc?.url);
        if (!lien || urlsVues.includes(lien.url)) return;
        urlsVues.push(lien.url);
        const titre = (typeof doc?.titre === 'string' && doc.titre.trim()) ? doc.titre.trim() : lien.url;
        documents.push({ titre, url: lien.url });
    });

    return {
        aide,
        videos,
        documents,
        aRessource: !!(aide || videos.length || documents.length)
    };
}

/** La compétence a-t-elle quelque chose à montrer (texte ou vidéo) ? */
export function competenceAvecAide(competence) {
    return ressourcesCompetence(competence).aRessource;
}

/** Le contrat porte-t-il au moins une ressource d'aide ? */
export function aDesRessources(contrat) {
    return (contrat?.competences || []).some(competenceAvecAide);
}

/**
 * Compétences notées 1 ou 2 (« Non » / « Hésitation »), dans l'ordre du
 * contrat : celles que l'élève doit retravailler. Une compétence NON notée
 * (0) n'est pas retenue — elle n'a pas encore été jugée.
 * @returns {Array<{ competence:Object, note:number }>}
 */
export function competencesFaibles(notes, contrat) {
    return (contrat?.competences || [])
        .map(c => ({ competence: c, note: noteCompetence(notes, c.id) }))
        .filter(x => x.note >= 1 && x.note < NOTE_MAITRISE);
}

/**
 * Compétences faibles qui ont une aide à montrer : c'est la cible du panneau
 * 💡 affiché automatiquement après une auto-évaluation hésitante.
 * @returns {Array<{ competence:Object, note:number, ressources:Object }>}
 */
export function aidesCiblees(notes, contrat) {
    return competencesFaibles(notes, contrat)
        .map(x => ({ ...x, ressources: ressourcesCompetence(x.competence) }))
        .filter(x => x.ressources.aRessource);
}

/**
 * Détermine le badge atteint (sous-niveau le plus avancé VALIDÉ) d'un élève
 * pour un rôle, à partir des évaluations déjà filtrées (élève + rôle).
 * Un sous-niveau n'est validé qu'après `seuil` réussites cumulées (3 par défaut
 * pour le grimpeur, 1 pour les contrats « échelle »).
 * @param {Array} evaluations - [{ contrat, valide, valideParProf, timestamp }]
 * @param {Array} contrats - contrats du rôle (ordre croissant de difficulté)
 * @param {Object} [config] - config du module (`nbReussitesRequises`)
 * @returns {{ contrat:Object, numero:number, suffixe:string, couleur:string, label:string }|null}
 */
export function contratAtteint(evaluations, contrats, config = null) {
    const liste = (contrats || []).filter(Boolean);
    const atteints = liste.filter(c => {
        const seuil = seuilContrat(c, config);
        return seuil !== Infinity && nbReussites(evaluations, c.id) >= seuil;
    });
    if (!atteints.length) return null;
    // Le plus avancé de la chaîne : un élève entré directement en Bleu affiche
    // son Bleu, et non le Vert qu'il n'a jamais travaillé.
    return ficheContrat(liste, atteints[atteints.length - 1]);
}

