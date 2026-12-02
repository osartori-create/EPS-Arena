// src/js/modules/eleve/escalade-kiosk.js
// Kiosk élève de l'Escalade classique.
// Flux : code personnel -> cordée -> saisie de la montée.
//
// Comme en Danse / Acrosport, les élèves COMPOSENT EUX-MÊMES leur cordée : ils
// saisissent les codes de 1 à 3 camarades (2 à 4 grimpeurs) et la cordée est
// publiée en temps réel dans /escalade/groupees (nœud séparé de `config`, cf.
// escalade-cordees.js).
// La cordée reste MODIFIABLE à tout moment : l'écran de montée affiche un
// bandeau « ✏️ Ma cordée » qui rouvre la composition (ajouter / retirer un
// camarade, ou quitter la cordée).
// Aucun RÔLE n'est attribué ici : grimpeur / assureur / contre-assureur tournent
// naturellement au fil des montées — rien à gérer.
// 100 % anonyme côté Firebase : seul le code circule, jamais le nom ni la photo.

import { getDB, getSelectedClass, getSelectedCode, getSelectedCodeAutoEval } from '../../ui/eleve/eleve-app.js';
import { calculateClimbingPoints, BAREME } from '../escalade/escalade-calculations.js';
import { db, ref, onValue, getEtab, getPerformancePath, push } from '../../core/firebase-service.js';
import { showFeedback } from '../../ui/eleve/eleve-actions.js';
import { getExistingEleves } from '../../services/admin-service.js';
import {
    listenCordees,
    cordeeDeCode,
    composerCordee,
    retirerCodeCordee,
    enregistrerCordeeClasse,
    dissoudreCordee,
    BORNES_CORDEE
} from '../escalade/escalade-cordees.js';

let currentClasse = '';
let currentCode = '';
let cordees = {};
let cordeesListener = null;
let configListener = null;
let codesTransmis = [];
let cordeesChargees = false;

// Écran affiché : sert à ce que les listeners Firebase ne re-rendent QUE les
// écrans en lecture et ne détruisent jamais une saisie en cours de composition.
let ecranCourant = 'montee'; // 'montee' | 'composition'

// Composition en cours (écran « Composer notre cordée »).
let codesSaisis = [];
let erreurComposition = '';
// Cordée en cours de MODIFICATION (null = on en crée une nouvelle).
let cordeeEnEdition = null;
// Confirmation « quitter ma cordée » affichée en ligne (pas de confirm() :
// les navigateurs de kiosk/tablette bloquent les dialogues natifs).
let confirmerSortie = false;

// ============================================================
// HELPERS DOM
// ============================================================
function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Conteneur de l'écran « Composer notre cordée ». Créé à la volée dans
// #activity-screen : il alterne avec #escalade-module (jamais les deux à la fois).
function getGate() {
    let el = document.getElementById('escalade-cordee-gate');
    if (!el) {
        el = document.createElement('div');
        el.id = 'escalade-cordee-gate';
        el.className = 'hidden space-y-4';
        const screen = document.getElementById('activity-screen');
        if (screen) screen.appendChild(el);
    }
    return el;
}

// Bandeau « Cordée n° · codes » ajouté en tête du formulaire de montée.
function getBandeau() {
    const moduleEscalade = document.getElementById('escalade-module');
    if (!moduleEscalade) return null;
    let el = document.getElementById('escalade-cordee-bandeau');
    if (!el) {
        el = document.createElement('div');
        el.id = 'escalade-cordee-bandeau';
        el.className = 'bg-slate-800 p-3 rounded-2xl border border-slate-700 flex flex-wrap items-center gap-2';
        moduleEscalade.prepend(el);
    }
    return el;
}

