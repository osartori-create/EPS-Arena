// src/js/modules/escalade/escalade-contrats-config.js
// Constantes et configuration par défaut du module « Contrats » escalade.
// - Le « sommet » (nb de dégaines max) est paramétrable et partagé.
// - Les couleurs des contrats sont libres (éditables côté prof).

export const NB_DEGAINES_DEFAUT = 7;

// Réussites exigées sur un SOUS-NIVEAU du grimpeur (3 par défaut,
// paramétrable côté prof). Les réussites se cumulent sur toutes les séances :
// l'élève doit réussir le même contrat 3 fois pour le valider. Les contrats
// « échelle » (assureur, contre-assureur, citoyen) restent à 1 réussite.
export const NB_REUSSITES_DEFAUT = 3;

// Points d'entrée libres du grimpeur : le premier sous-niveau des trois
// premières couleurs (Jaune, Vert N°1, Bleu N°1). Un élève déjà à l'aise peut
// donc entrer directement en Vert ou en Bleu ; un débutant part du Jaune.
export const NB_ENTREES_LIBRES = 3;

// Cotation : lettre -> valeur numérique (a=1, b=2, c=3).
export const COTATION_LETTRES = { a: 1, b: 2, c: 3 };
export const COTATION_CHIFFRES = [3, 4, 5, 6, 7];

// Codes erreurs par défaut (repris du document du collègue) + saisie libre.
export const ERREURS_DEFAUT = [
    { id: 'pieds', label: 'Pieds (pose précise)' },
    { id: 'ppm', label: 'Pieds-pieds-mains-mains' },
    { id: 'equilibre', label: 'Équilibre' }
];

// Épreuves grimpeur possibles (score parlant).
export const EPREUVES_GRIMPEUR = [
    { id: 'degaines', label: 'Dégaines atteintes' },
    { id: 'degaines-moyenne', label: 'Dégaines / ascensions' },
    { id: 'degaines-erreurs', label: 'Dégaines + score erreur' },
    { id: 'degaines-cotation', label: 'Dégaines + cotation' },
    { id: 'degaines-cotation-erreurs', label: 'Dégaines + cotation + score erreur' }
];

// ============================================================
// CONFIGURATION PAR DÉFAUT
// ============================================================
export function construireConfigContratsDefaut() {
    return {
        actif: true,
        seance: 1,
        sequence: 'Séquence 1',
        nbDegainesMax: NB_DEGAINES_DEFAUT,
        // Grimpeur uniquement : nombre de réussites exigées par sous-niveau.
        nbReussitesRequises: NB_REUSSITES_DEFAUT,
        erreurs: ERREURS_DEFAUT.map(e => ({ ...e })),
        roles: [
            { id: 'grimpeur', label: 'Grimpeur', actif: true, contrats: contratsGrimpeurDefaut() },
            // Deux rôles PARALLÈLES : le contre-assureur (Orange) et l'assureur
            // (Vert → Bleu → Rouge → Noir) se travaillent en même temps.
            { id: 'contre-assureur', label: 'Contre-assureur', actif: true, contrats: contratsContreAssureurDefaut() },
            { id: 'assureur', label: 'Assureur', actif: true, contrats: contratsAssureurDefaut() },
            { id: 'citoyen', label: 'Citoyen', actif: false, contrats: contratsCitoyenDefaut() }
        ]
    };
}

// ============================================================
// GRIMPEUR — contrats « score parlant »
// ============================================================
// Fabrique une épreuve grimpeur (score parlant).
// type : 'degaines' | 'degaines-moyenne' | 'degaines-erreurs' | 'degaines-cotation' | 'degaines-cotation-erreurs'
function epreuve(type, opts = {}) {
    return {
        type,
        erreurType: opts.erreurType ?? null,
        exigeSommet: opts.exigeSommet !== false,
        cibleDegaines: opts.cibleDegaines ?? null,
        erreursMax: opts.erreursMax ?? 0,
        cotationChiffre: opts.cotationChiffre ?? 5,
        cotationLettre: opts.cotationLettre ?? 'a'
    };
}

// Sprite des mascottes (grille 3×2). Position = cellule dans la grille.
const SPRITE_GRIMPEUR = 'assets/contrats/mascottes.png';
const SPRITE_POS_PAR_LABEL = {
    Jaune: '0% 0%',
    Vert: '50% 0%',
    Bleu: '100% 0%',
    Rouge: '0% 100%',
    Noir: '50% 100%'
};

