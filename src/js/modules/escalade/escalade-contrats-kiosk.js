// src/js/modules/escalade/escalade-contrats-kiosk.js
// Kiosk élève du module « Contrats » escalade.
// Flux : numéro personnel -> rôle -> contrat -> saisie -> validation -> relais.
// 100 % anonyme côté Firebase (code uniquement). Aucune donnée nominative.

import { listenContratsConfig, listenContratsEvaluations, addContratsEvaluation } from './escalade-contrats-firebase.js';
import {
    evaluerContrat,
    scoreErreur,
    NOTE_MAITRISE,
    nbReussites,
    nbPassages,
    meilleureDegaines,
    seuilContrat,
    ressourcesCompetence,
    aidesCiblees
} from './escalade-contrats-core.js';
import { COTATION_CHIFFRES, NB_ENTREES_LIBRES, construireConfigContratsDefaut } from './escalade-contrats-config.js';
import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';

let currentClasse = '';
let currentCode = '';
let currentConfig = null;
let currentRole = null;
let currentContrat = null;
let configListener = null;
let evaluationsListener = null;

// Nombre de notes reprises du contrat précédent lors d'un enchaînement.
let notesReprises = 0;
// Écran affiché : permet de rafraîchir les données (config / évaluations)
// sans renvoyer l'élève en arrière dans son parcours.
let ecranCourant = 'numero';

let saisieGrimpeur = { degaines: 0, erreurs: 0, cotationChiffre: 4, cotationLettre: 'a' };
let saisieEchelle = {};
let mesEvaluations = {};

// Réussites envoyées par CE kiosk et pas encore revenues par Firebase :
// { [contratId]: { base, envoyees } }. `base` = réussites déjà comptées au
// moment du premier envoi, pour ne pas compter deux fois la même évaluation
// quand l'écho de l'écouteur arrive. Remis à zéro à chaque changement de
// numéro (nouvel élève) et à la fermeture du module.
let reussitesSession = {};

// Dernier envoi du kiosk : sert au message de confirmation (compteur x/3,
// record de dégaines pour un contrat « activité »).
let dernierEnvoi = null;

// ============================================================
// INITIALISATION
// ============================================================
export function initContratsKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    notesReprises = 0;
    reussitesSession = {};
    dernierEnvoi = null;
    // Une modale d'aide restée ouverte ne doit pas survivre au changement
    // d'élève / à la fermeture du module.
    fermerAide();
    // Évaluations de la classe précédente : on ne les affiche pas un instant
    // dans la progression de la nouvelle classe.
    mesEvaluations = {};

    // Config par défaut immédiatement : un kiosk ne doit jamais rester vide
    // parce que la config n'a pas (encore) été transmise.
    currentConfig = construireConfigContratsDefaut();
    afficherSaisieNumero();

    if (configListener) configListener();
    configListener = listenContratsConfig(classe, (data) => {
        currentConfig = (data && Array.isArray(data.roles) && data.roles.length > 0)
            ? data
            : construireConfigContratsDefaut();
        // Une mise à jour de config ne doit jamais casser la saisie en cours :
        // on ne rafraîchit que l'écran de saisie déjà ouvert (le pavé lit la
        // liste des codes au moment de la validation, pas au rendu).
        if (ecranCourant === 'saisie' && currentContrat) afficherSaisie();
        // Les ressources d'aide viennent de la config : la ressourcethèque
        // ouverte doit suivre un changement de contrat ou de compétence.
        else if (ecranCourant === 'ressources') afficherRessourcetheque();
    });

    if (evaluationsListener) evaluationsListener();
    evaluationsListener = listenContratsEvaluations(classe, (data) => {
        mesEvaluations = data || {};
        // La moyenne « régularité » dépend du cumul des montées déjà envoyées.
        if (ecranCourant === 'saisie' && currentContrat && currentContrat.mode === 'grimpeur' && contratUtiliseMoyenne(currentContrat)) {
            afficherSaisie();
        } else if (ecranCourant === 'progression') {
            // Le mur de progression doit refléter une validation reçue après coup…
            // … ou une invalidation du professeur (niveau re-verrouillé).
            afficherProgression();
        } else if (ecranCourant === 'contrats') {
            // Le choix des couleurs dépend aussi des validations / invalidations.
            afficherContrats();
        }
    });
}

export function cleanupContratsKiosk() {
    if (configListener) { configListener(); configListener = null; }
    if (evaluationsListener) { evaluationsListener(); evaluationsListener = null; }
    fermerAide();
    currentClasse = '';
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    mesEvaluations = {};
    notesReprises = 0;
    reussitesSession = {};
    dernierEnvoi = null;
    ecranCourant = 'numero';
}

// ============================================================
// HELPERS DOM
// ============================================================
function getContainer() {
    let el = document.getElementById('contrats-module');
    if (!el) {
        el = document.createElement('div');
        el.id = 'contrats-module';
        el.className = 'space-y-4';
        const screen = document.getElementById('activity-screen');
        if (screen) screen.appendChild(el);
    }
    return el;
}

function viderContainer() {
    const el = getContainer();
    el.innerHTML = '';
    return el;
}

function rolesActifs() {
    return (currentConfig?.roles || []).filter(r => r.actif);
}

// Choisit une couleur de texte lisible selon la luminance du fond.
function texteLisible(couleur) {
    const hex = String(couleur || '').replace('#', '');
    if (hex.length < 6) return '#ffffff';
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#ffffff' : '#0f172a';
}

// Affiche la mascotte du contrat (sprite recadré) ou l'emoji en secours.
function mascotteHTML(c, taille) {
    if (c && c.image) {
        const h = Math.round(taille * 1.5);
        return `<div class="shrink-0 rounded-xl border border-white/30" style="width:${taille}px;height:${h}px;background-image:url('${c.image}');background-size:300% 200%;background-position:${c.imagePos || '0% 0%'};background-repeat:no-repeat;background-color:#fff;"></div>`;
    }
    const emoji = (c && c.emoji) ? c.emoji : '🎯';
    return `<div class="shrink-0" style="font-size:${taille}px; line-height:1">${emoji}</div>`;
}

// ============================================================
// PROGRESSION — feedback « où j'en suis / où je vais »
// ============================================================
// Liste ordonnée des couleurs (une entrée par couleur, dans l'ordre du rôle).
function couleursProgression(role) {
    const contrats = role?.contrats || [];
    const couleurs = [];
    contrats.forEach(c => {
        if (!couleurs.some(x => x.label === c.label)) {
            couleurs.push({
                label: c.label,
                couleur: c.couleur,
                titre: c.titre || c.label,
                emoji: c.emoji,
                image: c.image,
                imagePos: c.imagePos
            });
        }
    });
    return couleurs;
}

// ------------------------------------------------------------
// COMPTEURS DE RÉUSSITES (sous-niveaux du grimpeur)
// ------------------------------------------------------------
// Évaluations du numéro courant pour un rôle (toutes séances confondues).
function evaluationsDuRole(role) {
    const out = [];
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (!ev || ev.code !== currentCode) return;
        if (role?.id && ev.role && ev.role !== role.id) return;
        out.push(ev);
    });
    return out;
}

// Réussites déjà envoyées par ce kiosk et pas encore revenues par Firebase.
function compteSession(contratId) {
    const s = reussitesSession[contratId];
    return s ? s.base + s.envoyees : 0;
}

// Le rôle suit-il une chaîne de SOUS-NIVEAUX (mode grimpeur) ? Le grimpeur
// progresse de contrat en contrat : Jaune → Vert N°1 → Vert N°2 → Bleu N°1…
function roleSousNiveaux(role) {
    return (role?.contrats || []).some(c => c && c.mode === 'grimpeur');
}

// État de chaque sous-niveau du rôle pour le numéro courant :
//   { [contratId]: { contrat, activite, seuil, compte, valide, passages, record } }
// `compte` = réussites cumulées sur toutes les séances (les invalidations du
// professeur ne comptent pas) ; `passages` / `record` servent aux contrats
// « activité » (Jaune), qui s'enregistrent sans jamais se valider.
function etatContrats(role) {
    role = role || currentRole;
    const evs = evaluationsDuRole(role);
    const etat = {};
    (role?.contrats || []).forEach(c => {
        const seuil = seuilContrat(c, currentConfig);
        const activite = c.modeActivite === true || seuil === Infinity;
        const compte = Math.max(nbReussites(evs, c.id), compteSession(c.id));
        etat[c.id] = {
            contrat: c,
            activite,
            seuil,
            compte,
            valide: !activite && compte >= seuil,
            passages: nbPassages(evs, c.id),
            record: meilleureDegaines(evs, c.id)
        };
    });
    return etat;
}

// Détermine les couleurs validées par l'élève (code courant) — rôles
// « couleur » (assureur, contre-assureur, citoyen). Le grimpeur, lui, est
// affiché par sous-niveau (cf. `progressionSousNiveauxHTML`).
function positionEleve(role) {
    role = role || currentRole;
    const couleurs = couleursProgression(role);
    const etat = etatContrats(role);
    const labelsValides = new Set();
    (role?.contrats || []).forEach(c => { if (etat[c.id]?.valide) labelsValides.add(c.label); });

    let idxAtteint = -1;
    couleurs.forEach((col, i) => { if (labelsValides.has(col.label)) idxAtteint = i; });
    return { couleurs, idxAtteint, labelsValides };
}

// Sous-niveaux dont des réussites ont été invalidées par le professeur et qui
// ne sont plus validés : l'élève doit les refaire. Une nouvelle réussite
// (après l'invalidation) remplace l'ancienne et efface l'avertissement, sans
// aucune action du professeur.
function contratsInvalides(role) {
    role = role || currentRole;
    if (!role) return [];
    const evs = evaluationsDuRole(role);
    const etat = etatContrats(role);
    return (role.contrats || []).filter(c => {
        // Un contrat « activité » ne valide rien : il n'a rien à revalider.
        if (c.modeActivite) return false;
        if (etat[c.id]?.valide) return false;
        return evs.some(ev => ev.contrat === c.id && ev.valide && ev.valideParProf === false);
    });
}

