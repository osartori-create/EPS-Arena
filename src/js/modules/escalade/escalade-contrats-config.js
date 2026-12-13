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
// premières couleurs (Jaune, Vert, Bleu N°1). Un élève déjà à l'aise peut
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

function contratGrimpeur(id, couleur, label, titre, emoji, descriptif, consigne, epreuves, options = {}) {
    return {
        id,
        couleur,
        label,
        titre,
        emoji,
        descriptif,
        // Consigne de travail affichée à l'élève sur l'écran de saisie du
        // niveau. Une consigne PAR NIVEAU : les quatre Bleu du grimpeur ne
        // demandent pas la même chose. Éditable dans l'onglet Config.
        consigne: consigne || '',
        image: SPRITE_GRIMPEUR,
        imagePos: SPRITE_POS_PAR_LABEL[label] || '',
        mode: 'grimpeur',
        // Contrat « activité » (Jaune) : chaque passage est enregistré (dégaines
        // atteintes), mais rien n'est jamais validé — et le compteur de
        // réussites ne s'y applique donc pas. Il ne bloque pas la suite de la
        // chaîne : le Vert est un point d'entrée libre.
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
        contratGrimpeur('jaune', '#eab308', 'Jaune', `N'ose pas`, '🐣', 'Ose aller en haut du mur !',
            `Choisis une voie facile. Monte le plus haut possible sans t'arrêter, puis redescends.
Le but est d'oser aller en haut : tes dégaines atteintes sont enregistrées, rien n'est à valider.`,
            [epreuve('degaines')], { modeActivite: true }),
        contratGrimpeur('vert-1', '#22c55e', 'Vert', 'Gourmand', '🍽️', 'Atteins le sommet',
            `Monte jusqu'au sommet sans t'arrêter. Compte les dégaines atteintes : le sommet vaut le nombre maximum de dégaines du mur.`,
            [epreuve('degaines')]),
        contratGrimpeur('bleu-1', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Pieds',
            `Monte au sommet en posant les pieds précisément sur les prises (pas de pied qui ripe, pas de frottement) : au maximum 1 erreur « pieds ».`,
            [epreuve('degaines-erreurs', { erreurType: 'pieds', erreursMax: 1 })]),
        contratGrimpeur('bleu-2', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Pieds-pieds-mains-mains',
            `Monte au sommet en respectant l'ordre pieds-pieds-mains-mains : au maximum 1 erreur sur ce critère.`,
            [epreuve('degaines-erreurs', { erreurType: 'ppm', erreursMax: 1 })]),
        contratGrimpeur('bleu-3', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur Équilibre',
            `Monte au sommet en gardant ton équilibre (bassin proche du mur, appuis stables) : au maximum 1 erreur « équilibre ».`,
            [epreuve('degaines-erreurs', { erreurType: 'equilibre', erreursMax: 1 })]),
        contratGrimpeur('bleu-4', BLEU, 'Bleu', 'Énergivore', '⚡', 'Sommet avec au plus 1 erreur (total)',
            `Monte au sommet avec au maximum 1 erreur, toutes catégories confondues (pieds, pieds-pieds-mains-mains, équilibre).`,
            [epreuve('degaines-erreurs', { erreurType: 'toutes', erreursMax: 1 })]),
        contratGrimpeur('rouge', '#ef4444', 'Rouge', 'Économe performant', '🌿', 'Sommet en 5a minimum',
            `Choisis une voie cotée 5a minimum et atteins le sommet.`,
            [epreuve('degaines-cotation', { cotationChiffre: 5, cotationLettre: 'a' })]),
        contratGrimpeur('noir', '#111827', 'Noir', 'En tête performant', '🏆', 'Sommet en 5a, au plus 1 erreur',
            `Enchaîne une voie cotée 5a minimum jusqu'au sommet avec au maximum 1 erreur, toutes catégories confondues.`,
            [epreuve('degaines-cotation-erreurs', { erreurType: 'toutes', erreursMax: 1, cotationChiffre: 5, cotationLettre: 'a' })])
    ];
}