function contratGrimpeur(id, couleur, label, titre, emoji, descriptif, epreuves, options = {}) {
    return {
        id,
        couleur,
        label,
        titre,
        emoji,
        descriptif,
        image: SPRITE_GRIMPEUR,
        imagePos: SPRITE_POS_PAR_LABEL[label] || '',
        mode: 'grimpeur',
        // Contrat « activité » (Jaune) : chaque passage est enregistré (dégaines
        // atteintes), mais rien n'est jamais validé — et le compteur de
        // réussites ne s'y applique donc pas. Il ne bloque pas la suite de la
        // chaîne : le Vert N°1 est un point d'entrée libre.
        modeActivite: options.modeActivite === true,
        epreuves
    };
}

function contratsGrimpeurDefaut() {
    const BLEU = '#3b82f6';
    return [
        // Du plus accessible au plus exigeant (couleurs libres, éditable).
        // Le numéro (1, 2, 3…) est attribué automatiquement selon l'ordre des
        // contrats d'une même couleur. « Je cherche X » = objectif calculé.
        contratGrimpeur('jaune', '#eab308', 'Jaune', `N'ose pas`, '🐣', 'Ose aller en haut du mur !', [
            epreuve('degaines')
        ], { modeActivite: true }),
        contratGrimpeur('vert-1', '#22c55e', 'Vert', 'Gourmand', '🍽️', 'Atteins le sommet', [
            epreuve('degaines')
        ]),
        contratGrimpeur('vert-2', '#22c55e', 'Vert', 'Gourmand', '🍽️', 'Grimpe régulièrement (moyenne = sommet)', [
            epreuve('degaines-moyenne')
        ]),
        contratGrimpeur('bleu-1', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Pieds', [
            epreuve('degaines-erreurs', { erreurType: 'pieds', erreursMax: 1 })
        ]),
        contratGrimpeur('bleu-2', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Pieds-pieds-mains-mains', [
            epreuve('degaines-erreurs', { erreurType: 'ppm', erreursMax: 1 })
        ]),
        contratGrimpeur('bleu-3', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Équilibre', [
            epreuve('degaines-erreurs', { erreurType: 'equilibre', erreursMax: 1 })
        ]),
        contratGrimpeur('bleu-4', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur (total)', [
            epreuve('degaines-erreurs', { erreurType: 'toutes', erreursMax: 1 })
        ]),
        contratGrimpeur('rouge', '#ef4444', 'Rouge', 'Économe performant', '🌿', 'Sommet en 5a minimum', [
            epreuve('degaines-cotation', { cotationChiffre: 5, cotationLettre: 'a' })
        ]),
        contratGrimpeur('noir', '#111827', 'Noir', 'En tête performant', '🏆', 'Sommet en 5a, au plus 1 erreur', [
            epreuve('degaines-cotation-erreurs', { erreurType: 'toutes', erreursMax: 1, cotationChiffre: 5, cotationLettre: 'a' })
        ])
    ];
}

// ============================================================
// CONTRE-ASSUREUR & ASSUREUR — contrats « échelle 1-3 »
// ============================================================
// Deux rôles PARALLÈLES, et non deux étapes successives :
//  · `contre-assureur` (Orange) = la deuxième paire de mains, celle qui ne
//    touche pas à la corde mais qui rend la chute impossible ;
//  · `assureur` (Vert → Bleu → Rouge → Noir) = celui qui gère la corde.
// Un débutant travaille donc les deux dès la première séance : il contre-assure
// en Orange et assure en Vert. Chaque rôle a son échelle, ses contrats et sa
// progression : on n'attend pas d'avoir fini l'Orange pour commencer le Vert.
//
// ⚠️ Pas de « seuil » : un contrat « échelle » n'est validé que si TOUTES ses
// compétences sont notées 3 (« Sans hésitation »). La règle est appliquée dans
// `validerContratEchelle()` (escalade-contrats-core.js).
//
// « proche du mur » et « rester vigilant » sont deux compétences distinctes :
// l'une parle du placement (distance au mur), l'autre de l'attention continue.
// « tension-moulinette » (Rouge) et « tension-tete » (Noir) sont elles aussi
// distinctes : la gestion de la corde n'est pas la même en moulinette et en tête.
// Le contre-assureur ne gère pas la corde : il suit l'assureur dans ses
// déplacements en gardant la corde « juste molle » (ni tendue, ni en accordéon),
// et il maîtrise le nœud de sécurité (le faire ET le défaire).
const COMPETENCES_CONTRE_ASSUREUR = [
    { id: 'contre-corde-molle', label: `Contre-assurer avec une corde juste molle et en se déplaçant selon l'assureur` },
    { id: 'contre-noeud', label: `Faire et défaire le nœud de sécurité` }
];