// Bandeau ambre : « ton prof a invalidé ce niveau, refais-le ».
function bandeauInvalidationsHTML(role, avecRole) {
    const contrats = contratsInvalides(role);
    if (!contrats.length) return '';
    const noms = contrats.map(c => `« ${nomNiveau(c)} »`).join(', ');
    const prefixe = avecRole && role?.label ? `${role.label} · ` : '';
    return `
        <div class="mb-4 bg-amber-900/40 border-2 border-amber-600 rounded-2xl p-3">
            <p class="text-xs font-black text-amber-300 uppercase">⚠️ ${prefixe}Niveau à revalider</p>
            <p class="text-xs text-amber-100 mt-1">
                Ton professeur a invalidé ${noms}. Choisis ce niveau et refais le contrat pour le valider de nouveau.
            </p>
        </div>
    `;
}

// ------------------------------------------------------------
// DÉBLOCAGE DES NIVEAUX
// ------------------------------------------------------------
// Deux règles cohabitent :
//  · GRIMPEUR : chaîne linéaire de sous-niveaux (Jaune → Vert N°1 → Vert N°2 →
//    Bleu N°1 …). Trois points d'entrée libres — le premier sous-niveau des
//    trois premières couleurs (Jaune, Vert N°1, Bleu N°1) — et un sous-niveau
//    s'ouvre dès que le PRÉCÉDENT est validé. Pas de « niveau maximum » : un
//    élève entré directement en Bleu garde donc Vert N°2 verrouillé.
//  · ASSUREUR : déblocage par couleur (le Vert est le niveau d'entrée).
// Les autres rôles gardent le choix libre : le contre-assureur n'a qu'un niveau
// (Orange) et le citoyen reste libre.
const ROLES_PROGRESSION_SEQUENTIELLE = ['grimpeur', 'assureur'];

function roleSequentiel(role) {
    role = role || currentRole;
    return !!role && ROLES_PROGRESSION_SEQUENTIELLE.includes(role.id);
}

// Nom court d'un sous-niveau : « Vert N°1 ».
function libelleContrat(role, contrat) {
    if (!contrat) return '';
    return `${contrat.label}${suffixeContrat(role, contrat)}`;
}

// Nom lisible d'un jalon : « Vert N°1 · Gourmand ».
function nomNiveauContrat(role, contrat) {
    if (!contrat) return '';
    return contrat.titre ? `${libelleContrat(role, contrat)} · ${contrat.titre}` : libelleContrat(role, contrat);
}

// Points d'entrée libres : le premier sous-niveau des trois premières couleurs
// (Jaune, Vert N°1, Bleu N°1 par défaut). Un élève déjà grimpeur peut donc
// entrer directement en Vert ou en Bleu, sans refaire les niveaux d'avant.
function couleursEntreeLibre(role) {
    const labels = [];
    (role?.contrats || []).forEach(c => {
        if (c && c.label && !labels.includes(c.label)) labels.push(c.label);
    });
    return labels.slice(0, NB_ENTREES_LIBRES);
}

function estEntreeLibre(role, contrat) {
    const contrats = role?.contrats || [];
    if (!contrat) return false;
    if (contrats.length && contrats[0].id === contrat.id) return true;
    if (!couleursEntreeLibre(role).includes(contrat.label)) return false;
    // Seul le PREMIER sous-niveau d'une couleur d'entrée est libre.
    return contrats.find(c => c.label === contrat.label)?.id === contrat.id;
}

// Ce sous-niveau est-il verrouillé ? Renvoie le libellé du niveau à valider
// d'abord, ou null s'il est ouvert.
function blocageSousNiveau(role, contrat, etat) {
    const contrats = role?.contrats || [];
    const e = etat?.[contrat.id];
    if (!contrat || !e) return null;
    if (e.valide || e.activite || estEntreeLibre(role, contrat)) return null;
    const idx = contrats.findIndex(c => c.id === contrat.id);
    const precedent = idx > 0 ? contrats[idx - 1] : null;
    if (!precedent) return null;
    const p = etat[precedent.id];
    // Un contrat « activité » (Jaune) ne se valide jamais : il ne bloque pas.
    if (p && (p.valide || p.activite)) return null;
    return libelleContrat(role, precedent);
}

// Niveaux encore verrouillés du rôle : { contratId: libellé du niveau à valider }.
// Renvoie {} pour un rôle qui garde le choix libre.
function niveauxBloques(role) {
    role = role || currentRole;
    if (!roleSequentiel(role)) return {};
    const etat = etatContrats(role);
    const bloques = {};

    if (roleSousNiveaux(role)) {
        (role.contrats || []).forEach(c => {
            const raison = blocageSousNiveau(role, c, etat);
            if (raison) bloques[c.id] = raison;
        });
        return bloques;
    }

    // Rôles « couleur » : tout ce qui est au-delà de « niveau atteint + 1 »
    // reste verrouillé, mais une couleur déjà validée reste accessible.
    const { couleurs, idxAtteint } = positionEleve(role);
    const prochain = idxAtteint + 1;
    (role.contrats || []).forEach(c => {
        const i = couleurs.findIndex(x => x.label === c.label);
        if (i > prochain) bloques[c.id] = couleurs[prochain]?.label || couleurs[i - 1].label;
    });
    return bloques;
}

// Bouton de niveau verrouillé : grisé, non cliquable, avec le niveau à valider.
// `libelle` permet d'afficher « Vert N°2 » plutôt que le seul titre de couleur.
function boutonNiveauVerrouilleHTML(c, niveauPrecedent, libelle = null) {
    return `
        <button type="button" disabled aria-disabled="true"
                title="Valide d'abord ${niveauPrecedent} pour débloquer ${c.label}"
                class="w-full py-6 px-4 rounded-2xl font-black text-xl opacity-40 grayscale cursor-not-allowed"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex flex-col items-center gap-2">
                ${mascotteHTML(c, 56)}
                <span class="whitespace-normal break-words">🔒 ${libelle || c.titre || c.label}</span>
                <span class="text-xs font-bold">Valide d'abord ${niveauPrecedent}</span>
            </div>
        </button>
    `;
}

// Mascotte (sprite) ou pastille de couleur si le rôle n'a pas d'image.
function progressionMascotte(col, taille) {
    if (col.image) return mascotteHTML(col, taille);
    const h = Math.round(taille * 1.5);
    return `<div class="shrink-0 rounded-xl" style="width:${taille}px;height:${h}px;background:${col.couleur};"></div>`;
}

// Lisible côté élève : le travail à réaliser pour réussir le contrat visé.
function degainesCible(epreuve, sommet) {
    return epreuve.exigeSommet === false ? (epreuve.cibleDegaines || 0) : sommet;
}

function libelleErreurEpreuve(epreuve) {
    const type = epreuve.erreurType;
    if (!type || type === 'toutes') return 'erreur (toutes)';
    const err = (currentConfig?.erreurs || []).find(x => x.id === type);
    return err ? `erreur ${err.label}` : 'erreur';
}

function descriptionEpreuve(epreuve, sommet) {
    const cible = degainesCible(epreuve, sommet);
    const erreursMax = epreuve.erreursMax ?? 0;
    const cot = `${epreuve.cotationChiffre || 0}${epreuve.cotationLettre || ''}`;
    switch (epreuve.type) {
        case 'degaines':
            return `Atteindre ${cible} dégaines`;
        case 'degaines-moyenne':
            return `Moyenne de ${cible} dégaines sur l'ensemble de tes montées`;
        case 'degaines-erreurs':
            return `${cible} dégaines avec au plus ${erreursMax} ${libelleErreurEpreuve(epreuve)}`;
        case 'degaines-cotation':
            return `${cible} dégaines en ${cot} minimum`;
        case 'degaines-cotation-erreurs':
            return `${cible} dégaines en ${cot}, au plus ${erreursMax} ${libelleErreurEpreuve(epreuve)}`;
        default:
            return `Atteindre ${cible} dégaines`;
    }
}

// Travail à réaliser pour un contrat grimpeur (épreuves -> phrases lisibles).
function travauxGrimpeur(contrat, sommet) {
    return (contrat?.epreuves || []).map(ep => descriptionEpreuve(ep, sommet));
}

// Dernière évaluation connue (numéro + rôle courants) pour un contrat donné.
// Sert à montrer à l'élève ce qu'il a déjà maîtrisé sur un contrat « échelle ».
function derniereEvaluation(role, contrat) {
    let derniere = null;
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (!ev || !ev.notes) return;
        if (ev.code !== currentCode) return;
        if (role?.id && ev.role && ev.role !== role.id) return;
        if (ev.contrat !== contrat?.id) return;
        // Une saisie invalidée par le professeur ne sert plus de repère.
        if (ev.valideParProf === false) return;
        if (!derniere || (ev.timestamp || 0) > (derniere.timestamp || 0)) derniere = ev;
    });
    return derniere;
}

// Contrat « échelle » : compétences déjà maîtrisées (note 3) et celles qu'il
// reste à réussir. Sans évaluation connue, tout reste à faire.
function travauxEchelle(role, contrat) {
    const notes = derniereEvaluation(role, contrat)?.notes || {};
    const competences = contrat?.competences || [];
    const note = (id) => parseInt(notes[id], 10) || 0;
    return {
        total: competences.length,
        maitrisees: competences.filter(c => note(c.id) >= NOTE_MAITRISE),
        restantes: competences.filter(c => note(c.id) < NOTE_MAITRISE)
    };
}

// Nom lisible d'un niveau : « Bleu · J'assure en moulinette en hauteur ».
function nomNiveau(col) {
    if (!col) return '';
    return (col.titre && col.titre !== col.label) ? `${col.label} · ${col.titre}` : col.label;
}