// ============================================================
// RESSOURCES D'AIDE — 💡 aide + 🎬 vidéos + 📄 documents
// ============================================================
// Chaque compétence « échelle » peut porter :
//  · `aide`      : un texte court, affiché à l'élève (2 phrases maximum) ;
//  · `videos`    : une liste de liens (PeerTube, YouTube, .mp4…). Un tableau,
//                  et non un seul lien : « vérifier » a besoin de 3 angles ;
//  · `documents` : une liste de `{ titre, url }`. Des LIENS uniquement (le
//                  module n'héberge aucun fichier) : ils s'ouvrent dans un
//                  onglet, depuis la modale 💡 et la ressourcethèque.
//
// Le catalogue ci-dessous fournit le contenu PAR DÉFAUT. `contratEchelle()` le
// recopie dans les contrats (`{...c}`), donc les ressources suivent la config
// transmise sur Firebase ; `normaliserConfigContrats()` les rétablit sur une
// config plus ancienne. Le professeur peut ensuite les adapter à sa classe
// (onglet Config : texte d'aide, vidéos, documents), et `consigne` par niveau.
//
// Les URL sont écrites en « /w/<uuid> » (adresse publique PeerTube) : le core
// (`analyserRessource()`) les convertit en « /videos/embed/<uuid> » au moment
// de l'affichage.
const PEERTUBE_EPS = 'https://tube-education-physique-et-sportive.apps.education.fr';
function peertube(uuid) { return `${PEERTUBE_EPS}/w/${uuid}`; }

