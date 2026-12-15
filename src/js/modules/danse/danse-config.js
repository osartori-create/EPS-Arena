// src/js/modules/danse/danse-config.js
// Contenu pédagogique du module « Danse 5e — La Phrase » (dispositif Dojo).
// Sources : « Cartes Inducteurs Danse 5e - La Phrase » (30 cartes + cartes
//           collectives) et « Fiche de rôle élève observateur - Danse 5e ».
// Aucune donnée personnelle ici : uniquement du contenu de cours partagé.

// ============================================================
// IDENTITÉ VISUELLE (source unique : ne jamais recoder l'icône ailleurs)
// ============================================================
// Icône du module : un couple de danseurs.
// (Volontairement PAS les chaussons de ballet roses : trop connotés.)
export const EMOJI_DANSE = '💃🕺';
// Icône du rôle « danseur » : un seul danseur (puces, badges, en-têtes compacts).
export const EMOJI_DANSEUR = '🕺';

export const REGLE_D_OR =
    'Interdiction de mimer avec les mains ou le visage. Engage le centre du corps, ' +
    'utilise le sol du dojo et fixe ton regard vers les repères chiffrés (1 à 8) autour du carré.';

// Repères chiffrés autour de chaque carré de tatami (sens horaire depuis l'angle haut-gauche).
export const REPERES = [
    { n: 8, label: 'Angle haut-gauche' },
    { n: 1, label: 'Milieu haut' },
    { n: 2, label: 'Angle haut-droit' },
    { n: 3, label: 'Milieu droit' },
    { n: 4, label: 'Angle bas-droit' },
    { n: 5, label: 'Milieu bas' },
    { n: 6, label: 'Angle bas-gauche' },
    { n: 7, label: 'Milieu gauche' }
];

// ============================================================
// LES 30 CARTES « LA PHRASE »
// ============================================================
// Format compact : n|majuscule|verbe|par|vitesse|énergie|direction|forme|posture finale
// Toutes les cartes sont en amplitude MAX et se terminent par un point final de 4 s.
export const CARTES_BRUT = `
1|Bras|VISSER|les Jambes|Vite|Lourd|En avant|Ligne droite|Posture sol/debout
2|Jambes|PIVOTER|la Tête|Vite|Léger|En arrière|Ligne brisée|Posture sol/debout
3|Tête|BONDIR|les Coudes|Vite|Fort|Sur le côté|Créneaux|Posture sol/debout
4|Coudes|FONDRE AU SOL|les Genoux|Lent|Fluide|En avant|Spirales|Posture basse
5|Genoux|CHUTER & ROULER|les Épaules|Lent|Dur|En avant|Courbes|Posture au sol
6|Épaules|GLISSER AU SOL|le Bassin|Lent|Mou|En arrière|Boucles|Posture basse
7|Bassin|SUSPENDRE & CHUTER|les Bras|Accéléré|Pesant|Sur le côté|Ligne droite|Posture basse
8|Bras|REBONDIR|les Jambes|Accéléré|Aérien|En avant|Ligne brisée|Posture haute
9|Jambes|TOURNOYER|le Dos|Accéléré|Lourd|En avant|Créneaux|Posture tordue
10|Dos|RAMPER & SE RELEVER|les Coudes|Ralenti|Léger|En arrière|Spirales|Posture sol/debout
11|Coudes|BONDIR & BLOQUER|les Genoux|Ralenti|Fort|Sur le côté|Courbes|Posture basse
12|Genoux|REBONDIR AU SOL|les Épaules|Ralenti|Fluide|En avant|Boucles|Posture au sol
13|Épaules|GLISSER & TOURNER|le Bassin|Continu|Dur|En avant|Ligne droite|Posture basse
14|Bassin|TORDRE & DÉROULER|les Bras|Continu|Mou|En arrière|Ligne brisée|Posture tordue
15|Bras|ÉCRASER LE SOL|les Jambes|Continu|Pesant|Sur le côté|Créneaux|Posture basse
16|Jambes|VISSER AU SOL|le Dos|Saccadé|Aérien|En avant|Spirales|Posture au sol
17|Tête|PIVOTER & BLOQUER|les Coudes|Saccadé|Lourd|En avant|Courbes|Posture haute
18|Coudes|SAUTER & CHUTER|les Genoux|Saccadé|Léger|En arrière|Boucles|Posture basse
19|Genoux|BASCULER & ROULER|les Épaules|Lancé|Fort|Sur le côté|Ligne droite|Posture au sol
20|Épaules|CHUTER EN ARRIÈRE|le Bassin|Lancé|Fluide|En avant|Ligne brisée|Posture au sol
21|Bassin|GLISSER & S'ARRÊTER|les Bras|Lancé|Dur|En avant|Créneaux|Posture basse
22|Bras|PLANER & CHUTER|les Jambes|Soudain|Mou|En arrière|Spirales|Posture basse
23|Jambes|FRÔLER LE SOL|le Dos|Soudain|Pesant|Sur le côté|Courbes|Posture au sol
24|Dos|TOURNOYER AU SOL|les Coudes|Soudain|Aérien|En avant|Boucles|Posture tordue
25|Coudes|APLATIR & REBONDIR|les Genoux|Calme|Lourd|En avant|Ligne droite|Posture haute
26|Genoux|BONDIR & ROULER|les Épaules|Calme|Léger|En arrière|Ligne brisée|Posture au sol
27|Épaules|REBONDIR & FIGER|le Bassin|Calme|Fort|Sur le côté|Créneaux|Posture basse
28|Bassin|GLISSER & SE RELEVER|les Bras|Vif|Fluide|En avant|Spirales|Posture haute
29|Bras|ROULER & SAUTER|les Jambes|Vif|Dur|En avant|Courbes|Posture basse
30|Jambes|ÉCRASER & BONDIR|le Dos|Vif|Mou|En arrière|Boucles|Posture sol/debout
`.trim();

