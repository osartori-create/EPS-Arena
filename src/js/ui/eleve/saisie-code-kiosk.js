// src/js/ui/eleve/saisie-code-kiosk.js
// Composant partagé : pavé numérique de saisie d'un code personnel (codeAutoEval).
// Calqué sur le kiosque « Suivi des réalisations » (escalade-voies-kiosk.js).
// ⚠️ RGPD : on ne manipule ici que des chiffres, jamais de nom d'élève.

/**
 * Affiche un pavé numérique de saisie de code dans `container`.
 *
 * @param {HTMLElement} container - conteneur d'accueil (ex: #relais-module, #code-list)
 * @param {Object} opts
 * @param {string} [opts.titre='Entre ton code personnel']
 * @param {string} [opts.sousTitre='']           - texte d'aide sous le titre
 * @param {string} [opts.emoji='🔢']              - pictogramme affiché en tête
 * @param {number} [opts.maxLength=4]             - nombre maximum de chiffres
 * @param {string} [opts.prefixe='pave']          - préfixe des id DOM (unicité par module)
 * @param {string} [opts.headerHtml='']           - HTML inséré AVANT la carte (bandeau, retour…)
 * @param {string} [opts.erreur='']               - message d'erreur affiché en rouge
 * @param {Function} opts.onValider               - reçoit le code saisi au clic sur OK
 * @param {Function} [opts.onQuitter=null]        - si fourni, ajoute un bouton « Quitter »
 * @param {string} [opts.labelQuitter='← Quitter']
 */
export function afficherPaveCode(container, opts = {}) {
    if (!container) return;

    const {
        titre = 'Entre ton code personnel',
        sousTitre = '',
        emoji = '🔢',
        maxLength = 4,
        prefixe = 'pave',
        headerHtml = '',
        erreur = '',
        onValider = () => {},
        onQuitter = null,
        labelQuitter = '← Quitter'
    } = opts;

    const displayId = `${prefixe}-code-display`;
    const keypadId = `${prefixe}-keypad`;
    const quitterFnName = `${prefixe}PaveQuitter`;

    let numero = '';

    container.innerHTML = `
        ${headerHtml}
        <div class="bg-slate-800 p-5 rounded-2xl border border-slate-700 text-center">
            <div class="text-4xl mb-2">${emoji}</div>
            <h2 class="text-xl font-black text-white mb-1">${titre}</h2>
            ${sousTitre ? `<p class="text-sm text-slate-400 mb-2">${sousTitre}</p>` : ''}
            ${erreur ? `<p class="text-sm text-red-400 font-bold mb-2">${erreur}</p>` : ''}
            <div id="${displayId}"
                 class="bg-slate-950 border-2 border-slate-700 rounded-2xl h-16 flex items-center justify-center text-4xl font-black tracking-[0.4em] text-emerald-400 mb-4"></div>
            <div id="${keypadId}" class="grid grid-cols-3 gap-3 max-w-xs mx-auto"></div>
            ${onQuitter ? `<button onclick="window.${quitterFnName}()"
                                  class="mt-5 w-full bg-slate-700 py-3 rounded-2xl font-black text-sm text-white active:scale-95">
                              ${labelQuitter}
                          </button>` : ''}
        </div>
    `;

    const display = document.getElementById(displayId);
    const keypad = document.getElementById(keypadId);
    if (!display || !keypad) return;

    const ajouterChiffre = (chiffre) => {
        if (numero.length >= maxLength) return;
        numero += String(chiffre);
        display.textContent = numero;
    };

    for (let i = 1; i <= 9; i++) {
        const btn = document.createElement('button');
        btn.className = 'bg-slate-700 hover:bg-slate-600 h-16 rounded-xl text-2xl font-black text-white active:scale-95 transition-transform';
        btn.textContent = String(i);
        btn.onclick = () => ajouterChiffre(i);
        keypad.appendChild(btn);
    }

    const effacer = document.createElement('button');
    effacer.className = 'bg-red-950 text-red-400 h-16 rounded-xl text-xs font-black uppercase border border-red-800 active:bg-red-800';
    effacer.textContent = 'Effacer';
    effacer.onclick = () => { numero = ''; display.textContent = ''; };
    keypad.appendChild(effacer);

    const zero = document.createElement('button');
    zero.className = 'bg-slate-700 hover:bg-slate-600 h-16 rounded-xl text-2xl font-black text-white active:scale-95 transition-transform';
    zero.textContent = '0';
    zero.onclick = () => ajouterChiffre(0);
    keypad.appendChild(zero);

    const ok = document.createElement('button');
    ok.className = 'bg-emerald-600 text-white h-16 rounded-xl text-xs font-black uppercase active:bg-emerald-700';
    ok.textContent = 'OK';
    ok.onclick = () => {
        if (!numero) return;
        onValider(numero);
    };
    keypad.appendChild(ok);

    if (onQuitter) {
        window[quitterFnName] = onQuitter;
    }
}