const RESSOURCES_COMPETENCES = {
    // — Assureur · Vert : le matériel —
    's-equiper': {
        aide: `Baudrier serré au-dessus des hanches, les deux cuisses dans les bonnes boucles et la sangle de réglage bloquée. Fais-le vérifier par un camarade avant de monter.`,
        videos: [peertube('dBC8RLJhwQmV6zPnRuEZGU')]
    },
    's-encorder': {
        aide: `Double huit dans les deux pontets, puis un nœud d'arrêt au bout du bout. Serre chaque boucle en prenant toute la corde dans la main.`,
        videos: [peertube('wimHXazqNUWnf5EZCs5QUL')]
    },
    frein: {
        aide: `Installe le frein (huit ou tube) sur le brin du grimpeur, mousqueton à vis fermé et verrouillé, corde qui sort bien vers le bas.`,
        videos: [peertube('1fkk4Nd8Du7CoTPMi1HEB5')]
    },
    equilibrer: {
        aide: `Avant de monter, assureur et grimpeur se placent pour que la corde reste « en ligne » : ni tendue, ni avec du mou au sol.`,
        videos: [peertube('9rMy13RfK8skbAwAaBhED6')]
    },
    verifier: {
        aide: `Vérifie la chaîne dans l'ordre : baudrier serré, nœud correct, mousqueton fermé, frein installé, corde dans le bon sens — puis fais vérifier par ton partenaire.`,
        videos: [
            peertube('8dBJnDQ9QSqmLAEcizvhmx'),
            peertube('p5VFqm84udAU1NdnzBqGcm'),
            peertube('nGifBFzg5cdGzz1UKrsuAh')
        ]
    },
    // — Assureur · Bleu : l'action d'assurer —
    communiquer: {
        aide: `Le dialogue est obligatoire : « Prêt à monter ? » — « Monte ! », « Ça vient ! » — « Assure ! », « Descente ! » — « Descends ! ». Tu ne fais rien tant que l'autre n'a pas répondu.`,
        videos: [peertube('fdGnkGst5xNGcg1v6isVBE')]
    },
    'cinq-temps': {
        aide: `Les 5 temps : corde tendue au-dessus du frein, main forte bloque, main faible glisse dessous, elle attrape le brin, les deux mains reviennent. Une main tient toujours la corde.`,
        videos: [peertube('bJgzrX7LpK8oEAziCfLi3w')]
    },
    'preparer-descente': {
        aide: `Préviens le grimpeur, tends légèrement la corde et place-toi pour accompagner sa descente du regard jusqu'au sol.`,
        videos: [peertube('ivqkV1qLXjJBLCDwp5qFeF')]
    },
    'assurer-descente': {
        aide: `Fais descendre lentement, par petits à-coups maîtrisés : la main faible accompagne la corde sans la lâcher, le grimpeur arrive assis dans le baudrier.`,
        videos: [peertube('ivqkV1qLXjJBLCDwp5qFeF')]
    },
    'enrayer-chute': {
        aide: `Dès que le grimpeur tombe, bloque le brin fort vers le bas et verrouille : la corde ne doit pas filer. Tu ne lâches pas tant qu'il n'est pas stabilisé.`,
        videos: [peertube('x5zULcLpSW54wq7D6wJs4G')]
    },
    'proche-mur': {
        aide: `Reste à une longueur de bras du mur, sous le premier point : en cas de chute tu es protégé, et tu ne tires pas le grimpeur vers l'intérieur.`,
        videos: []
    },
    vigilant: {
        aide: `Tu regardes le grimpeur du départ à l'arrivée : pas de téléphone, pas de discussion, pas de corde lâchée. Tu es responsable de sa sécurité pendant toute la montée.`,
        videos: []
    },
    // — Assureur · Rouge : moulinette haute, confortable —
    lateral: {
        aide: `Si tu dois te décaler, garde les yeux sur le grimpeur et la corde dans les mains : tu bouges les pieds, jamais ton attention.`,
        videos: []
    },
    'tension-moulinette': {
        aide: `Donne juste la corde nécessaire : un peu de mou pour ne pas tirer le grimpeur, mais jamais de « poche » de corde qui allongerait la chute.`,
        videos: []
    },
    // — Assureur · Noir : la tête —
    'preparer-corde': {
        aide: `En tête, la corde doit être installée dans le bon sens et suffisamment longue au sol : prépare-la avant que le grimpeur quitte le sol.`,
        videos: []
    },
    'placer-frein': {
        aide: `Place-toi face au mur, un pied devant l'autre, à une longueur de bras du premier point, et vérifie que la corde sort bien du frein vers le haut.`,
        videos: []
    },
    parer: {
        aide: `Tant que le premier point n'est pas mousquetonné, tu « pares » : mains ouvertes prêtes à amortir une chute au sol, sans retenir le grimpeur par le baudrier.`,
        videos: []
    },
    'sortir-couloir': {
        aide: `Dès qu'il a clippé, décale-toi hors du couloir de chute : le grimpeur doit pouvoir tomber sans te percuter.`,
        videos: []
    },
    'tension-tete': {
        aide: `En tête, tu donnes de la corde au fur et à mesure : assez pour qu'il puisse clipper sans traction, assez peu pour que la chute reste courte.`,
        videos: []
    },
    'bloquer-tete': {
        aide: `En tête la chute est plus dure : tu bloques fermement le brin fort et tu recules d'un pas pour amortir. Tu ne sautes pas, tu ne lâches pas.`,
        videos: []
    },
    'grimpeur-mousquetonner': {
        aide: `Grimpeur : le mousqueton s'ouvre vers l'arrière, la corde passe du bas vers le haut (jamais en « Z ») et tu refermes la vis.`,
        videos: []
    },
    'grimpeur-communiquer': {
        aide: `Grimpeur : annonce « Prêt à monter ? », « Ça vient ! » avant de clipper, « Descente ! » avant de te laisser aller. Tu attends la réponse.`,
        videos: []
    },
    'grimpeur-chuter': {
        aide: `Grimpeur : préviens « Je chute ! », écarte les jambes, garde les mains devant toi et laisse-toi asseoir dans le baudrier sans agripper la corde.`,
        videos: []
    },
    // — Contre-assureur · Orange —
    'contre-corde-molle': {
        aide: `Tu suis l'assureur pas à pas : la corde du côté grimpeur reste « juste molle », ni tendue (tu gênerais), ni en accordéon (elle s'emmêlerait).`,
        videos: []
    },
    'contre-noeud': {
        aide: `Tu sais faire ET défaire le nœud de sécurité : un nœud qui ne se défait pas est un nœud dangereux.`,
        videos: []
    },
    // — Citoyen (rôle optionnel) —
    'routines-sae': {
        aide: `Sur la SAE : jamais au-dessus de la hauteur autorisée, jamais les doigts dans les plaquettes, jamais courir sous les voies.`,
        videos: []
    },
    materiel: {
        aide: `Chaque matériel a un usage précis : baudrier pour grimper, corde pour assurer, tapis pour protéger. On ne bricole pas.`,
        videos: []
    },
    'verif-materiel': {
        aide: `Je prends mon matériel, je le fais vérifier par un camarade, je le range à sa place en fin de séance.`,
        videos: []
    },
    'regles-eps': {
        aide: `Tenue et cheveux attachés, bijoux retirés, échauffement fait, à l'heure : ce sont les règles qui rendent l'escalade possible.`,
        videos: []
    },
    tapis: {
        aide: `Je place les tapis sous les voies où l'on grimpe, sans laisser de trou, et je les remets en place si quelqu'un les a déplacés.`,
        videos: []
    },
    calme: {
        aide: `Je parle sans crier, je me déplace sans courir, je range sans bousculer : le calme est une règle de sécurité.`,
        videos: []
    },
    aide: {
        aide: `Si je ne suis pas sûr (nœud, frein, corde), je demande au professeur ou à un camarade formé : on ne reste jamais dans le doute.`,
        videos: []
    },
    epi: {
        aide: `Je vérifie mon EPI avant de grimper : baudrier sans couture abîmée, mousquetons qui se verrouillent, corde sans coupure.`,
        videos: []
    },
    aider: {
        aide: `J'aide un camarade à vérifier son matériel, je le rassure, je lui montre — sans faire à sa place.`,
        videos: []
    }
};

