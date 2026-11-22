# Module « Contrats » escalade — EPS-Arena

## 1. Contexte

EPS-Arena est une application web pour professeurs d'EPS : **100 % frontend**
(JavaScript vanilla, modules ES, aucun build, aucune dépendance npm),
s'appuyant sur **Firebase Realtime Database** pour le temps réel.

Le module « **Contrats** » escalade reproduit une **séquence d'escalade
pédagogique** où chaque élève progresse à travers des **niveaux** (appelés
« contrats »), inspirés d'une progression par « permis ».

**Principe** : l'élève choisit librement son niveau de départ, mais n'obtient le
« badge » du niveau qu'après avoir validé **toutes ses épreuves**.

## 2. La pédagogie : les 5 niveaux du grimpeur

| Niveau | Titre | Emoji | Philosophie |
|---|---|---|---|
| Jaune | N'ose pas | 🐣 | L'élève n'ose pas aller en haut du mur → l'inciter à atteindre le sommet. |
| Vert | Gourmand | 🍽️ | L'élève ose mais « voit trop grand » (voies trop difficiles) → apprendre à grimper régulièrement. |
| Bleu | Énergivore | ⚡ | L'élève atteint le sommet en gaspillant de l'énergie (erreurs de pieds, d'équilibre, tractions) → économiser le mouvement. |
| Rouge | Économe performant | 🌿 | Grimpe de façon économe et fluide, sur une voie plus difficile (cotation). |
| Noir | En tête performant | 🏆 | Grimpe en tête, au plus haut niveau. |

Chaque couleur peut avoir des **sous-niveaux numérotés** :
- **Bleu 1** = erreurs « pieds »,
- **Bleu 2** = erreurs « pieds-pieds-mains-mains »,
- **Bleu 3** = erreurs « équilibre »,
- **Bleu 4** = « toutes erreurs » (pieds + PPM + équilibre).

## 3. Le « score parlant »

C'est un **nombre composé de chiffres juxtaposés**, chaque position ayant un sens :

| Position | Signification |
|---|---|
| 1er chiffre | nombre de **dégaines** atteintes (le « sommet » = maximum paramétrable) |
| chiffre suivant | **score erreur = 9 − nombre d'erreurs** (0 erreur → 9, 1 → 8, …, 9 → 0) |
| (si difficulté) 2 chiffres | **cotation** : chiffre (4→4, 5→5…) puis lettre (a→1, b→2, c→3) |

Exemples :
- **`59`** = 5 dégaines (sommet) + 0 erreur.
- **`58`** = 5 dégaines + 1 erreur.
- **`551`** = 5 dégaines + cotation 5a.
- **`5518`** = 5 dégaines + 5a + 1 erreur.

**Objectifs** (« je cherche X ») par niveau :
- Jaune / Vert : **5** (le sommet).
- Bleu : **58 ou 59** (sommet + au plus 1 erreur).
- Rouge : **551** (sommet + 5a).
- Noir : **5518** (sommet + 5a + au plus 1 erreur).

Le niveau est atteint quand le **score parlant ≥ objectif**.

## 4. Les rôles et les contrats

- **Grimpeur** : contrats « score parlant » (dégaines, erreurs, cotation).
- **Assureur** : contrats « échelle 1-3 » (compétences : s'équiper, s'encorder,
  installer le frein, assurer en 5 temps, enrayer une chute…), validés par un
  **seuil** (somme des notes 1-3).
- **Citoyen** : rôle **optionnel** (désactivé par défaut) sur la sécurité
  passive / le comportement.

Un **contrat** est défini par : couleur, titre, emoji, descriptif, et une liste
d'**épreuves** (type, type d'erreur, objectif).

## 5. Le flux

### Kiosk élève (tablette)
1. Saisie du **numéro personnel** (code anonyme).
2. Écran **« Ma progression »** : feedback visuel sur les 5 couleurs (mascottes),
   avec le **niveau atteint** (✓) et le **prochain objectif** (🎯).
3. Choix du **rôle** (grimpeur / assureur / citoyen).
4. Choix de la **couleur** puis du **niveau** (numéro).
5. **Saisie** : dégaines + score erreur (départ à 9, descend) + cotation (si besoin).
6. **Calcul** du score parlant + validation → **envoi anonyme** vers Firebase, puis
   **confirmation** (rappel de la progression mise à jour).

### Prof (maître)
- **Config** : paramétrage (nb de dégaines max = sommet, codes erreurs libres,
  rôles, contrats, couleurs, titres, emojis, images).
- **Séance** : suivi en direct, avec **validation prof (carré) au-dessus de
  l'auto-éval élève (rond)**.
- **Séquence** : progression multi-séances.
- **Fiche élève** : détail complet par rôle et par séance.

## 6. Architecture technique

Fichiers (dossier `src/js/modules/escalade/`) :
- `escalade-contrats-config.js` — constantes + config par défaut.
- `escalade-contrats-core.js` — logique pure (score parlant, validation), testable.
- `escalade-contrats-firebase.js` — chemins Firebase + relais anonyme.
- `escalade-contrats-kiosk.js` — interface élève.
- `escalade-contrats-prof.js` — interface professeur.

**Conventions** : JavaScript vanilla, modules ES, Tailwind via CDN,
`localStorage` préfixé `eps_arena_*`, pas de framework.

**RGPD** : aucun nom/prénom ne transite sur Firebase — seul un **code anonyme**
circule ; les données nominatives restent en **localStorage** (appareil du prof).
