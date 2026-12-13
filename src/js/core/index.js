// src/js/core/index.js
// Baril public du dossier core (services et moteur central).
export * from './firebase-service.js';
export * from './live-engine.js';
export * from './state.js';
// Authentification enseignant + comptes de groupe (kiosks).
export * from './auth-service.js';
export * from './groupe-identifiants.js';
// groupe-session.js n'est PAS exporté ici : il installe une interface et
// s'importe explicitement par les pages kiosk (effet de bord volontaire).