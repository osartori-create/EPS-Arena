// src/js/modules/acrosport/acrosport-interface.js
// Composition des groupes Acrosport par glisser-déposer (même ergonomie que
// l'Escalade). AUCUN rôle ici : le groupe est une simple colonne d'élèves.
// Les rôles (Porteur / Voltigeur / Joker) sont attribués FIGURE PAR FIGURE
// au moment de la validation (kiosk ou détail prof).
//
// Stockage local : eps_arena_acrosport_assignments_<classe>
//   { nbGroupes: number, reserve: [eleveId], A: [eleveId], B: [...], ... }
// RGPD : uniquement des identifiants locaux ; la transmission anonymise en codes.

import { getPhotoUrl, getExistingEleves } from '../../services/admin-service.js';

const STORAGE_PREFIX = 'eps_arena_acrosport_assignments_';
const PALETTE = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

const SEL_RESERVE_G = '#reserveAcrosportGarcons';
const SEL_RESERVE_F = '#reserveAcrosportFilles';
const SEL_MEMBRES = '.acr-members';
const SEL_COLONNE = '[data-acr-groupe]';

function classeActive() {
    const sel = document.getElementById('selectClasse');
    return sel ? sel.value : '';
}

function getStorageKey(classe) {
    return STORAGE_PREFIX + (classe || classeActive());
}

function lireAssignations(classe) {
    try {
        return JSON.parse(localStorage.getItem(getStorageKey(classe)) || '{}');
    } catch (e) {
        console.warn('[Acrosport] Assignations illisibles.', e);
        return {};
    }
}

function ecrireAssignations(data, classe) {
    localStorage.setItem(getStorageKey(classe), JSON.stringify(data));
}

// Prévient l'interface prof que la composition des groupes a changé.
function notifierChangement() {
    if (typeof window === 'undefined') return;
    if (typeof window.acrosportOnGroupesChange === 'function') {
        try { window.acrosportOnGroupesChange(); } catch (e) { console.warn('[Acrosport]', e); }
    }
}

// ============================================================
// 1. GÉNÉRATION DE LA GRILLE
// ============================================================
export function initAcrosportInterface(nbGroupes = 6, force = false) {
    const container = document.getElementById('postesGridAcrosport');
    if (!container) return;

    const activeClasse = classeActive();
    const savedData = lireAssignations(activeClasse);

    let savedGroupes = 0;
    if (force && nbGroupes) {
        savedGroupes = nbGroupes;
    } else if (savedData.nbGroupes) {
        savedGroupes = savedData.nbGroupes;
    } else {
        const eleves = getExistingEleves(activeClasse);
        savedGroupes = eleves.length > 0 ? Math.max(1, Math.ceil(eleves.length / 3)) : 6;
    }

    let html = '';
    for (let i = 0; i < savedGroupes; i++) {
        const lettre = String.fromCharCode(65 + i);
        html += `
            <div class="flex flex-col">
                <div class="header-col">${lettre}</div>
                <div class="escalade-col" data-acr-groupe="${lettre}">
                    <div class="acr-members flex flex-col gap-2"></div>
                </div>
            </div>
        `;
    }
    container.innerHTML = html;

    savedData.nbGroupes = savedGroupes;
    ecrireAssignations(savedData, activeClasse);

    window.currentAcrosportGroupes = savedGroupes;
    setTimeout(() => initSortableAcrosport(), 100);
}

// ============================================================
// 2. GLISSER-DÉPOSER
// ============================================================
export function initSortableAcrosport() {
    if (typeof Sortable === 'undefined') {
        console.warn('[Acrosport] SortableJS indisponible.');
        return;
    }

    const containers = [
        document.getElementById('reserveAcrosportGarcons'),
        document.getElementById('reserveAcrosportFilles'),
        ...document.querySelectorAll(SEL_MEMBRES)
    ];

    containers.forEach(el => {
        if (!el) return;
        if (el.__sortable) {
            el.__sortable.destroy();
            el.__sortable = null;
        }
    });

    containers.forEach(el => {
        if (!el) return;
        el.__sortable = new Sortable(el, {
            group: 'acrosport',
            animation: 150,
            onEnd: () => {
                saveAcrosportAssignments();
                updateAcrosportRanks();
                notifierChangement();
            }
        });
    });
}

