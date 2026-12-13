// tools/migrer-chemin-a.mjs
//
// ════════════════════════════════════════════════════════════════
//  MIGRATION « CHEMIN A » — etablissements/<RNE>/profs/<code> → data/profs/<uid>
// ════════════════════════════════════════════════════════════════
//
//  Produit un fichier JSON complet, à importer dans la console Firebase :
//  Realtime Database → Données → ⋮ → Importer un JSON (à la RACINE).
//
//  Pourquoi un fichier complet : l'import de la console REMPLACE tout le
//  contenu de la base. Le fichier doit donc contenir l'intégralité de ce que
//  l'on veut conserver. Tout nœud non repris est SUPPRIMÉ — le script vous
//  le dit avant d'écrire quoi que ce soit.
//
//  USAGE
//  -----
//    node tools/migrer-chemin-a.mjs <export-frais.json>
//        → simulation : affiche ce qui serait produit, n'écrit rien.
//
//    node tools/migrer-chemin-a.mjs <export-frais.json> --uid <uidProprietaire>
//        → simulation sur l'uid indiqué (si la détection est ambiguë).
//
//    node tools/migrer-chemin-a.mjs <export-frais.json> --ecrire <fichier.json>
//        → écrit le fichier à importer.
//
//  L'export frais s'obtient dans la console : Realtime Database → Données →
//  ⋮ → Exporter un JSON. Il doit contenir `owners` et `grants` : un export
//  limité au seul nœud `etablissements` ne suffit pas.
// ════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';

// Nœuds racine que le script sait reconstruire. Tout autre nœud contenant
// des données fait échouer la migration : mieux vaut s'arrêter que perdre
// silencieusement des photos, messages ou archives.
const RACINES_CONNUES = new Set(['owners', 'grants', 'claims', 'etablissements', 'data']);

function echouer(message) {
    console.error(`\n✖ ${message}\n`);
    process.exit(1);
}

// ------------------------------------------------------------------
// ARGUMENTS
// ------------------------------------------------------------------
const args = process.argv.slice(2);
if (!args.length || args.includes('--aide') || args.includes('-h')) {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 31).join('\n'));
    process.exit(args.length ? 0 : 1);
}

const fichierSource = path.resolve(args[0]);
if (!fs.existsSync(fichierSource)) echouer(`Fichier introuvable : ${fichierSource}`);

