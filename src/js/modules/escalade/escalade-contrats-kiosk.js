// src/js/modules/escalade/escalade-contrats-kiosk.js
// Kiosk élève du module « Contrats » escalade.
// Flux : numéro personnel -> rôle -> contrat -> saisie -> validation -> relais.
// 100 % anonyme côté Firebase (code uniquement). Aucune donnée nominative.

import { listenContratsConfig, listenContratsEvaluations, addContratsEvaluation } from './escalade-contrats-firebase.js';
import { evaluerContrat, scoreErreur, NOTE_MAITRISE, evaluationCompte } from './escalade-contrats-core.js';
import { COTATION_CHIFFRES, construireConfigContratsDefaut } from './escalade-contrats-config.js';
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

// Dernier niveau validé dans cette session kiosk, pour le numéro courant :
// { roleId, label }. Évite que le niveau suivant reste affiché verrouillé le
// temps que la validation revienne de Firebase (l'écouteur est asynchrone).
// Remis à zéro à chaque changement de numéro et à la fermeture du module.
let validationSession = null;

// ============================================================
// INITIALISATION
// ============================================================
export function initContratsKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    notesReprises = 0;
    validationSession = null;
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
    currentClasse = '';
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    mesEvaluations = {};
    notesReprises = 0;
    validationSession = null;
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

// Détermine les couleurs validées par l'élève (code courant).
// labelSupplementaire : couleur à compter en plus (validation qui vient d'être envoyée).
function positionEleve(role, labelSupplementaire) {
    role = role || currentRole;
    const couleurs = couleursProgression(role);
    const labelParContrat = {};
    (role?.contrats || []).forEach(c => { labelParContrat[c.id] = c.label; });

    const labelsValides = new Set();
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (!ev || ev.code !== currentCode) return;
        if (role?.id && ev.role && ev.role !== role.id) return;
        // Règle unique du module : une évaluation invalidée par le professeur
        // ne fait plus progresser (le niveau est re-verrouillé côté kiosk).
        if (!evaluationCompte(ev)) return;
        const lbl = labelParContrat[ev.contrat];
        if (lbl) labelsValides.add(lbl);
    });
    if (labelSupplementaire) labelsValides.add(labelSupplementaire);

    let idxAtteint = -1;
    couleurs.forEach((col, i) => { if (labelsValides.has(col.label)) idxAtteint = i; });
    return { couleurs, idxAtteint, labelsValides };
}

