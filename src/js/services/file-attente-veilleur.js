// src/js/services/file-attente-veilleur.js
// File d'attente locale du téléphone « veilleur » (module Contrats escalade).
//
// Le veilleur scanne les QR codes des kiosks et accumule les évaluations dans
// IndexedDB : elles survivent à un rafraîchissement de page, à une coupure de
// batterie ou à la mise en veille du téléphone — contrairement à un tableau en
// mémoire. Le renvoi vers Firebase vide la file au fur et à mesure.
//
// Une évaluation déjà connue (même `id`) n'est jamais ajoutée deux fois : un
// QR scanné deux fois (mouvement de main, double bip) ne crée pas de doublon.

const NOM_BASE = 'EPS_Arena_VeilleurDB';
const VERSION_BASE = 1;
const STORE = 'evaluations';
export const STATUT_ATTENTE = 'attente';
export const STATUT_ENVOYEE = 'envoyee';

let basePromise = null;

function ouvrirBase() {
    if (basePromise) return basePromise;

    basePromise = new Promise((resolve, reject) => {
        const requete = indexedDB.open(NOM_BASE, VERSION_BASE);
        requete.onupgradeneeded = (e) => {
            const base = e.target.result;
            if (!base.objectStoreNames.contains(STORE)) {
                const store = base.createObjectStore(STORE, { keyPath: 'id' });
                store.createIndex('statut', 'statut', { unique: false });
            }
        };
        requete.onsuccess = () => resolve(requete.result);
        requete.onerror = () => reject(requete.error);
    });

    // Un échec d'ouverture ne doit pas rester en cache : on retentera.
    basePromise.catch(() => { basePromise = null; });
    return basePromise;
}

function executer(mode, travail) {
    return ouvrirBase().then((base) => new Promise((resolve, reject) => {
        const tx = base.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        let resultat;
        try {
            resultat = travail(store);
        } catch (e) {
            reject(e);
            return;
        }
        tx.oncomplete = () => resolve(resultat && resultat.__requete ? resultat.__requete.result : resultat);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    }));
}

function lireTout(store) {
    const requete = store.getAll();
    return { __requete: requete };
}

/**
 * Ajoute une évaluation scannée. Renvoie `{ ajoutee: false }` si son `id`
 * était déjà dans la file.
 */
export async function ajouterEvaluationCollectee(evaluation) {
    if (!evaluation || !evaluation.id) {
        throw new Error('Évaluation sans identifiant : impossible de la stocker.');
    }

    const existante = await executer('readonly', (store) => {
        const requete = store.get(evaluation.id);
        return { __requete: requete };
    });
    if (existante) return { ajoutee: false, evaluation: existante };

    const enregistrement = {
        id: evaluation.id,
        statut: STATUT_ATTENTE,
        collecteLe: Date.now(),
        evaluation
    };

    await executer('readwrite', (store) => {
        store.put(enregistrement);
        return true;
    });

    return { ajoutee: true, evaluation: enregistrement };
}

export async function listerEvaluationsCollectees() {
    const tout = await executer('readonly', lireTout);
    return (tout || []).sort((a, b) => (a.collecteLe || 0) - (b.collecteLe || 0));
}

export async function listerEvaluationsEnAttente() {
    const tout = await listerEvaluationsCollectees();
    return tout.filter(e => e.statut !== STATUT_ENVOYEE);
}

export async function compterEvaluationsCollectees() {
    const tout = await listerEvaluationsCollectees();
    return {
        total: tout.length,
        enAttente: tout.filter(e => e.statut !== STATUT_ENVOYEE).length,
        envoyees: tout.filter(e => e.statut === STATUT_ENVOYEE).length
    };
}

export async function marquerEvaluationEnvoyee(id) {
    if (!id) return;
    await executer('readwrite', (store) => {
        const requete = store.get(id);
        requete.onsuccess = () => {
            const enregistrement = requete.result;
            if (!enregistrement) return;
            enregistrement.statut = STATUT_ENVOYEE;
            enregistrement.envoyeeLe = Date.now();
            store.put(enregistrement);
        };
        return true;
    });
}

export async function purgerEvaluationsEnvoyees() {
    await executer('readwrite', (store) => {
        const requete = store.getAll();
        requete.onsuccess = () => {
            (requete.result || [])
                .filter(e => e.statut === STATUT_ENVOYEE)
                .forEach(e => store.delete(e.id));
        };
        return true;
    });
}

export async function viderFileAttente() {
    await executer('readwrite', (store) => {
        store.clear();
        return true;
    });
}
