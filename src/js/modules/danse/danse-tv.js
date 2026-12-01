// src/js/modules/danse/danse-tv.js
// TV « Mur des niveaux » du module Danse.
// Mise en page calquée sur la TV « Contrats » de l'escalade : une carte par
// couleur de la progression (Jaune → Noir), une barre par niveau de contrat, et
// les avatars des élèves (photos résolues en LOCAL) à l'intérieur de la barre.
// En second rideau : les groupes de la séance et le meilleur score parlant
// (indicateur secondaire — la progression officielle reste l'auto-évaluation).
// RGPD : auto-évaluations et tentatives sont anonymes ; la résolution
// code -> nom/photo ne quitte jamais l'appareil du professeur.

import { getExistingEleves, getPhotoUrl } from '../../services/admin-service.js';
import { listenDanseConfig, listenDanseTentatives, listenDanseTirages, listenDanseAutoevals } from './danse-firebase.js';
import {
    contratAtteint,
    libelleCarte,
    libelleCode,
    libellePlace,
    pairesCodeCarte,
    teinteSurFondSombre,
    texteSurFond,
    niveauOfficiel
} from './danse-core.js';
import { normaliserTirages } from './danse-tirages.js';
import { contratsDanseurDe, indexerParCode, tentativesBadge } from './danse-live.js';
import { EMOJI_DANSE, ORGANISATION_PAR_ID, COULEUR_VITESSE, COULEUR_VITESSE_DEFAUT } from './danse-config.js';

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Ordre de la progression : c'est celui des cartes de la TV, du plus
// accessible (Jaune) au plus exigeant (Noir).
const ORDRE_COULEURS = ['Jaune', 'Vert', 'Bleu', 'Rouge', 'Noir'];

// ============================================================
// PHOTOS (même technique que la TV « Contrats » escalade)
// ============================================================
// Cache des URL d'objet : chaque élève n'est résolu qu'une seule fois, même si
// la TV est relancée à chaque validation kiosk ou auto-évaluation.
const photoCache = new Map();

function photoDe(eleve) {
    if (!eleve || !eleve.id) return Promise.resolve(null);
    if (photoCache.has(eleve.id)) return Promise.resolve(photoCache.get(eleve.id));
    return Promise.resolve(getPhotoUrl(eleve.id))
        .then(url => { const v = url || null; photoCache.set(eleve.id, v); return v; })
        .catch(() => { photoCache.set(eleve.id, null); return null; });
}

// Avatar rond posé DANS la barre de couleur : l'anneau blanc garantit la
// lisibilité sur le noir comme sur le jaune.
function avatarHtml(eleve, url) {
    const nom = [eleve.prenom, eleve.nom].filter(Boolean).join(' ');
    const style = 'width:42px; height:42px; box-sizing:border-box; border-radius:50%; border:2px solid #fff; flex:0 0 auto;';
    if (url) {
        return `<img src="${echapper(url)}" alt="${echapper(nom)}" title="${echapper(nom)}" style="${style} object-fit:cover;">`;
    }
    return `<div title="${echapper(nom)}" style="${style} background:#334155; display:flex; align-items:center; justify-content:center; font-size:21px; color:#cbd5e1;">👤</div>`;
}

// ============================================================
// POINTS D'ENTRÉE
// ============================================================
// Point d'entrée utilisé par activities.js (conteneur de l'onglet TV).
export function renderDanseTVActive() {
    const classe = document.getElementById('selectClasse')?.value;
    const container = document.getElementById('tvGlobe');
    if (!container || !classe) return null;
    return renderDanseTV(container, classe);
}

export function renderDanseTV(container, classe) {
    if (!container || !classe) return null;

    // Mur plein écran : comme la TV Contrats escalade, la page défile
    // verticalement plutôt que d'être tronquée.
    container.style.backgroundColor = '#0f172a';
    container.style.overflowY = 'auto';
    container.style.overflowX = 'hidden';
    container.innerHTML = '<p style="text-align:center; color:#94a3b8; margin-top:40px;">Chargement de la TV Danse…</p>';

    let config = {};
    let tentatives = {};
    let tirages = {};
    let autoevals = {};
    let charges = 0;

    const essayer = () => {
        if (charges >= 4) {
            rendreTV(container, classe, config, tentatives, tirages, autoevals)
                .catch(err => console.error('[Danse TV] rendu impossible :', err));
        }
    };

    const unsubConfig = listenDanseConfig(classe, (cfg) => { config = cfg || {}; charges++; essayer(); });
    const unsubTentatives = listenDanseTentatives(classe, (evs) => { tentatives = evs || {}; charges++; essayer(); });
    const unsubTirages = listenDanseTirages(classe, (t) => { tirages = t || {}; charges++; essayer(); });
    const unsubAutoevals = listenDanseAutoevals(classe, (a) => { autoevals = a || {}; charges++; essayer(); });

    return () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubTentatives && unsubTentatives(); } catch (e) { /* noop */ }
        try { unsubTirages && unsubTirages(); } catch (e) { /* noop */ }
        try { unsubAutoevals && unsubAutoevals(); } catch (e) { /* noop */ }
    };
}