// Niveaux dont la validation a été invalidée par le professeur, pour une
// couleur et le numéro courant : l'élève doit les refaire. On ne regarde que la
// DERNIÈRE évaluation réussie de chaque couleur : une nouvelle validation
// (après une invalidation) remplace donc automatiquement l'avertissement.
function contratsInvalides(role) {
    role = role || currentRole;
    if (!role) return [];
    const parId = {};
    (role.contrats || []).forEach(c => { parId[c.id] = c; });

    const derniereParCouleur = {};
    Object.values(mesEvaluations || {}).forEach(ev => {
        if (!ev || ev.code !== currentCode) return;
        if (ev.role !== role.id) return;
        if (!ev.valide) return;
        const contrat = parId[ev.contrat];
        if (!contrat) return;
        const prev = derniereParCouleur[contrat.label];
        if (!prev || (ev.timestamp || 0) >= (prev.ev.timestamp || 0)) {
            derniereParCouleur[contrat.label] = { ev, contrat };
        }
    });

    return Object.values(derniereParCouleur)
        .filter(x => x.ev.valideParProf === false)
        .map(x => x.contrat);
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
// DÉBLOCAGE SÉQUENTIEL DES NIVEAUX
// ------------------------------------------------------------
// Grimpeur et assureur ne choisissent pas librement leur niveau : on entre par
// la première couleur, puis chaque couleur se débloque **dans l'ordre** en
// validant la précédente.
// Les autres rôles gardent le choix libre : le contre-assureur n'a qu'un niveau
// (Orange) et le citoyen reste libre.
const ROLES_PROGRESSION_SEQUENTIELLE = ['grimpeur', 'assureur'];

function roleSequentiel(role) {
    role = role || currentRole;
    return !!role && ROLES_PROGRESSION_SEQUENTIELLE.includes(role.id);
}

// Niveaux encore verrouillés du rôle, sous la forme { labelVerrouille: labelAValider }.
// Une couleur est ouverte si elle est déjà validée, ou s'il s'agit de la
// suivante à travailler ; le premier niveau est toujours ouvert. Renvoie {} pour
// un rôle qui garde le choix libre.
function niveauxBloques(role) {
    role = role || currentRole;
    if (!roleSequentiel(role)) return {};

    // Le dernier niveau validé dans la session kiosk compte tout de suite : le
    // déblocage ne dépend pas du retour (asynchrone) de Firebase.
    const supplement = (validationSession && validationSession.roleId === role.id)
        ? validationSession.label
        : null;
    const { couleurs, idxAtteint } = positionEleve(role, supplement);

    // Tout ce qui est au-delà de « niveau atteint + 1 » reste verrouillé. Un
    // élève qui a déjà validé Bleu garde donc l'accès à Bleu et à Rouge, même
    // s'il a sauté une couleur plus tôt dans la séquence.
    const prochain = idxAtteint + 1;
    const bloques = {};
    couleurs.forEach((col, i) => {
        if (i <= prochain) return;
        bloques[col.label] = couleurs[prochain]?.label || couleurs[i - 1].label;
    });
    return bloques;
}

// Bouton de niveau verrouillé : grisé, non cliquable, avec le niveau à valider.
function boutonNiveauVerrouilleHTML(c, niveauPrecedent) {
    return `
        <button type="button" disabled aria-disabled="true"
                title="Valide d'abord ${niveauPrecedent} pour débloquer ${c.label}"
                class="w-full py-6 px-4 rounded-2xl font-black text-xl opacity-40 grayscale cursor-not-allowed"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex flex-col items-center gap-2">
                ${mascotteHTML(c, 56)}
                <span class="whitespace-normal break-words">🔒 ${c.titre || c.label}</span>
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
function objectifProgressionHTML(role, cible, sommet) {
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
    } else {
        liste = travauxGrimpeur(cible, sommet);
        resume = liste.length > 1 ? 'Toutes ces épreuves doivent être réussies.' : '';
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

// Prochain contrat à réussir pour un rôle : premier contrat (dans l'ordre de
// difficulté) dont la couleur n'est pas encore validée.
function prochainContratObjectif(role, labelsValides) {
    return (role?.contrats || []).find(c => !labelsValides.has(c.label)) || null;
}

function suffixeContrat(role, contrat) {
    if (!contrat) return '';
    const memeCouleur = (role?.contrats || []).filter(c => c.label === contrat.label);
    if (memeCouleur.length < 2) return '';
    return ` N°${memeCouleur.findIndex(c => c.id === contrat.id) + 1}`;
}

// Bloc visuel de progression : mascottes alignées + niveau actuel + objectif
// détaillé (le travail à réaliser pour le prochain niveau).
function progressionHTML(role, labelSupplementaire) {
    role = role || currentRole;
    const { couleurs, idxAtteint, labelsValides } = positionEleve(role, labelSupplementaire);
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
    const cible = prochainContratObjectif(role, labelsValides);
    const objectifHTML = objectifProgressionHTML(role, cible, sommet);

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

// ============================================================
// ÉCRAN 1 — SAISIE DU NUMÉRO PERSONNEL
// ============================================================
function afficherSaisieNumero() {
    ecranCourant = 'numero';
    currentCode = '';
    currentRole = null;
    currentContrat = null;
    // Nouveau numéro = nouvel élève : le déblocage mémorisé ne le concerne pas.
    validationSession = null;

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
    const blocGrimpeur = grimpeur ? progressionHTML(grimpeur, null) : '';
    const blocAutres = autres.length
        ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">${
            autres.map(r => progressionHTML(r, null)).join('')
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

function afficherContrats() {
    ecranCourant = 'contrats';
    const container = viderContainer();
    if (!currentRole || !currentRole.contrats || currentRole.contrats.length === 0) {
        container.innerHTML = `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center"><p class="text-slate-400">Aucun contrat défini pour ce rôle.</p></div>`;
        return;
    }

    const bloques = niveauxBloques(currentRole);
    const boutons = couleursDistinctes().map(c => {
        // Assureur : Bleu / Rouge / Noir restent verrouillés tant que le niveau
        // précédent n'est pas validé (Vert est le niveau d'entrée).
        if (bloques[c.label]) return boutonNiveauVerrouilleHTML(c, bloques[c.label]);
        return `
        <button onclick="window.contratsKioskChoisirCouleur('${c.label}')"
                class="w-full py-6 px-4 rounded-2xl font-black text-xl active:scale-95 transition-transform"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex flex-col items-center gap-2">
                ${mascotteHTML(c, 56)}
                <span class="whitespace-normal break-words">${c.titre || c.label}</span>
            </div>
        </button>
    `;
    }).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Choisis ta couleur de contrat</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">${currentRole.label} · Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
            ${bandeauInvalidationsHTML(currentRole, false)}
            <div class="space-y-3">${boutons}</div>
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
    const niveauPrecedent = bloques[label];

    const boutons = contrats.map((c, idx) => {
        // Rôle séquentiel : tous les contrats de la couleur sont verrouillés
        // ensemble tant que le niveau précédent n'est pas validé.
        if (niveauPrecedent) return boutonNiveauVerrouilleHTML(c, niveauPrecedent);
        return `
        <button onclick="window.contratsKioskChoisirContrat('${c.id}')"
                class="w-full py-4 px-3 rounded-2xl font-black active:scale-95 transition-transform text-left"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex items-center gap-3">
                ${mascotteHTML(c, 48)}
                <div>
                    <div class="text-xl whitespace-normal break-words">${c.titre || c.label} ${idx + 1}</div>
                    <div class="text-sm font-normal opacity-90 mt-1 whitespace-normal break-words">${c.descriptif || ''}</div>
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
        const niveauPrecedent = niveauxBloques(currentRole)[currentContrat.label];
        if (niveauPrecedent) {
            alert(`🔒 Valide d'abord ${niveauPrecedent} pour débloquer ${currentContrat.label}.`);
            afficherContrats();
            return;
        }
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
    const entete = `
        <div class="bg-slate-800 p-5 rounded-2xl border-2" style="border-color:${c.couleur};">
            <h2 class="text-xl font-black text-white mb-1 text-center">${currentRole.label} — ${c.emoji ? c.emoji + ' ' : ''}${titreNiveau}${suffixeContrat(currentRole, c)}</h2>
            <p class="text-xs text-slate-300 mb-1 text-center">${reperes}</p>
            <p class="text-xs text-slate-400 mb-4 text-center">Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
    `;

    const corps = (c.mode === 'grimpeur') ? saisieGrimpeurHTML(c, sommet) : saisieEchelleHTML(c);

    // Note de transparence quand des notes du contrat précédent sont reprises.
    const repriseHTML = (notesReprises > 0)
        ? `<div class="mb-3 bg-amber-900/40 border border-amber-700 rounded-xl p-2 text-center">
                <p class="text-[11px] font-bold text-amber-300">${notesReprises} note(s) reprise(s) du contrat précédent — vérifie-les.</p>
                <button onclick="window.contratsKioskEffacerReprises()" class="mt-1 text-[11px] font-black text-amber-200 underline">Tout effacer</button>
           </div>`
        : '';

    container.innerHTML = entete + repriseHTML + corps + `
            <button onclick="window.contratsKioskEnvoyer()" class="w-full bg-emerald-600 py-5 rounded-3xl text-xl font-black uppercase text-white active:scale-95">📤 Valider</button>
            <button onclick="window.contratsKioskRetourContrats()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Changer de contrat</button>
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

    const entete = `
        <div class="mb-3 bg-slate-900 p-3 rounded-xl border border-slate-600">
            <p class="text-[11px] font-bold text-slate-300">
                Toutes les compétences doivent être notées <b class="text-emerald-400">3 · Sans hésitation</b> pour valider ce contrat.
            </p>
            <p class="text-[11px] text-slate-500 mt-1">${notees}/${competences.length} notée(s) · ${maitrisees} maîtrisée(s)</p>
        </div>
    `;

    const lignes = competences.map((comp, i) => {
        const v = saisieEchelle[comp.id] || 0;
        return `
            <div class="mb-3 p-3 rounded-xl border ${v >= NOTE_MAITRISE ? 'border-emerald-700' : 'border-slate-700'} bg-slate-900">
                <p class="text-sm font-bold text-slate-100 mb-2"><span class="text-slate-500">${i + 1}.</span> ${comp.label}</p>
                <div class="grid grid-cols-3 gap-2">
                    <button onclick="window.contratsKioskNoter('${comp.id}', 1)" class="py-3 rounded-xl font-black text-xs text-white ${v === 1 ? 'bg-red-600' : 'bg-slate-700'}">1 · Non</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 2)" class="py-3 rounded-xl font-black text-xs text-white ${v === 2 ? 'bg-amber-500' : 'bg-slate-700'}">2 · Hésitation</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 3)" class="py-3 rounded-xl font-black text-xs text-white ${v === 3 ? 'bg-emerald-600' : 'bg-slate-700'}">3 · Sans hésitation</button>
                </div>
            </div>
        `;
    }).join('');

    return entete + lignes;
}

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
        .then(() => afficherConfirmation(resultat))
        .catch(err => {
            console.error(err);
            alert(`❌ Erreur lors de l'envoi. Réessaye.`);
        });
};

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

    // Le niveau qui vient d'être validé débloque tout de suite le suivant :
    // on ne dépend pas du retour (asynchrone) de l'écouteur Firebase.
    if (valide && currentContrat && currentRole) {
        validationSession = { roleId: currentRole.id, label: currentContrat.label };
    }

    const prog = progressionHTML(currentRole, valide ? currentContrat?.label : null);
    const suivant = valide ? contratSuivant(currentRole, currentContrat) : null;
    const dernierNiveau = !!(valide && !suivant);

    const suffixe = suffixeContrat(currentRole, currentContrat);
    const titreNiveau = currentContrat?.titre || currentContrat?.label || '';
    const ligneResultat = valide
        ? `Bravo, tu valides <b class="text-white">${currentContrat.label}${suffixe}</b> · ${titreNiveau}.`
        : 'Continue, tu vas y arriver.';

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

    // Enchaînement : après une validation, on propose directement le contrat
    // suivant (l'élève n'a plus à re-choisir couleur puis numéro).
    const boutonSuivant = suivant ? `
            <button onclick="window.contratsKioskContratSuivant('${suivant.id}')"
                    class="w-full bg-emerald-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">
                ➡️ Contrat suivant : ${suivant.label}${suffixeContrat(currentRole, suivant)}${suivant.titre ? ' · ' + suivant.titre : ''}
            </button>
    ` : '';

    const boutonReessayer = !valide ? `
            <button onclick="window.contratsKioskReessayer()"
                    class="w-full bg-amber-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">
                🔁 Réessayer ce contrat
            </button>
    ` : '';

    const ligneDernier = dernierNiveau
        ? '<p class="text-emerald-400 text-sm font-black mb-3">🏆 Tu as validé le dernier contrat de ce rôle, bravo !</p>'
        : '';

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <div class="text-6xl mb-4">${valide ? '🎉' : '💪'}</div>
            <h2 class="text-2xl font-black text-white mb-2">${valide ? 'Contrat validé !' : 'Presque !'}</h2>
            <p class="text-slate-400 text-sm mb-4">${ligneResultat}</p>
            ${ligneDernier}
            ${blocAValider}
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