// Copie une liste de compétences en y joignant les ressources d'aide connues.
// Une compétence sans ressource reste telle quelle (le kiosk n'affiche alors
// aucun bouton 💡 pour elle). `documents` est toujours présent (tableau vide
// par défaut) : le professeur peut en ajouter un depuis l'onglet Config.
function avecRessources(liste) {
    return liste.map(c => {
        const r = RESSOURCES_COMPETENCES[c.id];
        if (!r) return { ...c, documents: [] };
        return {
            ...c,
            aide: r.aide || '',
            videos: Array.isArray(r.videos) ? r.videos.slice() : [],
            documents: []
        };
    });
}

// Catalogue des ressources, exposé pour `normaliserConfigContrats()` : une
// config transmise avant l'ajout des aides doit être complétée à la lecture.
export function ressourcesCatalogue() {
    return RESSOURCES_COMPETENCES;
}

// ============================================================
// CATALOGUE DES COMPÉTENCES D'UN RÔLE « ÉCHELLE »
// ============================================================
// Sert au panneau prof (« ＋ Compétence ») : il propose les compétences du
// vivier du rôle qui ne sont pas encore dans le niveau, avec leur aide et
// leurs vidéos déjà remplies. Une compétence libre peut aussi être créée.
function clonerCompetence(c) {
    return {
        ...c,
        videos: Array.isArray(c.videos) ? c.videos.slice() : [],
        documents: Array.isArray(c.documents) ? c.documents.map(d => ({ ...d })) : []
    };
}