export const CARTES_PHRASE = CARTES_BRUT.split('\n').map(ligne => {
    const [n, majuscule, verbe, par, vitesse, energie, direction, forme, posture] = ligne.split('|');
    return {
        n: Number(n),
        majuscule: { partie: majuscule, amplitude: 'max' },
        verbe: { label: verbe, par },
        qualites: { vitesse, energie },
        espace: { direction, forme },
        pointFinal: posture,
        dureePointFinal: 4
    };
});

export const CARTE_PAR_N = CARTES_PHRASE.reduce((acc, c) => { acc[c.n] = c; return acc; }, {});

// Vitesses regroupées comme dans le document : 10 blocs de 3 cartes.
export const BLOCS_VITESSE = ['Vite', 'Lent', 'Accéléré', 'Ralenti', 'Continu', 'Saccadé', 'Lancé', 'Soudain', 'Calme', 'Vif'];


// ============================================================
// CARTES COLLECTIVES — PROCÉDÉS TEMPORELS (GROUPES DE 3 À 6)
// ============================================================
// Le contenu éditorial est ici (gabarits avec {n} = nombre de danseurs et
// {pf} = durée du point final). Les ordres de passage et la timeline sont
// GÉNÉRÉS pour n = 1…6 par `genererProcede()` dans danse-core.js :
// aucune duplication de logique, tout est paramétrique.
export const ORGANISATIONS = [
    {
        id: 'decalage',
        n: 1,
        nom: 'DÉCALAGE',
        emoji: '↔️',
        principe: 'Les {n} danseurs partent ensemble mais chacun commence sur une carte différente de la phrase commune.',
        regle: "Chaque danseur tourne l'ordre de ses cartes d'un cran de plus que le précédent.",
        exigence: 'Arrêt synchronisé final de {pf} s.'
    },
    {
        id: 'canon',
        n: 2,
        nom: 'CANON',
        emoji: '📣',
        principe: 'Tout le monde fait la phrase commune (les cartes des {n} danseurs, dans l\'ordre D1 → D{n}) en cascade, une entrée après l\'autre.',
        regle: 'Chaque danseur fige son point final en attendant le dernier.',
        exigence: 'Cascade lisible : on doit voir et entendre les entrées successives.'
    },
    {
        id: 'unisson',
        n: 3,
        nom: 'UNISSON',
        emoji: '🤝',
        principe: "Les {n} danseurs réalisent ensemble la phrase commune (les cartes des {n} danseurs, dans l'ordre D1 → D{n}) à l'unisson exact.",
        regle: "Règle d'arrêt : chaque danseur reste immobile (statue) pendant que les {nmoins1} autres font sa majuscule.",
        exigence: 'Synchronisation parfaite des vitesses et de la statue finale ({pf} s).'
    },
    {
        id: 'vague',
        n: 4,
        nom: 'VAGUE',
        emoji: '🌊',
        principe: 'Une vague traverse le groupe : chacun danse sa carte seul pendant que les autres tiennent une statue, puis tous reprennent ensemble.',
        regle: 'Aucune statue ne bouge pendant le solo : la vague ne repart qu\'au signal de fin du soliste.',
        exigence: 'Chaque solo est net ({pf} s de statue à la fin) et la reprise commune est collective.'
    },
    {
        id: 'miroir',
        n: 5,
        nom: 'MIROIR',
        emoji: '🪞',
        principe: 'Deux danseurs se répondent en miroir (leurs cartes se font écho), les autres tiennent la statue, puis le groupe termine ensemble.',
        regle: 'Le second de chaque paire répond exactement au premier, comme dans un miroir (même vitesse, même énergie).',
        exigence: 'Symétrie lisible : on doit voir la réponse de l\'un dans le geste de l\'autre.'
    }
];