// Bloc « Je vise … » : le contrat suivant et le travail qu'il reste à réussir.
// `etatCible` porte le compteur de réussites du sous-niveau visé (x/3).
function objectifProgressionHTML(role, cible, sommet, etatCible = null) {
    if (!cible) return '';
    let resume = '';
    let liste = [];

    if (cible.mode === 'echelle') {
        const { maitrisees, restantes, total } = travauxEchelle(role, cible);
        liste = restantes.map(c => c.label);
        if (!restantes.length) {
            resume = `Les ${total} compétences sont déjà maîtrisées : retente ce contrat pour le valider.`;
        } else if (maitrisees.length) {
            resume = `${maitrisees.length}/${total} compétence(s) déjà maîtrisée(s) — il en reste ${restantes.length} à réussir.`;
        } else {
            resume = `${total} compétence(s) à réussir, toutes notées 3 · Sans hésitation.`;
        }
    } else if (cible.modeActivite === true) {
        // Niveau « découverte » (Jaune) : on n'y valide rien, on y enregistre
        // des passages. Le seul repère est le record de dégaines.
        liste = travauxGrimpeur(cible, sommet);
        resume = `Niveau découverte : chaque passage est enregistré (record ${etatCible?.record || 0} dégaine(s)).`;
    } else {
        liste = travauxGrimpeur(cible, sommet);
        const seuil = etatCible?.seuil || 1;
        const compte = Math.min(etatCible?.compte || 0, seuil);
        const travail = liste.length > 1 ? 'Toutes ces épreuves doivent être réussies. ' : '';
        resume = seuil > 1
            ? `${travail}${compte}/${seuil} réussite(s) comptée(s) : le niveau se valide ${seuil} fois.`
            : travail.trim();
    }

    const max = 12;
    const visibles = liste.slice(0, max);
    const reste = liste.length - visibles.length;

    return `
            <div class="mt-3 pt-3 border-t border-slate-700 text-left">
                <p class="text-[11px] font-black text-amber-400 uppercase mb-1">
                    Je vise : ${cible.label}${suffixeContrat(role, cible)}${cible.titre ? ' · ' + cible.titre : ''}
                </p>
                ${cible.descriptif ? `<p class="text-[11px] text-slate-400 mb-1">${cible.descriptif}</p>` : ''}
                ${resume ? `<p class="text-[11px] text-slate-300 mb-1">${resume}</p>` : ''}
                <ul class="space-y-1">
                    ${visibles.map(t => `<li class="text-xs text-slate-200 flex gap-1.5"><span class="text-amber-400">•</span><span class="flex-1">${t}</span></li>`).join('')}
                    ${reste > 0 ? `<li class="text-[11px] text-slate-500">+ ${reste} autre(s)</li>` : ''}
                </ul>
            </div>
    `;
}

// Prochain sous-niveau à réussir : le premier ouvert, non validé et hors
// contrat « activité » (le Jaune s'enregistre mais ne se valide pas).
function prochainContratObjectif(role, etat) {
    const bloques = niveauxBloques(role);
    return (role?.contrats || []).find(c => {
        const e = etat?.[c.id];
        return e && !e.valide && !e.activite && !bloques[c.id];
    }) || null;
}

function suffixeContrat(role, contrat) {
    if (!contrat) return '';
    const memeCouleur = (role?.contrats || []).filter(c => c.label === contrat.label);
    if (memeCouleur.length < 2) return '';
    return ` N°${memeCouleur.findIndex(c => c.id === contrat.id) + 1}`;
}

// Bloc visuel de progression : mascottes alignées + niveau actuel + objectif
// détaillé (le travail à réaliser pour le prochain niveau).
// Le grimpeur est affiché par SOUS-NIVEAU (avec son compteur de réussites) ;
// les autres rôles gardent l'affichage par COULEUR.
function progressionHTML(role) {
    role = role || currentRole;
    if (!role) return '';
    const etat = etatContrats(role);
    return roleSousNiveaux(role)
        ? progressionSousNiveauxHTML(role, etat)
        : progressionCouleursHTML(role, etat);
}

function progressionCouleursHTML(role, etat) {
    const { couleurs, idxAtteint, labelsValides } = positionEleve(role);
    if (couleurs.length === 0) return '';

    const cellules = couleurs.map((col, i) => {
        const atteint = labelsValides.has(col.label);
        const actuel = i === idxAtteint;
        const objectif = !atteint && i === idxAtteint + 1;
        const dim = (atteint || objectif) ? '' : 'opacity-25 grayscale';
        let ring = '';
        if (actuel) ring = 'ring-4 ring-emerald-400';
        else if (objectif) ring = 'ring-4 ring-amber-400 animate-pulse';
        let badge = '<span class="text-sm leading-none opacity-0">·</span>';
        if (actuel) badge = '<span class="text-emerald-400 text-sm leading-none">✓</span>';
        else if (objectif) badge = '<span class="text-amber-400 text-sm leading-none">🎯</span>';
        else if (atteint) badge = '<span class="text-emerald-400/60 text-sm leading-none">✓</span>';
        return `
            <div class="flex flex-col items-center gap-1 ${dim}" title="${nomNiveau(col)}">
                <div class="rounded-xl ${ring}">${progressionMascotte(col, 40)}</div>
                <div class="text-[10px] font-bold text-slate-300 text-center leading-tight w-16">${col.label}</div>
                <div class="h-4">${badge}</div>
            </div>
        `;
    });

    const items = cellules.join('<div class="text-slate-600 text-lg px-0.5">›</div>');
    const actuelle = idxAtteint >= 0 ? couleurs[idxAtteint] : null;
    const suivante = couleurs[idxAtteint + 1] || null;
    const toutValide = couleurs.every(col => labelsValides.has(col.label));

    // Le titre du niveau est affiché ici (et non sous la mascotte) : les titres
    // assureur sont longs et casseraient l'alignement du mur de progression.
    const ligneActuelle = actuelle
        ? `Tu es au niveau <b class="text-emerald-400">${nomNiveau(actuelle)}</b>.`
        : 'Aucun niveau validé pour le moment.';
    const ligneObjectif = suivante
        ? `Prochain objectif : <b class="text-amber-400">${nomNiveau(suivante)}</b>.`
        : (toutValide ? '🏆 Tu as tout validé, bravo !' : 'Continue, tu progresses !');

    // Détail du travail visé : ce que l'élève doit concrètement réussir.
    const sommet = currentConfig?.nbDegainesMax || 7;
    const cible = prochainContratObjectif(role, etat);
    const objectifHTML = objectifProgressionHTML(role, cible, sommet, cible ? etat[cible.id] : null);

    return `
        <div class="bg-slate-900 p-4 rounded-2xl border border-slate-700 mb-4 max-w-2xl mx-auto">
            <p class="text-xs font-black text-slate-400 uppercase mb-3 text-center">Ma progression${role?.label ? ' · ' + role.label : ''}</p>
            <div class="flex items-center justify-center flex-wrap gap-y-2">${items}</div>
            <p class="text-xs text-slate-300 mt-3 text-center">${ligneActuelle}</p>
            <p class="text-xs text-slate-300 text-center mt-0.5">${ligneObjectif}</p>
            ${objectifHTML}
        </div>
    `;
}

// Mur de progression du grimpeur : un jalon par SOUS-NIVEAU, avec sous chaque
// jalon le compteur de réussites (x/3), le nombre de passages + le record de
// dégaines pour le niveau « découverte », et un cadenas 🔒 pour les niveaux
// pas encore ouverts.
function progressionSousNiveauxHTML(role, etat) {
    const contrats = role?.contrats || [];
    if (!contrats.length) return '';

    const bloques = niveauxBloques(role);
    const objectif = prochainContratObjectif(role, etat);
    const valides = contrats.filter(c => etat[c.id]?.valide);
    const evaluables = contrats.filter(c => !etat[c.id]?.activite);

    const cellules = contrats.map(c => {
        const e = etat[c.id] || {};
        const verrouille = !!bloques[c.id];
        const dim = verrouille ? 'opacity-25 grayscale' : '';
        let ring = '';
        if (e.valide) ring = 'ring-4 ring-emerald-400';
        else if (objectif && objectif.id === c.id) ring = 'ring-4 ring-amber-400 animate-pulse';

        let badge = '<span class="text-sm leading-none opacity-0">·</span>';
        if (e.valide) {
            badge = '<span class="text-emerald-400 text-sm leading-none">✓</span>';
        } else if (e.activite) {
            badge = `<span class="text-[10px] font-black text-amber-300 leading-none">${e.passages || 0} pass.</span>`;
        } else if (verrouille) {
            badge = '<span class="text-slate-400 text-xs leading-none">🔒</span>';
        } else {
            badge = `<span class="text-[10px] font-black text-amber-300 leading-none">${Math.min(e.compte || 0, e.seuil || 1)}/${e.seuil || 1}</span>`;
        }

        const titre = e.activite
            ? `${nomNiveauContrat(role, c)} — niveau découverte : ${e.passages || 0} passage(s), record ${e.record || 0} dégaine(s)`
            : `${nomNiveauContrat(role, c)}${verrouille ? ` — valide d'abord ${bloques[c.id]}` : ` · ${Math.min(e.compte || 0, e.seuil || 1)}/${e.seuil || 1} réussite(s)`}`;

        return `
            <div class="flex flex-col items-center gap-1 ${dim}" title="${titre}">
                <div class="rounded-xl ${ring}">${progressionMascotte(c, 40)}</div>
                <div class="text-[10px] font-bold text-slate-300 text-center leading-tight w-16">${libelleContrat(role, c)}</div>
                <div class="h-4">${badge}</div>
            </div>
        `;
    });

    const items = cellules.join('<div class="text-slate-600 text-lg px-0.5">›</div>');
    const dernierValide = valides.length ? valides[valides.length - 1] : null;
    const ligneActuelle = dernierValide
        ? `Tu es au niveau <b class="text-emerald-400">${nomNiveauContrat(role, dernierValide)}</b>.`
        : 'Aucun niveau validé pour le moment.';
    const ligneObjectif = objectif
        ? `Prochain objectif : <b class="text-amber-400">${nomNiveauContrat(role, objectif)}</b> · ${Math.min(etat[objectif.id].compte, etat[objectif.id].seuil)}/${etat[objectif.id].seuil} réussite(s).`
        : (valides.length === evaluables.length ? '🏆 Tu as tout validé, bravo !' : 'Continue, tu progresses !');

    // Détail du travail visé + rappel de la règle de validation (x/3).
    const sommet = currentConfig?.nbDegainesMax || 7;
    const objectifHTML = objectifProgressionHTML(role, objectif, sommet, objectif ? etat[objectif.id] : null);
    const contratGrimpeur = contrats.find(c => !etat[c.id]?.activite);
    const seuil = contratGrimpeur ? seuilContrat(contratGrimpeur, currentConfig) : 1;
    const regle = (seuil > 1 && seuil !== Infinity) ? `Chaque niveau se valide ${seuil} fois.` : '';

    return `
        <div class="bg-slate-900 p-4 rounded-2xl border border-slate-700 mb-4 max-w-2xl mx-auto">
            <p class="text-xs font-black text-slate-400 uppercase mb-3 text-center">Ma progression${role?.label ? ' · ' + role.label : ''}</p>
            <div class="flex items-center justify-center flex-wrap gap-y-2">${items}</div>
            <p class="text-xs text-slate-300 mt-3 text-center">${ligneActuelle}</p>
            <p class="text-xs text-slate-300 text-center mt-0.5">${ligneObjectif}</p>
            ${regle ? `<p class="text-[10px] text-slate-500 text-center mt-1">${regle}</p>` : ''}
            ${objectifHTML}
        </div>
    `;
}

