# Module « Contrats » escalade — EPS-Arena

## 1. Contexte

EPS-Arena est une application web pour professeurs d'EPS : **100 % frontend**
(JavaScript vanilla, modules ES, aucun build, aucune dépendance npm),
s'appuyant sur **Firebase Realtime Database** pour le temps réel.

Le module « **Contrats** » escalade reproduit une **séquence d'escalade
pédagogique** où chaque élève progresse à travers des **niveaux** (appelés
« contrats »), inspirés d'une progression par « permis ».

**Principe** : l'élève choisit librement son niveau de départ, mais n'obtient le
« badge » du niveau qu'après avoir validé **toutes ses épreuves**. Seul
l'**assureur** fait exception : ses niveaux se **débloquent dans l'ordre**
(Vert → Bleu → Rouge → Noir, cf. § 4).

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

- **Grimpeur** : contrats « score parlant » (dégaines, erreurs, cotation),
  validés quand le score parlant atteint l'objectif du contrat.
- **Contre-assureur** et **Assureur** : deux rôles **parallèles**, et non deux
  étapes successives. Un débutant travaille les **deux dès la première
  séance** : il contre-assure en **Orange** et assure en **Vert**. Chacun a son
  échelle, ses contrats et sa progression — le kiosk les affiche côte à côte.
  - **Contre-assureur** — la deuxième paire de mains, celle qui ne touche pas à
    la corde mais qui rend la chute impossible (un seul niveau : Orange).
  - **Assureur** — celui qui gère la corde : Vert → Bleu → Rouge → Noir, avec un
    **déverrouillage séquentiel**. Le **Vert est le niveau d'entrée** ; chaque
    niveau suivant ne s'ouvre qu'une fois le précédent **validé** (Bleu après
    Vert, Rouge après Bleu, Noir après Rouge). Le **grimpeur**, lui, garde le
    choix entièrement libre (plusieurs contrats par couleur, progression non
    linéaire).
  Les deux rôles utilisent des contrats « échelle 1-3 » : chaque compétence est
  notée **1 · Non**, **2 · Hésitation**, **3 · Sans hésitation**.
  **Règle de validation : TOUTES les compétences du contrat doivent être notées
  3.** Il n'y a donc **plus de seuil** (ni dans le calcul, ni dans l'interface
  prof) : un contrat « échelle » n'est pas « presque validé ».
- **Citoyen** : rôle **optionnel** (désactivé par défaut) sur la sécurité
  passive / le comportement, validé selon la même règle.

Un **contrat** est défini par : couleur, **titre de niveau** (affiché à
l'élève : kiosk de saisie et de progression), emoji, descriptif, et une liste
d'**épreuves** (mode grimpeur) ou de **compétences** (mode échelle).

### Les niveaux du contre-assureur et de l'assureur

| Rôle | Niveau | Titre | Emoji | Compétences |
|---|---|---|---|---|
| Contre-assureur | Orange | *Contre-assureur* | 🟠 | `contre-corde-molle`, `contre-noeud` |
| Assureur | Vert | *Mon matériel est prêt* | 🟢 | `s-equiper`, `s-encorder`, `frein`, `equilibrer`, `verifier` |
| Assureur | Bleu | *J'assure en moulinette en hauteur* | 🔵 | `communiquer`, `cinq-temps`, `preparer-descente`, `assurer-descente`, `enrayer-chute`, `proche-mur`, `vigilant` |
| Assureur | Rouge | *J'assure en moulinette haute, confortablement* | 🔴 | `lateral`, `tension-moulinette` |
| Assureur | Noir | *Assurer et grimper en tête* | ⚫ | `preparer-corde`, `placer-frein`, `parer`, `sortir-couloir`, `tension-tete`, `bloquer-tete`, `vigilant`, `grimpeur-mousquetonner`, `grimpeur-communiquer`, `grimpeur-chuter` |

Les deux compétences du **contre-assureur** décrivent son vrai travail (les
identifiants n'ont pas changé, aucune migration n'est nécessaire) :
- `contre-corde-molle` — « Contre-assurer avec une corde **juste molle** et en se
  déplaçant **selon l'assureur** » (il suit l'assureur ; ni corde tendue, ni
  accordéon) ;
- `contre-noeud` — « **Faire et défaire** le nœud de sécurité ».

Le **verrouillage séquentiel** des niveaux est appliqué côté kiosk
(`niveauxBloques()`, `escalade-contrats-kiosk.js`) pour le **grimpeur** et
l'**assureur** : on entre par la première couleur, puis chaque couleur se
débloque **dans l'ordre** en validant la précédente. Un niveau non débloqué
s'affiche **grisé, avec un cadenas 🔒 et la consigne « Valide d'abord <niveau> »**,
et n'est pas cliquable (`disabled`). La règle est « niveau atteint + 1 » : une
couleur **déjà validée reste toujours accessible**, donc un élève qui a validé
Bleu sans passer par Vert ne se retrouve jamais bloqué. Le déblocage est aussi
**immédiat après une validation**, sans attendre le retour de Firebase :
l'enchaînement « ➡️ Contrat suivant » reste donc cohérent.

