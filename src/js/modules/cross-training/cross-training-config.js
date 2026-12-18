// src/js/modules/cross-training/cross-training-config.js
// Constantes et configuration par défaut du module « Cross Training ».
//
// Deux volets :
//  1. PROGRESSION — mode « niveau » (comme la gym) : trois rôles (athlète,
//     juge, préparateur). L'athlète coche le niveau réussi parmi 9 mouvements
//     × 4 niveaux (N1 → N4) ; le juge et le préparateur parmi 4 paliers.
//  2. ÉVALUATION /20 — WOD 1 (E2MOM 14') + WOD 3 (Team WOD 200 rep) + rôles,
//     notée via les barèmes ci-dessous (D1 Perf /6, D2 Comp /6, D3 Rôles /8).

// Les quatre familles (le WOD 1 pioche un mouvement dans chacune).
export const FAMILLES = [
    { id: 'cardio', label: 'Cardio' },
    { id: 'haut-du-corps', label: 'Haut du corps' },
    { id: 'bas-du-corps', label: 'Bas du corps' },
    { id: 'gainage', label: 'Gainage' }
];

// Fiche papier « par leçon » : nombre maximal d'exercices imprimés sur une
// bande (la fiche en porte 2 : une par athlète, à couper). Voir
// cross-training-fiche.js et `config.fiche`.
export const NB_EXERCICES_FICHE = 4;

// Les niveaux, dans l'ordre (rang 1 = N1 … rang 4 = N4).
export const NIVEAUX_CROSS = [
    { id: 'n1', rang: 1, label: 'N1', couleur: '#22c55e' },
    { id: 'n2', rang: 2, label: 'N2', couleur: '#3b82f6' },
    { id: 'n3', rang: 3, label: 'N3', couleur: '#ef4444' },
    { id: 'n4', rang: 4, label: 'N4', couleur: '#111827' }
];

// Chaque mouvement porte une VIGNETTE : une découpe du poster « Guide visuel
// des 9 mouvements de Cross Training » (grille 3×3, assets/cross-training/
// Cross Training.png). Le kiosk et le panneau prof n'affichent que cette
// image : plus aucune émoticône n'illustre les mouvements.
// Fichiers : assets/cross-training/vignettes/<id>.jpg
export function vignetteMouvement(id) {
    return `assets/cross-training/vignettes/${id}.jpg`;
}

// ============================================================
// BARÈMES DE L'ÉVALUATION /20 (source : fichier « Notes_Cross-training »)
// ============================================================
// D1 — Performance (/6) = REP WOD 1 (/3) + Temps WOD 3 (/3).
export const BAREME_REPS = [
    { min: 0, note: 0 },
    { min: 220, note: 0.5 },
    { min: 240, note: 0.75 },
    { min: 260, note: 1 },
    { min: 280, note: 1.25 },
    { min: 300, note: 1.5 },
    { min: 320, note: 1.75 },
    { min: 340, note: 2 },
    { min: 360, note: 2.25 },
    { min: 380, note: 2.5 },
    { min: 400, note: 2.75 },
    { min: 420, note: 3 }
];

// Temps WOD 3 : entier « mmss » converti en secondes (315 → 195 s).
export const BAREME_TEMPS = [
    { max: 135, note: 3 },
    { max: 150, note: 2.75 },
    { max: 165, note: 2.5 },
    { max: 180, note: 2.25 },
    { max: 195, note: 2 },
    { max: 210, note: 1.75 },
    { max: 225, note: 1.5 },
    { max: 240, note: 1.25 },
    { max: 255, note: 1 },
    { max: 270, note: 0.75 },
    { max: 285, note: 0.5 },
    { max: Infinity, note: 0 }
];

// D2 — Compétence (/6) = Total niveaux WOD 1 (/3) + Total NO REP (/3).
export const BAREME_NIVEAUX = [
    { min: 0, note: 0 },
    { min: 4, note: 0.5 },
    { min: 5, note: 0.75 },
    { min: 6, note: 1 },
    { min: 7, note: 1.25 },
    { min: 9, note: 1.5 },
    { min: 11, note: 1.75 },
    { min: 12, note: 2 },
    { min: 13, note: 2.25 },
    { min: 14, note: 2.5 },
    { min: 15, note: 2.75 },
    { min: 16, note: 3 }
];