// ============================================================
// ÉCRAN 1 — SAISIE DU NUMÉRO PERSONNEL
// ============================================================
function afficherSaisieNumero() {
    ecranCourant = 'numero';
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    // Aucune aide ne doit rester ouverte d'un élève à l'autre.
    fermerAide();
    // Nouveau numéro = nouvel élève : les compteurs optimistes de la session
    // précédente ne le concernent pas.
    reussitesSession = {};
    dernierEnvoi = null;

    const renderPave = (erreur = '') => {
        afficherPaveCode(getContainer(), {
            titre: 'Contrats escalade',
            sousTitre: 'Entre ton numéro personnel',
            emoji: '⛰️',
            maxLength: 4,
            prefixe: 'contrats',
            erreur,
            onQuitter: () => window.contratsKioskQuitter(),
            labelQuitter: '← Quitter',
            onValider: (numero) => {
                const codes = Array.isArray(currentConfig?.codes) ? currentConfig.codes : null;
                if (codes && codes.length > 0 && !codes.includes(numero)) {
                    renderPave(`Code ${numero} inconnu. Vérifie auprès de ton prof.`);
                    return;
                }
                currentCode = numero;
                afficherProgression();
            }
        });
    };
    renderPave('');
}

// ============================================================
// ÉCRAN 1bis — MA PROGRESSION (feedback « où j'en suis / où je vais »)
// ============================================================
// Tous les rôles actifs sont affichés (avant : le grimpeur seul, ce qui
// masquait la progression d'assureur / citoyen).
// Contre-assureur et assureur progressent EN PARALLÈLE : ils sont donc côte à
// côte (deux colonnes), sous le bloc grimpeur qui garde toute la largeur.
function blocsProgression(roles) {
    const grimpeur = roles.find(r => r.id === 'grimpeur');
    const autres = roles.filter(r => r.id !== 'grimpeur');
    const blocGrimpeur = grimpeur ? progressionHTML(grimpeur) : '';
    const blocAutres = autres.length
        ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">${
            autres.map(r => progressionHTML(r)).join('')
        }</div>`
        : '';
    return blocGrimpeur + blocAutres;
}

function afficherProgression() {
    ecranCourant = 'progression';
    const container = viderContainer();
    const roles = rolesActifs();
    const blocs = blocsProgression(roles);
    // Invalidation(s) du professeur : l'élève doit savoir tout de suite quel
    // niveau refaire (le niveau concerné est aussi re-verrouillé).
    const invalidationsHTML = roles
        .map(r => bandeauInvalidationsHTML(r, roles.length > 1))
        .filter(Boolean)
        .join('');
    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <div class="text-4xl mb-1 text-center">👋</div>
            <h2 class="text-xl font-black text-white mb-1 text-center">Numéro <span class="text-yellow-400">${currentCode}</span></h2>
            <p class="text-xs text-slate-400 mb-4 text-center">Voici où tu en es dans tes contrats.</p>
            ${invalidationsHTML}
            ${blocs || '<p class="text-sm text-slate-400 text-center mb-4">Aucun contrat défini pour le moment.</p>'}
            <button onclick="window.contratsKioskContinuer()" class="w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">▶️ Choisir mon rôle</button>
            <button onclick="window.contratsKioskEleveSuivant()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de numéro</button>
        </div>
    `;
}

window.contratsKioskContinuer = function() {
    afficherRoles();
};

// ============================================================
// ÉCRAN 2 — CHOIX DU RÔLE
// ============================================================
function afficherRoles() {
    ecranCourant = 'roles';
    const container = viderContainer();
    const roles = rolesActifs();

    if (roles.length === 0) {
        container.innerHTML = `
            <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
                <p class="text-slate-400">⏳ Aucun rôle activé par le professeur.</p>
                <button onclick="window.contratsKioskQuitter()" class="mt-4 bg-slate-700 px-6 py-3 rounded-xl font-black text-sm text-white active:scale-95">← Quitter</button>
            </div>
        `;
        return;
    }

    const icones = { grimpeur: '🧗', 'contre-assureur': '🛡️', assureur: '🪢', citoyen: '🤝' };
    const boutons = roles.map(r => `
        <button onclick="window.contratsKioskChoisirRole('${r.id}')"
                class="w-full bg-slate-700 hover:bg-slate-600 py-8 px-4 rounded-2xl font-black text-xl text-white active:scale-95 transition-transform">
            <span class="block text-4xl mb-2">${icones[r.id] || '🎯'}</span>
            <span class="block whitespace-normal break-words">${r.label}</span>
        </button>
    `).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Quel est ton rôle ?</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">Numéro : <span class="text-yellow-400 font-black">${currentCode}</span></p>
            <div class="space-y-3">${boutons}</div>
            <button onclick="window.contratsKioskEleveSuivant()" class="mt-4 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de numéro</button>
        </div>
    `;
}

window.contratsKioskChoisirRole = function(roleId) {
    currentRole = rolesActifs().find(r => r.id === roleId) || null;
    if (!currentRole) return;
    afficherContrats();
};

// ============================================================
// ÉCRAN 3 — CHOIX DU CONTRAT (couleur puis numéro)
// ============================================================
function couleursDistinctes() {
    const vues = [];
    const out = [];
    (currentRole?.contrats || []).forEach(c => {
        if (!vues.includes(c.label)) {
            vues.push(c.label);
            out.push(c);
        }
    });
    return out;
}

function contratsDeCouleur(label) {
    return (currentRole?.contrats || []).filter(c => c.label === label);
}

// Rappel affiché sous une couleur : « ✓ validé », le compteur du sous-niveau en
// cours (« 2/3 ») ou le nombre de passages d'un contrat « activité » (Jaune).
function resumeCouleurHTML(label, etat) {
    const contrats = contratsDeCouleur(label).filter(c => etat?.[c.id]);
    if (!contrats.length) return '';
    const valides = contrats.filter(c => etat[c.id].valide).length;
    if (valides === contrats.length) return '<span class="text-sm font-black opacity-90">✓ validé</span>';
    const activite = contrats.find(c => etat[c.id].activite);
    if (activite) return `<span class="text-xs font-black opacity-90">${etat[activite.id].passages} passage(s)</span>`;
    const enCours = contrats.find(c => !etat[c.id].valide);
    if (!enCours) return '';
    const e = etat[enCours.id];
    return e.seuil > 1
        ? `<span class="text-xs font-black opacity-90">${Math.min(e.compte, e.seuil)}/${e.seuil}</span>`
        : '';
}

function afficherContrats() {
    ecranCourant = 'contrats';
    const container = viderContainer();
    if (!currentRole || !currentRole.contrats || currentRole.contrats.length === 0) {
        container.innerHTML = `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center"><p class="text-slate-400">Aucun contrat défini pour ce rôle.</p></div>`;
        return;
    }

    const bloques = niveauxBloques(currentRole);
    const etat = etatContrats(currentRole);
    const boutons = couleursDistinctes().map(c => {
        // Grimpeur : la couleur reste cliquable tant qu'UN de ses sous-niveaux
        // est ouvert (Vert N°1 est un point d'entrée libre, Vert N°2 non).
        // Assureur : la couleur entière se déverrouille avec la précédente.
        const deLaCouleur = contratsDeCouleur(c.label);
        const verrouilles = deLaCouleur.filter(x => bloques[x.id]);
        if (deLaCouleur.length > 0 && verrouilles.length === deLaCouleur.length) {
            return boutonNiveauVerrouilleHTML(c, bloques[verrouilles[0].id]);
        }
        return `
        <button onclick="window.contratsKioskChoisirCouleur('${c.label}')"
                class="w-full py-6 px-4 rounded-2xl font-black text-xl active:scale-95 transition-transform"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex flex-col items-center gap-2">
                ${mascotteHTML(c, 56)}
                <span class="whitespace-normal break-words">${c.titre || c.label}</span>
                ${resumeCouleurHTML(c.label, etat)}
            </div>
        </button>
    `;
    }).join('');

    // Ressourcethèque : proposée seulement si le rôle porte au moins une aide
    // (le grimpeur n'en a pas, ses contrats n'ont pas de compétences).
    const boutonRessources = competencesAvecRessources(currentRole).length
        ? `<button onclick="window.contratsKioskRessourcetheque()" class="mt-3 w-full bg-slate-900 border border-amber-700 py-3 rounded-2xl font-black text-sm text-amber-200 active:scale-95">💡 Ressourcethèque — aides et vidéos</button>`
        : '';

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Choisis ta couleur de contrat</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">${currentRole.label} · Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
            ${bandeauInvalidationsHTML(currentRole, false)}
            <div class="space-y-3">${boutons}</div>
            ${boutonRessources}
            <button onclick="window.contratsKioskRetourRoles()" class="mt-4 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de rôle</button>
        </div>
    `;
}

window.contratsKioskChoisirCouleur = function(label) {
    const contrats = contratsDeCouleur(label);
    if (contrats.length === 1) {
        choisirContrat(contrats[0].id);
    } else {
        afficherNumeros(label);
    }
};

function afficherNumeros(label) {
    ecranCourant = 'numeros';
    const container = viderContainer();
    const contrats = contratsDeCouleur(label);
    const bloques = niveauxBloques(currentRole);
    const etat = etatContrats(currentRole);

    const boutons = contrats.map(c => {
        // Verrouillage PAR SOUS-NIVEAU : pour le grimpeur, Vert N°1 (entrée
        // libre) et Vert N°2 n'ont pas le même état.
        if (bloques[c.id]) return boutonNiveauVerrouilleHTML(c, bloques[c.id], libelleContrat(currentRole, c));
        const e = etat[c.id] || {};
        const compteur = e.valide
            ? '<span class="text-xs font-black">✓ validé</span>'
            : (e.activite
                ? `<span class="text-xs font-black">${e.passages || 0} passage(s) · record ${e.record || 0}</span>`
                : (e.seuil > 1
                    ? `<span class="text-xs font-black">${Math.min(e.compte || 0, e.seuil)}/${e.seuil} réussite(s)</span>`
                    : ''));
        return `
        <button onclick="window.contratsKioskChoisirContrat('${c.id}')"
                class="w-full py-4 px-3 rounded-2xl font-black active:scale-95 transition-transform text-left"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex items-center gap-3">
                ${mascotteHTML(c, 48)}
                <div>
                    <div class="text-xl whitespace-normal break-words">${libelleContrat(currentRole, c)}${c.titre ? ' · ' + c.titre : ''}</div>
                    <div class="text-sm font-normal opacity-90 mt-1 whitespace-normal break-words">${c.descriptif || ''}</div>
                    ${compteur ? `<div class="mt-1">${compteur}</div>` : ''}
                </div>
            </div>
        </button>
    `;
    }).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Choisis ton niveau</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">${label} · Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
            <div class="space-y-3">${boutons}</div>
            <button onclick="window.contratsKioskRetourCouleurs()" class="mt-4 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de couleur</button>
        </div>
    `;
}

