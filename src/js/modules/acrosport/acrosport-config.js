// src/js/modules/acrosport/acrosport-config.js
// Constantes et configuration par défaut du module « Acrosport ».
// - 3 rôles : Porteur / Voltigeur / Joker, attribués FIGURE PAR FIGURE
//   (au kiosk / en mode détail prof), jamais au niveau du groupe.
// - 5 paliers : Blanc -> Vert -> Bleu -> Rouge -> Noir, choisis MANUELLEMENT
//   par le professeur (aucun barème chiffré : ni temps de tenue, ni durée).
// - Aucune donnée personnelle ici : la configuration est non nominative.

// Rôles attribuables pour chaque figure (« qui fait quoi »).
export const ROLES = [
    { id: 'porteur', label: 'Porteur', emoji: '🏋️', couleur: '#3b82f6' },
    { id: 'voltigeur', label: 'Voltigeur', emoji: '🤸', couleur: '#f59e0b' },
    { id: 'joker', label: 'Joker / Aide', emoji: '🛡️', couleur: '#22c55e' }
];

// Structure attendue d'un enchaînement de N figures :
//   composition de départ + (N-1) éléments de liaison + formation finale.
// Aucune « figure centrale » : chaque figure de l'enchaînement a son propre
// schéma. Chaque étape est un champ libre TOUJOURS visible (aucun bouton à
// cocher) : le groupe décrit ce qu'il fait, le professeur le relit.
export function etapesStructure(nbFigures = 1) {
    const n = Math.max(1, Number(nbFigures) || 1);
    const etapes = [
        { id: 'depart', label: 'Composition de départ', placeholder: 'Ex. ligne de 3, on se donne la main…' }
    ];
    for (let i = 1; i < n; i++) {
        etapes.push({
            id: `liaison${i}`,
            label: `Élément de liaison ${i}`,
            placeholder: 'Ex. roulade avant…'
        });
    }
    etapes.push({
        id: 'finale',
        label: 'Formation finale',
        placeholder: 'Ex. salutation en ligne…'
    });
    return etapes;
}

// Catalogue des figures (éditable côté prof).
export const FIGURES = [
    { id: 'chaise', label: 'Chaise' },
    { id: 'table', label: 'Table' },
    { id: 'portee', label: 'Portée' },
    { id: 'pyramide', label: 'Pyramide' },
    { id: 'atr', label: 'ATR (équilibre inversé)' },
    { id: 'contre-equilibre', label: 'Contre-équilibre' }
];

export const LIAISONS = [
    { id: 'marche', label: 'Marche' },
    { id: 'roulade', label: 'Roulade' },
    { id: 'chandelle', label: 'Chandelle' },
    { id: 'roue', label: 'Roue' },
    { id: 'saut', label: 'Saut' },
    { id: 'atr', label: 'ATR' }
];

// Couleurs des paliers (libres, éditables).
export const COULEUR_PALIER = {
    blanc: '#e5e7eb',
    vert: '#22c55e',
    bleu: '#3b82f6',
    rouge: '#ef4444',
    noir: '#111827'
};

// Niveaux de COMPLEXIFICATION (auto-évaluation au kiosk) : même échelle de
// couleurs que les paliers. Le groupe déclare, figure par figure, à quel
// niveau il réalise la figure (« on y arrive dans ces conditions »).
// Cette échelle n'est PAS une évaluation : c'est une auto-déclaration.
export const NIVEAUX_COMPLEXITE = [
    { id: 'blanc', label: 'Blanc', couleur: COULEUR_PALIER.blanc },
    { id: 'vert', label: 'Vert', couleur: COULEUR_PALIER.vert },
    { id: 'bleu', label: 'Bleu', couleur: COULEUR_PALIER.bleu },
    { id: 'rouge', label: 'Rouge', couleur: COULEUR_PALIER.rouge },
    { id: 'noir', label: 'Noir', couleur: COULEUR_PALIER.noir }
];