// ============================================================
// 3. CARTE ÉLÈVE
// ============================================================
async function createEleveCard(eleve) {
    const url = await getPhotoUrl(eleve.id);
    let bgClass = 'bg-slate-200 border-slate-400';
    if (eleve.sexe === 'M') bgClass = 'bg-blue-200 border-blue-400';
    else if (eleve.sexe === 'F') bgClass = 'bg-rose-200 border-rose-400';

    const photoHtml = url
        ? `<img src="${url}" class="w-10 h-10 rounded-full object-cover border-2 border-slate-500">`
        : `<div class="w-10 h-10 rounded-full bg-slate-400 flex items-center justify-center text-xl">👤</div>`;

    const div = document.createElement('div');
    div.className = `p-2 rounded-lg border-2 cursor-grab active:cursor-grabbing flex items-center gap-3 ${bgClass}`;
    div.dataset.id = eleve.id;
    div.innerHTML = `
        ${photoHtml}
        <div class="flex flex-col leading-tight">
            <span class="font-black text-slate-900 text-base">${eleve.prenom || ''}</span>
            <span class="text-xs font-bold text-slate-600 uppercase">${eleve.nom || ''}</span>
            <span class="text-sm font-black text-amber-600">#${eleve.codeAutoEval != null ? eleve.codeAutoEval : '—'}</span>
        </div>
    `;
    return div;
}

// ============================================================
// 4. REMPLISSAGE DE LA RÉSERVE (nouvelle composition)
// ============================================================
export async function populateReserveAcrosport(eleves) {
    const garconsContainer = document.getElementById('reserveAcrosportGarcons');
    const fillesContainer = document.getElementById('reserveAcrosportFilles');
    if (!garconsContainer || !fillesContainer) return;

    garconsContainer.innerHTML = '';
    fillesContainer.innerHTML = '';

    const liste = Array.isArray(eleves) ? eleves : [];
    const garcons = liste.filter(e => e.sexe === 'M').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
    const filles = liste.filter(e => e.sexe === 'F').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
    const autres = liste.filter(e => e.sexe !== 'M' && e.sexe !== 'F').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));

    for (const eleve of garcons) garconsContainer.appendChild(await createEleveCard(eleve));
    for (const eleve of filles) fillesContainer.appendChild(await createEleveCard(eleve));
    for (const eleve of autres) garconsContainer.appendChild(await createEleveCard(eleve));

    if (garconsContainer.children.length === 0) {
        garconsContainer.innerHTML = '<p class="text-slate-500 text-xs">Aucun garçon</p>';
    }
    if (fillesContainer.children.length === 0) {
        fillesContainer.innerHTML = '<p class="text-slate-500 text-xs">Aucune fille</p>';
    }

    // Nouvelle composition : on repart de zéro.
    localStorage.removeItem(getStorageKey());
    document.querySelectorAll(SEL_MEMBRES).forEach(el => { el.innerHTML = ''; });

    notifierChangement();
    setTimeout(() => initSortableAcrosport(), 100);
}

// ============================================================
// 5. SAUVEGARDE DES AFFECTATIONS
// ============================================================
export function saveAcrosportAssignments() {
    const assignments = {};
    const activeClasse = classeActive();

    const reserveIds = [];
    document.querySelectorAll(`${SEL_RESERVE_G} [data-id], ${SEL_RESERVE_F} [data-id]`).forEach(el => {
        reserveIds.push(el.dataset.id);
    });
    if (reserveIds.length > 0) assignments.reserve = reserveIds;

    assignments.nbGroupes = window.currentAcrosportGroupes || 6;

    document.querySelectorAll(SEL_COLONNE).forEach(colDiv => {
        const groupe = colDiv.dataset.acrGroupe;
        const membersDiv = colDiv.querySelector(SEL_MEMBRES);
        if (membersDiv) {
            const ids = [];
            membersDiv.querySelectorAll('[data-id]').forEach(el => ids.push(el.dataset.id));
            if (ids.length > 0) assignments[groupe] = ids;
        }
    });

    ecrireAssignations(assignments, activeClasse);
}


// ============================================================
// 6. CHARGEMENT DES AFFECTATIONS
// ============================================================
export async function loadAcrosportAssignments() {
    const activeClasse = classeActive();
    if (!activeClasse) return;
    const assignments = lireAssignations(activeClasse);
    const eleves = getExistingEleves(activeClasse);

    document.querySelectorAll(SEL_MEMBRES).forEach(el => { el.innerHTML = ''; });
    const garconsContainer = document.getElementById('reserveAcrosportGarcons');
    const fillesContainer = document.getElementById('reserveAcrosportFilles');
    if (!garconsContainer || !fillesContainer) return;
    garconsContainer.innerHTML = '';
    fillesContainer.innerHTML = '';

    const placedIds = new Set();
    for (const colDiv of document.querySelectorAll(SEL_COLONNE)) {
        const groupe = colDiv.dataset.acrGroupe;
        const membersDiv = colDiv.querySelector(SEL_MEMBRES);
        if (membersDiv && Array.isArray(assignments[groupe])) {
            for (const id of assignments[groupe]) {
                const eleve = eleves.find(e => e.id === id);
                if (eleve) {
                    membersDiv.appendChild(await createEleveCard(eleve));
                    placedIds.add(id);
                }
            }
        }
    }

    const nonPlaces = eleves.filter(e => !placedIds.has(e.id));
    const garcons = nonPlaces.filter(e => e.sexe === 'M').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
    const filles = nonPlaces.filter(e => e.sexe === 'F').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
    const autres = nonPlaces.filter(e => e.sexe !== 'M' && e.sexe !== 'F').sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));

    for (const eleve of garcons) garconsContainer.appendChild(await createEleveCard(eleve));
    for (const eleve of filles) fillesContainer.appendChild(await createEleveCard(eleve));
    for (const eleve of autres) garconsContainer.appendChild(await createEleveCard(eleve));

    if (garconsContainer.children.length === 0) {
        garconsContainer.innerHTML = '<p class="text-slate-500 text-xs">Aucun garçon</p>';
    }
    if (fillesContainer.children.length === 0) {
        fillesContainer.innerHTML = '<p class="text-slate-500 text-xs">Aucune fille</p>';
    }

    updateAcrosportRanks();
    saveAcrosportAssignments();
    notifierChangement();
    setTimeout(() => initSortableAcrosport(), 100);
}

