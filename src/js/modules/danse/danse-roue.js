// src/js/modules/danse/danse-roue.js
// Mise en scène du tirage de la phrase d'un groupe :
//   1. la « Roue du destin » (canvas) tourne d'un geste du doigt et s'arrête
//      sur une des cartes du groupe ;
//   2. feux d'artifice (canvas plein écran) + fanfare ;
//   3. révélation progressive des cartes (une par une) avec leurs 5 contraintes.
// Aucun asset externe : tout est dessiné et synthétisé à la volée.

import { COULEUR_VITESSE, COULEUR_VITESSE_DEFAUT } from './danse-config.js';
import { lignesCarte, libelleCarte, libelleCode, texteSurFond, STYLE_BADGE_CODE } from './danse-core.js';

const TAILLE_CANVAS = 640;

function echapper(txt) {
    return String(txt ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function couleurCarte(carte) {
    return COULEUR_VITESSE[carte?.qualites?.vitesse] || COULEUR_VITESSE_DEFAUT;
}

function dessinerRoue(ctx, taille, cartes, rotation) {
    const centre = taille / 2;
    const rayon = centre - 12;
    const anglePar = (Math.PI * 2) / cartes.length;

    ctx.clearRect(0, 0, taille, taille);

    cartes.forEach((carte, i) => {
        const debut = rotation + i * anglePar;
        const fin = debut + anglePar;

        ctx.beginPath();
        ctx.moveTo(centre, centre);
        ctx.arc(centre, centre, rayon, debut, fin);
        ctx.closePath();
        ctx.fillStyle = couleurCarte(carte);
        ctx.fill();
        ctx.strokeStyle = 'rgba(15,23,42,0.55)';
        ctx.lineWidth = cartes.length > 12 ? 1 : 2;
        ctx.stroke();

        // Lettre de la carte (A…AD), lisible depuis le bord : le texte prend la
        // couleur qui contraste avec SON secteur (pas une couleur figée).
        ctx.save();
        ctx.translate(centre, centre);
        ctx.rotate(debut + anglePar / 2);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = texteSurFond(couleurCarte(carte));
        const tailleTexte = Math.round(taille * (cartes.length > 16 ? 0.024 : 0.030));
        ctx.font = `bold ${tailleTexte}px system-ui, sans-serif`;
        ctx.fillText(libelleCarte(carte), rayon - 12, 0);
        if (cartes.length <= 12) {
            ctx.font = `bold ${Math.round(tailleTexte * 0.62)}px system-ui, sans-serif`;
            ctx.fillText(carte.qualites.vitesse, rayon - 12, tailleTexte * 0.95);
        }
        ctx.restore();
    });

    // Moyeu
    ctx.beginPath();
    ctx.arc(centre, centre, rayon * 0.17, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `bold ${Math.round(taille * 0.034)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PHRASE', centre, centre);
}

function dessinerPointeur(ctx, taille) {
    const centre = taille / 2;
    ctx.beginPath();
    ctx.moveTo(centre - 16, 8);
    ctx.lineTo(centre + 16, 8);
    ctx.lineTo(centre, 56);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.stroke();
}

// Ramène un écart d'angle dans ]-π, π].
function normaliserAngle(angle) {
    let a = angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
}

// Bloc d'une carte révélée : ses 5 contraintes, couleur de sa famille de vitesse.
// `code` = numéro personnel du danseur à qui la carte appartient : le groupe
// voit immédiatement « qui a quelle carte » (jamais un nombre nu).
function blocCarte(carte, code = '') {
    const lignes = lignesCarte(carte);
    const couleur = couleurCarte(carte);
    return `
        <div class="danse-pop bg-slate-900/95 border-2 rounded-2xl p-2" style="border-color:${couleur}">
            <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2 py-0.5 rounded-lg font-black text-sm" style="background:${couleur}; color:${texteSurFond(couleur)}">${echapper(libelleCarte(carte))}</span>
                ${code ? `<span class="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-black tabular-nums" style="${STYLE_BADGE_CODE}">${echapper(libelleCode(code))}</span>` : ''}
                <span class="text-[11px] font-black text-slate-300 uppercase">${echapper(carte.qualites.vitesse)} • ${echapper(carte.qualites.energie)}</span>
            </div>
            <div class="mt-1 space-y-0.5">
                ${lignes.map(l => `
                    <div class="flex gap-1 text-[11px] leading-tight">
                        <span class="text-slate-500 font-bold shrink-0">${l.n}.</span>
                        <span class="text-slate-400 font-bold shrink-0">${echapper(l.titre)} :</span>
                        <span class="text-slate-100 font-bold">${echapper(l.texte)}</span>
                    </div>`).join('')}
            </div>
        </div>`;
}


// Clé stable d'une carte. Une carte sur mesure est un objet RECRÉÉ à chaque
// `resoudreCarte()` : l'identité de référence ne suffit donc pas à reconnaître
// « la même carte » entre deux appels (la roue perdait la carte d'un groupe
// composé de cartes sur mesure).
function cleCarte(carte) {
    if (!carte) return '';
    if (!carte.perso) return `n:${carte.n}`;
    return `p:${JSON.stringify([
        carte.majuscule?.partie,
        carte.verbe?.label,
        carte.verbe?.par,
        carte.qualites?.vitesse,
        carte.qualites?.energie,
        carte.espace?.direction,
        carte.espace?.forme,
        carte.pointFinal
    ])}`;
}

/**
 * Ouvre la roue du destin et révèle les cartes du groupe.
 * @param {Object} opts
 * @param {Array} opts.cartes - secteurs de la roue (objets CARTES_PHRASE)
 * @param {Object|null} [opts.carteCible] - carte sur laquelle s'arrêter
 * @param {Array} [opts.cartesRevelees] - cartes révélées après le tirage
 * @param {Array} [opts.paires] - [{ code, carte }] pour afficher « qui a quelle carte »
 * @param {string} [opts.titre]
 * @param {string} [opts.sousTitre]
 * @param {Function} [opts.onTermine] - callback({ carte, cartes })
 * @returns {{ fermer: Function }|null}
 */
export function ouvrirRoueDuDestin(opts = {}) {
    if (typeof document === 'undefined') return null;

    const cartes = [];
    const cles = new Set();
    const ajouterCarte = (c) => {
        if (!c) return;
        const cle = cleCarte(c);
        if (cles.has(cle)) return;
        cles.add(cle);
        cartes.push(c);
    };
    (opts.cartes || []).forEach(ajouterCarte);
    (opts.cartesRevelees || []).forEach(ajouterCarte);
    if (!cartes.length) {
        if (typeof opts.onTermine === 'function') opts.onTermine(null);
        return null;
    }

    const onTermine = typeof opts.onTermine === 'function' ? opts.onTermine : () => {};
    // Toujours une carte RÉELLEMENT présente dans les secteurs (comparaison par
    // clé, pas par référence : les cartes sur mesure sont recréées).
    const cleCible = opts.carteCible ? cleCarte(opts.carteCible) : '';
    const cible = cartes.find(c => cleCarte(c) === cleCible) || cartes[0];
    const revelees = (opts.cartesRevelees || []).filter(c => c && cles.has(cleCarte(c)));
    const finales = revelees.length ? revelees : [cible];
    // Code du danseur propriétaire de chaque carte révélée (facultatif).
    const codesParCarte = new Map();
    (opts.paires || []).forEach(p => {
        if (p && p.carte) codesParCarte.set(cleCarte(p.carte), p.code || '');
    });

    const overlay = document.createElement('div');
    overlay.id = 'danse-roue-overlay';
    overlay.className = 'fixed inset-0 z-[70] bg-slate-900 flex flex-col items-center justify-center gap-3 p-4 overflow-y-auto';
    overlay.innerHTML = `
        <style>
            @keyframes danse-pop {
                from { transform: scale(0.86); opacity: 0; }
                to   { transform: scale(1); opacity: 1; }
            }
            .danse-pop { animation: danse-pop 0.32s ease-out both; }
        </style>
        <div class="text-center">
            <h2 class="text-xl sm:text-2xl font-black text-white uppercase tracking-wide">🎡 ${echapper(opts.titre || 'La roue du destin')}</h2>
            <p class="text-xs sm:text-sm text-slate-400 font-bold">${echapper(opts.sousTitre || 'Glisse la roue du doigt : elle s\'arrête toute seule')}</p>
        </div>
        <canvas id="danse-roue-canvas" width="${TAILLE_CANVAS}" height="${TAILLE_CANVAS}"
                style="touch-action:none;"
                class="w-[min(72vw,340px)] h-auto select-none touch-none cursor-grab active:cursor-grabbing"></canvas>
        <div id="danse-revele" class="w-full max-w-2xl space-y-2 hidden"></div>
        <button id="danse-roue-btn"
                class="bg-emerald-600 px-8 py-3 rounded-2xl font-black text-base text-white border-2 border-emerald-400 active:scale-95">
            🎡 Tourner la roue
        </button>`;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector('#danse-roue-canvas');
    const ctx = canvas.getContext('2d');
    const btn = overlay.querySelector('#danse-roue-btn');
    const panneau = overlay.querySelector('#danse-revele');
    const taille = canvas.width;

    let rotation = 0;
    let enCours = false;
    let pointeur = null;

    function redessiner() {
        dessinerRoue(ctx, taille, cartes, rotation);
        dessinerPointeur(ctx, taille);
    }
    redessiner();

    function angleDepuisEvenement(ev) {
        const rect = canvas.getBoundingClientRect();
        const x = (ev.clientX - rect.left) * (taille / rect.width);
        const y = (ev.clientY - rect.top) * (taille / rect.height);
        return Math.atan2(y - taille / 2, x - taille / 2);
    }

    canvas.addEventListener('pointerdown', (ev) => {
        if (enCours) return;
        canvas.setPointerCapture?.(ev.pointerId);
        pointeur = {
            id: ev.pointerId,
            dernier: angleDepuisEvenement(ev),
            deplacement: 0,
            t0: performance.now()
        };
        ev.preventDefault();
    });

    canvas.addEventListener('pointermove', (ev) => {
        if (!pointeur || pointeur.id !== ev.pointerId) return;
        const angle = angleDepuisEvenement(ev);
        const delta = normaliserAngle(angle - pointeur.dernier);
        rotation += delta;
        pointeur.deplacement += Math.abs(delta);
        pointeur.dernier = angle;
        redessiner();
        ev.preventDefault();
    });

    function relacherPointeur(ev) {
        if (!pointeur || (ev && pointeur.id !== ev.pointerId)) return;
        const duree = Math.max(performance.now() - pointeur.t0, 1);
        const vitesse = pointeur.deplacement / duree; // rad/ms
        const geste = pointeur.deplacement;
        pointeur = null;
        if (enCours) return;
        // Un simple appui (sans glissement) déclenche aussi le tirage.
        tourner(geste < 0.12 ? 0.35 : vitesse);
    }

    canvas.addEventListener('pointerup', relacherPointeur);
    canvas.addEventListener('pointercancel', (ev) => { pointeur = null; });
    canvas.addEventListener('pointerleave', (ev) => { if (pointeur && ev.buttons === 0) relacherPointeur(ev); });

    /**
     * Lance la roue. `vitesse` (rad/ms) vient du geste de l'élève : plus le
     * lancer est rapide, plus la roue fait de tours.
     */
    function tourner(vitesse = 0) {
        if (enCours) return;
        enCours = true;
        btn.disabled = true;
        btn.classList.add('opacity-40');

        const anglePar = (Math.PI * 2) / cartes.length;
        const index = Math.max(0, cartes.indexOf(cible));
        // Le pointeur est en haut du canvas : -π/2.
        const jitter = (Math.random() - 0.5) * anglePar * 0.55;
        const angleCible = -Math.PI / 2 - (index + 0.5) * anglePar + jitter;

        const tours = Math.min(12, Math.max(3, Math.round(3 + vitesse * 900)));
        const depart = rotation;
        // On vise le premier angle ≥ depart + 2π·tours qui place la cible sous le pointeur.
        const toursMin = Math.ceil((depart + Math.PI * 2 * tours - angleCible) / (Math.PI * 2));
        const arrivee = angleCible + Math.PI * 2 * Math.max(toursMin, 1);
        const duree = Math.min(4200, Math.max(2400, 1500 + tours * 240));
        const t0 = performance.now();

        jouerRoulement(duree);

        const anim = (maintenant) => {
            const t = Math.min(1, (maintenant - t0) / duree);
            const ease = 1 - Math.pow(1 - t, 3);
            rotation = depart + (arrivee - depart) * ease;
            redessiner();
            if (t < 1) {
                requestAnimationFrame(anim);
            } else {
                rotation = arrivee;
                redessiner();
                reveler();
            }
        };
        requestAnimationFrame(anim);
    }

    // Révélation : feux + fanfare, puis les cartes apparaissent une par une.
    function reveler() {
        lancerFeuxArtifice({ duree: 2400 + finales.length * 300, couleur: couleurCarte(cible) });
        jouerFanfare();

        overlay.classList.remove('justify-center');
        overlay.classList.add('justify-start');
        canvas.classList.add('hidden');
        btn.classList.add('hidden');
        panneau.classList.remove('hidden');

        panneau.innerHTML = `
            <div class="text-center">
                <div class="text-[11px] font-black uppercase text-slate-400 tracking-wide">🎴 La phrase de notre groupe</div>
                <div class="text-lg font-black text-white">${finales.length} carte${finales.length > 1 ? 's' : ''}</div>
            </div>
            <div id="danse-revele-badges" class="flex flex-wrap justify-center gap-2"></div>
            <div id="danse-revele-cartes" class="max-h-[46vh] overflow-y-auto space-y-2 pr-1"></div>
            <button id="danse-revele-btn"
                    class="w-full bg-emerald-600 py-3 rounded-2xl font-black text-base text-white border-2 border-emerald-400 active:scale-95 opacity-0 pointer-events-none">
                ✅ C'est parti
            </button>`;

        const zoneBadges = panneau.querySelector('#danse-revele-badges');
        const zoneCartes = panneau.querySelector('#danse-revele-cartes');
        const bouton = panneau.querySelector('#danse-revele-btn');
        let restantes = finales.length;

        finales.forEach((carte, i) => {
            setTimeout(() => {
                const badge = document.createElement('span');
                const couleur = couleurCarte(carte);
                badge.className = 'danse-pop px-3 py-1 rounded-xl font-black text-sm';
                badge.style.background = couleur;
                badge.style.color = texteSurFond(couleur);
                badge.textContent = libelleCarte(carte);
                zoneBadges.appendChild(badge);

                zoneCartes.insertAdjacentHTML('beforeend', blocCarte(carte, codesParCarte.get(cleCarte(carte)) || ''));
                jouerTic();
                zoneCartes.scrollTop = zoneCartes.scrollHeight;

                restantes--;
                if (restantes === 0) {
                    bouton.classList.remove('opacity-0', 'pointer-events-none');
                    bouton.focus();
                }
            }, 260 + i * 300);
        });

        bouton.onclick = () => {
            overlay.remove();
            onTermine({ carte: cible, cartes: finales.slice() });
        };
    }

    btn.onclick = () => tourner(0.35);
    return { fermer: () => overlay.remove() };
}

// ============================================================
// FEUX D'ARTIFICE (canvas plein écran, jetable)
// ============================================================
const PALETTE_FEUX = ['#fbbf24', '#f472b6', '#34d399', '#60a5fa', '#ffffff', '#f97316'];

/**
 * Lance une salve de feux d'artifice puis supprime le canvas.
 * @param {Object} [opts]
 * @param {number} [opts.duree=2500] - durée de la salve (ms)
 * @param {string} [opts.couleur] - couleur dominante (celle du contrat)
 */
export function lancerFeuxArtifice(opts = {}) {
    if (typeof document === 'undefined') return;
    const duree = opts.duree ?? 2500;
    const dominante = opts.couleur || '#38bdf8';

    const canvas = document.createElement('canvas');
    canvas.id = 'danse-feux-artifice';
    canvas.className = 'fixed inset-0 z-[75] pointer-events-none';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    const redimensionner = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    };
    redimensionner();
    window.addEventListener('resize', redimensionner);

    const particules = [];
    const teintes = [dominante, ...PALETTE_FEUX];

    function explosion(x, y) {
        const teinte = teintes[Math.floor(Math.random() * teintes.length)];
        const nb = 55 + Math.floor(Math.random() * 35);
        for (let i = 0; i < nb; i++) {
            const angle = Math.random() * Math.PI * 2;
            const vitesse = 1.4 + Math.random() * 4.6;
            particules.push({
                x, y,
                vx: Math.cos(angle) * vitesse,
                vy: Math.sin(angle) * vitesse,
                vie: 1,
                teinte,
                taille: 2 + Math.random() * 2.4
            });
        }
    }

    const t0 = performance.now();
    const fin = t0 + duree;
    let prochaine = t0;

    function boucle(maintenant) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'lighter';

        if (maintenant < fin && maintenant >= prochaine) {
            explosion(
                canvas.width * (0.2 + Math.random() * 0.6),
                canvas.height * (0.15 + Math.random() * 0.45)
            );
            prochaine = maintenant + 260;
        }

        for (let i = particules.length - 1; i >= 0; i--) {
            const p = particules[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.045;
            p.vx *= 0.992;
            p.vie -= 0.011;
            if (p.vie <= 0) { particules.splice(i, 1); continue; }
            ctx.globalAlpha = Math.max(0, p.vie);
            ctx.fillStyle = p.teinte;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.taille * p.vie, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (maintenant < fin || particules.length) {
            requestAnimationFrame(boucle);
        } else {
            window.removeEventListener('resize', redimensionner);
            canvas.remove();
        }
    }
    requestAnimationFrame(boucle);
}

// ============================================================
// FANFARE (Web Audio API — aucun fichier son)
// ============================================================
let contexteAudio = null;

function obtenirContexteAudio() {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
        if (!contexteAudio) contexteAudio = new Ctor();
        if (contexteAudio.state === 'suspended') contexteAudio.resume();
        return contexteAudio;
    } catch (err) {
        console.warn('[danse] Audio indisponible :', err);
        return null;
    }
}

function jouerNote(ctx, { freq, debut = 0, duree = 0.25, volume = 0.14, type = 'triangle' }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = ctx.currentTime + debut;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duree + 0.05);
}

/**
 * Fanfare de victoire (arpège do majeur + accord final).
 */
export function jouerFanfare() {
    const ctx = obtenirContexteAudio();
    if (!ctx) return;
    const arpege = [523.25, 659.25, 783.99, 1046.5];
    arpege.forEach((freq, i) => {
        jouerNote(ctx, { freq, debut: i * 0.13, duree: 0.3, volume: 0.16 });
        jouerNote(ctx, { freq: freq * 2, debut: i * 0.13, duree: 0.22, volume: 0.05, type: 'sine' });
    });
    arpege.forEach(freq => jouerNote(ctx, { freq, debut: 0.62, duree: 0.95, volume: 0.09 }));
    jouerNote(ctx, { freq: 130.81, debut: 0.62, duree: 0.6, volume: 0.12, type: 'sine' });
}

/**
 * Roulement de tambour qui ralentit pendant que la roue tourne.
 * @param {number} duree - durée du roulement (ms)
 */
export function jouerRoulement(duree = 3800) {
    const ctx = obtenirContexteAudio();
    if (!ctx) return;
    const limite = duree / 1000 - 0.06;
    let t = 0;
    let pas = 0.055;
    while (t < limite) {
        jouerNote(ctx, { freq: 1250, debut: t, duree: 0.035, volume: 0.045, type: 'square' });
        t += pas;
        pas = Math.min(0.3, pas * 1.06);
    }
}

export function fermerAudio() {
    if (!contexteAudio) return;
    try { contexteAudio.close(); } catch (err) { /* noop */ }
    contexteAudio = null;
}

/**
 * Petit « tic » de révélation (une carte apparaît).
 * Aucun fichier son : deux sinus très courts.
 */
export function jouerTic() {
    const ctx = obtenirContexteAudio();
    if (!ctx) return;
    jouerNote(ctx, { freq: 1180, duree: 0.06, volume: 0.05, type: 'sine' });
    jouerNote(ctx, { freq: 1760, debut: 0.03, duree: 0.07, volume: 0.03, type: 'sine' });
}