Le **contre-assureur** (un seul niveau, Orange) et le **citoyen** gardent le
choix libre : `ROLES_PROGRESSION_SEQUENTIELLE = ['grimpeur', 'assureur']`.

### La validation du professeur

Une auto-évaluation **réussie compte immédiatement** : il n'y a **pas de mode
« verrou prof »** (rien n'est bloqué en attente de validation). Le professeur a
en revanche le **dernier mot**, avec trois actions disponibles **là où il
regarde** : onglet **Séance** (bloc « 🔎 Évaluations »), **fiche élève** du
panneau prof, et **fiche élève du Live « Mur des badges »** — ce dernier permet
de trancher pendant la séance, sans changer d'écran :

| Action | Effet Firebase | Conséquence |
|---|---|---|
| ✅ **Valider** | `valideParProf: true` | Confirme l'auto-évaluation (aucun changement de progression : elle comptait déjà) |
| ❌ **Invalider** | `valideParProf: false` | Le niveau **ne compte plus** : l'élève est **re-verrouillé** au kiosk et doit refaire le contrat |
| 🗑 **Supprimer** | nœud retiré | La saisie disparaît (mauvais contrat, mauvais numéro…) |

La règle de validité est **unique** et partagée par tous les écrans :

```
evaluationCompte(ev) = ev.valide && ev.valideParProf !== false     // escalade-contrats-core.js
```

Elle est utilisée par le **kiosk** (`positionEleve`, verrouillage), le **panneau
prof** (tableau de séance, séquence, fiche), le **Live** (`contratAtteint` pour
le badge, `evaluationCompte` pour chaque ligne de la fiche et pour l'alerte du
mur) et la **TV** — cette dernière via `contratAtteint()`, qui l'applique en
interne. Une évaluation **non réussie** ne compte jamais ; seule une
**invalidation explicite** retire une évaluation réussie.

Comme chaque évaluation est un nœud **push** Firebase, le professeur cible
précisément la saisie concernée : `consoliderEvaluations()` (panneau prof) et
`indexerParCode()` (Live) conservent la **clé de push** (`cle`) de chaque
évaluation — respectivement dans le cache nominatif local et dans l'index
code -> évaluations — et les décisions sont ensuite re-synchronisées à chaque
lecture Firebase.

Le partage est **horizontal** : le **Vert** ne parle que du **matériel**
(s'équiper, s'encorder, installer le frein, équilibrer, vérifier la chaîne) ;
le **Bleu** ne parle que de l'**action d'assurer** (communiquer, 5 temps,
descente, chute, placement). Aucune compétence n'est évaluée deux fois.

Points volontairement **distincts** (deux compétences, pas une) :
- `proche-mur` (placement : rester à distance du mur) ≠ `vigilant`
  (attention continue pendant toute la montée) ;
- `tension-moulinette` (gestion de la corde en moulinette) ≠ `tension-tete`
  (longueur de corde à donner en tête).

**Migration v2** : une config de classe encore sur une ancienne maquette
(l'Orange encore 1er niveau de l'assureur, ou la maquette d'origine à 5 niveaux
sans titre) est **migrée automatiquement** à l'ouverture du panneau prof : le
rôle `contre-assureur` est créé, l'assureur retrouve ses 4 niveaux, un
**bandeau ambre** l'annonce, et rien n'est écrit sur Firebase avant le clic sur
« 📡 Transmettre ».


## 5. Le flux

### Kiosk élève (tablette)
1. Saisie du **numéro personnel** (code anonyme).
2. Écran **« Ma progression »** : feedback visuel sur les couleurs (mascottes),
   avec le **niveau atteint** (✓), son **titre** (« Tu es au niveau **Bleu** ·
   *J'assure en moulinette en hauteur* ») et le **prochain objectif** (🎯). Le
   bloc est répété pour **chaque rôle actif** (grimpeur, contre-assureur,
   assureur, citoyen) ; le grimpeur garde toute la largeur, le
   **contre-assureur** et l'**assureur** sont **côte à côte** (deux colonnes)
   puisqu'ils progressent en parallèle. Le bloc détaille le **travail à
   réaliser** pour le niveau visé. Pour un contrat « échelle », il ne liste que
   les compétences **encore à maîtriser**, d'après la dernière évaluation de ce
   contrat (« 2/12 déjà maîtrisée(s) — il en reste 10 à réussir »).
3. Choix du **rôle** (grimpeur / contre-assureur / assureur / citoyen).
4. Choix de la **couleur** puis du **niveau** (numéro). Pour le **grimpeur** et
   l'**assureur**, les niveaux pas encore débloqués apparaissent **grisés, avec
   un 🔒** et la consigne « Valide d'abord … » : seul le prochain niveau de la
   chaîne est cliquable (les couleurs déjà validées restent ouvertes).
5. **Saisie** : pour le grimpeur, dégaines + score erreur (départ à 9, descend)
   + cotation (si besoin) ; pour un contrat « échelle », une note par compétence,
   avec **rappel de la règle** et compteur (« 7/12 notée(s) · 5 maîtrisée(s) »).
6. **Validation** → **envoi anonyme** vers Firebase, puis **confirmation**
   (rappel de la progression mise à jour). Un contrat « échelle » refusé liste
   explicitement les **compétences à améliorer** (« À améliorer pour valider »).
7. **Enchaînement** : après une validation, le bouton « ➡️ Contrat suivant »
   ouvre directement le niveau suivant ; pour les contrats « échelle », seules
   les compétences **déjà maîtrisées (note 3)** sont reprises (bandeau ambre,
   bouton « Tout effacer ») — une note 1 ou 2 doit être rejouée. Un échec propose
   « 🔁 Réessayer » (saisie conservée).

Le kiosk démarre avec la **config par défaut** et bascule sur la config du prof
dès sa réception : il ne peut plus rester vide si rien n'a été transmis.

Si le professeur **invalide** un niveau, le kiosk le **re-verrouille**
immédiatement et affiche un **bandeau ambre** « ⚠️ Niveau à revalider » (écrans
« Ma progression » et « Choisis ta couleur »). L'élève refait le contrat ; la
nouvelle validation, plus récente, **remplace** l'ancienne et le bandeau
disparaît de lui-même (aucune action du prof n'est nécessaire).

### Prof (maître)
- **Config** : paramétrage (nb de dégaines max = sommet, codes erreurs libres,
  rôles, contrats, couleurs, **titres de niveau**, descriptifs, emojis, images).
  Pour un contrat « échelle », l'interface rappelle la règle (« toutes les
  compétences notées 3 · Sans hésitation ») : **plus de champ seuil**.
- **Séance** : suivi en direct, avec **validation prof (carré) au-dessus de
  l'auto-éval élève (rond)** dans chaque cellule : carré **vert** = ✅ validé,
  carré **ambre** = ❌ invalidé, carré **vide** = pas encore regardé.
  Un bloc **« 🔎 Évaluations — séance N »** liste toutes les saisies de la
  séance (nom résolu en local, rôle, contrat, statut) avec les boutons
  **✅ / ❌ / 🗑** ; le compteur indique combien restent « ⏳ à confirmer » et
  combien sont « ❌ invalidées ». Les mêmes boutons sont disponibles dans la
  **fiche élève**, évaluation par évaluation.
- **Séquence** : progression multi-séances.
- **Fiche élève** : détail complet par rôle et par séance.
- **Transmettre** : publie `escalade-contrats/config`, l'activité
  (`config.activite = 'escalade-contrats'`) et `active_classes`. Si aucune config
  n'a jamais été enregistrée, c'est la **config par défaut** qui est publiée
  (avant, la transmission ne faisait rien : le kiosk affichait un module vide).
  Une erreur d'écriture est remontée à l'appelant (bouton global « Transmettre »).

### Live / TV
- **Mur des badges** (`escalade-contrats-live.js`) : une carte par élève avec,
  par rôle, le badge du **dernier contrat atteint** (toutes séances). Une
  évaluation **invalidée** par le professeur ajoute une alerte ambre
  **« ⚠️ N à revalider »** sur la carte, pour reprendre cet élève en priorité.
- **Clic sur un élève** : fiche détaillée avec, **par rôle**, le badge atteint
  et **toutes les évaluations de la séance en cours** — réussies **et** en
  échec, la plus récente d'abord : couleur, contrat, séance, score parlant (ou
  nombre de compétences pour un contrat « échelle ») et statut **✅ validé
  (prof) · ⏳ auto-éval qui compte déjà · ❌ invalidé (à refaire) · ✗ non
  réussi**. Chaque ligne porte les boutons **✅ / ❌ / 🗑** : le professeur
  tranche **directement depuis le Live**, sans repasser par le panneau Contrats
  (mêmes écritures Firebase, mise à jour optimiste de la fiche, puis
  re-synchronisation par les écouteurs). Un rappel compact des **séances
  précédentes** (chips colorées avec leur numéro de séance) reste affiché.
- Live et TV retombent sur la **config par défaut** si aucune config n'a été
  transmise, pour rester cohérents avec le kiosk.

## 6. Architecture technique

Fichiers (dossier `src/js/modules/escalade/`) :
- `escalade-contrats-config.js` — constantes + config par défaut.
- `escalade-contrats-core.js` — logique pure (score parlant, validation,
  `evaluationCompte()` = règle de validité unique), testable en console.
- `escalade-contrats-firebase.js` — chemins Firebase + relais anonyme.
- `escalade-contrats-kiosk.js` — interface élève.
- `escalade-contrats-prof.js` — interface professeur.
- `escalade-contrats-live.js` — Live « mur des badges », fiche détaillée et
  décisions du professeur (✅ / ❌ / 🗑) prises directement depuis le Live.
- `escalade-contrats-tv.js` — TV « distribution par couleurs ».

**Conventions** : JavaScript vanilla, modules ES, Tailwind via CDN,
`localStorage` préfixé `eps_arena_*`, pas de framework.

**RGPD** : aucun nom/prénom ne transite sur Firebase — seul un **code anonyme**
circule ; les données nominatives restent en **localStorage** (appareil du prof).
