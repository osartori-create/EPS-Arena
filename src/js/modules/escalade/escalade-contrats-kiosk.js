// src/js/modules/escalade/escalade-contrats-kiosk.js
// Kiosk élève du module « Contrats » escalade.
// Flux : numéro personnel -> rôle -> contrat -> saisie -> validation -> relais.
// 100 % anonyme côté Firebase (code uniquement). Aucune donnée nominative.

import { listenContratsConfig, listenContratsEvaluations, addContratsEvaluation } from './escalade-contrats-firebase.js';
import { evaluerContrat, scoreErreur } from './escalade-contrats-core.js';
import { COTATION_CHIFFRES } from './escalade-contrats-config.js';
import { afficherPaveCode } from '../../ui/eleve/saisie-code-kiosk.js';

let currentClasse = '';
let currentCode = '';
let currentConfig = null;
let currentRole = null;
let currentContrat = null;
let configListener = null;
let evaluationsListener = null;

let saisieGrimpeur = { degaines: 0, erreurs: 0, cotationChiffre: 4, cotationLettre: 'a' };
let saisieEchelle = {};
let mesEvaluations = {};

// ============================================================
// INITIALISATION
// ============================================================
export function initContratsKiosk(classe) {
    currentClasse = classe;
    currentCode = '';
    currentRole = null;
    currentContrat = null;

    if (configListener) configListener();
    configListener = listenContratsConfig(classe, (data) => {
        currentConfig = data;
        afficherSaisieNumero();
    });

    if (evaluationsListener) evaluationsListener();
    evaluationsListener = listenContratsEvaluations(classe, (data) => {
        mesEvaluations = data || {};
        if (currentContrat && currentContrat.mode === 'grimpeur' && contratUtiliseMoyenne(currentContrat)) {
            afficherSaisie();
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
        if (!ev || ev.code !== currentCode || !ev.valide) return;
        if (role?.id && ev.role && ev.role !== role.id) return;
        const lbl = labelParContrat[ev.contrat];
        if (lbl) labelsValides.add(lbl);
    });
    if (labelSupplementaire) labelsValides.add(labelSupplementaire);

    let idxAtteint = -1;
    couleurs.forEach((col, i) => { if (labelsValides.has(col.label)) idxAtteint = i; });
    return { couleurs, idxAtteint, labelsValides };
}

// Mascotte (sprite) ou pastille de couleur si le rôle n'a pas d'image.
function progressionMascotte(col, taille) {
    if (col.image) return mascotteHTML(col, taille);
    const h = Math.round(taille * 1.5);
    return `<div class="shrink-0 rounded-xl" style="width:${taille}px;height:${h}px;background:${col.couleur};"></div>`;
}

// Bloc visuel de progression : mascottes alignées + niveau actuel + objectif.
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
            <div class="flex flex-col items-center gap-1 ${dim}">
                <div class="rounded-xl ${ring}">${progressionMascotte(col, 40)}</div>
                <div class="text-[10px] font-bold text-slate-300 text-center leading-tight w-16">${col.titre}</div>
                <div class="h-4">${badge}</div>
            </div>
        `;
    });

    const items = cellules.join('<div class="text-slate-600 text-lg px-0.5">›</div>');
    const actuelle = idxAtteint >= 0 ? couleurs[idxAtteint] : null;
    const suivante = couleurs[idxAtteint + 1] || null;
    const toutValide = couleurs.every(col => labelsValides.has(col.label));

    const ligneActuelle = actuelle
        ? `Tu es au niveau <b class="text-emerald-400">${actuelle.titre}</b>.`
        : 'Aucun niveau validé pour le moment.';
    const ligneObjectif = suivante
        ? `Prochain objectif : <b class="text-amber-400">${suivante.titre}</b>.`
        : (toutValide ? '🏆 Tu as tout validé, bravo !' : 'Continue, tu progresses !');

    return `
        <div class="bg-slate-900 p-4 rounded-2xl border border-slate-700 mb-4 max-w-2xl mx-auto">
            <p class="text-xs font-black text-slate-400 uppercase mb-3 text-center">Ma progression${role?.label ? ' · ' + role.label : ''}</p>
            <div class="flex items-center justify-center flex-wrap gap-y-2">${items}</div>
            <p class="text-xs text-slate-300 mt-3 text-center">${ligneActuelle}</p>
            <p class="text-xs text-slate-300 text-center mt-0.5">${ligneObjectif}</p>
        </div>
    `;
}

// ============================================================
// ÉCRAN 1 — SAISIE DU NUMÉRO PERSONNEL
// ============================================================
function afficherSaisieNumero() {
    currentCode = '';
    currentRole = null;
    currentContrat = null;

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
function afficherProgression() {
    const container = viderContainer();
    const rolePrincipal = rolesActifs()[0] || null;
    const prog = progressionHTML(rolePrincipal, null);
    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <div class="text-4xl mb-1 text-center">👋</div>
            <h2 class="text-xl font-black text-white mb-1 text-center">Numéro <span class="text-yellow-400">${currentCode}</span></h2>
            <p class="text-xs text-slate-400 mb-4 text-center">Voici où tu en es dans tes contrats.</p>
            ${prog || '<p class="text-sm text-slate-400 text-center mb-4">Aucun contrat défini pour le moment.</p>'}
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

    const icones = { grimpeur: '🧗', assureur: '🪢', citoyen: '🤝' };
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

function numeroContrat(c) {
    return contratsDeCouleur(c.label).findIndex(x => x.id === c.id) + 1;
}

function afficherContrats() {
    const container = viderContainer();
    if (!currentRole || !currentRole.contrats || currentRole.contrats.length === 0) {
        container.innerHTML = `<div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center"><p class="text-slate-400">Aucun contrat défini pour ce rôle.</p></div>`;
        return;
    }

    const boutons = couleursDistinctes().map(c => `
        <button onclick="window.contratsKioskChoisirCouleur('${c.label}')"
                class="w-full py-6 px-4 rounded-2xl font-black text-xl active:scale-95 transition-transform"
                style="background:${c.couleur}; color:${texteLisible(c.couleur)} !important;">
            <div class="flex flex-col items-center gap-2">
                ${mascotteHTML(c, 56)}
                <span class="whitespace-normal break-words">${c.titre || c.label}</span>
            </div>
        </button>
    `).join('');

    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700">
            <h2 class="text-xl font-black text-white mb-1 text-center">Choisis ta couleur de contrat</h2>
            <p class="text-xs text-slate-400 mb-4 text-center">${currentRole.label} · Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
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
    const container = viderContainer();
    const contrats = contratsDeCouleur(label);

    const boutons = contrats.map((c, idx) => `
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
    `).join('');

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

