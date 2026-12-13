// src/js/services/qr-evaluation.js
// Pont « deux vitesses » du module Contrats escalade.
//
// Vitesse 1 (nominale) : le kiosk écrit directement dans Firebase.
// Vitesse 2 (secours)  : quand Firebase ne répond pas (mur sans réseau,
// Wi-Fi scolaire saturé, écriture refusée), le kiosk affiche un QR code
// contenant l'évaluation. Le téléphone « veilleur » du professeur le scanne
// et la rejoue vers Firebase dès qu'il retrouve du réseau.
//
// ⚠️ RGPD : le QR ne transporte QUE les champs déjà anonymes du kiosk
// (code personnel, rôle, contrat, notes, scores) + un identifiant unique
// `id`. Aucun nom, prénom, photo ni identifiant réel d'élève.
//
// ⚠️ Format : le préfixe de version permet de faire évoluer le contenu sans
// casser les téléphones qui auraient une page en cache. Un QR inconnu est
// simplement ignoré par le scanner.

export const PREFIXE_QR = 'EA1|';
export const VERSION_QR = 1;

// Champs courts : un QR plus court se scanne plus vite et de plus loin.
// Les clés longues (nom du champ Firebase) restent la référence côté données.
const COURT_VERS_LONG = {
    i: 'id',
    c: 'code',
    r: 'role',
    t: 'contrat',
    k: 'classe',
    p: 'profCode',
    n: 'notes',
    d: 'degaines',
    e: 'erreurs',
    cc: 'cotationChiffre',
    ct: 'cotationLettre',
    sc: 'score',
    sp: 'scoreParlant',
    ep: 'epreuves',
    va: 'valide',
    se: 'seance',
    ts: 'timestamp',
    vp: 'valideParProf'
};

const LONG_VERS_COURT = Object.fromEntries(
    Object.entries(COURT_VERS_LONG).map(([court, long]) => [long, court])
);

// Clé Firebase valide : ni « . », « # », « $ », « / », « [ », « ] ».
// base36 = [0-9a-z] ; le préfixe « q » évite toute clé commençant par un
// chiffre (illisible en cas de debug manuel) et sert de marqueur « QR ».
export function creerIdEvaluation() {
    const alea = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    return `q${Date.now().toString(36)}${alea}`;
}

function estVide(valeur) {
    return valeur === undefined || valeur === null || valeur === '';
}

/**
 * Encode une évaluation (forme Firebase) en texte de QR code.
 * @param {Object} evaluation - champs du kiosk + `id` + `classe`/`profCode`
 * @returns {string} texte à passer au générateur de QR
 */
export function encoderEvaluation(evaluation) {
    const ev = evaluation || {};
    const compact = { v: VERSION_QR };

    Object.entries(LONG_VERS_COURT).forEach(([long, court]) => {
        const valeur = ev[long];
        if (!estVide(valeur)) compact[court] = valeur;
    });

    return PREFIXE_QR + JSON.stringify(compact);
}

export function estPayloadEvaluation(texte) {
    return typeof texte === 'string' && texte.startsWith(PREFIXE_QR);
}

/**
 * Décode le texte d'un QR scanné.
 * @returns {{ ok: true, evaluation: Object } | { ok: false, raison: string }}
 */
export function decoderEvaluation(texte) {
    if (!estPayloadEvaluation(texte)) {
        return { ok: false, raison: 'Ce QR ne vient pas du kiosk Contrats.' };
    }

    let compact;
    try {
        compact = JSON.parse(texte.slice(PREFIXE_QR.length));
    } catch (e) {
        return { ok: false, raison: 'QR illisible (contenu tronqué ?).' };
    }

    if (!compact || typeof compact !== 'object') {
        return { ok: false, raison: 'QR vide.' };
    }
    if (compact.v !== VERSION_QR) {
        return { ok: false, raison: `Version de QR non reconnue (${compact.v}).` };
    }

    const evaluation = {};
    Object.entries(compact).forEach(([court, valeur]) => {
        if (court === 'v') return;
        const long = COURT_VERS_LONG[court];
        if (long) evaluation[long] = valeur;
    });

    // Sans code ni contrat, l'évaluation ne serait rattachable à personne :
    // on la refuse plutôt que de polluer Firebase.
    if (estVide(evaluation.code) || estVide(evaluation.contrat)) {
        return { ok: false, raison: 'QR incomplet (code ou contrat manquant).' };
    }
    if (estVide(evaluation.id)) evaluation.id = creerIdEvaluation();
    if (estVide(evaluation.timestamp)) evaluation.timestamp = Date.now();

    return { ok: true, evaluation };
}

/**
 * Résumé lisible d'une évaluation, pour l'écran du veilleur et les logs.
 */
export function resumerEvaluation(evaluation) {
    const ev = evaluation || {};
    const morceaux = [`#${ev.code ?? '?'}`, ev.role || '?', ev.contrat || '?'];
    if (ev.degaines !== undefined && ev.degaines !== null) morceaux.push(`${ev.degaines} dég.`);
    if (ev.notes && typeof ev.notes === 'object') {
        const valeurs = Object.values(ev.notes);
        morceaux.push(`notes ${valeurs.join('/')}`);
    }
    morceaux.push(ev.valide ? '✅' : '💪');
    return morceaux.join(' · ');
}
