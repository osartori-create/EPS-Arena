# EPS-Arena — Guide IA

## 1. Vue d'ensemble

**EPS-Arena** est une PWA statique (HTML/CSS/JS + Firebase Realtime Database)
pour les professeurs d'EPS. Aucune installation, aucun build, aucun framework.

**Public cible** : un prof d'EPS qui gère ses classes, évalue ses élèves,
organise des séances (avec kiosks iPad) et pilote un cross d'établissement.

**Deux points d'entrée** :
- `maitre.html` — interface professeur (PC)
- `eleve.html` — kiosk élève (iPad, paramétrable par URL)
- `manifest.json` — PWA

---

## 2. Principes non négociables

### 2.1 RGPD — séparation stricte local / cloud

**Uniquement en local (localStorage + IndexedDB)** :
- Noms, prénoms, dates de naissance, sexes, photos
- Notes, évaluations, bilans nominatifs
- Toute donnée identifiant un élève

**Peut transiter vers Firebase** :
- Codes anonymes (`A1`, dossards, codes auto-éval)
- Résultats bruts sans lien nominatif
- Statuts (`present`, `absent`, `inapte`)
- Configurations de séances

**Règle d'or** : un élève ne doit JAMAIS être identifiable par ce qui
circule sur le réseau.

### 2.2 Local-first

Le prof doit pouvoir travailler sans connexion pour tout ce qui ne
nécessite pas de temps réel (élèves, évaluations, groupes).
Firebase n'est là que pour la **synchronisation temps réel**.

### 2.3 Modularité

Chaque activité est un **module autonome** dans `src/js/modules/`.
Interface standard exposée via `registerModule()` :

