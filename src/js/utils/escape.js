// src/js/utils/escape.js
// Échappement HTML partagé pour tout contenu injecté via innerHTML.

// Échappe le contenu destiné à du texte HTML ou à un attribut entre guillemets doubles.
export function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Échappe aussi les apostrophes (attributs / chaînes JS entre guillemets simples).
export function escAttr(s) {
    return esc(s).replace(/'/g, '&#39;');
}