export const ORGANISATION_PAR_ID = ORGANISATIONS.reduce((acc, o) => { acc[o.id] = o; return acc; }, {});

// Couleur d'une carte = famille de vitesse (10 blocs × 3 cartes).
// Sert à colorer les secteurs de la roue et les badges du kiosk.
export const COULEUR_VITESSE = {
    Vite: '#f97316',
    Lent: '#3b82f6',
    Accéléré: '#eab308',
    Ralenti: '#06b6d4',
    Continu: '#22c55e',
    Saccadé: '#ef4444',
    Lancé: '#a855f7',
    Soudain: '#ec4899',
    Calme: '#14b8a6',
    Vif: '#f43f5e'
};

export const COULEUR_VITESSE_DEFAUT = '#64748b';

// ============================================================
// CARTES ESPACE (CHOIX AUTONOME DU GROUPE)
// ============================================================
export const ESPACE = {
    formations: {
        id: 'formations',
        titre: 'Formations Géométriques',
        emoji: '🔺',
        principe: "Choisir une formation distincte au départ et à l'arrivée :",
        options: [
            { id: 'triangle', label: 'Triangle', detail: 'pointé avant ou arrière' },
            { id: 'ligne', label: 'Ligne', detail: 'côté à côté' },
            { id: 'colonne', label: 'Colonne', detail: 'en file' },
            { id: 'diagonale', label: 'Diagonale', detail: 'traversant le carré' }
        ],
        exigence: 'Lisible dès la posture de départ.'
    },
    distances: {
        id: 'distances',
        titre: 'Distances : Proche / Lointain',
        emoji: '📏',
        principe: "Faire varier l'écart entre les danseurs au cours de la phrase :",
        options: [
            { id: 'proche', label: 'Espace proche', detail: 'moins de 1 m, sans contact obligatoire, jeu de niveaux' },
            { id: 'lointain', label: 'Espace lointain', detail: 'aux coins opposés du carré (5 à 7 m)' }
        ],
        exigence: 'Au moins 1 contraste proche/lointain.'
    },
    orientations: {
        id: 'orientations',
        titre: 'Orientations (Repères 1 à 8)',
        emoji: '🧭',
        principe: 'Ne pas danser uniquement face au public :',
        detail: '1 (Nord) · 2 (NE) · 3 (Est) · 4 (SE) · 5 (Sud) · 6 (SO) · 7 (Ouest) · 8 (NO)',
        options: REPERES.map(r => ({ id: String(r.n), label: `Repère ${r.n}`, detail: r.label })),
        exigence: "Changer d'orientation à chaque phrase."
    }
};

