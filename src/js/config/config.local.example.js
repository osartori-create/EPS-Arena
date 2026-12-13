// src/js/config/config.local.example.js
//
// ════════════════════════════════════════════════════════════════
//  MODÈLE DE CONFIGURATION LOCALE (à COPIER, jamais à versionner)
// ════════════════════════════════════════════════════════════════
//
//  Pour personnaliser EPS-Arena pour VOTRE établissement :
//   1. Copier ce fichier en  src/js/config/config.local.js
//      (le fichier  config.local.js  est ignoré par Git).
//   2. Renseigner votre code RNE et l'URL de votre projet Firebase.
//   3. Charger ce fichier DANS maitre.html AVANT les modules ES,
//      par exemple juste avant le <script type="module"> principal.
//
//  ⚠️ Ne jamais versionner config.local.js (il contient vos données
//     d'établissement). Ce fichier-exemple est volontairement public.
// ════════════════════════════════════════════════════════════════

window.EPS_ARENA_CONFIG = {
  // Code RNE de votre établissement (ex: '0123456X').
  // Purement descriptif (archives, affichage) : depuis le modèle « un espace
  // par compte », les données sont rangées sous data/profs/<uid> et le RNE
  // n'entre plus dans aucun chemin.
  rne: '0680013X',

  // URL de la Realtime Database Firebase de votre projet.
  firebaseDatabaseURL: 'https://eps-arena-default-rtdb.europe-west1.firebasedatabase.app/',

  // ────────────────────────────────────────────────────────────
  // ARCHIVAGE GRIST (optionnel, pour l'export long terme)
  // ⚠️ Le token est un secret : rester dans config.local.js,
  //    ne JAMAIS le mettre dans le code ni dans config.local.example.js.
  // ────────────────────────────────────────────────────────────
  // grist: {
  //   base: 'https://grist.numerique.gouv.fr/api',
  //   docId: 'xxxxxxxx',
  //   tableId: 'Resultats',
  //   token: 'xxxxxxxxxxxxxxxxxxxxxxxx'
  // }
};