// ============================================================
// RÉPARTITION PAR COULEUR PUIS PAR NIVEAU
// ============================================================
function rangCouleur(label) {
    const i = ORDRE_COULEURS.indexOf(label);
    return i === -1 ? ORDRE_COULEURS.length : i;
}

// Une entrée par couleur de la progression, avec ses contrats dans l'ordre du
// catalogue : c'est la structure « une carte par famille » de la TV Contrats
// escalade (là-bas une carte par rôle, ici une carte par couleur).
function blocsCouleurs(contrats) {
    const blocs = [];
    (contrats || []).forEach(c => {
        let bloc = blocs.find(b => b.label === c.label);
        if (!bloc) {
            bloc = {
                label: c.label,
                couleur: c.couleur || '#64748b',
                emoji: c.emoji || '🎯',
                titre: c.titre || c.label,
                contrats: []
            };
            blocs.push(bloc);
        }
        bloc.contrats.push(c);
    });
    return blocs.sort((a, b) => rangCouleur(a.label) - rangCouleur(b.label));
}

// Barre « à la Contrats escalade » : libellé à gauche, barre colorée remplie
// des avatars des élèves, effectif + pourcentage à droite.
function barreNiveau({ label, couleur, eleves, photos, maxN, total, grise }) {
    const n = eleves.length;
    const largeur = Math.round((n / maxN) * 100);
    const pct = total > 0 ? Math.round((n / total) * 100) : 0;
    const avatars = eleves.map(e => avatarHtml(e, photos.get(e.id))).join('');
    const teinte = grise ? '#94a3b8' : teinteSurFondSombre(couleur);
    return `
        <div style="display:flex; align-items:center; gap:16px; margin:9px 0;">
            <div style="flex:0 0 92px; text-align:right; color:${teinte}; font-weight:900; font-size:22px;">${echapper(label)}</div>
            <div style="flex:1; min-width:0;">
                <div style="width:${largeur}%; min-width:${n > 0 ? 58 : 0}px; max-width:100%; min-height:56px; background:${couleur}; border:2px solid rgba(255,255,255,0.4); border-radius:12px; box-sizing:border-box; display:flex; flex-wrap:wrap; align-content:center; gap:6px; padding:6px 8px;">
                    ${avatars}
                </div>
            </div>
            <div style="flex:0 0 96px; color:#facc15; font-weight:900; font-size:26px;">${n} <span style="color:#94a3b8; font-size:16px; font-weight:700;">(${pct}%)</span></div>
        </div>`;
}

// Carte d'une couleur : titre (emoji + couleur + palier), puis une barre par
// niveau de contrat.
function carteCouleur(bloc, parNiveau, photos, maxN, total) {
    const barres = bloc.contrats.map((c, i) => barreNiveau({
        label: `N°${c.numero || (i + 1)}`,
        couleur: c.couleur || bloc.couleur,
        eleves: parNiveau[c.id] || [],
        photos, maxN, total, grise: false
    })).join('');

    return `
        <div style="background:#1e293b; border:2px solid #334155; border-radius:18px; padding:12px 20px 14px 20px; margin-bottom:14px; box-sizing:border-box;">
            <h2 style="color:${teinteSurFondSombre(bloc.couleur)}; font-size:1.35rem; font-weight:900; margin:0 0 4px 0;">${echapper(bloc.emoji)} ${echapper(bloc.label)} — ${echapper(bloc.titre)}</h2>
            ${barres}
        </div>`;
}