```js
{
  id, label, icon,
  initProf(classe), initKiosk(classe, code),
  generateTeams(classe), transmettre(classe),
  renderLive(classe), renderTV(classe),
  isDefault, cleanup
}
2.4 Pas de dépendance npm
Tout est chargé par CDN dans maitre.html / eleve.html :
Tailwind, PapaParse, JSZip, Sortable.js, Chart.js, QRCode.js,
jsPDF, JsBarcode. SheetJS en local (libs/xlsx.full.min.js).

ES6 modules natifs, pas de bundler, pas de TypeScript.

### 2.5 Authentification — un espace par compte

**Ne jamais écrire d'appel Firebase Authentication ailleurs que dans
`src/js/core/auth-service.js`.**

- Un professeur crée un compte e-mail/mot de passe : la création **ouvre son
  espace** (`owners/<uid>`) — il n'y a plus de code prof à revendiquer.
- Les données sont adressées par **compte** : `data/profs/<uid>/…`. C'est ce
  qui empêche deux collègues de partager un dossier sur un iPad commun.
  `firebase-config.js:getEtabPath()` renvoie la constante `data`, et
  `getOwnerUid()` l'uid à utiliser. L'application ne lit qu'**une** clé de
  localStorage, `eps_arena_profCode`, qui contient cet uid. Une connexion
  réussie la réécrit et recharge la page : aucun module métier n'a besoin de
  connaître l'auth, et les ~130 chemins déjà écrits
  (`` `${getEtab()}/profs/${uid}/…` ``) restent valides.
- **L'espace de l'appareil est réaligné à chaque chargement** :
  `core/espace-local.js:alignerEspaceLocal(ownerUid)` compare cette clé à
  l'espace du compte connecté, la réécrit et recharge la page. Sans cela, une
  session restaurée par Firebase ne repassait jamais par « Se connecter » :
  un appareil gardant l'ancien code prof visait un dossier inexistant et tous
  les modules paraissaient vides, **sans erreur affichée**. L'appel vit dans
  `compte-enseignant.js:rendre()` et la marque anti-boucle
  (`eps_arena_espace_aligne`, en sessionStorage) ne doit jamais être retirée :
  un stockage qui refuse l'écriture boucherait sinon l'onglet. Une session
  **anonyme** (iPad élève) n'est jamais redirigée — son espace vient de
  `?owner=` dans l'URL.
- **Ne jamais mettre un uid en majuscules** : Firebase distingue la casse.
  Ce piège a été retiré de `layout.js`, `contrats/prof.js`,
  `contrats/eleve.js` et `contrats/veilleur.js` — ne pas le réintroduire.
- **Comptes de groupe (masqués par défaut)** : `AFFICHER_COMPTES_GROUPE`
  (`config/constants.js`) vaut `false`. Les sessions de classe
  (« Publier la classe » → `?s=…` → « Terminer ») remplacent le jumelage :
  le bloc « 📱 Comptes de groupe » de `ui/prof/compte-enseignant.js` et le
  bouton 🔑 de `core/groupe-session.js` ne sont plus rendus. Quand le drapeau
  est vrai, les iPads de kiosk utilisent un **compte de groupe** (compte dérivé
  `<gid>@gym.invalid`, créé via l'API REST `accounts:signUp` pour ne pas
  déconnecter le professeur). Son droit est `grants/<uid> = { proprio }` : le
  kiosk vise toujours l'espace de son propriétaire, jamais le sien. Le panneau
  de jumelage est `core/groupe-session.js`.
- **Aucun écran « compte de groupe »** : un navigateur encore connecté avec un
  tel compte (`identite.grant && !identite.proprietaire`) est rendu comme un
  navigateur neuf. `compte-enseignant.js:rendre()` route ce cas vers
  `rendreAnonyme()` et l'écran `rendreCompteGroupe()` a été **supprimé** ;
  côté tuile, `ui/admin/admin-tuiles.js:etatCompte()` renvoie « non connecté ».
  Ne pas réintroduire de texte technique visible (adresse `@gym.invalid`, uid,
  « révoquer ») : c'est une rareté, l'utilisateur doit simplement voir
  « Se connecter ». Le stockage `grants` et le drapeau restent en place pour les
  iPads déjà connectés — on ne supprime que l'affichage.
- **Session de classe (TOUTES les activités)** : la logique vit dans
  `core/session-classe.js` (jeton `s` + 20 caractères, lien, état) et
  `core/session-firebase.js` (nœud racine `sessions/<jeton>`, lecture du kiosk,
  `active_classes`). `contrats/session-*.js` n'en sont que des **re-exports** —
  ne pas y remettre de logique. Côté professeur, `ui/prof/session-panneau.js`
  (maitre.html) ; côté élève, `ui/eleve/eleve-app.js` (`?s=…`, verrouillage
  temps réel). Deux invariants à ne pas casser : le lien ne transporte **que**
  le jeton (ni uid, ni classe), et la clé de mémorisation diffère par page
  (`eps_arena_contrats_session` pour `contrats-eleve.html`,
  `eps_arena_session_kiosk` pour `eleve.html` — même origine, même
  `localStorage`).
- **Un seul bouton dans l'en-tête de `maitre.html`** :
  « 📡 Publier la classe » ⇄ « ⏹ Terminer la séance », choisi par
  `rendre()` selon l'état. `session-panneau.js` publie cet état dans
  `window.epsArenaSessionActive` et émet `session-etat-change` ;
  `layout.js:majVisibiliteTransmettre()` garde alors le bouton visible sur
  **tous** les onglets — une session ouverte doit pouvoir être terminée même
  après avoir refermé le QR (✖). La pastille `#btnRouvrirSession`
  (« 🔗 Session en cours ») rouvre le panneau sans créer de session. Ne pas
  réintroduire deux boutons distincts : c'est ce trou d'UX qui laissait une
  séance impossible à clore.
- `firebase-service.js` **restaure la session persistée avant** de tenter un
  `signInAnonymously` : sans cet ordre, chaque chargement écraserait le compte
  du professeur par une session anonyme.
- **Vérification de l'adresse** : `createUserWithEmailAndPassword`
  n'envoie **aucun** mail ; `auth-service.js` appelle explicitement
  `sendEmailVerification()` à la création, plus `renvoyerVerification()` et
  `rafraichirUtilisateur()` (relit le profil après le clic sur le lien).
- **Ne jamais ajouter `emailVerified` dans une règle de base.** Un jeton n'est
  rafraîchi qu'à intervalles : le contrôle couperait l'accès aux séances d'un
  professeur déjà installé. La vérification ne conditionne plus aucun accès —
  elle garantit seulement qu'un mot de passe oublié pourra être récupéré.