window.contratsKioskRetourRoles = function() {
    afficherRoles();
};

window.contratsKioskRetourCouleurs = function() {
    afficherContrats();
};

window.contratsKioskChoisirContrat = function(contratId) {
    choisirContrat(contratId);
};

function choisirContrat(contratId, options = {}) {
    currentContrat = (currentRole?.contrats || []).find(c => c.id === contratId) || null;
    if (!currentContrat) return;

    // Garde-fou : un niveau verrouillé ne doit jamais s'ouvrir, même si le clic
    // vient d'un écran périmé (config reçue entre-temps, retour arrière…).
    // `forcer` est réservé à l'enchaînement « ➡️ Contrat suivant », proposé
    // juste après la validation du niveau précédent.
    if (!options.forcer) {
        const niveauPrecedent = niveauxBloques(currentRole)[currentContrat.id];
        if (niveauPrecedent) {
            alert(`🔒 Valide d'abord ${niveauPrecedent} pour débloquer ${libelleContrat(currentRole, currentContrat)}.`);
            afficherContrats();
            return;
        }
    }

    // Garde-fou : un contrat « échelle » sans compétence (niveau créé par le
    // professeur mais pas encore rempli) ne peut pas être validé — mieux vaut
    // le dire que d'ouvrir une saisie vide.
    if (currentContrat.mode !== 'grimpeur' && !(currentContrat.competences || []).length) {
        alert(`⚠️ ${libelleContrat(currentRole, currentContrat)} n'a pas encore de compétence. Préviens ton professeur.`);
        afficherContrats();
        return;
    }

    saisieGrimpeur = { degaines: 0, erreurs: 0, cotationChiffre: 4, cotationLettre: 'a' };
    saisieEchelle = {};
    notesReprises = 0;

    // Enchaînement : on ne reprend que les compétences DÉJÀ MAÎTRISÉES (note 3).
    // Reprendre une note 1 ou 2 laisserait croire qu'elle est acquise, alors que
    // la validation exige 3 partout : l'élève doit renoter ce qui n'est pas sûr.
    const reprise = options && options.reprise;
    if (reprise) {
        (currentContrat.competences || []).forEach(comp => {
            const note = parseInt(reprise[comp.id], 10);
            if (note >= NOTE_MAITRISE) {
                saisieEchelle[comp.id] = note;
                notesReprises++;
            }
        });
    }

    afficherSaisie();
}

// ============================================================
// ÉCRAN 4 — SAISIE (selon le mode du contrat)
// ============================================================
function afficherSaisie() {
    ecranCourant = 'saisie';
    const container = viderContainer();
    const c = currentContrat;
    const sommet = currentConfig?.nbDegainesMax || 7;

    // Le TITRE du niveau est mis en avant (ex. « J'assure en moulinette en
    // hauteur »), la couleur et le descriptif servant de repères secondaires.
    const titreNiveau = c.titre || c.label;
    const reperes = [c.titre ? `Niveau ${c.label}` : '', c.descriptif || ''].filter(Boolean).join(' · ');
    // Consigne de travail du niveau (éditée par le professeur) : c'est ce que
    // l'élève doit faire pour réussir CE niveau précis.
    const consigne = typeof c.consigne === 'string' ? c.consigne.trim() : '';
    const entete = `
        <div class="bg-slate-800 p-5 rounded-2xl border-2" style="border-color:${c.couleur};">
            <h2 class="text-xl font-black text-white mb-1 text-center">${currentRole.label} — ${c.emoji ? c.emoji + ' ' : ''}${titreNiveau}${suffixeContrat(currentRole, c)}</h2>
            <p class="text-xs text-slate-300 mb-1 text-center">${reperes}</p>
            <p class="text-xs text-slate-400 mb-4 text-center">Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
            ${consigne ? `
                <div class="mb-4 bg-amber-900/30 border border-amber-700 rounded-xl p-3 text-left">
                    <p class="text-[11px] font-black text-amber-300 uppercase mb-1">📋 Ta consigne</p>
                    <p class="text-sm font-bold text-amber-100">${texteMultiligne(consigne)}</p>
                </div>` : ''}
    `;

    const corps = (c.mode === 'grimpeur') ? saisieGrimpeurHTML(c, sommet) : saisieEchelleHTML(c);

    // Compteur de réussites (x/3) ou rappel du mode « découverte » (Jaune).
    const compteurHTML = blocCompteurSaisieHTML(c, etatContrats(currentRole)[c.id] || null);

    // Note de transparence quand des notes du contrat précédent sont reprises.
    const repriseHTML = (notesReprises > 0)
        ? `<div class="mb-3 bg-amber-900/40 border border-amber-700 rounded-xl p-2 text-center">
                <p class="text-[11px] font-bold text-amber-300">${notesReprises} note(s) reprise(s) du contrat précédent — vérifie-les.</p>
                <button onclick="window.contratsKioskEffacerReprises()" class="mt-1 text-[11px] font-black text-amber-200 underline">Tout effacer</button>
           </div>`
        : '';

    container.innerHTML = entete + compteurHTML + repriseHTML + corps + `
            <button onclick="window.contratsKioskEnvoyer()" class="w-full bg-emerald-600 py-5 rounded-3xl text-xl font-black uppercase text-white active:scale-95">📤 Valider</button>
            <button onclick="window.contratsKioskRetourContrats()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de contrat</button>
        </div>
    `;
}

// Rappel affiché au-dessus de la saisie :
//  · contrat « activité » (Jaune) : mode découverte, passages et record ;
//  · contrat grimpeur : compteur de réussites « 2/3 — encore 1 » ;
//  · contrat « échelle » : rien ici (la règle « toutes les compétences à 3 »
//    est rappelée dans le corps de la saisie).
function blocCompteurSaisieHTML(contrat, etat) {
    if (!contrat || !etat) return '';
    if (etat.activite) {
        return `
            <div class="mb-4 bg-slate-900 p-3 rounded-xl border border-amber-700 text-center">
                <p class="text-xs font-black text-amber-300 uppercase">🔎 Niveau découverte</p>
                <p class="text-[11px] text-slate-300 mt-1">Chaque passage est enregistré : aucun seuil à atteindre.</p>
                <p class="text-[11px] text-slate-400 mt-1">Record : <b class="text-amber-300">${etat.record || 0} dégaine(s)</b> · ${etat.passages || 0} passage(s)</p>
            </div>
        `;
    }
    if (contrat.mode !== 'grimpeur' || !(etat.seuil > 1) || etat.seuil === Infinity) return '';
    const compte = Math.min(etat.compte || 0, etat.seuil);
    const reste = Math.max(0, etat.seuil - compte);
    return `
        <div class="mb-4 bg-slate-900 p-3 rounded-xl border border-slate-600 text-center">
            <p class="text-2xl font-black ${etat.valide ? 'text-emerald-400' : 'text-amber-400'}">${compte}/${etat.seuil}</p>
            <p class="text-[11px] text-slate-400">${etat.valide
                ? "Niveau déjà validé — tu peux le refaire pour t'entraîner."
                : `réussite(s) comptée(s) — encore ${reste} pour valider`}</p>
        </div>
    `;
}

function contratUtiliseErreurs(c) {
    return (c.epreuves || []).some(e => e.type.includes('erreurs'));
}

function contratUtiliseCotation(c) {
    return (c.epreuves || []).some(e => e.type.includes('cotation'));
}