// Couleurs du « schéma fil de fer » tracé par le groupe au kiosk : une couleur
// par gymnaste, pour distinguer les silhouettes d'une figure à l'autre.
// Ces traits sont ANONYMES (coordonnées seules) : la photo de référence reste
// sur la tablette et n'est jamais transmise.
export const COULEURS_CROQUIS = [
    { id: 'cyan', label: 'Gymnaste 1', couleur: '#22d3ee' },
    { id: 'rose', label: 'Gymnaste 2', couleur: '#f472b6' },
    { id: 'lime', label: 'Gymnaste 3', couleur: '#a3e635' }
];

// ============================================================
// RESSOURCETHÈQUE (figures de référence pour les groupes)
// ============================================================
// Contenu pédagogique NON personnel : des GIF animés (et éventuellement des
// vidéos en lien) classés par dossier, consultables par chaque groupe au kiosk.
// Les GIF sont hébergés en local (assets/Acro/Ressources/<dossier>/), les vidéos
// en lien externe (PeerTube/YouTube/Drive) — quelques mp4 courts en local restent
// possibles. Le professeur personnalise la liste dans l'onglet Config.

export const DOSSIERS_RESSOURCES = [
    { id: 'duos', label: 'Duos' },
    { id: 'trios', label: 'Trios' },
    { id: 'quators', label: 'Quatuors' }
];

// Noms des fichiers GIF déposés (le libellé = code : D2, T1, X5…).
const FICHIERS_RESSOURCES = {
    duos: ['D2', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'D14', 'D15', 'D17', 'D18', 'D19', 'D20a', 'D20b', 'D24', 'D25', 'D26', 'D27', 'D28', 'D29', 'D30', 'D31', 'D32', 'D33', 'D34', 'D35', 'D36', 'D37', 'D38', 'D39', 'D40', 'D41', 'D42', 'D43', 'D44', 'D45', 'D46a', 'D46b'],
    trios: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T14', 'T15', 'T16', 'T17', 'T19', 'T20', 'T21', 'T22'],
    quators: ['X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8', 'X9', 'X10', 'X11', 'X12']
};

function entreesDepuisFichiers(dossierId) {
    return (FICHIERS_RESSOURCES[dossierId] || []).map(f => ({
        titre: f,
        type: 'image',
        src: `assets/Acro/Ressources/${dossierId}/${f}.gif`
    }));
}

// Catalogue par défaut : les dossiers de départ remplis avec les GIF déposés.
export const RESSOURCES_DEFAUT = DOSSIERS_RESSOURCES.map(d => ({
    id: d.id,
    label: d.label,
    entrees: entreesDepuisFichiers(d.id)
}));

// Tolère les listes renvoyées en objets par Firebase.
function listeDeRessources(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return Object.values(v);
    return [];
}

function entreeRessource(e) {
    if (!e || typeof e !== 'object') return null;
    const type = e.type === 'video' ? 'video' : 'image';
    const src = String(e.src ?? '').trim();
    if (!src) return null;
    const titre = String(e.titre ?? '').trim();
    return { titre: titre || src, type, src };
}

// Nom lisible d'un identifiant de dossier (libellé par défaut).
export function libelleDossier(id) {
    const connu = DOSSIERS_RESSOURCES.find(d => d.id === id);
    if (connu) return connu.label;
    const brut = String(id || '').replace(/[-_]+/g, ' ').trim();
    if (!brut) return 'Dossier';
    return brut.charAt(0).toUpperCase() + brut.slice(1);
}