export const BAREME_NOREP = [
    { min: 0, note: 3 },
    { min: 1, note: 2.75 },
    { min: 2, note: 2.5 },
    { min: 3, note: 2.25 },
    { min: 4, note: 2 },
    { min: 5, note: 1.75 },
    { min: 6, note: 1.5 },
    { min: 7, note: 1.25 },
    { min: 8, note: 1 },
    { min: 9, note: 0.75 },
    { min: 10, note: 0.5 },
    { min: 11, note: 0 }
];

// D3 — Rôles (/8) : paliers officiels (saisie 0 ; 1,5 ; 3 ; 4, libre possible).
export const PALIERS_JUGE = [
    { note: 0, niveau: 'Spectateurs', descripteur: 'Comptage erroné — ne comptabilise pas les NO REP — ne regarde pas' },
    { note: 1.5, niveau: 'Amateurs', descripteur: 'Attentif mais NO REP approximatifs — points clés non respectés' },
    { note: 3, niveau: 'Confirmés', descripteur: 'Score proche de la réalité — des hésitations — compte à voix haute' },
    { note: 4, niveau: 'Pros', descripteur: 'Attentif — conseille — rigoureux — précis dans le repérage des NO REP' }
];

export const PALIERS_PREPA = [
    { note: 0, niveau: 'Inexistant', descripteur: 'Échauffement anecdotique ou inexistant' },
    { note: 1.5, niveau: 'Insuffisant', descripteur: `Insuffisant par manque d'intensité et de variété` },
    { note: 3, niveau: 'Efficace', descripteur: 'Efficace en intensité et durée mais peu cohérent' },
    { note: 4, niveau: 'Complet', descripteur: 'Cohérent, complet et varié' }
];

// Adresse publique d'une vidéo YouTube.
function yt(id) { return `https://www.youtube.com/watch?v=${id}`; }

// Normalise une vidéo : une URL complète est conservée, un identifiant brut
// est converti en lien YouTube complet.
function normaliserVideo(v) {
    const s = String(v ?? '').trim();
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : yt(s);
}

// Fabrique un niveau d'un mouvement (mode « niveau »).
function niveau(rang, titre, videos, prerequis) {
    const def = NIVEAUX_CROSS.find(n => n.rang === rang);
    const liste = Array.isArray(videos) ? videos : (videos ? [videos] : []);
    return {
        id: def.id,
        rang: def.rang,
        label: def.label,
        couleur: def.couleur,
        titre: titre || '',
        videos: liste.map(normaliserVideo).filter(Boolean),
        prerequis: prerequis === true
    };
}

// Fabrique un mouvement (contrat « niveau » de l'athlète).
function mouvement(id, famille, label, consigne, noRep, niveaux) {
    return {
        id,
        famille,
        label,
        vignette: vignetteMouvement(id),
        consigne: consigne || '',
        mode: 'niveau',
        noRep: Array.isArray(noRep) ? noRep : [],
        niveaux
    };
}