export function competencesCatalogue(roleId) {
    if (roleId === 'assureur') return COMPETENCES_ASSUREUR.map(clonerCompetence);
    if (roleId === 'contre-assureur') return COMPETENCES_CONTRE_ASSUREUR.map(clonerCompetence);
    if (roleId === 'citoyen') return COMPETENCES_CITOYEN.map(clonerCompetence);
    return [];
}

// Couleurs proposées aux niveaux créés par le professeur (il peut la changer
// ensuite avec le sélecteur de couleur).
export const COULEURS_NIVEAU_LIBRES = [
    '#22c55e', '#3b82f6', '#ef4444', '#111827', '#f97316', '#eab308', '#a855f7', '#0ea5e9'
];

// Compteurs : les identifiants d'un niveau / d'une compétence créés à la volée
// doivent être uniques même si deux clics tombent dans la même milliseconde.
let compteurNouveauNiveau = 0;
let compteurNouvelleCompetence = 0;

// Nouveau niveau vierge pour un rôle donné :
//  · grimpeur : un contrat « score parlant » avec une épreuve « dégaines » ;
//  · rôle « échelle » : un contrat sans compétence, à remplir avec
//    « ＋ Compétence » (le prof choisit dans le vivier du rôle ou crée libre).
export function nouveauNiveauDefaut(roleId, index = 0) {
    compteurNouveauNiveau += 1;
    const id = `niveau-${Date.now()}-${compteurNouveauNiveau}`;
    const couleur = COULEURS_NIVEAU_LIBRES[index % COULEURS_NIVEAU_LIBRES.length];

    if (roleId === 'grimpeur') {
        return {
            id,
            couleur,
            label: 'Nouveau niveau',
            titre: '',
            emoji: '🧗',
            descriptif: '',
            consigne: '',
            // Pas de sprite : les mascottes du grimpeur sont calées sur les
            // cinq couleurs d'origine. Un niveau créé par le prof affiche son
            // emoji, qu'il peut changer plus tard en éditant la config.
            image: '',
            imagePos: '',
            mode: 'grimpeur',
            modeActivite: false,
            epreuves: [epreuve('degaines')]
        };
    }

    return {
        id,
        couleur,
        label: 'Nouveau niveau',
        titre: '',
        emoji: '',
        descriptif: '',
        consigne: '',
        image: '',
        imagePos: '',
        mode: 'echelle',
        competences: []
    };
}

// Compétence libre : à nommer et à documenter par le professeur.
export function nouvelleCompetenceDefaut() {
    compteurNouvelleCompetence += 1;
    return {
        id: `comp-${Date.now()}-${compteurNouvelleCompetence}`,
        label: 'Nouvelle compétence',
        aide: '',
        videos: [],
        documents: []
    };
}

// ============================================================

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
const COMPETENCES_CONTRE_ASSUREUR = avecRessources([
    { id: 'contre-corde-molle', label: `Contre-assurer avec une corde juste molle et en se déplaçant selon l'assureur` },
    { id: 'contre-noeud', label: `Faire et défaire le nœud de sécurité` }
]);

// Vert = le matériel (s'équiper, s'encorder, installer le frein, vérifier) ;
// Bleu = l'action d'assurer (communiquer, 5 temps, descente, chute, placement).
const COMPETENCES_ASSUREUR = avecRessources([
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
]);

const EMOJI_NIVEAU = { orange: '🟠', vert: '🟢', bleu: '🔵', rouge: '🔴', noir: '⚫' };

// Compétences du contrat, dans l'ordre explicite de `idsCompetences`
// (l'ordre de progression pédagogique prime sur l'ordre du catalogue).
// `catalogue` : le vivier de compétences du rôle (assureur ou contre-assureur).
function contratEchelle(id, couleur, label, titre, descriptif, consigne, idsCompetences, catalogue = COMPETENCES_ASSUREUR) {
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
        // Consigne de travail affichée à l'élève sur l'écran de saisie.
        consigne: consigne || '',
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
            `Place-toi à côté de l'assureur, suis ses déplacements et garde la corde du côté grimpeur « juste molle ».
Fais ET défais le nœud de sécurité devant le professeur.`,
            ['contre-corde-molle', 'contre-noeud'], COMPETENCES_CONTRE_ASSUREUR)
    ];
}