- **Mot de passe / adresse** : `changerMotDePasse` et `changerEmail`
  réauthentifient toujours par le mot de passe courant. `changerEmail` passe
  d'abord par `verifyBeforeUpdateEmail` (lien envoyé à la nouvelle adresse,
  qui ne devient effective qu'une fois ouvert) et ne retombe sur `updateEmail`
  que sur un refus de configuration.
- Règles de sécurité : `database.rules.json` (cible) et
  `database.rules.etape1.json` (transition, données encore ouvertes).
  Procédure de mise en service : voir `AUTH_ENSEIGNANT.md`.
- **Limite assumée** : `data/profs/<uid>` reste ouvert aux sessions anonymes,
  parce que les iPads élèves n'ont pas de compte. Les comptes nommés, eux, sont
  contrôlés : le propriétaire (`auth.uid`) ou un compte de groupe dont
  `grants/<uid>/proprio` correspond. L'isolation entre professeurs est donc
  principalement une isolation d'**adressage**, pas un contrôle d'accès par uid.
  Ne pas remplacer la clause `auth.token.email == null` par un simple
  `auth != null` : on perdrait la révocation des comptes de groupe.
- Formats d'identifiants, liens de jumelage et texte AirDrop :
  `core/groupe-identifiants.js`, **module pur** couvert par
  `tests/groupe-identifiants.test.js`.
- Contrôles locaux : `npm run verify` (syntaxe de tous les modules) et
  `npm test` (tests unitaires). Aucune dépendance npm, aucun build.

### 2.6 Onglet Administration — tuiles d'état

L'onglet Administration de `maitre.html` est une **grille de cinq tuiles**
(`src/js/ui/admin/admin-tuiles.js`) : Identité & classes, Compte enseignant,
Météo, Élèves, Synchronisation. Chaque tuile porte un badge (✅ à jour,
🟡 à compléter, ⬜ outil) et un sous-titre qui dit la valeur courante ;
cliquer ouvre SON panneau (`<section data-admin-section="…">`), une seule à
la fois. La page ne défile plus pour atteindre la dernière carte.

- Le HTML des panneaux **reste dans `maitre.html`**, ids compris
  (`profCode`, `compte-enseignant-corps`, `meteoVille`, `eleveList`,
  `sync-resume-local`) : les modules métier n'ont pas eu à bouger.
- `#viewSync` n'est pas dans `#viewAdmin` : `appliquerSections()` referme
  tout dès qu'on quitte l'onglet, sinon la synchronisation s'afficherait
  aussi sous Activités (bug corrigé dans la foulée).
- Les états se calculent dans des fonctions **pures** (stockage injecté),
  couvertes par `tests/admin-tuiles.test.js`. Firebase n'est importé que
  **paresseusement** (`await import(...)`) pour la tuile « Compte » : un
  import statique rendrait le module inimportable sous Node, donc
  intestable là où les états se calculent.
- Pour rafraîchir les badges, un écran émet
  `document.dispatchEvent(new Event('admin-etat-change'))` — **jamais** un
  import du module d'administration. Émetteurs actuels : `addClasse()`
  (`layout.js`), import d'élèves et enregistrement de la ville
  (`dashboard-ui.js`).

3. Architecture
3.1 Arborescence
text
/src/js/
├── app.js                  → point d'entrée prof
├── config/                 → constantes, Firebase config, barèmes
├── core/                   → Firebase, state, live-engine
├── modules/                → modules sportifs (1 par activité)
├── services/               → admin, import, export, sync, toast
├── ui/                     → layouts et interfaces
└── utils/                  → helpers génériques
3.2 Structure Firebase
text
data/profs/{uid}/{classe}/{activite}/...
uid = identifiant Firebase du compte enseignant (28 caractères, sensible à la casse)

classe = code de classe (301, 506, 608…)

activite = identifiant de module

owners/{uid} = { email, createdAt, groupes }   → fiche de l'espace
grants/{uidGroupe} = { proprio: uid, gid }     → droit d'un iPad de kiosk