function choisirContrat(contratId) {
    currentContrat = (currentRole?.contrats || []).find(c => c.id === contratId) || null;
    if (!currentContrat) return;
    saisieGrimpeur = { degaines: 0, erreurs: 0, cotationChiffre: 4, cotationLettre: 'a' };
    saisieEchelle = {};
    afficherSaisie();
}

// ============================================================
// ÉCRAN 4 — SAISIE (selon le mode du contrat)
// ============================================================
function afficherSaisie() {
    const container = viderContainer();
    const c = currentContrat;
    const sommet = currentConfig?.nbDegainesMax || 7;

    const entete = `
        <div class="bg-slate-800 p-5 rounded-2xl border-2" style="border-color:${c.couleur};">
            <h2 class="text-xl font-black text-white mb-1 text-center">${currentRole.label} — ${c.emoji ? c.emoji + ' ' : ''}${c.titre || c.label} ${numeroContrat(c)}</h2>
            <p class="text-xs text-slate-300 mb-1 text-center">${c.descriptif || ''}</p>
            <p class="text-xs text-slate-400 mb-4 text-center">Numéro <span class="text-yellow-400 font-black">${currentCode}</span></p>
    `;

    const corps = (c.mode === 'grimpeur') ? saisieGrimpeurHTML(c, sommet) : saisieEchelleHTML(c);

    container.innerHTML = entete + corps + `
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
    return c.competences.map((comp, i) => {
        const v = saisieEchelle[comp.id] || 0;
        return `
            <div class="mb-3 p-3 rounded-xl border border-slate-700 bg-slate-900">
                <p class="text-sm font-bold text-slate-100 mb-2"><span class="text-slate-500">${i + 1}.</span> ${comp.label}</p>
                <div class="grid grid-cols-3 gap-2">
                    <button onclick="window.contratsKioskNoter('${comp.id}', 1)" class="py-3 rounded-xl font-black text-xs text-white ${v === 1 ? 'bg-red-600' : 'bg-slate-700'}">1 · Non</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 2)" class="py-3 rounded-xl font-black text-xs text-white ${v === 2 ? 'bg-amber-500' : 'bg-slate-700'}">2 · Hésitation</button>
                    <button onclick="window.contratsKioskNoter('${comp.id}', 3)" class="py-3 rounded-xl font-black text-xs text-white ${v === 3 ? 'bg-emerald-600' : 'bg-slate-700'}">3 · Sans hésitation</button>
                </div>
            </div>
        `;
    }).join('');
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
        .then(() => afficherConfirmation(resultat.valide))
        .catch(err => {
            console.error(err);
            alert(`❌ Erreur lors de l'envoi. Réessaye.`);
        });
};

function afficherConfirmation(valide) {
    const container = viderContainer();
    const prog = progressionHTML(currentRole, valide ? currentContrat?.label : null);
    container.innerHTML = `
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <div class="text-6xl mb-4">${valide ? '🎉' : '💪'}</div>
            <h2 class="text-2xl font-black text-white mb-2">${valide ? 'Contrat validé !' : 'Presque !'}</h2>
            <p class="text-slate-400 text-sm mb-4">${valide ? `Bravo, contrat ${currentContrat.label} réussi.` : 'Continue, tu vas y arriver.'}</p>
            ${prog}
            <button onclick="window.contratsKioskEleveSuivant()" class="w-full bg-blue-600 py-4 rounded-2xl font-black text-white text-lg active:scale-95">🔄 Élève suivant</button>
            <button onclick="window.contratsKioskQuitter()" class="mt-3 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">← Quitter</button>
        </div>
    `;
}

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