function valeurOption(nom) {
    const i = args.indexOf(nom);
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

const uidImpose = valeurOption('--uid');
const fichierSortie = valeurOption('--ecrire');

// ------------------------------------------------------------------
// LECTURE
// ------------------------------------------------------------------
let base;
try {
    let brut = fs.readFileSync(fichierSource, 'utf8');
    // Un éditeur (ou un copier-coller) peut laisser un BOM : JSON.parse le refuse.
    if (brut.charCodeAt(0) === 0xFEFF) brut = brut.slice(1);
    base = JSON.parse(brut);
} catch (erreur) {
    echouer(`JSON illisible : ${erreur.message}`);
}
if (!base || typeof base !== 'object') echouer('Le fichier ne contient pas un objet JSON.');

const racines = Object.keys(base);
console.log(`\nSource : ${fichierSource}`);
console.log(`Nœuds racine présents : ${racines.join(', ') || '(aucun)'}\n`);

if (!base.owners) {
    echouer(
        'Le fichier ne contient pas `owners`. Il s’agit probablement d’un export partiel\n' +
        '  (nœud `etablissements` seul). Refais un export de la RACINE complète.'
    );
}

const inconnues = racines.filter(r => !RACINES_CONNUES.has(r) && base[r] && typeof base[r] === 'object');
if (inconnues.length) {
    echouer(
        `Nœud(s) racine inattendu(s) : ${inconnues.join(', ')}.\n` +
        '  L’import remplacerait la base entière et les supprimerait.\n' +
        '  Vérifie qu’il n’y a rien à conserver là-dedans, puis adapte RACINES_CONNUES.'
    );
}

// ------------------------------------------------------------------
// QUELLE DONNÉE MIGRER ?
// ------------------------------------------------------------------
// Le modèle précédent rangeait les séances sous (RNE, code prof). Un seul
// couple porte des données réelles : celui du professeur qui utilise l'app.
const etabs = base.etablissements || {};
const couples = [];
for (const [rne, contenu] of Object.entries(etabs)) {
    const profs = (contenu && contenu.profs) || {};
    for (const code of Object.keys(profs)) {
        couples.push({ rne, code, donnees: profs[code] });
    }
}
if (!couples.length) echouer('Aucun couple (RNE, code prof) sous `etablissements` : rien à migrer.');

console.log('Séances trouvées :');
for (const c of couples) {
    const classes = Object.keys(c.donnees || {});
    console.log(`  - ${c.rne} / ${c.code}  (${classes.length} nœud(s) : ${classes.slice(0, 6).join(', ')}${classes.length > 6 ? '…' : ''})`);
}

// ------------------------------------------------------------------
// QUEL PROFESSEUR ?
// ------------------------------------------------------------------
const owners = base.owners || {};
const candidats = Object.entries(owners).map(([uid, fiche]) => ({ uid, ...fiche }));

let proprietaire;
if (uidImpose) {
    proprietaire = candidats.find(c => c.uid === uidImpose);
    if (!proprietaire) echouer(`Aucune fiche \`owners/${uidImpose}\` dans l’export.`);
} else {
    // Détection : la fiche qui revendique le couple à migrer. S'il y en a
    // plusieurs, on ne devine pas.
    const correspondances = candidats.filter(
        c => couples.some(couple => couple.rne === c.rne && couple.code === c.codeProf)
    );
    if (correspondances.length === 1) {
        proprietaire = correspondances[0];
    } else if (correspondances.length === 0 && candidats.length === 1) {
        proprietaire = candidats[0];
        console.log('\n⚠ Aucune fiche ne correspond exactement au couple trouvé : une seule fiche existe, on la retient.');
    } else {
        console.error('\n✖ Impossible de désigner le propriétaire sans ambiguïté. Fiches présentes :');
        for (const c of candidats) {
            console.error(`   - ${c.uid}  (${c.email || '?'})  rne=${c.rne || '—'} code=${c.codeProf || '—'}`);
        }
        echouer('Relance avec --uid <uidProprietaire>.');
    }
}

const uid = proprietaire.uid;
const couple = couples.find(c => c.rne === proprietaire.rne && c.code === proprietaire.codeProf)
    || couples.find(c => c.donnees && Object.keys(c.donnees).length)
    || couples[0];

console.log(`\nPropriétaire retenu : ${uid} (${proprietaire.email || 'adresse inconnue'})`);
console.log(`Séances migrées     : ${couple.rne} / ${couple.code}  →  data/profs/${uid}`);

// Un couple dont les données sont vides n'a rien à migrer (bac à sable).
const abandonnes = couples.filter(c => c !== couple);
if (abandonnes.length) {
    console.log('\nNon migrés (données laissées de côté) :');
    for (const c of abandonnes) {
        const nb = Object.keys(c.donnees || {}).length;
        console.log(`  - ${c.rne} / ${c.code}  (${nb} nœud(s))`);
    }
}

// ------------------------------------------------------------------
// CONSTRUCTION DU FICHIER CIBLE
// ------------------------------------------------------------------
const cible = {};

// 1. Fiches propriétaires : on retire rne/codeProf, devenus inutiles.
cible.owners = {};
for (const [uidFiche, fiche] of Object.entries(owners)) {
    const propre = {};
    if (fiche && fiche.email) propre.email = fiche.email;
    if (fiche && fiche.createdAt) propre.createdAt = fiche.createdAt;
    if (fiche && fiche.groupes && Object.keys(fiche.groupes).length) propre.groupes = fiche.groupes;
    cible.owners[uidFiche] = propre;
}

// 2. Comptes de groupe : `proprio` remplace le couple (rne, codeProf).
//    Ceux qui visaient un couple abandonné sont écartés (leur iPad devra
//    être re-jumelé) ; on les signale nommément.
cible.grants = {};
const grantsEcartes = [];
for (const [uidGrant, grant] of Object.entries(base.grants || {})) {
    if (!grant) continue;
    const viseLeCouple = grant.rne === couple.rne && grant.codeProf === couple.code;
    if (!viseLeCouple) {
        grantsEcartes.push(uidGrant);
        continue;
    }
    cible.grants[uidGrant] = {
        proprio: uid,
        gid: grant.gid || '',
        createdAt: grant.createdAt || Date.now()
    };
}

// 3. Séances.
cible.data = { profs: { [uid]: couple.donnees || {} } };

// ------------------------------------------------------------------
// RAPPORT
// ------------------------------------------------------------------
const nbGroupes = Object.keys(cible.grants).length;
console.log('\n── Ce que produira l’import ─────────────────────────────');
console.log(`  owners : ${Object.keys(cible.owners).length} fiche(s) (sans rne/codeProf)`);
console.log(`  grants : ${nbGroupes} compte(s) de groupe rattaché(s) à ${uid}`);
if (grantsEcartes.length) {
    console.log(`  grants écartés : ${grantsEcartes.length} (${grantsEcartes.join(', ')})`);
    console.log('     → les iPads concernés devront être re-jumelés.');
}
console.log(`  data   : data/profs/${uid} (${Object.keys(couple.donnees || {}).length} nœud(s))`);
console.log(`  supprimés à l’import : etablissements (${Object.keys(etabs).length} RNE), claims`);

const texte = JSON.stringify(cible, null, 2);

if (!fichierSortie) {
    console.log('\nSimulation : aucun fichier écrit. Pour produire le JSON à importer :');
    console.log(`  node tools/migrer-chemin-a.mjs "${args[0]}" --ecrire migration-chemin-a.json`);
    console.log('\nPuis, dans la console Firebase : Realtime Database → Données → ⋮ → Importer un JSON (racine).\n');
    process.exit(0);
}

const sortie = path.resolve(fichierSortie);
if (fs.existsSync(sortie)) {
    let dejaMigre = false;
    try { dejaMigre = !!JSON.parse(fs.readFileSync(sortie, 'utf8')).data; } catch (e) { /* illisible : on écrase */ }
    if (dejaMigre) {
        echouer(`« ${sortie} » existe déjà et contient une migration. Supprime-le ou choisis un autre nom.`);
    }
}
fs.writeFileSync(sortie, texte, 'utf8');
console.log(`\n✔ Écrit : ${sortie}  (${(texte.length / 1024).toFixed(1)} Ko)`);
console.log('\nImport : console Firebase → Realtime Database → Données → ⋮ → Importer un JSON (racine).');
console.log('Ensuite : publier database.rules.json, puis re-jumeler les iPads.\n');
