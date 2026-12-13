// src/js/contrats/session-firebase.js
//
// ════════════════════════════════════════════════════════════════
//  SESSION DE CLASSE — ré-export (compatibilité « Contrats »)
// ════════════════════════════════════════════════════════════════
//
//  La logique vit désormais dans `core/session-firebase.js` : elle sert
//  TOUTES les activités (maitre.html → eleve.html) et plus seulement la
//  version autonome « Escalade – Contrats ».
//
//  Ce fichier ne contient plus que le re-export : les imports existants
//  (`./session-firebase.js`) continuent de fonctionner à l'identique.
// ════════════════════════════════════════════════════════════════

export * from '../core/session-firebase.js';