// ============================================================
// INITIALISATION
// ============================================================
export function initEscaladeKiosk(selectedClass, selectedCode) {
    currentClasse = selectedClass || '';
    currentCode = String(selectedCode ?? '').trim();
    cordees = {};
    cordeesChargees = false;
    codesTransmis = [];
    codesSaisis = [];
    erreurComposition = '';
    cordeeEnEdition = null;
    confirmerSortie = false;
    ecranCourant = 'montee';

    initFormulaireMontee();

    if (cordeesListener) { cordeesListener(); cordeesListener = null; }
    if (!currentClasse) { afficherEcran(); return; }

    cordeesListener = listenCordees(currentClasse, (data) => {
        cordees = data || {};
        cordeesChargees = true;
        // Ne jamais détruire une composition en cours de saisie — sauf si ma
        // cordée vient d'être créée par une autre tablette : j'y entre alors.
        if (ecranCourant !== 'composition' || (!cordeeEnEdition && cordeeDeCode(cordees, currentCode))) {
            afficherEcran();
        }
    }, (err) => {
        // Lecture impossible (règles, hors ligne) : on n'enferme pas l'élève sur
        // un écran d'attente, il compose sa cordée comme si elle n'existait pas.
        console.warn('[escalade] Cordées indisponibles, composition à blanc :', err && err.message ? err.message : err);
        cordeesChargees = true;
        if (ecranCourant !== 'composition') afficherEcran();
    });

    // Liste des codes personnels transmise par le professeur : elle alimente la
    // validation des codes saisis au kiosk (aucun nom ne circule).
    if (configListener) { configListener(); configListener = null; }
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    configListener = onValue(
        ref(db, `${getEtab()}/profs/${profCode}/${currentClasse}/escalade/config`),
        (snap) => {
            const cfg = snap.val() || {};
            codesTransmis = Array.isArray(cfg.codes)
                ? cfg.codes.map(c => String(c ?? '').trim()).filter(Boolean)
                : [];
        }
    );

    afficherEcran();
}

export function cleanupEscaladeKiosk() {
    if (cordeesListener) { cordeesListener(); cordeesListener = null; }
    if (configListener) { configListener(); configListener = null; }
    currentClasse = '';
    currentCode = '';
    cordees = {};
    cordeesChargees = false;
    codesTransmis = [];
    codesSaisis = [];
    erreurComposition = '';
    cordeeEnEdition = null;
    confirmerSortie = false;
    ecranCourant = 'montee';
}

// ============================================================
// FORMULAIRE DE MONTÉE (contenu statique de #escalade-module)
// ============================================================
function initFormulaireMontee() {
    const cotationGrid = document.getElementById('cotation-grid');
    if (!cotationGrid) return;

    cotationGrid.innerHTML = '';
    Object.keys(BAREME).forEach(cot => {
        const btn = document.createElement('button');
        btn.className = 'bg-slate-700 p-3 rounded-xl font-black text-white border-2 border-slate-500';
        btn.innerText = cot.toUpperCase();
        btn.dataset.cotation = cot;
        btn.onclick = () => {
            cotationGrid.querySelectorAll('button').forEach(b => b.classList.remove('bg-blue-600', 'border-white'));
            btn.classList.add('bg-blue-600', 'border-white');
        };
        cotationGrid.appendChild(btn);
    });

    const defaultBtn = cotationGrid.querySelector('button[data-cotation="5a"]');
    if (defaultBtn) defaultBtn.classList.add('bg-blue-600', 'border-white');

    const voieSelect = document.getElementById('voie-select');
    if (voieSelect) voieSelect.value = '1';
    const hauteurSelect = document.getElementById('hauteur-select');
    if (hauteurSelect) hauteurSelect.value = '9';
}

// ============================================================
// AIGUILLAGE DES ÉCRANS
// ============================================================
// Un code mène TOUJOURS au même endroit, sans réglage à activer :
//   • cordée trouvée (composée au kiosk) -> saisie de la montée ;
//   • code connu mais sans cordée      -> on compose la sienne ;
//   • cordées pas encore reçues        -> écran d'attente.
function afficherEcran() {
    confirmerSortie = false;
    if (!cordeesChargees) { afficherChargement(); return; }
    const cordee = cordeeDeCode(cordees, currentCode);
    if (cordee) afficherMontee(cordee);
    else afficherComposition();
}

function afficherChargement() {
    ecranCourant = 'montee';
    const moduleEscalade = document.getElementById('escalade-module');
    if (moduleEscalade) moduleEscalade.classList.add('hidden');
    const gate = getGate();
    if (!gate) return;
    gate.classList.remove('hidden');
    gate.innerHTML = '<p class="text-slate-400 text-center font-bold py-8">⏳ Chargement de ta cordée…</p>';
}