// ============================================================
// SECOND RIDEAU (score parlant secondaire + groupes de la séance)
// ============================================================
function blocTop(top) {
    if (!top.length) return '<p style="color:#64748b; font-size:13px;">Aucun score enregistré pour l\'instant.</p>';
    return top.map((l, i) => {
        const couleurBadge = l.badge?.couleur || '#334155';
        return `
        <div style="display:flex; align-items:center; gap:10px; padding:6px 10px; background:#1e293b; border-radius:10px;">
            <span style="font-size:14px; font-weight:900; color:#94a3b8; width:22px;">${i + 1}</span>
            <span style="flex:1; font-size:14px; font-weight:700; color:#f1f5f9;">${echapper(l.eleve.prenom)} ${echapper(l.eleve.nom).charAt(0)}.</span>
            <span style="font-size:18px; font-weight:900; color:#38bdf8;">${l.score}</span>
            <span style="font-size:10px; font-weight:900; color:${texteSurFond(couleurBadge)}; background:${couleurBadge}; padding:2px 8px; border-radius:99px;">
                ${echapper(l.badge ? `${l.badge.label}${l.badge.suffixe}` : '—')}
            </span>
        </div>`;
    }).join('');
}

// Groupes de la séance : une ligne par danseur (place · nom · code · carte).
// Sur un écran de projection, on nomme le danseur (prénom + initiale, résolu
// en local) et on étiquette toujours le code et la carte.
function blocGroupes(groupes, eleveParCode = {}) {
    if (!groupes.length) return '<p style="color:#64748b; font-size:13px;">Aucun groupe constitué.</p>';
    return groupes.map(g => {
        const procedure = ORGANISATION_PAR_ID[g.organisation];
        const lignes = pairesCodeCarte(g).map(p => {
            const eleve = eleveParCode[p.code];
            const nom = eleve
                ? `${eleve.prenom || ''} ${String(eleve.nom || '').charAt(0)}.`.trim()
                : '';
            const carte = p.carte;
            const couleur = carte ? (COULEUR_VITESSE[carte.qualites.vitesse] || COULEUR_VITESSE_DEFAUT) : '#475569';
            return `
            <div style="display:flex; align-items:center; gap:6px; padding:1px 0;">
                <span style="font-size:11px; font-weight:900; color:#94a3b8; width:20px;">${echapper(libellePlace(p.index))}</span>
                <span style="font-size:13px; font-weight:800; color:#f1f5f9; flex:1; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;">
                    ${nom ? echapper(nom) : '<span style="color:#64748b;">—</span>'}
                </span>
                <span style="font-size:10px; font-weight:700; color:#e2e8f0; white-space:nowrap; flex-shrink:0;">${echapper(libelleCode(p.code))}</span>
                <span style="color:#64748b; font-size:11px;">→</span>
                <span style="font-size:12px; font-weight:900; color:${texteSurFond(couleur)}; background:${couleur}; padding:1px 8px; border-radius:99px; white-space:nowrap;">
                    ${echapper(carte ? libelleCarte(carte) : '—')}${carte && carte.perso ? echapper(` · ${carte.verbe.label}`) : ''}
                </span>
            </div>`;
        }).join('');

        return `
        <div style="background:#1e293b; border-radius:10px; padding:8px 10px;">
            <div style="font-size:12px; font-weight:900; color:#f1f5f9;">${echapper(g.label || 'Groupe')}</div>
            ${lignes || '<div style="font-size:11px; color:#94a3b8;">Aucun danseur.</div>'}
            <div style="font-size:11px; color:#38bdf8; font-weight:800; margin-top:2px;">
                ${echapper(procedure ? procedure.nom : 'Solo')}
            </div>
        </div>`;
    }).join('');
}

// Jeton de rendu : un rendu asynchrone ancien (résolution des photos) ne doit
// jamais écraser un rendu plus récent déclenché par une validation kiosk.
let renderToken = 0;