function contratUtiliseMoyenne(c) {
    return (c.epreuves || []).some(e => e.type === 'degaines-moyenne');
}

function labelErreurContrat(c) {
    const ep = (c.epreuves || []).find(e => e.type.includes('erreurs'));
    const t = ep?.erreurType;
    if (!t || t === 'toutes') return 'Score erreur (toutes)';
    const err = (currentConfig?.erreurs || []).find(x => x.id === t);
    return err ? `Score erreur ${err.label}` : 'Score erreur';
}

function cumulVert() {
    const seance = currentConfig?.seance || 1;
    const asc = Object.values(mesEvaluations).filter(ev =>
        ev && ev.code === currentCode &&
        String(ev.seance) === String(seance) &&
        ev.role === 'grimpeur'
    );
    const total = asc.reduce((s, ev) => s + (parseInt(ev.degaines, 10) || 0), 0) + (saisieGrimpeur.degaines || 0);
    return { totalDegaines: total, nbAscents: asc.length + 1 };
}

function saisieGrimpeurHTML(c, sommet) {
    let html = stepperHTML('Dégaines atteintes', saisieGrimpeur.degaines,
        'window.contratsKioskSetDegaines(-1)', 'window.contratsKioskSetDegaines(1)');

    if (contratUtiliseMoyenne(c)) {
        const cumul = cumulVert();
        const moyenne = cumul.nbAscents > 0 ? cumul.totalDegaines / cumul.nbAscents : 0;
        html += `
            <div class="mb-4 bg-slate-900 p-3 rounded-xl border border-slate-600 text-center">
                <p class="text-xs font-bold text-slate-400 uppercase mb-1">Moyenne dégaines / ascensions</p>
                <div class="text-2xl font-black ${moyenne >= sommet ? 'text-emerald-400' : 'text-amber-400'}">${Math.round(moyenne * 10) / 10} / ${sommet}</div>
                <p class="text-[10px] text-slate-500">${cumul.nbAscents} montée(s) cumulée(s)</p>
            </div>
        `;
    }

    if (contratUtiliseErreurs(c)) {
        html += stepperErreurHTML(labelErreurContrat(c), saisieGrimpeur.erreurs);
    }

    if (contratUtiliseCotation(c)) {
        html += `
            <p class="text-xs font-bold text-slate-400 uppercase mb-1">Cotation de la voie</p>
            <div class="grid grid-cols-5 gap-2 mb-3">
                ${COTATION_CHIFFRES.map(n => `<button onclick="window.contratsKioskSetCotChiffre(${n})" class="py-3 rounded-xl font-black text-white ${saisieGrimpeur.cotationChiffre === n ? 'bg-blue-600' : 'bg-slate-700'}">${n}</button>`).join('')}
            </div>
            <div class="grid grid-cols-3 gap-2 mb-4">
                ${['a', 'b', 'c'].map(l => `<button onclick="window.contratsKioskSetCotLettre('${l}')" class="py-3 rounded-xl font-black text-white ${saisieGrimpeur.cotationLettre === l ? 'bg-blue-600' : 'bg-slate-700'}">${l}</button>`).join('')}
            </div>
        `;
    }

    return html;
}

function stepperHTML(label, valeur, onMoins, onPlus) {
    return `
        <div class="mb-4">
            <p class="text-xs font-bold text-slate-400 uppercase mb-1">${label}</p>
            <div class="flex items-center justify-center gap-4">
                <button onclick="${onMoins}" class="bg-slate-700 hover:bg-slate-600 w-16 h-16 rounded-2xl font-black text-2xl text-white active:scale-95">−</button>
                <div class="bg-slate-950 border-2 border-slate-700 rounded-2xl w-24 h-16 flex items-center justify-center text-3xl font-black text-emerald-400">${valeur}</div>
                <button onclick="${onPlus}" class="bg-slate-700 hover:bg-slate-600 w-16 h-16 rounded-2xl font-black text-2xl text-white active:scale-95">+</button>
            </div>
        </div>
    `;
}

// Scoreur d'erreurs : affiche le SCORE (9 = aucune erreur), démarre à 9.
// « − » signale une erreur (score baisse), « + » corrige (score remonte).
function stepperErreurHTML(label, nbErreurs) {
    const score = scoreErreur(nbErreurs);
    const couleur = score >= 9 ? 'text-emerald-400' : score >= 7 ? 'text-amber-400' : 'text-red-400';
    return `
        <div class="mb-4">
            <p class="text-xs font-bold text-slate-400 uppercase mb-1">${label}</p>
            <div class="flex items-center justify-center gap-4">
                <button onclick="window.contratsKioskSetErreur(1)" class="bg-slate-700 hover:bg-slate-600 w-16 h-16 rounded-2xl font-black text-2xl text-white active:scale-95">−</button>
                <div class="bg-slate-950 border-2 border-slate-700 rounded-2xl w-24 h-16 flex items-center justify-center text-3xl font-black ${couleur}">${score}</div>
                <button onclick="window.contratsKioskSetErreur(-1)" class="bg-slate-700 hover:bg-slate-600 w-16 h-16 rounded-2xl font-black text-2xl text-white active:scale-95">+</button>
            </div>
        </div>
    `;
}

function saisieEchelleHTML(c) {
    const competences = c.competences || [];
    const notees = competences.filter(comp => saisieEchelle[comp.id] !== undefined).length;
    const maitrisees = competences.filter(comp => (saisieEchelle[comp.id] || 0) >= NOTE_MAITRISE).length;

    // Aide contextuelle : le 💡 n'apparaît que sur les compétences qui ont
    // quelque chose à montrer (texte ou vidéo).
    const avecAide = competences.filter(comp => ressourcesCompetence(comp).aRessource).length;

    const entete = `
        <div class="mb-3 bg-slate-900 p-3 rounded-xl border border-slate-600">
            <p class="text-[11px] font-bold text-slate-300">
                Toutes les compétences doivent être notées <b class="text-emerald-400">3 · Sans hésitation</b> pour valider ce contrat.
            </p>
            <p class="text-[11px] text-slate-500 mt-1">${notees}/${competences.length} notée(s) · ${maitrisees} maîtrisée(s)</p>
            ${avecAide > 0 ? `<p class="text-[11px] text-amber-300 mt-1">💡 Un doute ? Le bouton à côté de la compétence ouvre son aide.</p>` : ''}
        </div>
    `;

    const lignes = competences.map((comp, i) => {
        const v = saisieEchelle[comp.id] || 0;
        const r = ressourcesCompetence(comp);
        const boutonAide = r.aRessource
            ? `<button onclick="window.contratsKioskAide('${comp.id}')"
                       class="shrink-0 bg-slate-800 border border-amber-600 px-3 py-1.5 rounded-xl font-black text-base text-amber-300 active:scale-95"
                       aria-label="Aide et vidéo">💡</button>`
            : '';
        // Après une hésitation (note 1 ou 2), l'aide est proposée tout de suite,
        // sous les trois boutons de la compétence concernée.
        const rappelAide = (r.aRessource && v > 0 && v < NOTE_MAITRISE)
            ? `<button onclick="window.contratsKioskAide('${comp.id}')"
                       class="mt-2 w-full bg-amber-900/40 border border-amber-700 py-2 rounded-xl font-black text-[11px] text-amber-200 active:scale-95">
                    💡 Pas sûr ? Aide + ${r.videos.length > 1 ? 'vidéos' : 'vidéo'}
               </button>`
            : '';
        return `
            <div class="mb-3 p-3 rounded-xl border ${v >= NOTE_MAITRISE ? 'border-emerald-700' : 'border-slate-700'} bg-slate-900">
                <div class="flex items-start gap-2 mb-2">
                    <p class="flex-1 text-sm font-bold text-slate-100"><span class="text-slate-500">${i + 1}.</span> ${comp.label}</p>
                    ${boutonAide}
                </div>
                <div class="grid grid-cols-3 gap-2">
                    <button onclick="window.contratsKioskNoter('${comp.id}', 1)" class="py-3 rounded-xl font-black text-xs text-white ${v === 1 ? 'bg-red-600' : 'bg-slate-700'}">1 · Non</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 2)" class="py-3 rounded-xl font-black text-xs text-white ${v === 2 ? 'bg-amber-500' : 'bg-slate-700'}">2 · Hésitation</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 3)" class="py-3 rounded-xl font-black text-xs text-white ${v === 3 ? 'bg-emerald-600' : 'bg-slate-700'}">3 · Sans hésitation</button>
                </div>
                ${rappelAide}
            </div>
        `;
    }).join('');

    return entete + lignes;
}

// ============================================================
// AIDE CONTEXTUELLE (💡) — kiosk uniquement
// ============================================================
// Trois entrées, toutes alimentées par le catalogue (`aide` + `videos` de
// chaque compétence, cf. escalade-contrats-config.js) :
//  1. le bouton 💡 à côté d'une compétence, pendant la saisie ;
//  2. le panneau affiché automatiquement après une auto-évaluation hésitante
//     (note 1 ou 2), sur l'écran de confirmation ;
//  3. la « ressourcethèque » du rôle, accessible depuis le choix du contrat.
// Le professeur ne gère pas ces ressources en direct : elles ne dépendent pas
// de la classe, et le kiosk est le seul écran qui les affiche.

// Échappement minimal : un libellé ou un texte d'aide vient de la config, il
// ne doit jamais casser une balise ni un attribut.
function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Texte libre saisi par le professeur (consigne, aide) : échappé, puis sauts
// de ligne conservés (le prof écrit au clavier, pas en HTML).
function texteMultiligne(txt) {
    return echapper(txt).replace(/\r?\n/g, '<br>');
}

// Compétence du contrat courant (ou d'un autre contrat du même rôle) par id :
// la ressourcethèque peut ouvrir l'aide d'une compétence d'un autre niveau.
function competenceParId(compId) {
    const listes = [
        currentContrat?.competences || [],
        ...(currentRole?.contrats || []).map(c => c.competences || [])
    ];
    for (const liste of listes) {
        const trouvee = liste.find(c => c && c.id === compId);
        if (trouvee) return trouvee;
    }
    return null;
}