// Le formulaire de montée reprend la main : bandeau de cordée + champs.
function afficherMontee(cordee) {
    ecranCourant = 'montee';
    cordeeEnEdition = null;
    confirmerSortie = false;
    const gate = getGate();
    if (gate) {
        gate.classList.add('hidden');
        gate.innerHTML = '';
    }
    const moduleEscalade = document.getElementById('escalade-module');
    if (moduleEscalade) moduleEscalade.classList.remove('hidden');

    const bandeau = getBandeau();
    if (!bandeau) return;
    const membres = cordee.codes.map(code => {
        const moi = code === currentCode;
        const cls = moi
            ? 'bg-emerald-600 text-white'
            : 'bg-slate-900 text-slate-200 border border-slate-600';
        return `<span class="px-2 py-0.5 rounded-lg ${cls} text-xs font-black">${echapper(code)}${moi ? ' (toi)' : ''}</span>`;
    }).join(' ');
    const incomplet = cordee.codes.length < BORNES_CORDEE.min;
    bandeau.innerHTML = `
        <div class="flex flex-wrap items-center gap-2 w-full">
            <span class="inline-block w-3 h-3 rounded-full" style="background:${cordee.couleur || '#64748b'}"></span>
            <span class="font-black text-white text-sm">${echapper(cordee.label)}</span>
            <div class="flex flex-wrap gap-1">${membres}</div>
            <span class="text-[10px] font-bold text-slate-500 uppercase">${cordee.codes.length}/${BORNES_CORDEE.max}</span>
        </div>
        <div class="flex items-center gap-2 w-full">
            <span class="text-[11px] font-bold text-slate-400">Ma cordée</span>
            <button onclick="window.escaladeKioskModifierCordee()"
                    class="ml-auto bg-blue-600 px-3 py-1 rounded-lg font-black text-[11px] text-white active:scale-95">✏️ Ma cordée</button>
        </div>
        ${incomplet ? `<p class="w-full text-[11px] font-black text-amber-500">⚠️ Il manque un grimpeur : ajoute un camarade avant de grimper.</p>` : ''}
    `;
}

// ============================================================
// ÉCRAN « COMPOSER NOTRE CORDÉE »
// ============================================================
function codeConnu(code) {
    const cible = String(code ?? '').trim();
    if (!cible) return false;

    const eleves = getExistingEleves(currentClasse) || [];
    const locaux = eleves
        .map(e => e && e.codeAutoEval)
        .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
        .map(v => String(v).trim());
    if (locaux.length) return locaux.includes(cible);

    if (codesTransmis.length) return codesTransmis.includes(cible);

    return true; // classe non synchronisée : on reste permissif
}

// Un code peut-il être ajouté à la cordée en composition ? (chaîne vide = oui)
function codeAjoutable(code) {
    const propre = String(code || '').trim();
    if (!/^\d{1,4}$/.test(propre)) return 'Code à chiffres uniquement (ex : 1234).';
    if (propre === currentCode) return "C'est déjà toi.";
    if (codesSaisis.includes(propre)) return 'Ce code est déjà dans la cordée.';
    const dejaAilleurs = cordeeDeCode(cordees, propre);
    // En édition, un camarade retiré puis remis est toujours dans ma cordée côté Firebase.
    if (dejaAilleurs && (!cordeeEnEdition || dejaAilleurs.id !== cordeeEnEdition.id)) {
        return 'Ce camarade a déjà sa cordée.';
    }
    if (!codeConnu(propre)) return `Code inconnu (${propre}).`;
    if (1 + codesSaisis.length >= BORNES_CORDEE.max) return `La cordée est complète (${BORNES_CORDEE.max} grimpeurs).`;
    return '';
}

