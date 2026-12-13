// tools/verifier-syntaxe.mjs
//
// Vérifie la syntaxe de TOUS les modules du dossier src/js (et de sw.js).
// Aucune dépendance : on délègue à `node --check`, qui lit `package.json`
// (« type »: « module ») et analyse donc les fichiers comme des modules ES.
//
// Pourquoi un script et pas `find | xargs` ? Pour rester identique sous
// Windows (PowerShell), macOS et Linux, et pour paralléliser proprement.
//
// Usage : node tools/verifier-syntaxe.mjs

import { readdir, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const RACINE = process.cwd();
const CIBLES = ['src/js', 'sw.js'];

async function listerFichiers(chemin) {
    const absolu = path.resolve(RACINE, chemin);
    let info;
    try {
        info = await stat(absolu);
    } catch (e) {
        return [];
    }
    if (info.isFile()) return absolu.endsWith('.js') ? [absolu] : [];

    const entrees = await readdir(absolu, { withFileTypes: true });
    const fichiers = [];
    for (const entree of entrees) {
        const suivant = path.join(absolu, entree.name);
        if (entree.isDirectory()) fichiers.push(...await listerFichiers(path.relative(RACINE, suivant)));
        else if (entree.isFile() && entree.name.endsWith('.js')) fichiers.push(suivant);
    }
    return fichiers;
}

function verifierFichier(fichier) {
    return new Promise((resolve) => {
        const enfant = spawn(process.execPath, ['--check', fichier], { stdio: ['ignore', 'ignore', 'pipe'] });
        let erreurs = '';
        enfant.stderr.on('data', (morceau) => { erreurs += morceau.toString(); });
        enfant.on('close', (code) => resolve({ fichier, ok: code === 0, erreurs: erreurs.trim() }));
    });
}

async function principal() {
    const fichiers = (await Promise.all(CIBLES.map(listerFichiers))).flat();

    if (!fichiers.length) {
        console.error('✗ Aucun fichier à vérifier (lancez ce script depuis la racine du dépôt).');
        process.exit(1);
    }

    const concurrence = Math.max(1, Math.min(8, cpus().length));
    const file = [...fichiers];
    const echecs = [];

    async function ouvrier() {
        while (file.length) {
            const fichier = file.pop();
            const resultat = await verifierFichier(fichier);
            if (!resultat.ok) echecs.push(resultat);
        }
    }

    await Promise.all(Array.from({ length: concurrence }, ouvrier));

    if (echecs.length) {
        console.error(`\n✗ ${echecs.length} fichier(s) en erreur :\n`);
        for (const echec of echecs) {
            console.error(`— ${path.relative(RACINE, echec.fichier)}`);
            console.error(echec.erreurs.split('\n').slice(0, 6).join('\n'));
            console.error('');
        }
        process.exit(1);
    }

    console.log(`✓ Syntaxe vérifiée : ${fichiers.length} fichier(s).`);
}

principal().catch((erreur) => {
    console.error('✗ Vérification impossible :', erreur);
    process.exit(1);
});