L'uid crée une branche isolée : deux professeurs du même établissement ne
partagent plus aucun nœud. Le segment « profs » est historique (il garde
valides les chemins déjà écrits dans les modules) ; il ne désigne plus un
« code prof ».

Le profCode crée une branche isolée : un autre prof ne voit rien.

3.3 Champs sensibles
Champ local	Sur Firebase ?
nom, prenom	❌ jamais
dateNaissance, photo, id	❌ jamais
dossard, classe, sexe, vma, statut	✅ oui
Pousser nom ou prenom sur Firebase = bug RGPD.

4. Conventions de code
Langue : code en anglais, commentaires et UI en français (tutoiement)

Indentation : 4 espaces

Guillemets : simples '...' (sauf apostrophe → backticks)

Point-virgules : oui

Nommage : camelCase (fonctions), UPPER_SNAKE_CASE (constantes),
kebab-case (fichiers)

localStorage : toujours préfixé eps_arena_*
(ex: eps_arena_eleves_301, eps_arena_cross_dossards)

IndexedDB : EPS_Arena_LocalDB (photos)

Erreurs : try/catch pour Firebase, afficherToast() pour l'UX
(jamais alert() pour une erreur métier)

5. Les modules sportifs
Module	Kiosk	Notes
multi	✅	Multi-activités avec équipes
co	✅	CO classique + OrientShow
escalade	✅	Classique + Bloc Contest
badminton	✅	Terrain + Avec la manière
arcathlon	✅	Sprint, Poursuite, Relais
evaluation	❌	Luc Léger, saut, sprint (prof only)
tournoi	✅	Élimination + ATP
natation	✅	Indice de nage
relais	✅	Relais 10s + 2 zones
demi-fond	✅	3×5min R=3' + Enchaînement (séries à durées libres)
ppg	✅	Programme personnalisé
cross	✅	Voir section 6
grilles	✅	Auto-évaluation par grilles
teams	❌	Génération d'équipes transversale
6. Le module Cross
6.1 Objectif
Gérer un cross d'établissement (700+ élèves, 4 courses).

Course	Public
course1	6e + 5e Filles
course2	6e + 5e Garçons
course3	4e + 3e Filles
course4	4e + 3e Garçons
6.2 Barème (note /20)
Motricité /13 : %VMA tenu sur 2500 m (distance contrat).
Formule : (2500 × 3.6) / (temps_s × VMA) × 100

Performance /7 : rang en % du peloton de sa catégorie

6.3 Classement par classe
Moyenne des rangs catégorie (plus petit = meilleur), avec rangs séparés
Filles / Garçons. Exclus : absents, inaptes, abandons.

6.4 Structure Firebase Cross
text
profs/{profCode}/cross/
├── config/
│   ├── courses/     → array des 4 courses
│   ├── eleves/      → { dossard: { classe, sexe, vma, statut } }  ← RGPD OK
│   └── meta/        → { dateTransmission, nbEleves, nbClasses }
└── courses/
    ├── course1/
    │   ├── go/             → { timestamp, profCode, fin? }  (fin = course arrêtée, chrono figé)
    │   ├── arrivees/       → { pushId: { dossard, timestamp, source } }
    │   ├── clics/          → { pushId: { timestamp } }
    │   └── modifications/  → { dossard: { tempsModifie, penaliteSecondes,
    │                          penalitePoints, statut, commentaire } }
    └── ...
Aucun nom, aucun prénom dans cette structure.

6.5 URLs des kiosks
text
eleve.html?mode=cross-podium&course=course1&prof=DUPONT
eleve.html?mode=cross-classement&course=course1&prof=DUPONT
eleve.html?mode=cross-classe&prof=DUPONT
eleve.html?mode=cross-consult&course=course1&prof=DUPONT
eleve.html?mode=cross-clic&course=course1&prof=DUPONT
6.6 Dossards
Format EAN-13 (12 chiffres + clé de contrôle)

generateEan13(numero) produit le code complet

Le scan reçoit une chaîne, on la normalise via normaliserScan()
(gère les zéros de tête perdus, les clés de contrôle, etc.)