// Lecteur d'une ressource : iframe PeerTube / YouTube, balise <video> pour un
// fichier, et lien simple pour tout ce qui ne s'intègre pas (une page web
// reste utile, elle ne doit pas casser l'écran).
function lecteurHTML(lien) {
    if (!lien) return '';
    if (lien.type === 'peertube' || lien.type === 'youtube') {
        return `
            <iframe src="${echapper(lien.embedUrl)}" title="Vidéo d'aide" loading="lazy"
                    class="w-full aspect-video rounded-xl border border-slate-700 bg-black"
                    allow="fullscreen; encrypted-media; picture-in-picture"
                    allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
        `;
    }
    if (lien.type === 'video') {
        return `
            <video controls playsinline preload="metadata" src="${echapper(lien.embedUrl)}"
                   class="w-full aspect-video rounded-xl border border-slate-700 bg-black"></video>
        `;
    }
    return `
        <a href="${echapper(lien.url)}" target="_blank" rel="noopener"
           class="block w-full bg-slate-700 py-3 rounded-xl font-black text-sm text-white text-center active:scale-95">
            ▶️ Ouvrir la vidéo
        </a>
    `;
}

// Liens de documents joints à une compétence : ils s'ouvrent dans un onglet
// (le module n'héberge aucun fichier, seuls des liens sont transmis).
function documentsHTML(documents, classeLien = '') {
    if (!Array.isArray(documents) || !documents.length) return '';
    const classe = classeLien
        || 'block w-full bg-slate-700 py-3 rounded-xl font-black text-sm text-white text-center active:scale-95';
    return documents.map(doc => `
        <a href="${echapper(doc.url)}" target="_blank" rel="noopener" class="${classe}">📄 ${echapper(doc.titre)}</a>
    `).join('');
}

// La modale vit dans <body>, hors du conteneur du kiosk : elle survit ainsi au
// re-rendu des écrans (retour de Firebase, mise à jour de config…).
function fermerAide() {
    const el = document.getElementById('contrats-aide-modale');
    if (el) el.remove();
}

// Modale d'aide : overlay plein écran (fermé par la croix ou « J'ai compris »).
function ouvrirAide(compId) {
    const competence = competenceParId(compId);
    if (!competence) return;
    const r = ressourcesCompetence(competence);
    if (!r.aRessource) return;

    fermerAide();
    const overlay = document.createElement('div');
    overlay.id = 'contrats-aide-modale';
    overlay.className = 'fixed inset-0 z-50 bg-black/80 p-3 overflow-y-auto';
    overlay.innerHTML = `
        <div class="w-full max-w-2xl mx-auto my-2 bg-slate-800 rounded-2xl border-2 border-amber-600 p-4">
            <div class="flex items-start gap-2 mb-3">
                <p class="flex-1 text-base font-black text-amber-300">💡 ${echapper(competence.label)}</p>
                <button onclick="window.contratsKioskFermerAide()"
                        class="shrink-0 bg-slate-700 px-3 py-1 rounded-lg font-black text-white active:scale-95">✕</button>
            </div>
            ${r.aide ? `<p class="text-sm text-slate-100 mb-3">${texteMultiligne(r.aide)}</p>` : ''}
            <div class="space-y-3">
                ${r.videos.map(lien => `
                    <div>
                        ${lecteurHTML(lien)}
                        ${(lien.type === 'peertube' || lien.type === 'youtube')
                            ? `<a href="${echapper(lien.url)}" target="_blank" rel="noopener"
                                  class="block mt-1 text-[11px] text-slate-400 underline text-center">Ouvrir dans un onglet</a>`
                            : ''}
                    </div>
                `).join('')}
            </div>
            ${r.documents.length ? `
                <div class="mt-3">
                    <p class="text-[11px] font-black text-slate-400 uppercase mb-1">📄 Documents</p>
                    <div class="space-y-2">${documentsHTML(r.documents)}</div>
                </div>` : ''}
            <button onclick="window.contratsKioskFermerAide()"
                    class="mt-4 w-full bg-emerald-600 py-3 rounded-2xl font-black text-white active:scale-95">J'ai compris</button>
        </div>
    `;
    document.body.appendChild(overlay);
}

// Compétences du rôle qui portent une aide, dans l'ordre des contrats et sans
// doublon (`vigilant` figure à la fois dans le Bleu et dans le Noir).
function competencesAvecRessources(role) {
    const vues = new Set();
    const entrees = [];
    (role?.contrats || []).forEach(contrat => {
        (contrat.competences || []).forEach(competence => {
            if (!competence || vues.has(competence.id)) return;
            if (!ressourcesCompetence(competence).aRessource) return;
            vues.add(competence.id);
            entrees.push({ contrat, competence });
        });
    });
    return entrees;
}

// « Ressourcethèque » : toutes les aides et vidéos du rôle, rangées par contrat
// (couleur + titre), pour réviser avant de saisir.
function afficherRessourcetheque() {
    ecranCourant = 'ressources';
    const container = viderContainer();
    const entrees = competencesAvecRessources(currentRole);

    const cartes = entrees.map(({ contrat, competence }) => {
        const r = ressourcesCompetence(competence);
        const nb = r.videos.length;
        return `
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-700">
                <p class="text-[11px] font-black uppercase mb-1" style="color:${contrat.couleur}">
                    ${contrat.emoji ? contrat.emoji + ' ' : ''}${echapper(contrat.label)}${contrat.titre ? ' · ' + echapper(contrat.titre) : ''}
                </p>
                <p class="text-sm font-bold text-slate-100 mb-1">${echapper(competence.label)}</p>
                ${r.aide ? `<p class="text-[11px] text-slate-400 mb-2">${texteMultiligne(r.aide)}</p>` : ''}
                <button onclick="window.contratsKioskAide('${competence.id}')"
                        class="w-full bg-amber-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">
                    ${nb > 0 ? `▶️ Voir ${nb > 1 ? 'les ' + nb + ' vidéos' : 'la vidéo'}` : '💡 Voir l’aide'}
                </button>
                ${r.documents.length ? `
                    <div class="mt-2 space-y-1">
                        ${documentsHTML(r.documents, 'block bg-slate-700 py-2 rounded-lg font-bold text-[11px] text-white text-center active:scale-95')}
                    </div>` : ''}
            </div>
        `;
    }).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">💡 Ressourcethèque</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">${echapper(currentRole?.label || '')} · Numéro <span class="text-yellow-400 font-black">${echapper(currentCode)}</span></p>
            ${entrees.length
                ? `<div class="space-y-3">${cartes}</div>`
                : `<p class="text-slate-400 text-sm text-center">Aucune aide n'est disponible pour ce rôle.</p>`}
            <button onclick="window.contratsKioskRetourCouleurs()" class="mt-4 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Retour aux contrats</button>
        </div>
    `;
}

window.contratsKioskAide = function(compId) {
    ouvrirAide(compId);
};

window.contratsKioskFermerAide = function() {
    fermerAide();
};

window.contratsKioskRessourcetheque = function() {
    afficherRessourcetheque();
};

window.contratsKioskSetDegaines = function(delta) {
    const max = currentConfig?.nbDegainesMax || 7;
    saisieGrimpeur.degaines = Math.max(0, Math.min(max, saisieGrimpeur.degaines + delta));
    afficherSaisie();
};
window.contratsKioskSetErreur = function(delta) {
    saisieGrimpeur.erreurs = Math.max(0, Math.min(9, saisieGrimpeur.erreurs + delta));
    afficherSaisie();
};
window.contratsKioskSetCotChiffre = function(n) {
    saisieGrimpeur.cotationChiffre = n;
    afficherSaisie();
};
window.contratsKioskSetCotLettre = function(l) {
    saisieGrimpeur.cotationLettre = l;
    afficherSaisie();
};
window.contratsKioskNoter = function(compId, v) {
    saisieEchelle[compId] = v;
    afficherSaisie();
};
window.contratsKioskRetourContrats = function() {
    afficherContrats();
};
// Efface les notes reprises du contrat précédent (l'élève renote tout).
window.contratsKioskEffacerReprises = function() {
    saisieEchelle = {};
    notesReprises = 0;
    afficherSaisie();
};

// ============================================================
// ÉCRAN 5 — ENVOI + CONFIRMATION
// ============================================================
window.contratsKioskEnvoyer = function() {
    if (!currentCode || !currentRole || !currentContrat) return;

    let saisie;
    if (currentContrat.mode === 'grimpeur') {
        saisie = { ...saisieGrimpeur };
    } else {
        const manquantes = currentContrat.competences.filter(comp => saisieEchelle[comp.id] === undefined);
        if (manquantes.length > 0) {
            alert(`Il reste ${manquantes.length} compétence(s) à noter.`);
            return;
        }
        saisie = { notes: { ...saisieEchelle } };
    }

    const nbDegainesMax = currentConfig?.nbDegainesMax || 7;
    const cumul = currentContrat.mode === 'grimpeur' ? cumulVert() : null;
    const resultat = evaluerContrat(saisie, currentContrat, nbDegainesMax, cumul);

    // État AVANT l'envoi : sert au message de confirmation (compteur x/3,
    // record de dégaines pour un contrat « activité »).
    const etatAvant = etatContrats(currentRole)[currentContrat.id] || null;

    const data = {
        code: currentCode,
        role: currentRole.id,
        contrat: currentContrat.id,
        notes: saisie.notes || null,
        degaines: saisie.degaines ?? null,
        erreurs: saisie.erreurs ?? null,
        cotationChiffre: saisie.cotationChiffre ?? null,
        cotationLettre: saisie.cotationLettre ?? null,
        score: resultat.score,
        scoreParlant: resultat.scoreParlant,
        epreuves: resultat.epreuves || null,
        valide: resultat.valide,
        seance: currentConfig?.seance || 1,
        timestamp: Date.now()
    };

    addContratsEvaluation(currentClasse, data)
        .then(() => {
            memoriserEnvoi(etatAvant, resultat, saisie);
            afficherConfirmation(resultat);
        })
        .catch(err => {
            console.error(err);
            alert(`❌ Erreur lors de l'envoi. Réessaye.`);
        });
};

