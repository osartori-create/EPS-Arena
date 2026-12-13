// src/js/contrats/session-contrats.js
//
// ════════════════════════════════════════════════════════════════
//  SESSION DE CLASSE — ré-export (compatibilité « Contrats »)
// ════════════════════════════════════════════════════════════════
//
//  La logique vit désormais dans `core/session-classe.js` : elle sert
//  TOUTES les activités (maitre.html → eleve.html) et plus seulement la
//  version autonome « Escalade – Contrats ».
//
//  Ce fichier ne contient plus que le re-export : les imports existants
//  (`./session-contrats.js`, tests/session-contrats.test.js) continuent
//  de fonctionner à l'identique, sans qu'aucun test n'ait à changer.
// ════════════════════════════════════════════════════════════════

export * from '../core/session-classe.js';