Douchette USB PC uniquement (module cross-scan.js)

Les dossards sont imprimés par cross-dossards.js (jsPDF + JsBarcode)

A4 portrait, 2 dossards paysage empilés

Pictogramme 🏃 si VMA ≥ 12

Contrat calculé (temps cible à 80 % VMA)

6.7 Modifications prof
Le prof peut, sur chaque élève :

Modifier son temps manuellement

Ajouter une pénalité (temps en secondes ou points sur /20)

Déclarer un abandon ou une blessure (exclu du classement)

Ajouter un commentaire

Les modifications sont stockées séparément des arrivées brutes
(traçabilité conservée). Fonctions dans cross-modifications.js.

6.8 Signalétique sonore (scan)
Trois sons distincts via Web Audio API :

Scan valide : bip aigu court (1400 Hz)

Erreur de catégorie (mauvais sexe/niveau) : alarme 2 tons × 3

Dossard inconnu / doublon / absent : bip grave (220 Hz)

6.9 Export Excel
Un fichier .xlsx avec 6 feuilles :

1 feuille par course (rang, temps, %VMA, points, statut, commentaire)

Classement par classe (rang moyen global, Filles, Garçons)

Notes moyennes par classe

7. Services transverses
admin-service.js : élèves, photos (IndexedDB), codes auto-éval

export-service.js : Excel multi-feuilles, CSV iDoceo

sync-service.js : export/import complet du localStorage (JSON)

import-service.js : import CSV iDoceo

live-engine.js : listeners Firebase centralisés

toast-service.js : notifications UX

8. Instructions IA
Avant de coder
Relire la section 2 (principes). Refuser toute idée qui viole le RGPD.

Chercher l'existant — une fonction similaire existe probablement déjà.

Identifier le bon module — pas de logique sportive dans core/ ou services/.

Vérifier les conventions de la section 4.

Pendant
❌ Jamais nom, prenom, dateNaissance sur Firebase

❌ Jamais de dépendance npm — utiliser un CDN

❌ Jamais de framework (React, Vue…)

❌ Jamais de nouvelle branche Firebase hors profs/{profCode}/

❌ Jamais eval() ni innerHTML avec du contenu non maîtrisé

✅ Préfixer tout localStorage par eps_arena_

✅ Utiliser les helpers existants (getExistingEleves, afficherToast,
exporterVersExcel, migrerCodesAutoEval…)

✅ Commentaires et UI en français

Tester
Pas de framework de test. Tests en console :

js
import('./src/js/modules/cross/cross-core.js').then(m => {
    console.log(m.calculerNoteEleve({ tempsSec: 1234, vma: 12, rang: 47, nbArrivants: 100 }));
});
Les fonctions pures (*-core.js) sont conçues pour ça.

9. Fichiers sensibles
Fichier	Sensibilité	Pourquoi
firebase-service.js	🔴 Élevée	Toutes les règles RGPD
admin-service.js	🔴 Élevée	Données élèves
sync-service.js	🟠 Moyenne	Exporte tout le localStorage
cross-transmit.js	🔴 Élevée	Frontière RGPD
*-kiosk.js	🟠 Moyenne	Ce que voient les élèves
firebase-config.js	🟠 Moyenne	RNE + config Firebase
Toute modification sur ces fichiers doit être revue avant commit.

10. Ressources
Firebase : console https://console.firebase.google.com/project/eps-arena
Structure : etablissements/0680013V/profs/{profCode}/...

CDN utilisés :

Tailwind, PapaParse, JSZip, Sortable.js, Chart.js

QRCode.js, jsPDF, JsBarcode

SheetJS (local)

Codes de classe : format 3XX (3e), 4XX (4e), 5XX (5e), 6XX (6e).
Le premier chiffre indique le niveau.

11. Historique
Version	Changements
0.x	Démarrage : Escalade, CO, Multi
0.5	Badminton, Natation, PPG, Relais, Tournoi, Demi-fond
0.8	Grilles, Évaluation
1.0	Cross : kiosks, podium, consultation
1.1	QR codes des kiosks, transmission RGPD
1.2	Dossards PDF, import CSV, signaux sonores, modifications prof, export Excel