// Rôle « Assureur » : quatre niveaux, du matériel (Vert) à la tête (Noir).
function contratsAssureurDefaut() {
    return [
        contratEchelle('vert', '#22c55e', 'Vert', 'Mon matériel est prêt',
            `S'équiper, s'encorder et installer le frein : le matériel est prêt et vérifié avant de monter.`,
            `Installe ton baudrier, fais ton double huit + nœud d'arrêt, installe le frein, puis vérifie toute la chaîne avec ton partenaire avant de monter.`,
            ['s-equiper', 's-encorder', 'frein', 'equilibrer', 'verifier']),
        contratEchelle('bleu', '#3b82f6', 'Bleu', `J'assure en moulinette en hauteur`,
            'Assurer en moulinette en hauteur, du départ à la descente.',
            `Annonce le dialogue, assure en 5 temps, accompagne la descente et enraye une chute. Reste proche du mur et vigilant du départ à l'arrivée.`,
            ['communiquer', 'cinq-temps', 'preparer-descente', 'assurer-descente',
                'enrayer-chute', 'proche-mur', 'vigilant']),
        contratEchelle('rouge', '#ef4444', 'Rouge', `J'assure en moulinette haute, confortablement`,
            'Assurer en moulinette haute, confortablement et en sécurité.',
            `Assure en moulinette haute en te décalant latéralement si besoin, sans quitter le grimpeur des yeux, avec une corde toujours à la bonne tension.`,
            ['lateral', 'tension-moulinette']),
        contratEchelle('noir', '#111827', 'Noir', 'Assurer et grimper en tête',
            'Assurer en tête et grimper en tête, en sécurité.',
            `Prépare la corde et place-toi pour assurer en tête, pare le premier point, sors du couloir de chute, gère la corde et bloque une chute.
Côté grimpeur : mousquetonne dans le bon sens, communique et chute correctement.`,
            ['preparer-corde', 'placer-frein', 'parer', 'sortir-couloir', 'tension-tete',
                'bloquer-tete', 'vigilant', 'grimpeur-mousquetonner', 'grimpeur-communiquer',
                'grimpeur-chuter'])
    ];
}

// ============================================================
// CITOYEN — contrats « échelle 1-3 » (rôle optionnel, désactivé)
// ============================================================
const COMPETENCES_CITOYEN = avecRessources([
    { id: 'routines-sae', label: 'Respecter les routines sur la SAE (hauteur max, pas de doigts dans les plaquettes)' },
    { id: 'materiel', label: 'Utiliser le matériel comme il est prévu' },
    { id: 'verif-materiel', label: 'Prendre le matériel, se faire vérifier, ranger le matériel' },
    { id: 'regles-eps', label: `Respecter les règles d'EPS (tenue, cheveux, bijoux, échauffement, ponctualité)` },
    { id: 'tapis', label: 'Placer et replacer les tapis' },
    { id: 'calme', label: 'Respecter le calme dans le cours (communication, relations, déplacements)' },
    { id: 'aide', label: `Demander de l'aide en cas d'incertitude ou signaler un problème` },
    { id: 'epi', label: 'Vérifier son matériel (EPI)' },
    { id: 'aider', label: 'Aider ses camarades' }
]);

function competencesCitoyen(ids) {
    return COMPETENCES_CITOYEN.filter(c => ids.includes(c.id)).map(c => ({ ...c }));
}