function afficherComposition() {
    ecranCourant = 'composition';
    const moduleEscalade = document.getElementById('escalade-module');
    if (moduleEscalade) moduleEscalade.classList.add('hidden');
    const gate = getGate();
    if (!gate) return;
    gate.classList.remove('hidden');

    // Édition : la cordée existe toujours et c'est bien la mienne.
    const maCordee = cordeeDeCode(cordees, currentCode);
    const edition = !!(cordeeEnEdition && maCordee && maCordee.id === cordeeEnEdition.id);

    const { min, max } = BORNES_CORDEE;
    const total = 1 + codesSaisis.length;
    const peutValider = total >= min && total <= max;

    const membres = [`<span class="px-3 py-1 rounded-xl bg-emerald-600 text-white font-black text-sm">${echapper(currentCode)} (toi)</span>`]
        .concat(codesSaisis.map(c => `
            <button onclick="window.escaladeKioskComposerRetirer('${echapper(c)}')"
                    class="px-3 py-1 rounded-xl bg-slate-700 text-white font-black text-sm active:scale-95">
                ${echapper(c)} ✖
            </button>`))
        .join('');

    gate.innerHTML = `<div class="space-y-3">
        <h2 class="font-black text-emerald-400 uppercase text-sm">${edition ? '✏️ Ma cordée' : '🧗 Notre cordée'}</h2>

        <div class="bg-slate-800 border-2 border-emerald-500 rounded-2xl p-3 space-y-2">
            <p class="text-xs font-black text-white uppercase">${edition ? 'Modifie ta cordée' : 'Composez votre cordée'}</p>
            <p class="text-[11px] text-slate-400 font-bold">
                Ajoutez les codes de vos camarades : <span class="text-white">${min} à ${max} grimpeurs</span>.
                Les rôles (grimpeur, assureur, contre-assureur) tournent tout seuls.
            </p>
            <div class="flex flex-wrap gap-1">${membres}</div>
            <div class="flex gap-2">
                <input id="escalade-compo-input" type="text" inputmode="numeric" maxlength="4" placeholder="Code"
                       onkeydown="if(event.key==='Enter'){window.escaladeKioskComposerAjouter();}"
                       class="w-24 bg-slate-900 border border-slate-600 rounded-lg px-2 py-2 text-sm font-black text-white text-center">
                <button onclick="window.escaladeKioskComposerAjouter()"
                        class="flex-1 bg-blue-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">＋ Ajouter</button>
            </div>
            ${erreurComposition ? `<p class="text-[11px] font-black text-red-400">⚠️ ${echapper(erreurComposition)}</p>` : ''}
            <p class="text-[10px] text-slate-500 font-bold">${total}/${max} grimpeur(s)${total < min ? ` — encore ${min - total}` : ''}</p>
        </div>

        <button onclick="window.escaladeKioskComposerValider()" ${peutValider ? '' : 'disabled'}
                class="${peutValider ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-700 border-slate-600 opacity-60'} w-full py-3 rounded-2xl font-black text-base text-white border-2 active:scale-95">
            ${edition ? '✅ Enregistrer ma cordée' : '✅ Créer notre cordée'}
        </button>

        ${edition ? `
        ${confirmerSortie ? `
        <div class="bg-red-950 border border-red-700 rounded-2xl p-3 space-y-2">
            <p class="text-[11px] font-black text-red-300">
                Quitter ${echapper(maCordee ? maCordee.label : 'cette cordée')} ? Ton code en sera retiré et tu devras composer une nouvelle cordée.
            </p>
            <div class="flex gap-2">
                <button onclick="window.escaladeKioskQuitterCordee()"
                        class="flex-1 bg-red-600 py-2 rounded-xl font-black text-xs text-white active:scale-95">Oui, quitter</button>
                <button onclick="window.escaladeKioskAnnulerSortie()"
                        class="flex-1 bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">Annuler</button>
            </div>
        </div>` : `
        <div class="flex gap-2">
            <button onclick="window.escaladeKioskRetourMontee()"
                    class="flex-1 bg-slate-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">← Retour aux montées</button>
            <button onclick="window.escaladeKioskDemanderQuitterCordee()"
                    class="flex-1 bg-red-700 py-2 rounded-xl font-black text-xs text-white active:scale-95">🚪 Quitter ma cordée</button>
        </div>`}` : ''}

        <div class="bg-slate-900 border border-slate-700 rounded-2xl p-3">
            <p class="text-[11px] text-slate-400 font-bold">
                🛡️ Un code = un élève. On n'écrit jamais son nom : seulement son numéro personnel.
            </p>
            ${edition ? '' : `<p class="text-[11px] text-slate-500 font-bold mt-1">
                Tu pourras modifier ta cordée plus tard depuis l'écran de montée (bouton « ✏️ Ma cordée »).
            </p>`}
        </div>
    </div>`;

    const input = document.getElementById('escalade-compo-input');
    if (input) input.focus();
}

// ============================================================
// INTERACTIONS DE COMPOSITION
// ============================================================
window.escaladeKioskComposerAjouter = function () {
    const input = document.getElementById('escalade-compo-input');
    const code = (input && input.value ? input.value : '').trim();
    if (!code) return;
    const erreur = codeAjoutable(code);
    if (erreur) {
        erreurComposition = erreur;
        afficherComposition();
        return;
    }
    codesSaisis.push(code);
    erreurComposition = '';
    afficherComposition();
};

window.escaladeKioskComposerRetirer = function (code) {
    codesSaisis = codesSaisis.filter(c => c !== String(code));
    erreurComposition = '';
    afficherComposition();
};

// Rouvre la composition pour MODIFIER ma cordée (bouton « ✏️ Ma cordée »).
window.escaladeKioskModifierCordee = function () {
    const cordee = cordeeDeCode(cordees, currentCode);
    cordeeEnEdition = cordee || null;
    codesSaisis = cordee ? cordee.codes.filter(c => c !== currentCode) : [];
    erreurComposition = '';
    confirmerSortie = false;
    afficherComposition();
};

