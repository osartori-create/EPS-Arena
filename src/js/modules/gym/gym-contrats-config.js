// src/js/modules/gym/gym-contrats-config.js
// Constantes et configuration par défaut du module « Gym – Contrats ».
//
// Un SEUL rôle (« gymnaste ») : six figures (roulade avant, roulade arrière,
// sauter, sauter + tourner, roue, équilibre/ATR), chacune déclinée en quatre
// niveaux (Vert → Bleu → Rouge → Noir) repris des posters d'origine.
//
// Pas de note, pas de « x/3 » : en gymnastique on montre le meilleur élément
// réalisé. Une seule réussite suffit donc pour atteindre un niveau ; l'état de
// l'élève est le MEILLEUR niveau atteint par figure (core : `niveauAtteint`).
//
// Les vignettes sont des découpes des posters (1728×2304), générées par
// détection des quatre cartes blanches : `assets/gym/niveaux/<figure>-<n>.jpg`.

// Les quatre niveaux, dans l'ordre (rang 1 = Vert … rang 4 = Noir).
export const NIVEAUX_GYM = [
    { id: 'vert', label: 'Vert', rang: 1, couleur: '#22c55e' },
    { id: 'bleu', label: 'Bleu', rang: 2, couleur: '#3b82f6' },
    { id: 'rouge', label: 'Rouge', rang: 3, couleur: '#ef4444' },
    { id: 'noir', label: 'Noir', rang: 4, couleur: '#111827' }
];

// ============================================================
// DÉBLOCAGE ENTRE LES FIGURES
// ============================================================
// Trois modes, tous lisibles par `figureDebloquee()` (core) :
//   · 'libre' : les six figures sont toujours accessibles (défaut) ;
//   · 'vert'  : la figure N n'est accessible qu'avec au moins le Vert sur N-1 ;
//   · 'noir'  : la figure N n'est accessible qu'avec le Noir (4/4) sur N-1.
// Le professeur peut changer ce réglage dans l'onglet Config ; la valeur est
// normalisée à la lecture, donc aucune migration de données n'est nécessaire.
export const DEBLOCAGE_DEFAUT = 'libre';
export const DEBLOCAGES = [
    { id: 'libre', label: 'Aucun — les 6 figures sont toujours accessibles' },
    { id: 'vert', label: '≥ Vert sur la figure précédente' },
    { id: 'noir', label: 'Noir (4 niveaux) sur la figure précédente' }
];

// Fabrique un niveau à partir de son id (couleur/label déduits).
function niveau(id, detail, image) {
    const def = NIVEAUX_GYM.find(n => n.id === id);
    return {
        id,
        rang: def.rang,
        couleur: def.couleur,
        label: def.label,
        detail: detail || '',
        image
    };
}

// Fabrique une figure (contrat de niveau).
function figure(id, titre, famille, emoji, consigne, niveaux) {
    return {
        id,
        titre,
        famille: famille || '',
        emoji,
        consigne: consigne || '',
        mode: 'niveau',
        niveaux
    };
}

// Chemin d'une vignette de niveau.
function img(figureId, rang) {
    return `assets/gym/niveaux/${figureId}-${rang}.jpg`;
}

function figuresDefaut() {
    return [
        figure('roulade_avt', 'La roulade avant', 'Rouler', '🤸',
            `Réalise ta plus belle roulade avant, puis indique le niveau que tu viens de réussir (plan incliné, au sol ou plan surélevé).`,
            [
                niveau('vert', 'Départ à genoux', img('roulade_avt', 1)),
                niveau('bleu', 'Départ accroupi', img('roulade_avt', 2)),
                niveau('rouge', 'Sur tapis plat', img('roulade_avt', 3)),
                niveau('noir', 'Sur plate-forme ou bloc en mousse', img('roulade_avt', 4))
            ]),
        figure('roulade_arr', 'La roulade arrière', 'Rouler', '🤸',
            `Réalise ta plus belle roulade arrière, puis indique le niveau que tu viens de réussir.`,
            [
                niveau('vert', 'Départ assis / accroupi', img('roulade_arr', 1)),
                niveau('bleu', 'Arrivée debout', img('roulade_arr', 2)),
                niveau('rouge', 'Départ debout', img('roulade_arr', 3)),
                niveau('noir', 'Passage jambes tendues', img('roulade_arr', 4))
            ]),
        figure('sauter', 'Voler', 'Voler', '🦘',
            `Enchaîne un saut au mini-trampoline ou au tremplin, puis indique le saut que tu viens de réussir.`,
            [
                niveau('vert', 'Avec mini-trampoline', img('sauter', 1)),
                niveau('bleu', 'Avec mini-trampoline', img('sauter', 2)),
                niveau('rouge', 'Avec mini-trampoline', img('sauter', 3)),
                niveau('noir', 'Avec tremplin', img('sauter', 4))
            ]),
        figure('sauter_tourner', 'Voler et tourner', 'Voler et tourner', '🔄',
            `Enchaîne une roulade ou un salto avec envol, puis indique l'élément que tu viens de réussir.`,
            [
                niveau('vert', 'Départ mini-trampoline sur tapis surélevé', img('sauter_tourner', 1)),
                niveau('bleu', 'Plongeante et envol avant roulade', img('sauter_tourner', 2)),
                niveau('rouge', 'Arrivée accroupi', img('sauter_tourner', 3)),
                niveau('noir', 'Arrivée debout', img('sauter_tourner', 4))
            ]),
        figure('roue', 'La roue', 'Tourner', '☸️',
            `Réalise ta plus belle roue, puis indique le niveau que tu viens de réussir (sur banc, avec élastique, contre le mur ou au sol).`,
            [
                niveau('vert', "Saut de lapin d'un côté à l'autre", img('roue', 1)),
                niveau('bleu', "Passage au-dessus de l'élastique", img('roue', 2)),
                niveau('rouge', 'Avec tapis vertical contre le mur', img('roue', 3)),
                niveau('noir', 'Régularité et alignement', img('roue', 4))
            ]),
        figure('equilibre', "L'équilibre (ATR)", "S'équilibrer", '🙆',
            `Tiens l'appui tendu renversé (ATR), puis indique la tenue que tu viens de réussir (plinth, contre le mur ou au sol).`,
            [
                niveau('vert', 'En appui sur les mains', img('equilibre', 1)),
                niveau('bleu', 'Ventre au mur / espalier', img('equilibre', 2)),
                niveau('rouge', 'Dos au mur — élan et lancer de jambe', img('equilibre', 3)),
                niveau('noir', 'Tenu 2 s, sans appui', img('equilibre', 4))
            ])
    ];
}