// Citoyen : mêmes règles de validation que l'Assureur (toutes les compétences
// notées 3). Le rôle est inactif par défaut ; il n'est donc pas retravaillé ici.
function contratsCitoyenDefaut() {
    const base7 = ['routines-sae', 'materiel', 'verif-materiel', 'regles-eps', 'tapis', 'calme', 'aide'];
    const contrat = (id, couleur, label, descriptif, consigne, ids) => ({
        id,
        couleur,
        label,
        titre: '',
        emoji: '',
        image: '',
        imagePos: '',
        descriptif,
        consigne,
        mode: 'echelle',
        competences: competencesCitoyen(ids)
    });
    const consigneBase = `Respecte les routines de la SAE, utilise le matériel comme prévu, place les tapis et garde le calme pendant toute la séance.`;
    return [
        contrat('vert', '#22c55e', 'Vert', 'Sécurité passive plutôt respectée', consigneBase, base7),
        contrat('bleu', '#3b82f6', 'Bleu', 'Sécurité passive respectée', consigneBase, base7),
        contrat('rouge', '#ef4444', 'Rouge', 'Sécurité passive respectée', consigneBase, base7),
        contrat('noir', '#111827', 'Noir', 'Sécurité respectée + initiatives',
            `${consigneBase}\nPrends des initiatives : vérifie ton EPI et aide tes camarades.`,
            [...base7, 'epi', 'aider'])
    ];
}

// ============================================================
// MIGRATION LUE — CONTRÔLE « DEUX RÔLES PARALLÈLES »
// ============================================================
// Deux maquettes antérieures rangeaient encore l'Orange (le contre-assureur)
// DANS le rôle assureur :
//  · la maquette « 4 niveaux » où l'Orange était le 1er niveau de l'assureur ;
//  · la maquette d'origine (un Vert, aucun titre de niveau).
// Le kiosk y affichait un Orange orphelin et aucun rôle contre-assureur (et le
// panneau prof ne le proposait qu'après une migration en mémoire, perdue tant
// que le professeur ne transmettait pas). On rétablit donc les deux rôles ICI,
// À LA LECTURE : kiosk, panneau prof, Live et TV voient la même maquette, et
// rien n'est réécrit sur Firebase (la structure devient définitive au prochain
// « 📡 Transmettre »).
//
// Idempotente : une config déjà séparée (contre-assureur présent, aucun Orange
// côté assureur, des niveaux titrés) n'est pas touchée — un niveau nommé
// « Orange » créé à la main par le professeur est donc préservé.
function rolesDefautParId() {
    const parId = {};
    construireConfigContratsDefaut().roles.forEach(r => { parId[r.id] = r; });
    return parId;
}