export const CARTES_ESPACE = [ESPACE.formations, ESPACE.distances, ESPACE.orientations];

// ============================================================
// MÉMO D'ORGANISATION DE L'ÎLOT EN AUTONOMIE
// ============================================================
export const MEMO_CYCLE = [
    {
        etape: '1. Individuel',
        seances: 'Séances 1–2',
        impose: 'Ta carte (lettre A à AD) : Majuscule avec partie du corps + Verbe physique + Vitesse/Énergie + Trajectoire.',
        choisi: "Le chemin moteur pour passer du sol au début et ta posture d'arrêt (Point final 4 secondes)."
    },
    {
        etape: '2. Groupe brut',
        seances: 'Séances 2–3',
        impose: "1 carte par danseur (tirée au sort) + 1 procédé (Décalage, Canon, Unisson, Vague ou Miroir).",
        choisi: "L'ordre de passage des danseurs (qui est D1, D2, D3…) et l'entraide pour mémoriser les cartes."
    },
    {
        etape: '3. Création FSP',
        seances: 'Séances 4–5',
        impose: 'Validation par le groupe voisin sur 3 indicateurs : contacts tatami (≥ 2), arrêt final (4 s), contraste lisible.',
        choisi: 'Les cartes Espace (formations, proche/lointain, orientations 1–8) + 1 second procédé temporel au choix.'
    }
];

// Indicateurs de validation croisée (étape 3 du mémo).
export const CRITERES_VALIDATION = [
    { id: 'contacts', label: 'Contacts tatami', seuil: '≥ 2' },
    { id: 'arret', label: 'Arrêt final', seuil: '4 s' },
    { id: 'contraste', label: 'Contraste lisible', seuil: 'visible' }
];

// ============================================================
// GRILLE D'OBSERVATION (FICHE DE RÔLE ÉLÈVE OBSERVATEUR)
// ============================================================
// Chaque indicateur propose 3 cases (valeur 0, 1, 2). Le juge observe UN SEUL
// passage : sa grille alimente le score parlant (indicatif) et le conseil, pas
// la progression (qui vient de l'auto-évaluation).
export const GRILLE_OBSERVATEUR = [
    {
        id: 'contacts',
        n: 1,
        titre: 'Contacts avec le tatami',
        aide: 'Compte combien de fois les danseurs touchent volontairement le sol (genou, bassin, dos, épaule — hors pieds).',
        axe: 'execution',
        options: [
            { valeur: 0, label: '0 contact (tout reste debout)' },
            { valeur: 1, label: '1 seul passage au sol' },
            { valeur: 2, label: '2 contacts ou + (transitions sol/debout)' }
        ]
    },
    {
        id: 'pointFinal',
        n: 2,
        titre: 'Tenue du « Point final »',
        aide: "À la fin, compte à voix basse : « 1… 2… 3… 4… ». Vérifie l'immobilité totale et le regard fixe.",
        axe: 'execution',
        options: [
            { valeur: 0, label: 'Moins de 2 s ou rires / mouvements' },
            { valeur: 1, label: '3 s avec léger déséquilibre' },
            { valeur: 2, label: '4 s pleines (statue gagnée, regard fixe)' }
        ]
    },
    {
        id: 'contraste',
        n: 3,
        titre: "Contraste & Lecture à l'aveugle",
        aide: "Sans regarder leurs cartes, peux-tu deviner la partie du corps motrice et un changement net d'énergie ou de vitesse ?",
        axe: 'interpretation',
        options: [
            { valeur: 0, label: 'Gestes mimés / vitesse toujours identique' },
            { valeur: 1, label: 'Partie du corps devinée' },
            { valeur: 2, label: 'Contraste vu : vite/lent ou fort/doux' }
        ],
        champLibre: 'Quelle partie du corps as-tu devinée ?'
    },
    {
        id: 'espaceOrg',
        n: 4,
        titre: 'Espace & Organisation du groupe',
        aide: "Le procédé (Décalage, Canon, Unisson, Vague, Miroir) et les changements d'orientation (repères 1 à 8) sont-ils visibles ?",
        axe: 'interpretation',
        options: [
            { valeur: 0, label: 'Regardent toujours le même côté / se parlent' },
            { valeur: 1, label: 'Procédé respecté mais peu d\'espace' },
            { valeur: 2, label: 'Procédé clair + orientations 1–8 variées' }
        ]
    }
];