// ============================================================
// LES 9 MOUVEMENTS (skills) × 4 NIVEAUX
// ============================================================
function mouvementsDefaut() {
    return [
        // — CARDIO —
        mouvement('jumping-jack', 'cardio', 'Jumping Jack',
            `Enchaîne des jumping jacks avec les bras et les jambes coordonnés.`,
            [`Pas d'amplitude complète des bras`, `Mouvement non coordonné`],
            [
                niveau(1, `No Arms`, 'NIj36jq8KQw'),
                niveau(2, `Jumping Jack`, 'bwfYk33koO8'),
                niveau(3, `Cross Over Jack`, ['rYriYZl0gok', 'll_x3f6YTxQ']),
                niveau(4, `Squat Jack`, '')
            ]),
        mouvement('mountain-climber', 'cardio', 'Mountain Climber',
            `Enchaîne les mountain climbers en gardant le dos aligné et l'amplitude complète.`,
            [`Dos non aligné`, `Pas d'amplitude`],
            [
                niveau(1, `Alternative Plank`, 'PDyqzR7coas', true),
                niveau(2, `Plank Leg Lift`, 'Hp1tB1mVgfQ'),
                niveau(3, `Le Touch`, 'AH4ZqErMm_s'),
                niveau(4, `Mountain Climber`, 'ypIWUZPrGIY')
            ]),
        // — BAS DU CORPS —
        mouvement('air-squat', 'bas-du-corps', 'Air Squat',
            `Enchaîne les squats en gardant les cuisses à l'horizontale et les talons au sol.`,
            [`Cuisses pas à l'horizontale`, `Regarde ses pieds`, `Talons décollent`],
            [
                niveau(1, `Assisted Squat`, 'A8u9XoFz2z8', true),
                niveau(2, `Air Squat`, 'sWY8c9_4mQM'),
                niveau(3, `Jump Squat`, 'ZzFFet4w4cw'),
                niveau(4, `Jump Squat 180`, '')
            ]),
        mouvement('lunges', 'bas-du-corps', 'Lunges',
            `Enchaîne les fentes en gardant le buste droit et le genou au-dessus de la cheville.`,
            [`Buste penché vers l'avant`, `Flexion du genou vers l'avant`],
            [
                niveau(1, `Lunges Extension`, 'YRIJRB3JsFo'),
                niveau(2, `Assisted Front Lunge`, 'Pxd6v5rGuOQ'),
                niveau(3, `Front Lunge`, 'P6lxe2bUYUs'),
                niveau(4, `Jumping Lunge`, '')
            ]),
        // — GAINAGE —
        mouvement('plank', 'gainage', 'Plank',
            `Tiens la planche sans creuser le dos ni monter les fesses, poignets sous les épaules.`,
            [`Dos creusé`, `Fesses trop hautes`, `Poignets en avant ou en arrière des épaules`],
            [
                niveau(1, `Plank Step Out`, 'Kr8kB7o8Hzk'),
                niveau(2, `Plank Jacks`, 'EK0fHNIOxfY'),
                niveau(3, `Military Plank`, 'CxKPhdyPZzI'),
                niveau(4, `Bird Dog Plank`, '')
            ]),
        mouvement('superman', 'gainage', 'Superman',
            `Tiens la position superman sans toucher le sol avec les mains ni lever la tête.`,
            [`Les mains touchent le sol`, `Tête en hyperextension`],
            [
                niveau(1, `Superman First`, 'xflo6Vtzw4g'),
                niveau(2, `Alternative Superman`, 'Zflk3tQDHB4'),
                niveau(3, `L Variation`, ''),
                niveau(4, `Superman`, '')
            ]),
        // — HAUT DU CORPS —
        mouvement('push-up', 'haut-du-corps', 'Push Up',
            `Enchaîne les pompes en gardant le corps aligné et l'extension complète des bras.`,
            [`Cuisses et buste non alignés`, `Extension non complète des bras`],
            [
                niveau(1, `Shoulder Touch`, ['Sk0rInHaGbM', 'MDk0SFyMOcU']),
                niveau(2, `Knee Push Up`, 'FY4gP7n4mtQ'),
                niveau(3, `Knee Push Complet`, '-ZBsSrd8Dhs'),
                niveau(4, `Push Up`, '')
            ]),
        mouvement('crunch', 'haut-du-corps', 'Crunch',
            `Enchaîne les crunchs avec une amplitude complète, sans tirer sur la nuque.`,
            [`Manque d'amplitude`, `Tirage sur la nuque`],
            [
                niveau(1, `Basic Crunch`, '-sePKR31ywE'),
                niveau(2, `Feet Off`, 'm3bL9SdKLTA'),
                niveau(3, `Russian Twist`, 'pVg4uCHKqBY'),
                niveau(4, `Butterfly`, '')
            ]),
        // — BURPEES (9e mouvement) —
        mouvement('burpees', 'cardio', 'Burpees',
            `Enchaîne les burpees : poitrine au sol, puis saut vertical bras tendus.`,
            [`Poitrine pas au sol`, `Pas de saut vertical`],
            [
                niveau(1, `Sprawl Cool`, ''),
                niveau(2, `Sprawl`, ''),
                niveau(3, `Sprawl Jump`, ''),
                niveau(4, `Burpees`, '')
            ])
    ];
}

// ============================================================
// Juge & Coach / Prépa Warm-Up — contrats « niveau » (4 paliers)
// ============================================================
function palier(rang, detail) {
    const def = NIVEAUX_CROSS.find(n => n.rang === rang);
    return { id: def.id, rang: def.rang, label: def.label, couleur: def.couleur, detail: detail || '' };
}

