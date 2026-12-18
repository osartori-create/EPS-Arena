// tests/cross-training-config.test.js
// Vérifie la maquette par défaut du module « Cross Training » :
// trois rôles, neuf mouvements × 4 niveaux, barèmes complets, vidéos en URL
// complète (régression du bug « IDs bruts »).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    construireConfigContratsDefaut,
    normaliserConfigContrats,
    BAREME_REPS, BAREME_TEMPS, BAREME_NIVEAUX, BAREME_NOREP,
    PALIERS_JUGE, PALIERS_PREPA, vignetteMouvement
} from '../src/js/modules/cross-training/cross-training-config.js';

const cfg = construireConfigContratsDefaut();

test('trois rôles actifs : athlète, juge, préparateur', () => {
    assert.deepEqual(cfg.roles.map(r => r.id), ['athlete', 'juge', 'preparateur']);
    cfg.roles.forEach(r => assert.equal(r.actif, true));
});

test('neuf mouvements, tous en mode « niveau », 4 niveaux chacun', () => {
    const athlete = cfg.roles.find(r => r.id === 'athlete');
    assert.equal(athlete.contrats.length, 9);
    athlete.contrats.forEach(m => {
        assert.equal(m.mode, 'niveau');
        assert.equal(m.niveaux.length, 4, `${m.id} doit avoir 4 niveaux`);
    });
});

test('Burpees est présent (9e mouvement)', () => {
    const athlete = cfg.roles.find(r => r.id === 'athlete');
    assert.ok(athlete.contrats.some(m => m.id === 'burpees'));
});

test('chaque vidéo est une URL YouTube complète', () => {
    const athlete = cfg.roles.find(r => r.id === 'athlete');
    athlete.contrats.forEach(m => {
        m.niveaux.forEach(n => {
            n.videos.forEach(v => assert.match(v, /^https:\/\/www\.youtube\.com\/watch\?v=/));
        });
    });
});

test('les 6 barèmes sont présents', () => {
    assert.equal(BAREME_REPS.length, 12);
    assert.equal(BAREME_TEMPS.length, 12);
    assert.equal(BAREME_NIVEAUX.length, 12);
    assert.equal(BAREME_NOREP.length, 12);
    assert.equal(PALIERS_JUGE.length, 4);
    assert.equal(PALIERS_PREPA.length, 4);
});

test('juge et préparateur : 4 paliers chacun', () => {
    ['juge', 'preparateur'].forEach(roleId => {
        const role = cfg.roles.find(r => r.id === roleId);
        assert.equal(role.contrats.length, 1);
        assert.equal(role.contrats[0].niveaux.length, 4);
    });
});

test('les 9 mouvements ont une vignette et son fichier existe', () => {
    const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const athlete = cfg.roles.find(r => r.id === 'athlete');

    athlete.contrats.forEach(m => {
        assert.equal(m.vignette, vignetteMouvement(m.id),
            `${m.id} : vignette attendue assets/cross-training/vignettes/<id>.jpg`);
        assert.match(m.vignette, /^assets\/cross-training\/vignettes\/[a-z0-9-]+\.jpg$/);

        const fichier = path.join(racine, m.vignette);
        assert.ok(fs.existsSync(fichier), `vignette absente : ${fichier}`);
        assert.ok(fs.statSync(fichier).size > 0, `vignette vide : ${fichier}`);
    });

    // Une vignette par mouvement, toutes distinctes.
    const chemins = athlete.contrats.map(m => m.vignette);
    assert.equal(new Set(chemins).size, 9);
});

test('normaliserConfigContrats complète la vignette absente sans écraser un chemin choisi', () => {
    const ancienne = construireConfigContratsDefaut();
    const athlete = ancienne.roles.find(r => r.id === 'athlete');
    // Config transmise avant les vignettes : champ absent pour tous…
    athlete.contrats.forEach(c => { delete c.vignette; });
    // …sauf un mouvement dont le professeur a volontairement vidé le chemin.
    athlete.contrats[1].vignette = '';

    const normalisee = normaliserConfigContrats(ancienne);
    const athleteNorm = normalisee.roles.find(r => r.id === 'athlete');

    const jj = athleteNorm.contrats.find(c => c.id === 'jumping-jack');
    assert.equal(jj.vignette, 'assets/cross-training/vignettes/jumping-jack.jpg');
    const mc = athleteNorm.contrats.find(c => c.id === 'mountain-climber');
    assert.equal(mc.vignette, '', 'un chemin vidé à la main reste vide');

    athleteNorm.contrats.forEach(c => {
        assert.equal(typeof c.vignette, 'string');
        if (c.id !== 'mountain-climber') assert.equal(c.vignette, vignetteMouvement(c.id));
    });
});

test('plus aucune émoticône dans la maquette (les vignettes les remplacent)', () => {
    cfg.roles.forEach(r => {
        assert.equal(r.emoji, undefined, `le rôle ${r.id} ne porte plus d'émoticône`);
        (r.contrats || []).forEach(c => {
            assert.equal(c.emoji, undefined, `${c.id} ne porte plus d'émoticône`);
        });
    });
});

test('normaliserConfigContrats purge les émoticônes héritées des anciennes configs', () => {
    const ancienne = construireConfigContratsDefaut();
    ancienne.roles.forEach(r => {
        r.emoji = '🎯';
        (r.contrats || []).forEach(c => { c.emoji = '⭐'; });
    });

    const normalisee = normaliserConfigContrats(ancienne);
    normalisee.roles.forEach(r => {
        assert.equal('emoji' in r, false, `rôle ${r.id} : champ emoji retiré`);
        (r.contrats || []).forEach(c => {
            assert.equal('emoji' in c, false, `${c.id} : champ emoji retiré`);
        });
    });
});

test('normaliserConfigContrats complète les mouvements et niveaux manquants', () => {
    const ancienne = construireConfigContratsDefaut();
    const athlete = ancienne.roles.find(r => r.id === 'athlete');
    // Simule une config transmise avant l'ajout du Burpees et des N4.
    athlete.contrats = athlete.contrats.filter(c => c.id !== 'burpees');
    const jj = athlete.contrats.find(c => c.id === 'jumping-jack');
    jj.niveaux = jj.niveaux.filter(n => n.rang !== 4);

    const normalisee = normaliserConfigContrats(ancienne);
    const athleteNorm = normalisee.roles.find(r => r.id === 'athlete');

    assert.equal(athleteNorm.contrats.length, 9);
    assert.ok(athleteNorm.contrats.some(c => c.id === 'burpees'));
    const jjNorm = athleteNorm.contrats.find(c => c.id === 'jumping-jack');
    assert.equal(jjNorm.niveaux.length, 4);
});