export const INDICATEUR_PAR_ID = GRILLE_OBSERVATEUR.reduce((acc, i) => { acc[i.id] = i; return acc; }, {});

// ============================================================
// PROFILS ACTUELS DU GROUPE OBSERVÉ
// ============================================================
export const PROFILS = [
    {
        id: 1,
        titre: 'Le « Mimeur bloqué »',
        emoji: '🧍',
        descriptif: 'Reste debout, mime des gestes du quotidien, regarde ses camarades ou le sol, arrêt final flou.'
    },
    {
        id: 2,
        titre: "L'« Exécutant mécanique »",
        emoji: '🤖',
        descriptif: 'Respecte les consignes et le procédé, mais garde toujours la même vitesse moyenne et peu de passages au sol.'
    },
    {
        id: 3,
        titre: 'Le « Danseur contrasté »',
        emoji: '🌟',
        descriptif: "Utilise le tatami (sol/débout), change franchement d'énergie/vitesse, fixe les repères 1–8 et tient 4 s figé."
    }
];

// ============================================================
// CONSEILS D'AMÉLIORATION (1 SEULE PRIORITÉ POUR LA SÉANCE SUIVANTE)
// ============================================================
export const CONSEILS = [
    {
        id: 'passage-sol',
        label: 'Ajoutez un passage au sol (genou, dos ou roulade) pour casser le côté tout debout.'
    },
    {
        id: 'difference-vitesse',
        label: "Marquez une vraie différence de vitesse : très lent sur une partie, très rapide sur la suivante."
    },
    {
        id: 'regard-statue',
        label: 'Fixez votre regard vers un chiffre du carré (1 à 8) et bloquez votre statue finale pendant 4 secondes sans bouger.'
    }
];

// ============================================================
// EXIGENCES SUPPLÉMENTAIRES (palier haut des contrats)
// ============================================================
export const EXIGENCES = [
    { id: 'contacts-2', label: 'Au moins 2 contacts volontaires avec le tatami' },
    { id: 'point-final-4s', label: 'Point final tenu 4 s pleines (statue)' },
    { id: 'contraste-2', label: 'Contraste net visible (vite/lent ou fort/doux)' },
    { id: 'orientations-3', label: '3 orientations différentes (repères 1 à 8)' },
    { id: 'procede', label: 'Procédé temporel lisible (Décalage, Canon, Unisson, Vague ou Miroir)' },
    { id: 'memoire', label: 'Phrase mémorisée, sans regarder la carte' },
    { id: 'regard-public', label: 'Regard orienté vers le public à au moins 1 moment' },
    { id: 'creation', label: '1 mouvement inventé ajouté à la phrase' }
];