function contratNiveau(id, label, consigne, niveaux) {
    return { id, label, consigne: consigne || '', mode: 'niveau', niveaux };
}

function jugeDefaut() {
    return [
        contratNiveau('juge', 'Juge & Coach',
            `Juge ton camarade : compte ses répétitions à voix haute et repère précisément les NO REP.`,
            [
                palier(1, `Spectateurs — comptage erroné, ne comptabilise pas les NO REP, ne regarde pas`),
                palier(2, `Amateurs — attentif mais NO REP approximatifs, points clés non respectés`),
                palier(3, `Confirmés — score proche de la réalité, des hésitations, compte à voix haute`),
                palier(4, `Pros — attentif, conseille, rigoureux, précis dans le repérage des NO REP`)
            ])
    ];
}

function preparateurDefaut() {
    return [
        contratNiveau('preparateur', 'Prépa Warm-Up',
            `Prépare ton WOD : un échauffement cohérent, complet et varié avant de te lancer.`,
            [
                palier(1, `Inexistant — échauffement anecdotique ou inexistant`),
                palier(2, `Insuffisant — manque d'intensité et de variété`),
                palier(3, `Efficace — en intensité et durée mais peu cohérent`),
                palier(4, `Complet — cohérent, complet et varié`)
            ])
    ];
}

// ============================================================
// CONFIGURATION PAR DÉFAUT
// ============================================================
export function construireConfigContratsDefaut() {
    const ath = mouvementsDefaut();
    return {
        actif: true,
        seance: 1,
        sequence: 'Séquence 1',
        // Fiche papier de la leçon : les exercices retenus (2 à 4, ids des
        // contrats de l'athlète), l'impression du temps (minutes + secondes) et
        // le mode du champ REP : 'ecrit' (trois cases manuscrites + bande de
        // référence, défaut) ou 'cases' (centaines/dizaines/unités à cocher).
        fiche: {
            exercices: ath.slice(0, NB_EXERCICES_FICHE).map(m => m.id),
            temps: true,
            reps: 'ecrit'
        },
        roles: [
            { id: 'athlete', label: 'Athlète', actif: true, contrats: ath },
            { id: 'juge', label: 'Juge & Coach', actif: true, contrats: jugeDefaut() },
            { id: 'preparateur', label: 'Prépa Warm-Up', actif: true, contrats: preparateurDefaut() }
        ]
    };
}

function rolesDefautParId() {
    const parId = {};
    construireConfigContratsDefaut().roles.forEach(r => { parId[r.id] = r; });
    return parId;
}

