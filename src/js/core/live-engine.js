// src/js/core/live-engine.js
import { getEtab } from './firebase-service.js';
import { listenToActivityData, getBadmintonResultsPath, ref, onValue } from './firebase-service.js';
import { db } from './firebase-service.js';
import { getPhotoUrl } from '../services/admin-service.js';
import { getCurrentClasse } from './current-classe.js';

let currentClasse = "";
let currentUnsub = null;
let currentConfigUnsub = null;
let configData = {};
let allEscaladeData = {};

export function initLiveEngine() {
    const select = document.getElementById('selectClasse');
    if (select) {
        select.addEventListener('change', () => {
            const newClasse = select.value;
            if (newClasse !== currentClasse) {
                currentClasse = newClasse;
                startListening();
                loadConfig();
            }
        });
    }
}

async function loadConfig() {
    if (currentConfigUnsub) currentConfigUnsub();
    if (!currentClasse) return;
    configData = {};
    const profCode = localStorage.getItem('eps_arena_profCode') || 'DEFAULT';
    const configRef = ref(db, `${getEtab()}/profs/${profCode}/${currentClasse}/config`);
    currentConfigUnsub = onValue(configRef, (snap) => {
        configData = snap.val() || {};
        window.dispatchEvent(new CustomEvent('live-config-updated', { detail: configData }));
    });
}

function startListening() {
    if (currentUnsub) currentUnsub();
    allEscaladeData = {};
    if (!currentClasse) return;
    currentUnsub = listenToActivityData(currentClasse, (type, data) => {
        if (type === 'escalade') allEscaladeData = data;
        window.dispatchEvent(new CustomEvent('live-data-updated', { detail: { type, data } }));
    });
}

// ----- Fonctions exportées (correctes) -----

export { getCurrentClasse };

export function getConfigData() { return configData; }

export function getEscaladeData() { return allEscaladeData; }

export function getStudentsMap(classe) {
    const cls = classe || getCurrentClasse();
    if (!cls) return {};
    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${cls}`) || '[]');
    const map = {};
    eleves.forEach(e => { map[e.id] = `${e.prenom} ${e.nom}`; });
    return map;
}

export function getLocalMapping(classe) {
    const cls = classe || getCurrentClasse();
    if (!cls) return {};
    const key = `eps_arena_local_mapping_${cls}`;
    return JSON.parse(localStorage.getItem(key) || '{}');
}

export function setLocalMapping(classe, mapping) {
    const key = `eps_arena_local_mapping_${classe}`;
    localStorage.setItem(key, JSON.stringify(mapping));
}

export function getEleveIdFromCode(code, classe) {
    const cls = classe || getCurrentClasse();
    if (!cls) return null;
    const cible = String(code ?? '').trim();
    if (!cible) return null;
    const localMap = getLocalMapping(cls);
    // Format 1 : plat (ex: "504_A1")
    const cleComplete = `${cls}_${cible}`;
    if (localMap[cleComplete]) return localMap[cleComplete];
    // Format 2 : imbriqué (ex: "504_A" -> ["ID1","ID2"])
    const match = cible.match(/^([A-Z]+)(\d+)$/);
    if (match) {
        const lettre = match[1];
        const index = parseInt(match[2]) - 1;
        const cleImbriquee = `${cls}_${lettre}`;
        if (localMap[cleImbriquee] && Array.isArray(localMap[cleImbriquee])) {
            if (localMap[cleImbriquee][index]) return localMap[cleImbriquee][index];
        }
    }
    // Format 3 : code PERSONNEL (codeAutoEval) — escalade, acrosport, danse…
    // Le roster local est la seule source ; aucun nom ne circule.
    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${cls}`) || '[]');
    const trouve = eleves.find(e => e && String(e.codeAutoEval ?? '').trim() === cible);
    return trouve ? trouve.id : null;
}

export function getNomFromCode(code, classe) {
    const eleveId = getEleveIdFromCode(code, classe);
    if (eleveId) {
        const studentsMap = getStudentsMap(classe);
        if (studentsMap[eleveId]) return studentsMap[eleveId];
    }
    return code;
}

export async function getPhotoHtml(code, classe) {
    const eleveId = getEleveIdFromCode(code, classe);
    if (eleveId) {
        try {
            const url = await getPhotoUrl(eleveId);
            if (url) return `<img src="${url}" class="w-10 h-10 rounded-full object-cover border-2 border-slate-500">`;
        } catch (e) { /* ignorer */ }
    }
    return `<div class="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-xl">👤</div>`;
}

// Résout un code (personnel ou « groupe+role ») en élève local + photo.
// Repli : { id: null, nom: '<code>', photoUrl: null }. Aucun nom ne circule.
export async function resoudreEleveParCode(classe, code) {
    const cible = String(code ?? '').trim();
    const id = getEleveIdFromCode(cible, classe);
    const eleves = JSON.parse(localStorage.getItem(`eps_arena_eleves_${classe || ''}`) || '[]');
    const eleve = (id ? eleves.find(e => e && e.id === id) : null)
        || eleves.find(e => e && String(e.codeAutoEval ?? '').trim() === cible);
    let photoUrl = null;
    if (eleve && eleve.id) {
        try { photoUrl = await getPhotoUrl(eleve.id); } catch (e) { photoUrl = null; }
    }
    return {
        id: eleve ? eleve.id : null,
        nom: eleve ? `${eleve.prenom || ''} ${eleve.nom || ''}`.trim() : cible,
        prenom: eleve ? (eleve.prenom || '') : '',
        nomFamille: eleve ? (eleve.nom || '') : '',
        photoUrl
    };
}