export const EXIGENCE_PAR_ID = EXIGENCES.reduce((acc, e) => { acc[e.id] = e; return acc; }, {});

// ============================================================
// LES 15 CONTRATS (5 COULEURS × 3 NIVEAUX)
// ============================================================
// Score parlant = execution (1-4) puis interprétation (1-4) → 11 à 44.
// « À par défaut » : le danseur tente librement le contrat qu'il veut.
// « Verrou prof » : seul le professeur valide le passage au contrat suivant.
function contrat(id, couleur, label, numero, titre, emoji, exec, interp, exigences, descriptif) {
    return {
        id,
        couleur,
        label,
        numero,
        titre,
        emoji,
        mode: 'danse',
        niveaux: { execution: exec, interpretation: interp },
        exigences: exigences.slice(),
        descriptif
    };
}

export const CONTRATS_DANSE = [
    contrat('jaune-1', '#eab308', 'Jaune', 1, 'Premiers pas', '🌱', 1, 1, [],
        'Entrer dans le carré, danser debout puis s\'arrêter.'),
    contrat('jaune-2', '#eab308', 'Jaune', 2, 'Premiers pas', '🌱', 1, 2, [],
        'Danser en changeant au moins une fois d\'orientation.'),
    contrat('jaune-3', '#eab308', 'Jaune', 3, 'Premiers pas', '🌱', 2, 1, [],
        'Utiliser le sol du tatami au moins une fois.'),

    contrat('vert-1', '#22c55e', 'Vert', 1, 'En mouvement', '🌿', 2, 2, [],
        'Un passage au sol + un vrai point final.'),
    contrat('vert-2', '#22c55e', 'Vert', 2, 'En mouvement', '🌿', 2, 3, [],
        'Sol + contraste d\'énergie visible.'),
    contrat('vert-3', '#22c55e', 'Vert', 3, 'En mouvement', '🌿', 3, 2, [],
        '2 contacts avec le tatami et regard vers le public.'),

    contrat('bleu-1', '#3b82f6', 'Bleu', 1, 'Le danseur', '💠', 3, 3, [],
        'Contraster les vitesses et occuper l\'espace du carré.'),
    contrat('bleu-2', '#3b82f6', 'Bleu', 2, 'Le danseur', '💠', 3, 4, [],
        'Contraste + orientations variées (repères 1 à 8).'),
    contrat('bleu-3', '#3b82f6', 'Bleu', 3, 'Le danseur', '💠', 4, 3, [],
        'Exécution nette : 2 contacts + point final 4 s.'),

    contrat('rouge-1', '#ef4444', 'Rouge', 1, "L'interprète", '🔥', 4, 4, [],
        'Tout est net : sol, arrêt, contraste, espace.'),
    contrat('rouge-2', '#ef4444', 'Rouge', 2, "L'interprète", '🔥', 4, 4, ['contraste-2'],
        'En plus : contraste net vu par le juge.'),
    contrat('rouge-3', '#ef4444', 'Rouge', 3, "L'interprète", '🔥', 4, 4, ['orientations-3'],
        'En plus : 3 orientations différentes.'),
    contrat('noir-1', '#111827', 'Noir', 1, "L'artiste", '🖤', 4, 4, ['contacts-2', 'point-final-4s'],
        'En plus : 2 contacts et statue finale de 4 s.'),
    contrat('noir-2', '#111827', 'Noir', 2, "L'artiste", '🖤', 4, 4, ['procede', 'memoire'],
        'En plus : procédé lisible et phrase mémorisée.'),
    contrat('noir-3', '#111827', 'Noir', 3, "L'artiste", '🖤', 4, 4, ['regard-public', 'creation'],
        'En plus : regard public et 1 mouvement inventé.')
];

export const CONTRAT_PAR_ID = CONTRATS_DANSE.reduce((acc, c) => { acc[c.id] = c; return acc; }, {});