// Vert = le matériel (s'équiper, s'encorder, installer le frein, vérifier) ;
// Bleu = l'action d'assurer (communiquer, 5 temps, descente, chute, placement).
const COMPETENCES_ASSUREUR = [
    // — Mon matériel est prêt (Vert) —
    { id: 's-equiper', label: `S'équiper du baudrier` },
    { id: 's-encorder', label: `S'encorder (double huit + nœud d'arrêt)` },
    { id: 'frein', label: 'Installer le frein (moulinette)' },
    { id: 'equilibrer', label: 'Équilibrer la cordée' },
    { id: 'verifier', label: 'Vérifier / faire vérifier la chaîne' },
    // — Moulinette en hauteur (Bleu) —
    { id: 'communiquer', label: 'Communiquer (départ, montée, descente)' },
    { id: 'cinq-temps', label: 'Assurer en 5 temps (moulinette)' },
    { id: 'preparer-descente', label: 'Préparer la descente' },
    { id: 'assurer-descente', label: 'Assurer la descente' },
    { id: 'enrayer-chute', label: 'Enrayer une chute' },
    { id: 'proche-mur', label: 'Rester proche du mur' },
    { id: 'vigilant', label: 'Rester vigilant pendant toute la montée' },
    // — Moulinette haute, confortable (Rouge) —
    { id: 'lateral', label: `Assurer latéralement sans quitter le grimpeur des yeux` },
    { id: 'tension-moulinette', label: 'Gérer la tension de la corde en moulinette' },
    // — Tête (Noir) —
    { id: 'preparer-corde', label: 'Préparer la corde pour assurer en tête' },
    { id: 'placer-frein', label: 'Placer le frein et se placer pour assurer en tête' },
    { id: 'parer', label: 'Parer le premier point (risque de chute au sol)' },
    { id: 'sortir-couloir', label: 'Sortir le grimpeur du couloir de chute' },
    { id: 'tension-tete', label: 'Donner la bonne longueur de corde en tête' },
    { id: 'bloquer-tete', label: 'Bloquer et enrayer une chute en tête' },
    { id: 'grimpeur-mousquetonner', label: 'Grimpeur : mousquetonner dans le bon sens' },
    { id: 'grimpeur-communiquer', label: 'Grimpeur : communiquer avec son assureur' },
    { id: 'grimpeur-chuter', label: 'Grimpeur : chuter et se laisser retenir correctement' }
];

const EMOJI_NIVEAU = { orange: '🟠', vert: '🟢', bleu: '🔵', rouge: '🔴', noir: '⚫' };

// Compétences du contrat, dans l'ordre explicite de `idsCompetences`
// (l'ordre de progression pédagogique prime sur l'ordre du catalogue).
// `catalogue` : le vivier de compétences du rôle (assureur ou contre-assureur).
function contratEchelle(id, couleur, label, titre, descriptif, idsCompetences, catalogue = COMPETENCES_ASSUREUR) {
    const parId = {};
    catalogue.forEach(c => { parId[c.id] = c; });
    const competences = idsCompetences
        .map(cid => parId[cid])
        .filter(Boolean)
        .map(c => ({ ...c }));
    return {
        id,
        couleur,
        label,
        titre,
        emoji: EMOJI_NIVEAU[id] || '',
        image: '',
        imagePos: '',
        descriptif,
        mode: 'echelle',
        competences
    };
}

// Rôle « Contre-assureur » : une seule échelle (Orange). Il ne gère pas la
// corde — il sécurise le grimpeur — d'où un rôle distinct de l'assureur.
function contratsContreAssureurDefaut() {
    return [
        contratEchelle('orange', '#f97316', 'Orange', 'Contre-assureur',
            `Corde juste molle, déplacements calés sur l'assureur, nœud de sécurité fait et défait.`,
            ['contre-corde-molle', 'contre-noeud'], COMPETENCES_CONTRE_ASSUREUR)
    ];
}