// ============================================================
// NORMALISATION D'UNE CONFIG REÇUE (Firebase)
// ============================================================
export function normaliserConfigContrats(cfg) {
    if (!cfg || !Array.isArray(cfg.roles)) return cfg;

    const defauts = rolesDefautParId();
    cfg.roles.forEach(role => {
        if (!role) return;
        if (role.actif === undefined) role.actif = true;
        // Les émoticônes ne font plus partie de la maquette : une config
        // transmise par une version antérieure est nettoyée à la lecture.
        delete role.emoji;
        const def = defauts[role.id];
        if (!def) return;
        if (!role.label) role.label = def.label;
        if (!Array.isArray(role.contrats)) role.contrats = def.contrats;

        // Complétion des mouvements manquants (ex. Burpees ajouté dans une
        // version ultérieure) : une config transmise avant cet ajout les reçoit
        // à la lecture, sans écraser les mouvements existants.
        if (role.id === 'athlete') {
            const ids = role.contrats.map(c => c && c.id);
            const manquants = (def.contrats || []).filter(c => c && !ids.includes(c.id));
            if (manquants.length) {
                role.contrats = role.contrats.concat(manquants.map(c => JSON.parse(JSON.stringify(c))));
            }
        }

        role.contrats.forEach(c => {
            if (!c) return;
            delete c.emoji;
            if (typeof c.consigne !== 'string') c.consigne = '';
            if (c.mode !== 'niveau') c.mode = 'niveau';
            if (!Array.isArray(c.noRep)) c.noRep = [];
            if (!Array.isArray(c.niveaux)) c.niveaux = [];
            // Une config transmise avant les vignettes (champ absent) reçoit
            // le chemin par défaut du mouvement ; un champ vidé à la main par
            // le professeur reste vide.
            const vignetteAbsente = c.vignette === undefined || c.vignette === null;
            if (typeof c.vignette !== 'string') c.vignette = '';

            // Complétion des niveaux manquants (ex. N4) d'un mouvement.
            if (role.id === 'athlete') {
                const defMvt = (def.contrats || []).find(x => x && x.id === c.id);
                if (defMvt) {
                    if (vignetteAbsente && defMvt.vignette) c.vignette = defMvt.vignette;
                    const rangs = c.niveaux.map(n => n && parseInt(n.rang, 10));
                    const manquantsNiv = (defMvt.niveaux || []).filter(n => n && !rangs.includes(n.rang));
                    if (manquantsNiv.length) {
                        c.niveaux = c.niveaux.concat(manquantsNiv.map(n => JSON.parse(JSON.stringify(n))));
                    }
                }
            }

            c.niveaux.forEach(n => {
                if (!n) return;
                const rang = parseInt(n.rang, 10);
                const ref = NIVEAUX_CROSS.find(x => x.rang === rang);
                if (ref) {
                    if (!n.id) n.id = ref.id;
                    if (!n.label) n.label = ref.label;
                    if (!n.couleur) n.couleur = ref.couleur;
                }
                if (role.id === 'athlete') {
                    if (typeof n.titre !== 'string') n.titre = '';
                    if (!Array.isArray(n.videos)) n.videos = [];
                    n.videos = n.videos.map(normaliserVideo).filter(Boolean);
                    if (n.prerequis === undefined) n.prerequis = false;
                } else {
                    if (typeof n.detail !== 'string') n.detail = '';
                }
            });
        });
    });

    // Fiche papier « par leçon » : une config transmise avant cette version
    // n'a pas de bloc `fiche`. On retient les 4 premiers mouvements de
    // l'athlète et on imprime le temps ; un id d'exercice supprimé entre-temps
    // est écarté, et la sélection est bornée à NB_EXERCICES_FICHE.
    const athlete = cfg.roles.find(r => r && r.id === 'athlete');
    const contrats = (athlete && Array.isArray(athlete.contrats)) ? athlete.contrats : [];
    const ids = contrats.map(c => c && c.id).filter(Boolean);
    if (!cfg.fiche || typeof cfg.fiche !== 'object') cfg.fiche = {};
    if (Array.isArray(cfg.fiche.exercices)) {
        cfg.fiche.exercices = cfg.fiche.exercices.filter(id => ids.includes(id)).slice(0, NB_EXERCICES_FICHE);
    } else {
        cfg.fiche.exercices = [];
    }
    if (!cfg.fiche.exercices.length) cfg.fiche.exercices = ids.slice(0, NB_EXERCICES_FICHE);
    if (cfg.fiche.temps === undefined) cfg.fiche.temps = true;
    cfg.fiche.temps = cfg.fiche.temps !== false;
    // Mode du champ REP : une config d'avant l'écriture manuscrite reçoit le
    // mode « écrit » ; toute valeur inconnue retombe aussi sur « écrit ».
    cfg.fiche.reps = cfg.fiche.reps === 'cases' ? 'cases' : 'ecrit';

    return cfg;
}

// ============================================================
// FABRIQUES (panneau prof)
// ============================================================
let compteurMouvement = 0;
export function nouveauMouvementDefaut() {
    compteurMouvement += 1;
    return {
        id: `mouvement-${Date.now()}-${compteurMouvement}`,
        famille: FAMILLES[0].id,
        label: 'Nouveau mouvement',
        vignette: '',
        consigne: '',
        mode: 'niveau',
        noRep: [],
        niveaux: NIVEAUX_CROSS.map(n => ({
            id: n.id, rang: n.rang, label: n.label, couleur: n.couleur,
            titre: '', videos: [], prerequis: false
        }))
    };
}

let compteurNiveau = 0;
export function nouveauNiveauDefaut() {
    compteurNiveau += 1;
    return {
        id: `niveau-${Date.now()}-${compteurNiveau}`,
        rang: 1,
        label: 'N1',
        couleur: '#22c55e',
        titre: '',
        videos: [],
        prerequis: false
    };
}