export function migrerRolesContreAssureur(cfg) {
    if (!cfg || !Array.isArray(cfg.roles)) return cfg;

    // Un rôle de maquette antérieure n'a pas toujours le drapeau `actif` : sans
    // lui, `rolesActifs()` du kiosk ne l'afficherait pas du tout.
    cfg.roles.forEach(r => { if (r && r.actif === undefined) r.actif = true; });

    const defauts = rolesDefautParId();
    const defautContre = defauts['contre-assureur'];
    const defautAssureur = defauts.assureur;
    if (!defautContre || !defautAssureur) return cfg;

    const contre = cfg.roles.find(r => r && r.id === 'contre-assureur');
    const assureur = cfg.roles.find(r => r && r.id === 'assureur');
    const contratsAssureur = Array.isArray(assureur?.contrats) ? assureur.contrats : [];

    // Orange encore rattaché à l'assureur : l'ancienne maquette.
    const orangeDansAssureur = contratsAssureur.some(c => c && c.id === 'orange');
    // Maquette d'origine : un Vert, aucun titre de niveau.
    const ancienneMaquette = contratsAssureur.some(c => c && c.id === 'vert')
        && contratsAssureur.every(c => !c.titre);
    const ancienne = !contre && (orangeDansAssureur || ancienneMaquette);

    if (ancienne) {
        // 1. Le contre-assureur (Orange) est créé une seule fois, juste après le
        //    grimpeur : c'est l'ordre d'affichage du kiosk.
        const idxGrimpeur = cfg.roles.findIndex(r => r && r.id === 'grimpeur');
        cfg.roles.splice(idxGrimpeur >= 0 ? idxGrimpeur + 1 : 0, 0, {
            ...defautContre,
            contrats: defautContre.contrats
        });
        // 2. L'assureur retrouve ses quatre niveaux (Vert → Bleu → Rouge → Noir).
        if (assureur) {
            assureur.contrats = defautAssureur.contrats;
            if (!assureur.label) assureur.label = defautAssureur.label;
        }
        return cfg;
    }

    // Config déjà à jour : on ne complète que ce qui manque absolument (une
    // valeur DÉJÀ enregistrée — y compris une liste vide — n'est pas écrasée).
    if (contre) {
        if (!contre.label) contre.label = defautContre.label;
        if (!Array.isArray(contre.contrats)) contre.contrats = defautContre.contrats;
    }
    if (assureur) {
        if (!Array.isArray(assureur.contrats)) assureur.contrats = defautAssureur.contrats;
        if (!assureur.label) assureur.label = defautAssureur.label;
    }
    return cfg;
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

    // Avant tout le reste : une maquette antérieure reçoit le rôle
    // contre-assureur (et l'assureur retrouve ses quatre niveaux), pour que
    // toutes les vues s'appuient ensuite sur les deux rôles parallèles.
    migrerRolesContreAssureur(cfg);

    // Le Jaune est le niveau « découverte » : on y enregistre des passages
    // (dégaines atteintes), on n'y valide rien. Les configs antérieures ne
    // portent pas encore le drapeau.
    const grimpeur = cfg.roles.find(r => r && r.id === 'grimpeur');
    (grimpeur?.contrats || []).forEach(c => {
        if (c && c.id === 'jaune' && c.modeActivite === undefined) c.modeActivite = true;
    });

    // Le sous-niveau « Vert N°2 » (régularité : moyenne des dégaines) a été
    // retiré du catalogue par défaut : il faisait doublon avec le Vert N°1 et
    // rallongeait la chaîne du grimpeur sans apport pédagogique. Une classe
    // configurée avec une version antérieure le porte encore sur Firebase : on
    // le retire ici, à la lecture, pour que le kiosk, le panneau prof, le Live
    // et la TV voient tous la même chaîne (Jaune → Vert → Bleu N°1 …).
    // Les contrats créés par le professeur ont un id `niveau-<horodatage>-<n>` :
    // la purge ne peut donc pas viser un niveau ajouté à la main.
    cfg.roles.forEach(role => {
        if (Array.isArray(role?.contrats)) {
            role.contrats = role.contrats.filter(c => !c || c.id !== 'vert-2');
        }
    });

    // Ressources d'aide du kiosk (💡 aide + 🎬 vidéos + 📄 documents) : une
    // config transmise avant leur ajout ne les porte pas. On les complète depuis
    // le catalogue local, par identifiant de compétence. Une valeur DÉJÀ
    // enregistrée est conservée telle quelle (y compris un tableau vide = « pas
    // de vidéo » / « pas de document »).
    cfg.roles.forEach(role => {
        (role?.contrats || []).forEach(c => {
            if (!c) return;
            // Consigne par niveau : les configs antérieures n'en ont pas (le
            // kiosk n'affiche le bloc que si le texte est non vide).
            if (typeof c.consigne !== 'string') c.consigne = '';

            (c.competences || []).forEach(comp => {
                if (!comp || !comp.id) return;
                const ref = RESSOURCES_COMPETENCES[comp.id];
                if (ref) {
                    if (comp.aide === undefined || comp.aide === null) comp.aide = ref.aide || '';
                    if (!Array.isArray(comp.videos)) comp.videos = Array.isArray(ref.videos) ? ref.videos.slice() : [];
                }
                // Documents : toujours un tableau de `{ titre, url }`.
                if (!Array.isArray(comp.documents)) comp.documents = [];
            });
        });
    });

    return cfg;
}