async function rendreTV(container, classe, config, tentatives, tirages, autoevals) {
    const monToken = ++renderToken;

    const contrats = contratsDanseurDe(config);
    if (!contrats.length) {
        container.innerHTML = '<p style="text-align:center; color:#94a3b8; margin-top:40px;">Configuration danse non transmise.</p>';
        return;
    }
    const eleves = getExistingEleves(classe);
    if (!eleves.length) {
        container.innerHTML = '<p style="text-align:center; color:#94a3b8; margin-top:40px;">Aucun élève dans cette classe.</p>';
        return;
    }

    const parCode = indexerParCode(tentatives);
    const tiragesNorm = normaliserTirages(tirages);
    const seance = Math.max(1, parseInt(config.seance, 10) || 1);

    // Résolution code -> élève en local (jamais transmise) pour nommer les danseurs.
    const eleveParCode = {};
    eleves.forEach(e => {
        if (e.codeAutoEval !== undefined && e.codeAutoEval !== null) {
            eleveParCode[String(e.codeAutoEval)] = e;
        }
    });

    const lignes = eleves.map(e => {
        const code = (e.codeAutoEval !== undefined && e.codeAutoEval !== null) ? String(e.codeAutoEval) : null;
        const evs = code != null ? (parCode[code] || []) : [];
        // Niveau officiel = auto-évaluation ; le score du juge sert de repli.
        const badge = (code != null ? niveauOfficiel(autoevals, code, contrats) : null)
            || contratAtteint(tentativesBadge(evs, config), contrats);
        const valides = evs.filter(x => x && x.valide && Number.isFinite(Number(x.scoreParlant)));
        const meilleur = valides.length
            ? valides.reduce((a, b) => (Number(b.scoreParlant) > Number(a.scoreParlant) ? b : a))
            : null;
        return { eleve: e, badge, score: meilleur ? Number(meilleur.scoreParlant) : 0 };
    });

    // Un seau par contrat + les élèves qui n'ont encore rien déclaré.
    const parNiveau = {};
    contrats.forEach(c => { parNiveau[c.id] = []; });
    const sansNiveau = [];
    lignes.forEach(l => {
        const id = l.badge && l.badge.contrat ? l.badge.contrat.id : null;
        if (id && parNiveau[id]) parNiveau[id].push(l.eleve);
        else sansNiveau.push(l.eleve);
    });

    // Photos résolues UNE fois par élève (cache) avant de construire les barres.
    const photos = new Map();
    await Promise.all(eleves.map(async e => { photos.set(e.id, await photoDe(e)); }));
    if (monToken !== renderToken) return;

    const total = lignes.length || 1;
    const maxN = Math.max(1, ...contrats.map(c => (parNiveau[c.id] || []).length), sansNiveau.length);
    const nbAuto = lignes.filter(l => l.badge && l.badge.autoeval).length;
    const sections = blocsCouleurs(contrats)
        .map(b => carteCouleur(b, parNiveau, photos, maxN, total))
        .join('');

    const carteSansNiveau = `
        <div style="background:#1e293b; border:2px solid #334155; border-radius:18px; padding:12px 20px 14px 20px; margin-bottom:14px; box-sizing:border-box;">
            <h2 style="color:#94a3b8; font-size:1.35rem; font-weight:900; margin:0 0 4px 0;">🪞 Niveau non déclaré</h2>
            ${barreNiveau({ label: 'Aucun', couleur: '#475569', eleves: sansNiveau, photos, maxN, total, grise: true })}
        </div>`;

    const top = lignes.slice()
        .sort((a, b) => b.score - a.score)
        .filter(l => l.score > 0)
        .slice(0, 6);
    const groupes = Object.values(tiragesNorm.groupes || {});

    if (monToken !== renderToken) return;

    // Le mur est relancé à chaque validation : on conserve la position de
    // défilement pour que l'écran ne remonte pas sous les yeux des élèves.
    const defilement = container.scrollTop || 0;
    container.innerHTML = `
        <div style="padding:6px 2px 24px 2px; font-family:system-ui,sans-serif;">
            <h1 style="text-align:center; color:#3b82f6; font-size:2.4rem; font-weight:900; margin:0 0 6px 0;">${EMOJI_DANSE} Danse — répartition des niveaux</h1>
            <p style="text-align:center; color:#94a3b8; font-size:1.1rem; font-weight:700; margin:0 0 4px 0;">
                ${lignes.length} élève(s) · 🪞 ${nbAuto} auto-évaluation(s) · dernier niveau déclaré
            </p>
            <p style="text-align:center; color:#64748b; font-size:0.95rem; font-weight:700; margin:0 0 22px 0;">${echapper(config.sequence || 'Séquence danse')} · séance ${seance}</p>
            ${sections}
            ${carteSansNiveau}
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-top:18px;">
                <div style="background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:14px;">
                    <div style="font-size:12px; font-weight:900; color:#94a3b8; text-transform:uppercase; margin-bottom:8px;">🏅 Meilleur score parlant <span style="color:#64748b; text-transform:none; font-weight:700;">(indicateur secondaire)</span></div>
                    <div style="display:flex; flex-direction:column; gap:6px;">${blocTop(top)}</div>
                </div>
                <div style="background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:14px;">
                    <div style="font-size:12px; font-weight:900; color:#94a3b8; text-transform:uppercase; margin-bottom:8px;">👥 Groupes de la séance</div>
                    <div style="display:flex; flex-direction:column; gap:6px;">${blocGroupes(groupes, eleveParCode)}</div>
                </div>
            </div>
        </div>`;

    container.scrollTop = defilement;
}