// ============================================================
// 7. RANGS (ordre de passage dans chaque groupe)
// ============================================================
export function updateAcrosportRanks() {
    document.querySelectorAll(SEL_COLONNE).forEach(colDiv => {
        const membersDiv = colDiv.querySelector(SEL_MEMBRES);
        const children = membersDiv ? membersDiv.querySelectorAll('[data-id]') : [];
        children.forEach((child, index) => {
            let rankSpan = child.querySelector('.rank-badge');
            if (!rankSpan) {
                rankSpan = document.createElement('span');
                rankSpan.className = 'rank-badge bg-blue-900 text-white text-2xl font-black px-3 py-1 rounded-lg ml-auto';
                child.appendChild(rankSpan);
            }
            rankSpan.textContent = index + 1;
        });
    });
}


// ============================================================
// 8. GROUPES DÉRIVÉS (pour l'onglet Validation / la transmission)
// ============================================================
export function lireGroupesAcrosport(classe) {
    const c = classe || classeActive();
    if (!c) return [];
    const assignments = lireAssignations(c);
    const eleves = getExistingEleves(c);
    const parId = {};
    eleves.forEach(e => { parId[e.id] = e; });

    const lettres = Object.keys(assignments)
        .filter(k => k !== 'reserve' && k !== 'nbGroupes')
        .sort();

    return lettres.map((lettre, i) => {
        const membres = (assignments[lettre] || [])
            .map(id => {
                const eleve = parId[id];
                if (!eleve) return null;
                return {
                    eleveId: id,
                    code: eleve.codeAutoEval != null ? String(eleve.codeAutoEval) : null,
                    nom: `${eleve.prenom || ''} ${eleve.nom || ''}`.trim()
                };
            })
            .filter(Boolean);

        return {
            id: lettre,
            nom: `Groupe ${lettre}`,
            couleur: PALETTE[i % PALETTE.length],
            membres
        };
    }).filter(g => g.membres.length > 0);
}

// ============================================================
// 9. EXPORT / IMPORT JSON
// ============================================================
export function exportAcrosportConfig() {
    saveAcrosportAssignments();
    const activeClasse = classeActive();
    const assignments = lireAssignations(activeClasse);

    const date = new Date();
    const dateStr = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;

    const data = { version: 1, classe: activeClasse, activite: 'acrosport', date: dateStr, groupes: assignments };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeClasse}_acrosport_${dateStr}.json`;
    a.click();
}

export function importAcrosportConfig(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function (e) {
        try {
            const data = JSON.parse(e.target.result);
            if (!data.classe || !data.groupes) throw new Error('Format de fichier invalide');
            localStorage.setItem(STORAGE_PREFIX + data.classe, JSON.stringify(data.groupes));
            const select = document.getElementById('selectClasse');
            if (select.value !== data.classe) {
                select.value = data.classe;
                select.dispatchEvent(new Event('change'));
            } else {
                const groupKeys = Object.keys(data.groupes).filter(k => k !== 'reserve' && k !== 'nbGroupes');
                initAcrosportInterface(groupKeys.length || 6, true);
                await loadAcrosportAssignments();
            }
            alert('✅ Configuration Acrosport importée !');
        } catch (err) {
            alert('❌ Erreur import : ' + err.message);
        }
    };
    reader.readAsText(file);
    event.target.value = '';
}

// ============================================================
// 10. EXPOSITION GLOBALE (boutons HTML de maitre.html)
// ============================================================
if (typeof window !== 'undefined') {
    window.initAcrosportInterface = initAcrosportInterface;
    window.initSortableAcrosport = initSortableAcrosport;
    window.populateReserveAcrosport = populateReserveAcrosport;
    window.saveAcrosportAssignments = saveAcrosportAssignments;
    window.loadAcrosportAssignments = loadAcrosportAssignments;
    window.updateAcrosportRanks = updateAcrosportRanks;
    window.exportAcrosportConfig = exportAcrosportConfig;
    window.importAcrosportConfig = importAcrosportConfig;
    window.lireGroupesAcrosport = lireGroupesAcrosport;
}

