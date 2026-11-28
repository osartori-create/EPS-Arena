// src/js/modules/danse/danse-tv.js
// TV « Distribution par couleurs » du module Danse.
// Affiche : la répartition des élèves par couleur de contrat atteint, le top des
// scores parlants et les groupes de la séance (procédé + cartes tirées).
// RGPD : les tentatives sont anonymes ; la résolution code -> nom est locale.

import { getExistingEleves } from '../../services/admin-service.js';
import { listenDanseConfig, listenDanseTentatives, listenDanseTirages } from './danse-firebase.js';
import { contratAtteint, libelleCarte, libelleCode, libellePlace, pairesCodeCarte, teinteSurFondSombre, texteSurFond } from './danse-core.js';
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

const ORDRE_COULEURS = ['Jaune', 'Vert', 'Bleu', 'Rouge', 'Noir'];

// Point d'entrée utilisé par activities.js (conteneur de l'onglet TV).
export function renderDanseTVActive() {
    const classe = document.getElementById('selectClasse')?.value;
    const container = document.getElementById('tvGlobe');
    if (!container || !classe) return null;
    return renderDanseTV(container, classe);
}

export function renderDanseTV(container, classe) {
    if (!container || !classe) return null;

    container.innerHTML = '<p style="text-align:center; color:#94a3b8; margin-top:40px;">Chargement de la TV Danse…</p>';

    let config = {};
    let tentatives = {};
    let tirages = {};
    let charges = 0;

    const essayer = () => {
        if (charges >= 3) rendreTV(container, classe, config, tentatives, tirages);
    };

    const unsubConfig = listenDanseConfig(classe, (cfg) => { config = cfg || {}; charges++; essayer(); });
    const unsubTentatives = listenDanseTentatives(classe, (evs) => { tentatives = evs || {}; charges++; essayer(); });
    const unsubTirages = listenDanseTirages(classe, (t) => { tirages = t || {}; charges++; essayer(); });

    return () => {
        try { unsubConfig && unsubConfig(); } catch (e) { /* noop */ }
        try { unsubTentatives && unsubTentatives(); } catch (e) { /* noop */ }
        try { unsubTirages && unsubTirages(); } catch (e) { /* noop */ }
    };
}

function compterParCouleur(lignes, contrats) {
    const compteurs = {};
    ORDRE_COULEURS.forEach(c => { compteurs[c] = 0; });
    lignes.forEach(l => {
        const label = l.badge?.contrat?.label || 'Aucun';
        compteurs[label] = (compteurs[label] || 0) + 1;
    });
    const ordonnes = {};
    ORDRE_COULEURS.forEach(c => { if (compteurs[c] !== undefined) ordonnes[c] = compteurs[c]; });
    return ordonnes;
}

function blocCouleurs(compteurs, contrats, total) {
    const maxCompteur = Math.max(1, ...Object.values(compteurs));
    return Object.entries(compteurs).map(([label, nb]) => {
        const contrat = contrats.find(c => c.label === label);
        const couleur = contrat?.couleur || '#334155';
        const pct = Math.round((nb / total) * 100);
        return `
            <div style="flex:1; min-width:110px; text-align:center;">
                <div style="font-size:36px; font-weight:900; color:${teinteSurFondSombre(couleur)};">${nb}</div>
                <div style="font-size:12px; font-weight:800; color:#cbd5e1; text-transform:uppercase;">${echapper(label)}</div>
                <div style="height:8px; background:#1e293b; border-radius:99px; margin-top:6px; overflow:hidden;">
                    <div style="height:100%; width:${Math.round((nb / maxCompteur) * 100)}%; background:${couleur};"></div>
                </div>
                <div style="font-size:10px; color:#64748b; margin-top:4px;">${pct} %</div>
            </div>`;
    }).join('');
}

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
                <span style="font-size:10px; font-weight:700; color:#e2e8f0; white-space:nowrap;">${echapper(libelleCode(p.code))}</span>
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

function rendreTV(container, classe, config, tentatives, tirages) {
    const contrats = contratsDanseurDe(config);
    if (!contrats.length) {
        container.innerHTML = '<p style="text-align:center; color:#94a3b8; margin-top:40px;">Configuration danse non transmise.</p>';
        return;
    }
    const eleves = getExistingEleves(classe);
    const parCode = indexerParCode(tentatives);
    const tiragesNorm = normaliserTirages(tirages);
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
        const badge = contratAtteint(tentativesBadge(evs, config), contrats);
        const valides = evs.filter(x => x && x.valide && Number.isFinite(Number(x.scoreParlant)));
        const meilleur = valides.length
            ? valides.reduce((a, b) => (Number(b.scoreParlant) > Number(a.scoreParlant) ? b : a))
            : null;
        return { eleve: e, badge, score: meilleur ? Number(meilleur.scoreParlant) : 0 };
    });

    const compteurs = compterParCouleur(lignes, contrats);
    const total = lignes.length || 1;
    const top = lignes.slice()
        .sort((a, b) => b.score - a.score)
        .filter(l => l.score > 0)
        .slice(0, 8);
    const groupes = Object.values(tiragesNorm.groupes || {});

    container.innerHTML = `
        <div style="padding:16px; font-family:system-ui,sans-serif;">
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:14px;">
                <h2 style="font-size:26px; font-weight:900; color:#38bdf8; text-transform:uppercase;">${EMOJI_DANSE} Danse — La Phrase</h2>
                <span style="font-size:13px; color:#94a3b8; font-weight:700;">${echapper(config.sequence || 'Séquence danse')} · séance ${config.seance || 1}</span>
            </div>
            <div style="background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:14px; margin-bottom:12px;">
                <div style="font-size:12px; font-weight:900; color:#94a3b8; text-transform:uppercase; margin-bottom:10px;">Distribution par couleurs de contrat</div>
                <div style="display:flex; gap:14px; flex-wrap:wrap;">${blocCouleurs(compteurs, contrats, total)}</div>
            </div>
            <div style="display:grid; grid-template-columns:1.2fr 1fr; gap:12px;">
                <div style="background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:14px;">
                    <div style="font-size:12px; font-weight:900; color:#94a3b8; text-transform:uppercase; margin-bottom:8px;">🏅 Top scores parlants</div>
                    <div style="display:flex; flex-direction:column; gap:6px;">${blocTop(top)}</div>
                </div>
                <div style="background:#0f172a; border:1px solid #1e293b; border-radius:16px; padding:14px;">
                    <div style="font-size:12px; font-weight:900; color:#94a3b8; text-transform:uppercase; margin-bottom:8px;">👥 Groupes de la séance</div>
                    <div style="display:flex; flex-direction:column; gap:6px;">${blocGroupes(groupes, eleveParCode)}</div>
                </div>
            </div>
        </div>`;
}