export const SCORE_PARLANT_MIN = 11;
export const SCORE_PARLANT_MAX = 44;

// Exigences déductibles automatiquement de la grille d'observation.
export const EXIGENCES_DEDUITES = {
    'contacts-2': (notes) => notes.contacts === 2,
    'point-final-4s': (notes) => notes.pointFinal === 2,
    'contraste-2': (notes) => notes.contraste === 2
};

// ============================================================
// CONFIGURATION PAR DÉFAUT (« À par défaut » + verrou prof)
// ============================================================
// L'auto-évaluation est le cœur de l'évaluation : l'élève déclare SON niveau,
// le juge ne fait que confirmer ou ajuster. Le rôle est donc proposé au kiosk
// à côté du danseur.
export const ROLES_DANSE = [
    { id: 'danseur', label: 'Danseur', emoji: EMOJI_DANSEUR },
    { id: 'autoeval', label: "Je m'évalue", emoji: '🪞' },
    { id: 'juge', label: 'Juge', emoji: '⚖️' },
    { id: 'observateur', label: 'Observateur', emoji: '👁️' },
    { id: 'musique', label: 'Je dépose une musique', emoji: '🎵' }
];

export function construireConfigDanseDefaut() {
    return {
        actif: true,
        seance: 1,
        sequence: 'Séquence danse — La Phrase',
        // « À par défaut » : le danseur choisit/tente le contrat de son choix.
        modeDefaut: 'individuel',
        // Verrou prof : le contrat suivant n'est débloqué que par le professeur.
        validationProfRequise: false,
        // Mise en scène : roue du destin + feux d'artifice + fanfare au tirage du groupe.
        miseEnScene: true,
        dureePointFinal: 4,
        // Composition des groupes de passage (3 à 6 danseurs).
        groupeMin: 3,
        groupeMax: 6,
        // Les élèves peuvent-ils composer eux-mêmes leur groupe au kiosk ?
        compositionEleve: true,
        // Filet de sécurité : autoriser un danseur seul (classe impaire / absence).
        soloAutorise: true,
        roles: ROLES_DANSE.map(r => ({
            ...r,
            actif: true,
            contrats: r.id === 'danseur' ? CONTRATS_DANSE.map(c => ({ ...c, niveaux: { ...c.niveaux }, exigences: c.exigences.slice() })) : []
        }))
    };
}

// Tailles de groupe proposées dans les interfaces (prof + kiosk).
export const TAILLES_GROUPE = [3, 4, 5, 6];

/**
 * Configuration exploitable par le kiosk, le prof, le Live et la TV.
 *
 * Une configuration déjà transmise aux iPads peut dater d'avant l'ajout d'un
 * rôle (l'auto-évaluation, par exemple) : on complète alors les rôles connus
 * avec la valeur par défaut du modèle, sans jamais écraser un réglage existant
 * (un rôle volontairement désactivé le reste).
 * @param {Object|null} data - valeur brute lue dans Firebase
 * @returns {Object} configuration complète
 */
export function normaliserConfigDanse(data) {
    const base = construireConfigDanseDefaut();
    if (!data || typeof data !== 'object') return base;

    const rolesBruts = Array.isArray(data.roles) ? data.roles.filter(r => r && r.id) : [];
    if (!rolesBruts.length) return base;

    const roles = ROLES_DANSE.map(modele => {
        const stocke = rolesBruts.find(r => r.id === modele.id);
        if (!stocke) {
            const defaut = base.roles.find(r => r.id === modele.id) || { ...modele, actif: true, contrats: [] };
            return { ...defaut };
        }
        return { ...modele, ...stocke };
    });
    // Rôles personnalisés (ajoutés à la main) : conservés tels quels.
    rolesBruts.forEach(r => {
        if (!roles.some(x => x.id === r.id)) roles.push(r);
    });

    return { ...base, ...data, roles };
}