// Retour au formulaire de montée sans rien changer.
window.escaladeKioskRetourMontee = function () {
    cordeeEnEdition = null;
    codesSaisis = [];
    erreurComposition = '';
    confirmerSortie = false;
    afficherEcran();
};

// Demande (en ligne) la confirmation avant de quitter la cordée.
window.escaladeKioskDemanderQuitterCordee = function () {
    confirmerSortie = true;
    afficherComposition();
};

window.escaladeKioskAnnulerSortie = function () {
    confirmerSortie = false;
    afficherComposition();
};

// Quitte la cordée : mon code en est retiré (les autres restent ensemble).
window.escaladeKioskQuitterCordee = async function () {
    const cordee = cordeeDeCode(cordees, currentCode);
    if (!cordee) { window.escaladeKioskRetourMontee(); return; }

    const suivant = retirerCodeCordee(cordees, cordee.id, currentCode);
    const reste = suivant.groupes[cordee.id];
    cordees = suivant;
    cordeeEnEdition = null;
    codesSaisis = [];
    erreurComposition = '';
    confirmerSortie = false;
    afficherEcran();

    try {
        if (reste) await enregistrerCordeeClasse(currentClasse, cordee.id, reste);
        else await dissoudreCordee(currentClasse, cordee.id);
    } catch (err) {
        console.error('[escalade] Sortie de la cordée impossible :', err);
    }
};

window.escaladeKioskComposerValider = async function () {
    if (!currentCode || !currentClasse) return;

    // En édition, on réécrit MA cordée : ses propres codes ne sont pas des conflits.
    const opts = cordeeEnEdition ? { id: cordeeEnEdition.id } : {};
    const resultat = composerCordee(cordees, [currentCode, ...codesSaisis], opts);
    if (resultat.erreur) {
        erreurComposition = resultat.erreur;
        afficherComposition();
        return;
    }

    const enEdition = !!cordeeEnEdition;
    const gate = getGate();
    if (gate) gate.innerHTML = `<p class="text-slate-400 text-center font-bold py-8">${enEdition ? 'Cordée mise à jour…' : 'La cordée est enregistrée, c’est parti…'}</p>`;

    try {
        await enregistrerCordeeClasse(currentClasse, resultat.id, resultat.cordee);
    } catch (err) {
        console.error('[escalade] Enregistrement de la cordée impossible :', err);
        erreurComposition = 'Enregistrement impossible : vérifie la connexion.';
        afficherComposition();
        return;
    }

    // Le listener Firebase va livrer la même composition ; on l'applique aussi
    // localement pour entrer immédiatement dans la saisie des montées.
    cordees = resultat.data;
    cordeeEnEdition = null;
    codesSaisis = [];
    erreurComposition = '';
    confirmerSortie = false;
    afficherEcran();
};

// ============================================================
// ENVOI D'UNE MONTÉE
// ============================================================
// Fonction appelée par le bouton Envoyer (window.sendEscalade).
// `groupe` porte l'identifiant de cordée, `code` le code personnel : c'est lui
// qui identifie l'élève dans le Live / la TV / les exports (aucun nom).
export async function sendEscalade() {
    const dbh = getDB();
    const selectedClass = getSelectedClass();
    const selectedCode = getSelectedCode();
    const codePersonnel = String(selectedCode ?? '').trim();
    const cordee = cordeeDeCode(cordees, codePersonnel);

    const voie = document.getElementById('voie-select').value;
    const couleur = document.getElementById('couleur-select').value;
    const hauteur = parseFloat(document.getElementById('hauteur-select').value);
    const selectedCotationBtn = document.querySelector('#cotation-grid button.bg-blue-600');
    const cotation = selectedCotationBtn ? selectedCotationBtn.dataset.cotation : '5a';

    const points = calculateClimbingPoints({ hauteur, cotation, couleur, essai: 1 });
    const chemin = getPerformancePath(selectedClass, 'escalade');

    const payload = {
        groupe: (cordee && cordee.id) || 'solo',
        code: codePersonnel,
        voie_num: voie,
        couleur: couleur,
        cotation: cotation,
        hauteur: hauteur,
        points: points,
        timestamp: Date.now()
    };

    // Code personnel (codeAutoEval) saisi au pavé : conservé pour l'agrégation
    // individuelle. Facultatif pour rester compatible avec les anciennes configs.
    const codeAutoEval = getSelectedCodeAutoEval ? getSelectedCodeAutoEval() : '';
    if (codeAutoEval && !payload.code) payload.code = codeAutoEval;

    await push(ref(dbh, chemin), payload);

    showFeedback(`Montée : Voie ${voie} - ${hauteur}m<br>Points : ${points} m !`, 5000);
}