// Identifiant stable d'un dossier, dérivé du nom saisi (minuscules, sans
// accents, espaces/pontuations → tirets).
export function slugDossier(nom) {
    return String(nom || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

/**
 * Normalise la ressourcethèque en LISTE de dossiers `{ id, label, entrees }`.
 * - absente / null → catalogue par défaut (copie fraîche) ;
 * - OBJET (ancienne forme `{ duos:[…], trios:[…], quators:[…] }`) → migrée en
 *   liste (clé → `id`, libellé via `libelleDossier`) ;
 * - LISTE (forme courante) → normalisée, identifiants dédupliqués.
 * Une entrée sans `src` est écartée ; un dossier vide reste vide.
 */
export function normaliserRessources(ressources) {
    if (!ressources) {
        return RESSOURCES_DEFAUT.map(d => ({ ...d, entrees: d.entrees.map(e => ({ ...e })) }));
    }

    // Ancienne forme : objet `{ dossierId: [entrees] }`.
    if (!Array.isArray(ressources) && typeof ressources === 'object') {
        return Object.keys(ressources).map(id => ({
            id,
            label: libelleDossier(id),
            entrees: listeDeRessources(ressources[id]).map(entreeRessource).filter(Boolean)
        }));
    }

    // Forme courante : liste de dossiers (identifiants dédupliqués).
    const vus = new Set();
    return listeDeRessources(ressources).map(dossier => {
        if (!dossier || typeof dossier !== 'object') return null;
        let id = slugDossier(dossier.id) || slugDossier(dossier.label) || 'dossier';
        if (vus.has(id)) {
            let n = 2;
            while (vus.has(`${id}-${n}`)) n++;
            id = `${id}-${n}`;
        }
        vus.add(id);
        return {
            id,
            label: String(dossier.label ?? libelleDossier(id)),
            entrees: listeDeRessources(dossier.entrees).map(entreeRessource).filter(Boolean)
        };
    }).filter(Boolean);
}

// Niveaux d'ÉVALUATION du professeur (grille de la prestation).
// 4 niveaux, du plus faible au plus élevé.
export const NIVEAUX_PROF = [
    { id: 'podium', label: 'Pied du podium', emoji: '1️⃣', couleur: '#64748b', descriptif: 'Maîtrise insuffisante' },
    { id: 'bronze', label: 'Bronze', emoji: '🥉', couleur: '#b45309', descriptif: 'Fragile' },
    { id: 'argent', label: 'Argent', emoji: '🥈', couleur: '#94a3b8', descriptif: 'Satisfaisante' },
    { id: 'or', label: 'Or', emoji: '🥇', couleur: '#eab308', descriptif: 'Très bonne maîtrise' }
];

// 7 critères d'évaluation de la prestation (grille du professeur).
export const RUBRIQUE_CRITERES = [
    { id: 'securite', label: 'Sécurité', descriptif: 'Niveau de difficulté, maîtrise des figures' },
    { id: 'variete', label: 'Variété', descriptif: 'Début, fin, liaisons, figures (individuelles, collectives, dynamiques, statiques) variées' },
    { id: 'continuite', label: 'Continuité des enchaînements', descriptif: 'Gestes parasites, pauses, déplacements' },
    { id: 'choix', label: 'Choix des éléments', descriptif: 'Pertinence et cohérence des éléments choisis' },
    { id: 'outils', label: 'Utilisation des outils', descriptif: 'Créer et faire évoluer la prestation' },
    { id: 'implication', label: 'Implication de l’élève', descriptif: 'Engagement et investissement' },
    { id: 'attitude', label: 'Attitude et niveau d’attention', descriptif: 'Attention, concentration, respect des règles de sécurité' }
];

// 3 critères d'évaluation de la maîtrise d'UNE figure (grille simple par figure).
// Chaque critère est noté avec les mêmes NIVEAUX_PROF que la grille globale.
// « Maintien » (et non « Tenue ») : on évalue la qualité du maintien de la
// figure, pas un temps chronométré.
export const CRITERES_FIGURE = [
    { id: 'montage', label: 'Montage', descriptif: 'Entrée dans la figure' },
    { id: 'maintien', label: 'Maintien', descriptif: 'Maintien de la figure' },
    { id: 'demontage', label: 'Démontage', descriptif: 'Sortie de la figure' }
];


// Paliers par défaut (ordre Blanc -> Noir). Un palier n'est PAS calculé : le
// professeur choisit manuellement le niveau atteint par le groupe. Il ne porte
// donc qu'un libellé, une couleur et un descriptif qualitatif.
export function paliersDefaut() {
    return [
        {
            id: 'blanc', label: 'Blanc', couleur: COULEUR_PALIER.blanc,
            descriptif: 'Figures simples, réalisées avec aide et en sécurité.'
        },
        {
            id: 'vert', label: 'Vert', couleur: COULEUR_PALIER.vert,
            descriptif: 'Figures maîtrisées avec une aide ponctuelle.'
        },
        {
            id: 'bleu', label: 'Bleu', couleur: COULEUR_PALIER.bleu,
            descriptif: 'Figures maîtrisées en autonomie.'
        },
        {
            id: 'rouge', label: 'Rouge', couleur: COULEUR_PALIER.rouge,
            descriptif: 'Figures maîtrisées et enchaînées avec fluidité.'
        },
        {
            id: 'noir', label: 'Noir', couleur: COULEUR_PALIER.noir,
            descriptif: 'Maîtrise complète : figures difficiles, exécution fluide.'
        }
    ];
}

// Version du schéma de configuration (sert à migrer les configs sauvegardées).
// v3 : les paliers perdent leur barème (tenue / touches au sol / durée).
export const CONFIG_VERSION = 3;

// Configuration par défaut complète.
export function construireConfigAcrosportDefaut() {
    return {
        version: CONFIG_VERSION,
        actif: true,
        seance: 1,
        nbFigures: 5,
        // Bornes du groupe composé au kiosk (2 à 8, 3-6 par défaut).
        // Aucun interrupteur « composition élève » : les élèves peuvent TOUJOURS
        // composer leur groupe au kiosk (nœud /acrosport/groupees). Le
        // glisser-déposer du professeur n'est pas une alternative mais un FILET
        // DE SÉCURITÉ : ses groupes sont simplement fusionnés avec les groupes
        // composés, et un code déjà placé par le professeur entre directement
        // dans son groupe.
        groupeMin: 3,
        groupeMax: 6,
        paliers: paliersDefaut(),
        ressources: normaliserRessources(RESSOURCES_DEFAUT),
        groupes: []
    };
}

// Migration d'une configuration sauvegardée vers le schéma courant (v3).
// Les anciens barèmes chiffrés (tenue / touches au sol / durée — et, avant eux,
// montages / démontages / renversements) sont ABANDONNÉS : les paliers sont
// reconstruits sur les 5 niveaux par défaut et seules les personnalisations
// visuelles (libellé, couleur) sont conservées. Le descriptif est toujours
// celui du modèle : les textes v1/v2 parlaient de temps et seraient obsolètes.
// L'ancien défaut était 3 figures ; on bascule sur le nouveau défaut (5) sauf
// si le professeur avait explicitement choisi une autre valeur.
export function migrerConfigAcrosport(data) {
    const base = construireConfigAcrosportDefaut();
    const cfg = (data && typeof data === 'object') ? { ...data } : { ...base };

    const anciens = Array.isArray(cfg.paliers) ? cfg.paliers : [];
    const ancienneVersion = !anciens.length || cfg.version !== base.version;

    cfg.paliers = base.paliers.map((def, i) => {
        const old = anciens.find(p => p && p.id === def.id) || anciens[i] || null;
        return {
            id: def.id,
            label: (old && old.label) || def.label,
            couleur: (old && old.couleur) || def.couleur,
            descriptif: def.descriptif
        };
    });

    if (ancienneVersion && (!cfg.nbFigures || Number(cfg.nbFigures) === 3)) {
        cfg.nbFigures = base.nbFigures;
    }

    cfg.version = base.version;
    if (!cfg.seance) cfg.seance = 1;
    if (!cfg.nbFigures) cfg.nbFigures = base.nbFigures;
    if (!Array.isArray(cfg.groupes)) cfg.groupes = [];

    // Bornes du groupe composé au kiosk, ramenées dans [2, 8] avec max >= min.
    const min = Math.max(2, Math.min(8, Number(cfg.groupeMin) || base.groupeMin));
    const max = Math.max(2, Math.min(8, Number(cfg.groupeMax) || base.groupeMax));
    cfg.groupeMin = min;
    cfg.groupeMax = Math.max(min, max);

    // L'ancien interrupteur `compositionEleve` est ABANDONNÉ : la composition au
    // kiosk est toujours possible, le glisser-déposer servant de filet de
    // sécurité. Une config qui le porte encore est nettoyée ici (le drapeau
    // n'était de toute façon jamais relu s'il n'avait pas été enregistré).
    delete cfg.compositionEleve;

    // Ressourcethèque : complétée/normalisée (une config qui en a déjà une
    // n'est jamais écrasée ; une config ancienne reçoit le catalogue par défaut).
    cfg.ressources = normaliserRessources(cfg.ressources);

    return cfg;
}