// Mémorise l'envoi pour l'affichage immédiat : progression optimiste du
// compteur de réussites (le retour de Firebase est asynchrone) et, pour un
// contrat « activité », passages et record de dégaines.
function memoriserEnvoi(etatAvant, resultat, saisie) {
    const contrat = currentContrat;
    if (!contrat) return;
    const e = etatAvant || {
        compte: 0,
        seuil: seuilContrat(contrat, currentConfig),
        passages: 0,
        record: 0
    };
    const activite = contrat.modeActivite === true || e.seuil === Infinity;
    const degaines = parseInt(saisie?.degaines, 10) || 0;

    dernierEnvoi = {
        contratId: contrat.id,
        activite,
        reussie: !!resultat?.valide,
        compte: e.compte + (resultat?.valide ? 1 : 0),
        seuil: e.seuil,
        degaines,
        passages: (e.passages || 0) + 1,
        recordAvant: e.record || 0
    };

    // Une réussite est comptée tout de suite : `base` fige les réussites déjà
    // connues, si bien que l'écho Firebase ne double pas le compteur.
    if (resultat?.valide) {
        if (!reussitesSession[contrat.id]) reussitesSession[contrat.id] = { base: e.compte, envoyees: 0 };
        reussitesSession[contrat.id].envoyees++;
        dernierEnvoi.compte = Math.max(dernierEnvoi.compte, compteSession(contrat.id));
    }
}

// Contrat suivant dans l'ordre de difficulté du rôle (null si dernier).
function contratSuivant(role, contrat) {
    const contrats = role?.contrats || [];
    const idx = contrats.findIndex(c => c.id === contrat?.id);
    if (idx < 0 || idx + 1 >= contrats.length) return null;
    return contrats[idx + 1];
}

function afficherConfirmation(resultat) {
    ecranCourant = 'confirmation';
    const container = viderContainer();
    const valide = !!(resultat && resultat.valide);
    const envoi = dernierEnvoi;
    const activite = !!(envoi && envoi.activite);

    // Le compteur optimiste (`reussitesSession`, alimenté par `memoriserEnvoi`)
    // débloque le sous-niveau suivant sans attendre le retour de Firebase.
    const prog = progressionHTML(currentRole);
    // Après un contrat « activité » (Jaune), le passage est enregistré : on
    // propose tout de suite le niveau suivant (Vert N°1 est une entrée libre).
    const suivant = (valide || activite) ? contratSuivant(currentRole, currentContrat) : null;
    const dernierNiveau = !!(valide || activite) && !suivant;

    const suffixe = suffixeContrat(currentRole, currentContrat);
    const titreNiveau = currentContrat?.titre || currentContrat?.label || '';
    const libelle = `${currentContrat?.label || ''}${suffixe}`;

    let titre = 'Presque !';
    let emoji = '💪';
    let ligneResultat = 'Continue, tu vas y arriver.';

    if (activite && envoi) {
        const record = Math.max(envoi.recordAvant, envoi.degaines);
        const progres = envoi.degaines > envoi.recordAvant;
        titre = 'Passage enregistré !';
        emoji = '🧗';
        ligneResultat = `Tu as atteint <b class="text-white">${envoi.degaines} dégaine(s)</b> sur « ${libelle} ».`
            + (progres && envoi.recordAvant > 0 ? ' 🎉 <b class="text-emerald-400">Nouveau record !</b>' : '')
            + `<br>Record : <b class="text-amber-300">${record}</b> · ${envoi.passages} passage(s) enregistré(s).`;
    } else if (valide) {
        titre = 'Contrat validé !';
        emoji = '🎉';
        ligneResultat = `Bravo, tu valides <b class="text-white">${libelle}</b> · ${titreNiveau}.`
            + (envoi && envoi.seuil > 1 ? ` <b class="text-emerald-400">${envoi.seuil}/${envoi.seuil} réussites.</b>` : '');
    } else if (envoi && envoi.seuil > 1 && envoi.seuil !== Infinity) {
        const compte = Math.min(envoi.compte, envoi.seuil);
        const reste = Math.max(0, envoi.seuil - compte);
        ligneResultat = `<b class="text-amber-300">${compte}/${envoi.seuil}</b> réussite(s) comptée(s) sur « ${libelle} » — encore ${reste} pour valider.`;
    }

    // Contrat « échelle » refusé : on dit précisément ce qu'il reste à améliorer
    // (toutes les compétences doivent être notées 3).
    const aValider = (!valide && Array.isArray(resultat?.competencesAValider)) ? resultat.competencesAValider : [];
    const blocAValider = aValider.length ? `
            <div class="bg-amber-900/30 border border-amber-700 rounded-xl p-3 mb-3 text-left">
                <p class="text-[11px] font-black text-amber-300 uppercase mb-1">À améliorer pour valider</p>
                <ul class="space-y-1">
                    ${aValider.map(t => `<li class="text-xs text-amber-100 flex gap-1.5"><span class="text-amber-400">•</span><span class="flex-1">${t}</span></li>`).join('')}
                </ul>
                <p class="text-[11px] text-amber-200/70 mt-1">Chaque compétence doit être notée 3 · Sans hésitation.</p>
            </div>
    ` : '';

    // Aide contextuelle : après une auto-évaluation hésitante (note 1 ou 2), on
    // affiche tout de suite l'aide des compétences à retravailler. Le lecteur
    // vidéo s'ouvre dans la modale 💡 : l'écran de confirmation reste léger.
    const cibles = (!valide && currentContrat && currentContrat.mode !== 'grimpeur')
        ? aidesCiblees(saisieEchelle, currentContrat)
        : [];
    const blocAide = cibles.length ? `
            <div class="bg-amber-900/20 border border-amber-600 rounded-xl p-3 mb-3 text-left">
                <p class="text-[11px] font-black text-amber-300 uppercase mb-2">💡 Pour t'aider</p>
                <div class="space-y-2">
                    ${cibles.map(({ competence, note, ressources }) => `
                        <div class="bg-slate-900/70 rounded-lg p-2">
                            <p class="text-xs font-bold text-slate-100 mb-1">
                                <span class="text-amber-400 font-black">${note}/3</span> · ${echapper(competence.label)}
                            </p>
                            ${ressources.aide ? `<p class="text-[11px] text-slate-300 mb-2">${texteMultiligne(ressources.aide)}</p>` : ''}
                            ${ressources.videos.length ? `
                                <button onclick="window.contratsKioskAide('${competence.id}')"
                                        class="w-full bg-amber-600 py-2 rounded-lg font-black text-[11px] text-white active:scale-95">
                                    ▶️ ${ressources.videos.length > 1 ? 'Voir les ' + ressources.videos.length + ' vidéos' : 'Voir la vidéo'}
                                </button>
                            ` : ''}
                            ${ressources.documents.length ? `
                                <div class="mt-1 space-y-1">
                                    ${documentsHTML(ressources.documents, 'block bg-slate-700 py-2 rounded-lg font-bold text-[11px] text-white text-center active:scale-95')}
                                </div>
                            ` : ''}
                        </div>
                    `).join('')}
                </div>
            </div>
    ` : '';

    // Enchaînement : après une validation, on propose directement le contrat
    // suivant (l'élève n'a plus à re-choisir couleur puis numéro).
    const boutonSuivant = suivant ? `
            <button onclick="window.contratsKioskContratSuivant('${suivant.id}')"
                    class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">
                ➡️ Contrat suivant : ${libelleContrat(currentRole, suivant)}${suivant.titre ? ' · ' + suivant.titre : ''}
            </button>
    ` : '';

    const boutonReessayer = (!valide || activite) ? `
            <button onclick="window.contratsKioskReessayer()"
                    class="w-full bg-amber-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">
                ${activite ? '🔁 Enregistrer un autre passage' : '🔁 Réessayer ce contrat'}
            </button>
    ` : '';

    const ligneDernier = dernierNiveau
        ? `<p class="text-emerald-400 text-sm font-black mb-3">🏆 Tu as atteint le dernier niveau de ce rôle, bravo !</p>`
        : '';

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <div class="text-6xl mb-4">${emoji}</div>
            <h2 class="text-2xl font-black text-white mb-2">${titre}</h2>
            <p class="text-slate-400 text-sm mb-4">${ligneResultat}</p>
            ${ligneDernier}
            ${blocAValider}
            ${blocAide}
            ${prog}
            ${boutonSuivant}
            ${boutonReessayer}
            <button onclick="window.contratsKioskRetourContrats()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">🧗 Choisir un autre contrat</button>
            <button onclick="window.contratsKioskEleveSuivant()" class="mt-3 w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">🔄 Élève suivant</button>
            <button onclick="window.contratsKioskQuitter()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Quitter</button>
        </div>
    `;
}

// Enchaînement vers le contrat suivant, en reprenant les notes déjà saisies
// (compétences communes) pour ne pas tout refaire.
// `forcer` : ce niveau vient d'être débloqué par la validation qui précède
// l'affichage de ce bouton ; le garde-fou des niveaux verrouillés est donc
// court-circuité pour ne pas bloquer l'enchaînement.
window.contratsKioskContratSuivant = function(contratId) {
    choisirContrat(contratId, { reprise: { ...saisieEchelle }, forcer: true });
};

// Nouvelle tentative sur le même contrat : la saisie est conservée.
window.contratsKioskReessayer = function() {
    afficherSaisie();
};

window.contratsKioskEleveSuivant = function() {
    afficherSaisieNumero();
};

window.contratsKioskQuitter = function() {
    cleanupContratsKiosk();
    const container = getContainer();
    if (container) {
        container.innerHTML = '';
        container.classList.add('hidden');
    }
    if (typeof window.resetToLogin === 'function') window.resetToLogin();
};