// ============================================================
// CONFIGURATION PAR DÉFAUT
// ============================================================
export function construireConfigContratsDefaut() {
    return {
        actif: true,
        seance: 1,
        sequence: 'Séquence 1',
        deblocage: DEBLOCAGE_DEFAUT,
        roles: [
            { id: 'gymnaste', label: 'Gymnaste', actif: true, contrats: figuresDefaut() }
        ]
    };
}

// ============================================================
// NOUVELLE FIGURE (ajoutée par le professeur)
// ============================================================
let compteurFigure = 0;

export function nouvelleFigureDefaut() {
    compteurFigure += 1;
    return {
        id: `figure-${Date.now()}-${compteurFigure}`,
        titre: 'Nouvelle figure',
        famille: '',
        emoji: '🤸',
        consigne: '',
        mode: 'niveau',
        niveaux: NIVEAUX_GYM.map(n => ({
            id: n.id,
            rang: n.rang,
            couleur: n.couleur,
            label: n.label,
            detail: '',
            image: ''
        }))
    };
}

// ============================================================
// NORMALISATION D'UNE CONFIG REÇUE (Firebase)
// ============================================================
// Une config enregistrée par une version antérieure (ou allégée) reste
// exploitable : on complète les champs manquants à la lecture, sans réécrire
// sur Firebase. Appliquée par `listenContratsConfig()` /
// `getContratsConfigSnapshot()` — donc identique pour le kiosk, le panneau
// prof, le Live et la TV.
export function normaliserConfigContrats(cfg) {
    if (!cfg || !Array.isArray(cfg.roles)) return cfg;

    // Mode de déblocage inconnu / absent → valeur par défaut.
    if (!DEBLOCAGES.some(d => d.id === cfg.deblocage)) cfg.deblocage = DEBLOCAGE_DEFAUT;

    const defauts = rolesDefautParId();
    const gymnasteDefaut = defauts.gymnaste;

    cfg.roles.forEach(role => {
        if (!role) return;
        if (role.actif === undefined) role.actif = true;
    });

    const gymnaste = cfg.roles.find(r => r && r.id === 'gymnaste');
    if (!gymnaste) return cfg;

    if (!gymnaste.label) gymnaste.label = (gymnasteDefaut && gymnasteDefaut.label) || 'Gymnaste';
    if (!Array.isArray(gymnaste.contrats)) {
        gymnaste.contrats = (gymnasteDefaut && gymnasteDefaut.contrats) || [];
    }

    gymnaste.contrats.forEach(c => {
        if (!c) return;
        if (c.mode !== 'niveau') c.mode = 'niveau';
        if (typeof c.consigne !== 'string') c.consigne = '';
        if (!Array.isArray(c.niveaux)) c.niveaux = [];

        c.niveaux.forEach(n => {
            if (!n) return;
            const rang = parseInt(n.rang, 10);
            const def = NIVEAUX_GYM.find(x => x.rang === rang);
            if (def) {
                if (!n.id) n.id = def.id;
                if (!n.couleur) n.couleur = def.couleur;
                if (!n.label) n.label = def.label;
            }
            if (typeof n.detail !== 'string') n.detail = '';
            if (typeof n.image !== 'string') n.image = '';
        });
    });

    return cfg;
}

function rolesDefautParId() {
    const parId = {};
    construireConfigContratsDefaut().roles.forEach(r => { parId[r.id] = r; });
    return parId;
}