// Rôle « Assureur » : quatre niveaux, du matériel (Vert) à la tête (Noir).
function contratsAssureurDefaut() {
    return [
        contratEchelle('vert', '#22c55e', 'Vert', 'Mon matériel est prêt',
            `S'équiper, s'encorder et installer le frein : le matériel est prêt et vérifié avant de monter.`,
            ['s-equiper', 's-encorder', 'frein', 'equilibrer', 'verifier']),
        contratEchelle('bleu', '#3b82f6', 'Bleu', `J'assure en moulinette en hauteur`,
            'Assurer en moulinette en hauteur, du départ à la descente.',
            ['communiquer', 'cinq-temps', 'preparer-descente', 'assurer-descente',
                'enrayer-chute', 'proche-mur', 'vigilant']),
        contratEchelle('rouge', '#ef4444', 'Rouge', `J'assure en moulinette haute, confortablement`,
            'Assurer en moulinette haute, confortablement et en sécurité.',
            ['lateral', 'tension-moulinette']),
        contratEchelle('noir', '#111827', 'Noir', 'Assurer et grimper en tête',
            'Assurer en tête et grimper en tête, en sécurité.',
            ['preparer-corde', 'placer-frein', 'parer', 'sortir-couloir', 'tension-tete',
                'bloquer-tete', 'vigilant', 'grimpeur-mousquetonner', 'grimpeur-communiquer',
                'grimpeur-chuter'])
    ];
}

// ============================================================
// CITOYEN — contrats « échelle 1-3 » (rôle optionnel, désactivé)
// ============================================================
const COMPETENCES_CITOYEN = [
    { id: 'routines-sae', label: 'Respecter les routines sur la SAE (hauteur max, pas de doigts dans les plaquettes)' },
    { id: 'materiel', label: 'Utiliser le matériel comme il est prévu' },
    { id: 'verif-materiel', label: 'Prendre le matériel, se faire vérifier, ranger le matériel' },
    { id: 'regles-eps', label: `Respecter les règles d'EPS (tenue, cheveux, bijoux, échauffement, ponctualité)` },
    { id: 'tapis', label: 'Placer et replacer les tapis' },
    { id: 'calme', label: 'Respecter le calme dans le cours (communication, relations, déplacements)' },
    { id: 'aide', label: `Demander de l'aide en cas d'incertitude ou signaler un problème` },
    { id: 'epi', label: 'Vérifier son matériel (EPI)' },
    { id: 'aider', label: 'Aider ses camarades' }
];

function competencesCitoyen(ids) {
    return COMPETENCES_CITOYEN.filter(c => ids.includes(c.id)).map(c => ({ ...c }));
}

// Citoyen : mêmes règles de validation que l'Assureur (toutes les compétences
// notées 3). Le rôle est inactif par défaut ; il n'est donc pas retravaillé ici.
function contratsCitoyenDefaut() {
    const base7 = ['routines-sae', 'materiel', 'verif-materiel', 'regles-eps', 'tapis', 'calme', 'aide'];
    const contrat = (id, couleur, label, descriptif, ids) => ({
        id,
        couleur,
        label,
        titre: '',
        emoji: '',
        image: '',
        imagePos: '',
        descriptif,
        mode: 'echelle',
        competences: competencesCitoyen(ids)
    });
    return [
        contrat('vert', '#22c55e', 'Vert', 'Sécurité passive plutôt respectée', base7),
        contrat('bleu', '#3b82f6', 'Bleu', 'Sécurité passive respectée', base7),
        contrat('rouge', '#ef4444', 'Rouge', 'Sécurité passive respectée', base7),
        contrat('noir', '#111827', 'Noir', 'Sécurité respectée + initiatives', [...base7, 'epi', 'aider'])
    ];
}

// ============================================================
// NORMALISATION D'UNE CONFIG REÇUE (Firebase)
// ============================================================
// Les champs ajoutés après coup (seuil de réussites du grimpeur, contrat
// « activité ») sont complétés à la lecture : une config enregistrée par une
// version antérieure reste exploitable, sans migration manuelle.
// Appliquée par `listenContratsConfig()` / `getContratsConfigSnapshot()`, donc
// identique pour le kiosk, le panneau prof, le Live et la TV.
export function normaliserConfigContrats(cfg) {
    if (!cfg || !Array.isArray(cfg.roles)) return cfg;

    if (!(parseInt(cfg.nbReussitesRequises, 10) >= 1)) cfg.nbReussitesRequises = NB_REUSSITES_DEFAUT;

    // Le Jaune est le niveau « découverte » : on y enregistre des passages
    // (dégaines atteintes), on n'y valide rien. Les configs antérieures ne
    // portent pas encore le drapeau.
    const grimpeur = cfg.roles.find(r => r && r.id === 'grimpeur');
    (grimpeur?.contrats || []).forEach(c => {
        if (c && c.id === 'jaune' && c.modeActivite === undefined) c.modeActivite = true;
    });

    return cfg;
}

