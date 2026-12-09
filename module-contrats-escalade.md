# Module « Contrats » escalade — EPS-Arena

## 1. Contexte

EPS-Arena est une application web pour professeurs d'EPS : **100 % frontend**
(JavaScript vanilla, modules ES, aucun build, aucune dépendance npm),
s'appuyant sur **Firebase Realtime Database** pour le temps réel.

Le module « **Contrats** » escalade reproduit une **séquence d'escalade
pédagogique** où chaque élève progresse à travers des **niveaux** (appelés
« contrats »), inspirés d'une progression par « permis ».

**Principe** : le **grimpeur** progresse le long d'une **chaîne linéaire de
sous-niveaux** (Jaune → Vert N°1 → Vert N°2 → Bleu N°1 → … → Noir) avec **trois
points d'entrée libres** (Jaune, Vert N°1, Bleu N°1) ; chaque sous-niveau se
valide **3 fois** (seuil paramétrable, cf. § 4). Les rôles « échelle »
(**assureur**, **contre-assureur**) gardent un déverrouillage **par couleur**,
avec **une seule réussite** par niveau.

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

Les sous-niveaux s'enchaînent dans cet ordre :
**Jaune → Vert N°1 → Vert N°2 → Bleu N°1 → Bleu N°2 → Bleu N°3 → Bleu N°4 →
Rouge → Noir**.

Le **Jaune est un niveau « découverte »** (`modeActivite: true`) : l'élève y
saisit le **nombre de dégaines atteint**, chaque passage est **enregistré**, mais
rien n'y est **jamais validé** — ni compteur de réussites, ni badge. Le kiosk
l'encourage quand il bat son **record**, le professeur voit sur le Live le
**nombre de passages** et la **meilleure hauteur**. C'est aussi le seul niveau
qui **ne bloque pas** la suite de la chaîne.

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

Une **saisie** est réussie quand le **score parlant ≥ objectif**. Pour le
**grimpeur**, le **sous-niveau** n'est validé (et ne donne son badge) qu'après
**3 saisies réussies**, cumulées sur les séances (cf. § 4). Le **Jaune** fait
exception : c'est un niveau « découverte » qui n'est jamais validé.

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
    Vert, Rouge après Bleu, Noir après Rouge). Le **grimpeur** suit sa propre
    **chaîne de sous-niveaux** (cf. « La progression du grimpeur » ci-dessous) :
    trois entrées libres, puis chaque sous-niveau ouvre le suivant.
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

### La progression du grimpeur : la chaîne des sous-niveaux

Le grimpeur suit **une seule chaîne**, un sous-niveau après l'autre. Trois règles
suffisent (`etatContrats()`, `niveauxBloques()`, `escalade-contrats-kiosk.js`) :

1. **Trois points d'entrée libres** : le premier sous-niveau des trois premières
   couleurs — **Jaune**, **Vert N°1**, **Bleu N°1** (`NB_ENTREES_LIBRES`). Un
   élève déjà à l'aise entre directement en Vert ou en Bleu.
2. **Déblocage local** : un sous-niveau s'ouvre dès que le **précédent** est
   **validé** (et le reste). Il n'y a **aucune règle de « niveau maximum »** : un
   élève entré en Bleu garde donc **Vert N°2 verrouillé**, puisqu'il n'a pas
   validé Vert N°1.
3. **Trois réussites par sous-niveau** : les réussites se **cumulent sur toutes
   les séances** (`nbReussites()`), une **invalidation** du professeur en retire
   une. `contratValide()` compare ce cumul au seuil donné par `seuilContrat()` :
   `config.nbReussitesRequises` (**3 par défaut**, réglable de 1 à 9 côté prof)
   pour un contrat « grimpeur », **1** pour un contrat « échelle », et
   **`Infinity`** pour un contrat « activité » (Jaune), qui ne se valide jamais.

Les helpers du core qui portent cette règle :

```
evaluerContrat(...)                 // la saisie du jour est-elle réussie ? -> valide
nbReussites(evs, contratId)         // réussites cumulées (toutes séances)
contratValide(evs, contratId, seuil)// nbReussites >= seuil -> sous-niveau validé
seuilContrat(contrat, config)       // 3 / 1 / Infinity (activité)
contratAtteint(evs, contrats, config) // sous-niveau le plus avancé VALIDÉ (badge)
nbPassages() · meilleureDegaines()  // journal d'un contrat « activité »
```

Un contrat « activité » (Jaune) renvoie systématiquement `valide: false` avec
`activite: true` : `nbPassages()` et `meilleureDegaines()` décrivent alors le
journal des passages, et le niveau ne donne **jamais** de badge.

Côté kiosk, un niveau non débloqué s'affiche **grisé, avec un cadenas 🔒 et la
consigne « Valide d'abord <niveau> »**, et n'est pas cliquable (`disabled`).
Partout ailleurs le compteur est visible : **« 2/3 »** sous chaque jalon du mur
de progression, dans le choix du niveau, au-dessus de la saisie et dans le
message de confirmation (« 2/3 réussite(s) comptée(s) — encore 1 pour valider »).
Le déblocage est **immédiat après l'envoi** (compteur optimiste
`reussitesSession`), sans attendre le retour de Firebase : l'enchaînement
« ➡️ Contrat suivant » reste donc cohérent.

### Le verrouillage de l'assureur (par couleur)

L'**assureur** garde le déverrouillage **par couleur** : on entre par le **Vert**,
puis chaque couleur s'ouvre en validant la précédente (Bleu après Vert, Rouge
après Bleu, Noir après Rouge). La règle est « niveau atteint + 1 » : une couleur
**déjà validée reste toujours accessible**. Une seule réussite suffit (contrat
« échelle »).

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
| ❌ **Invalider** | `valideParProf: false` | La réussite **ne compte plus** : le compteur du sous-niveau redescend, le kiosk re-verrouille le niveau s'il repasse sous le seuil et l'élève doit le refaire |
| 🗑 **Supprimer** | nœud retiré | La saisie disparaît (mauvais contrat, mauvais numéro…) |

La règle de validité est **unique** et partagée par tous les écrans :

```
evaluationCompte(ev) = ev.valide && ev.valideParProf !== false     // escalade-contrats-core.js
```

Elle est utilisée par le **kiosk** (`etatContrats()` / `niveauxBloques()`, donc
compteurs x/3 et verrouillage), le **panneau prof** (tableau de séance, séquence,
fiche), le **Live** (`contratAtteint` pour le badge, `nbReussites` pour les
compteurs x/3 et chaque ligne de la fiche, plus l'alerte du mur) et la **TV** —
cette dernière via `contratAtteint()`, qui l'applique en interne. Une évaluation
**non réussie** ne compte jamais ; seule une **invalidation explicite** retire
une réussite déjà comptée.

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

**Migration v3** (progression par sous-niveaux) : la config lue est normalisée
(`normaliserConfigContrats()`, appliquée par `listenContratsConfig()`), donc une
classe réglée avec une version antérieure reçoit automatiquement
`nbReussitesRequises = 3` et le Jaune en « niveau découverte ». Conséquence : les
validations déjà enregistrées continuent de compter comme réussites, mais un
sous-niveau n'affiche son badge qu'une fois **3 réussites cumulées** atteintes —
le compteur (« 1/3 », « 2/3 ») montre le chemin restant.

### Consigne et aide contextuelle (💡)

**La consigne de niveau** (`consigne`) est le texte que l'élève lit **en haut de
l'écran de saisie**, sous le titre du niveau (« 📋 Ta consigne »). Elle est
**propre à chaque niveau** : les quatre Bleu du grimpeur ne demandent pas la
même chose, et le bloc n'apparaît pas quand la consigne est vide. Elle s'édite
dans l'onglet **Config** du professeur, comme les ressources ci-dessous.

Chaque compétence « échelle » peut porter trois ressources, fournies **par
défaut** par le catalogue (`escalade-contrats-config.js`, table
`RESSOURCES_COMPETENCES`) :

| Champ | Contenu |
|---|---|
| `aide` | Un texte court (2 phrases max), affiché tel quel à l'élève |
| `videos` | Un **tableau** d'URL : PeerTube, YouTube, fichier `.mp4`/`.webm`, ou tout autre lien |
| `documents` | Un **tableau** de `{ titre, url }` — des **liens** uniquement (aucun fichier hébergé), ouverts dans un onglet |

C'est un **tableau** et non une URL unique parce que « vérifier la chaîne » a
besoin de **trois angles** différents, et qu'une fiche peut compléter la vidéo.
`contratEchelle()` recopie la compétence (`{...c}`), donc les ressources suivent
la config transmise sur Firebase ; une config plus ancienne est **complétée à la
lecture** par `normaliserConfigContrats()` (consigne vide, `documents` vide, aide
et vidéos du catalogue — les valeurs déjà enregistrées ne sont jamais écrasées).

**Le professeur adapte ensuite ces contenus à sa classe** (onglet Config,
section « ＋ Compétence » et champs de chaque compétence) : texte d'aide, ajout
et retrait de vidéos, ajout et retrait de documents (titre + URL). Modifier une
compétence **ne touche pas** le catalogue du module : ce sont les contrats de la
classe qui portent les valeurs, et elles partent sur Firebase avec la config.


Trois points d'entrée, **tous côté kiosk** (le professeur les alimente depuis sa
config, il n'a rien à faire pendant la séance) :

1. **Bouton 💡 par compétence** pendant la saisie — il n'apparaît que sur les
   compétences qui ont quelque chose à montrer. Une fois la compétence notée
   **1** ou **2**, un rappel « 💡 Pas sûr ? Aide + vidéo » s'ajoute sous les trois
   boutons de cette compétence.
2. **Panneau automatique** sur l'écran de confirmation : quand un contrat
   « échelle » est refusé, les compétences **notées 1 ou 2** *et* disposant d'une
   ressource sont listées sous « 💡 Pour t'aider » avec leur note (`2/3`), leur
   texte d'aide et un bouton vers la vidéo (`aidesCiblees()`, core). Un contrat
   validé, un contrat « grimpeur » ou une compétence notée 3 n'affichent rien.
3. **Ressourcethèque** (`💡 Ressourcethèque — aides et vidéos`), bouton de
   l'écran « Choisis ta couleur de contrat » : toutes les aides, vidéos et
   documents du rôle, rangés par contrat, pour réviser avant de saisir. Le
   bouton n'apparaît pas pour le grimpeur (ses contrats n'ont pas de
   compétences).

La modale 💡 affiche le texte d'aide, les vidéos (iframe PeerTube / YouTube,
balise `<video>` ou bouton « Ouvrir la vidéo ») puis une section
**« 📄 Documents »** : chaque document s'ouvre dans un onglet. Les documents
sont aussi rappelés sous la carte de la ressourcethèque et dans le panneau
automatique « 💡 Pour t'aider ».

Le lecteur est choisi par `analyserRessource()` (core, pur et testable) :

| Type | Reconnu par | Rendu |
|---|---|---|
| `peertube` | `/w/<id>`, `/videos/watch/<id>`, `/videos/embed/<id>` | iframe sur `…/videos/embed/<id>` |
| `youtube` | `youtu.be/<id>`, `watch?v=<id>`, `/embed/`, `/shorts/`, `/live/` | iframe `youtube.com/embed/<id>` |
| `video` | extension `.mp4`, `.webm`, `.ogv`, `.ogg`, `.m4v` | balise `<video controls>` |
| `lien` | tout le reste (page web, lien mort) | bouton « ▶️ Ouvrir la vidéo » (nouvel onglet) |

Les vidéos viennent de l'instance PeerTube
`tube-education-physique-et-sportive.apps.education.fr` (adresses `/w/…` dans le
catalogue, converties en `/videos/embed/…` à l'affichage). Correspondance
actuelle — les autres compétences n'ont qu'un texte :

| Compétence | Vidéo(s) |
|---|---|
| `s-equiper` | 1 |
| `s-encorder` | 1 |
| `frein` | 1 |
| `equilibrer` | 1 |
| `verifier` | **3** (trois angles de la vérification) |
| `communiquer` | 1 |
| `cinq-temps` | 1 |
| `preparer-descente` · `assurer-descente` | 1 (la même, partagée) |
| `enrayer-chute` | 1 |

Côté professeur, l'onglet **Config** affiche, pour chaque niveau « échelle »,
le nombre de compétences avec texte / avec vidéo / avec document, et permet de
**tout éditer** : consigne du niveau, libellé et texte d'aide de chaque
compétence, ajout et retrait de vidéos, ajout et retrait de documents
(`{ titre, url }`). Le menu **« ＋ Compétence »** propose le vivier du rôle
(compétences non encore présentes, avec l'aide et les vidéos du catalogue
pré-remplies) ou une **compétence libre** à nommer. Rien ne part sur Firebase
avant **💾 Enregistrer la config** (ou **📡 Transmettre**).

Les niveaux eux-mêmes se créent et se suppriment : **« ＋ Ajouter un niveau »**
sous chaque rôle, **✕** dans l'en-tête d'un niveau (confirmation, et un rôle
garde toujours au moins un niveau). Un niveau créé naît **vide** pour un rôle
« échelle » (à remplir avec « ＋ Compétence ») et avec **une épreuve « dégaines »**
pour le grimpeur. La progression du kiosk (points d'entrée, verrouillage,
numérotation N°1, N°2…) est recalculée à partir de l'ordre des contrats : elle
s'adapte seule au nombre de niveaux.



## 5. Le flux

### Kiosk élève (tablette)
1. Saisie du **numéro personnel** (code anonyme).
2. Écran **« Ma progression »** : feedback visuel sur les couleurs (mascottes),
   avec le **niveau atteint** (✓), son **titre** (« Tu es au niveau **Bleu** ·
   *J'assure en moulinette en hauteur* ») et le **prochain objectif** (🎯). Le
   bloc est répété pour **chaque rôle actif** (grimpeur, contre-assureur,
   assureur, citoyen) ; le grimpeur garde toute la largeur, le
   **contre-assureur** et l'**assureur** sont **côte à côte** (deux colonnes)
   puisqu'ils progressent en parallèle. Pour le **grimpeur**, le mur affiche
   **un jalon par sous-niveau** (Jaune › Vert N°1 › Vert N°2 › Bleu N°1 …) avec
   sous chacun le **compteur de réussites** (« 2/3 »), le nombre de passages du
   niveau découverte, et un rappel « Chaque niveau se valide 3 fois ». Le bloc
   détaille le **travail à réaliser** pour le niveau visé. Pour un contrat
   « échelle », il ne liste que les compétences **encore à maîtriser**, d'après
   la dernière évaluation de ce contrat (« 2/12 déjà maîtrisée(s) — il en reste
   10 à réussir »).
3. Choix du **rôle** (grimpeur / contre-assureur / assureur / citoyen).
4. Choix de la **couleur** puis du **sous-niveau**. Pour le **grimpeur**, seuls
   les **trois points d'entrée** (Jaune, Vert N°1, Bleu N°1) et les sous-niveaux
   **déjà débloqués** sont cliquables : les autres apparaissent **grisés, avec un
   🔒** et la consigne « Valide d'abord … ». Pour l'**assureur**, la couleur
   entière se déverrouille avec la précédente. Chaque bouton porte son compteur
   (« 2/3 », « ✓ validé », « 3 passage(s) · record 6 »). Un rôle « échelle »
   affiche aussi le bouton **💡 Ressourcethèque** (toutes ses aides, vidéos et
   documents).
5. **Saisie** : le niveau s'ouvre sur sa **consigne** (« 📋 Ta consigne », texte
   du prof propre à ce niveau ; rien s'il n'y en a pas). Pour le grimpeur,
   dégaines + score erreur (départ à 9, descend) + cotation (si besoin), avec le
   **compteur de réussites** rappelé au-dessus (« 2/3 — encore 1 pour valider »).
   Sur le **Jaune** (niveau découverte), la saisie se limite au **nombre de
   dégaines atteint** et annonce « aucun seuil à atteindre ». Pour un contrat
   « échelle », une note par compétence, avec **rappel de la règle** et compteur
   (« 7/12 notée(s) · 5 maîtrisée(s) ») ; chaque compétence qui a une ressource
   porte un **bouton 💡**, et une note **1** ou **2** fait apparaître sous les
   boutons un rappel « 💡 Pas sûr ? Aide + vidéo ».
6. **Validation** → **envoi anonyme** vers Firebase, puis **confirmation**
   (rappel de la progression mise à jour). Un contrat grimpeur déjà réussi
   affiche **« 2/3 réussite(s) comptée(s) — encore 1 pour valider »**, et le
   passage sur un niveau découverte affiche les dégaines atteintes, le **record**
   et le nombre de passages (« 🎉 Nouveau record ! » s'il s'améliore). Un contrat
   « échelle » refusé liste explicitement les **compétences à améliorer**
   (« À améliorer pour valider »), puis — pour celles qui ont une ressource — le
   panneau **« 💡 Pour t'aider »** (note, texte d'aide, bouton vers la vidéo).
7. **Enchaînement** : après un envoi, le bouton « ➡️ Contrat suivant » ouvre
   directement le niveau suivant (aussi après un passage sur le Jaune) ; pour
   les contrats « échelle », seules les compétences **déjà maîtrisées (note 3)**
   sont reprises (bandeau ambre, bouton « Tout effacer ») — une note 1 ou 2 doit
   être rejouée. Un échec propose « 🔁 Réessayer » (saisie conservée).

Le kiosk démarre avec la **config par défaut** et bascule sur la config du prof
dès sa réception : il ne peut plus rester vide si rien n'a été transmis.

Si le professeur **invalide** une réussite, elle **ne compte plus** : le compteur
du sous-niveau redescend (2/3), le kiosk le **re-verrouille** s'il n'atteint plus
le seuil et affiche un **bandeau ambre** « ⚠️ Niveau à revalider » (écrans
« Ma progression » et « Choisis ta couleur »). L'élève refait le contrat ; la
nouvelle réussite **remplace** l'ancienne et le bandeau disparaît de lui-même
(aucune action du prof n'est nécessaire).

### Prof (maître)
- **Config** : paramétrage (nb de dégaines max = sommet, **réussites requises par
  sous-niveau du grimpeur** — 3 par défaut, réglable de 1 à 9 —, codes erreurs
  libres, rôles, contrats, couleurs, **titres de niveau**, descriptifs, emojis,
  images, case **« Niveau découverte »** sur un contrat grimpeur). Pour un contrat
  « échelle », l'interface rappelle la règle (« toutes les compétences notées 3 ·
  Sans hésitation ») : **plus de champ seuil**. Chaque niveau se replie en
  `<details>` et porte sa **consigne** (« 📋 Consigne affichée à l'élève », propre
  au niveau) ; chaque compétence se replie aussi et porte son **texte d'aide**,
  ses **vidéos** et ses **documents** (ajout / retrait, ✕ par ligne). Un compteur
  rappelle combien de compétences ont un texte / une vidéo / un document.
  **« ＋ Ajouter un niveau »** et **✕** adaptent le nombre de niveaux de chaque
  rôle ; **« ＋ Compétence »** pioche dans le vivier du rôle ou crée une
  compétence libre.
- **Séance** : suivi en direct, avec **validation prof (carré) au-dessus de
  l'auto-éval élève (rond)** dans chaque cellule : carré **vert** = ✅ validé,
  carré **ambre** = ❌ invalidé, carré **vide** = pas encore regardé. Chaque
  cellule grimpeur affiche aussi le **compteur du sous-niveau** (« 2/3 ») ou, pour
  le Jaune, les **passages** et le **record de dégaines**.
  Un bloc **« 🔎 Évaluations — séance N »** liste toutes les saisies de la
  séance (nom résolu en local, rôle, contrat, statut) avec les boutons
  **✅ / ❌ / 🗑** ; le compteur indique combien restent « ⏳ à confirmer » et
  combien sont « ❌ invalidées ». Les mêmes boutons sont disponibles dans la
  **fiche élève**, évaluation par évaluation.
- **Séquence** : progression multi-séances.
- **Fiche élève** : détail complet par rôle et par séance, avec le badge validé
  (même règle que le Live et la TV) et les **compteurs x/3** de chaque sous-niveau
  travaillé.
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
- **Clic sur un élève** : fiche détaillée avec, **par rôle**, le badge atteint,
  les **compteurs x/3 de chaque sous-niveau déjà tenté** (« Vert N°2 · 2/3 »,
  « Vert N°1 · ✓ 3/3 ») et, pour le **Jaune**, le nombre de **passages** et le
  **record de dégaines** (« 4 pass. · record 6 »). Puis **toutes les évaluations
  de la séance en cours** — réussies **et** en échec, la plus récente d'abord :
  couleur, contrat, séance, score parlant (ou nombre de compétences pour un
  contrat « échelle ») et statut **✅ validé (prof) · ⏳ auto-éval qui compte déjà
  · ❌ invalidé (à refaire) · ✗ non réussi · 🧗 passage (niveau découverte)**.
  Un passage Jaune ne compte ni en ✅ ni en ✗. Chaque ligne porte les boutons
  **✅ / ❌ / 🗑** : le professeur tranche **directement depuis le Live**, sans
  repasser par le panneau Contrats (mêmes écritures Firebase, mise à jour
  optimiste de la fiche, puis re-synchronisation par les écouteurs). Un rappel
  compact des **séances précédentes** (chips colorées avec leur numéro de séance)
  reste affiché.
- Live et TV retombent sur la **config par défaut** si aucune config n'a été
  transmise, pour rester cohérents avec le kiosk.

## 6. Architecture technique

Fichiers (dossier `src/js/modules/escalade/`) :
- `escalade-contrats-config.js` — constantes (`NB_DEGAINES_DEFAUT`,
  `NB_REUSSITES_DEFAUT`, `NB_ENTREES_LIBRES`), config par défaut (**consigne par
  niveau**, `videos`, `documents`), catalogue des **ressources d'aide**
  (`RESSOURCES_COMPETENCES` : `aide` + `videos` par compétence, exposé par
  `ressourcesCatalogue()`), catalogue des compétences d'un rôle
  (`competencesCatalogue()`) et fabriques utilisées par le panneau prof
  (`nouveauNiveauDefaut()`, `nouvelleCompetenceDefaut()`), plus
  `normaliserConfigContrats()` (complète une config ancienne : seuil de
  réussites, contrat « découverte », consigne, aides, vidéos et documents).
- `escalade-contrats-core.js` — logique pure (score parlant, validation,
  compteur de réussites `nbReussites()` / `contratValide()` / `seuilContrat()`,
  badge `contratAtteint()`, `evaluationCompte()` = règle de validité unique,
  ressources : `analyserRessource()` / `ressourcesCompetence()` (aide, vidéos et
  documents) / `competencesFaibles()` / `aidesCiblees()`), testable en console.
- `escalade-contrats-firebase.js` — chemins Firebase + relais anonyme.
- `escalade-contrats-kiosk.js` — interface élève (consigne du niveau, 💡,
  ressourcethèque).
- `escalade-contrats-prof.js` — interface professeur (éditeur de niveaux et de
  compétences : consigne, aide, vidéos, documents).
- `escalade-contrats-live.js` — Live « mur des badges », fiche détaillée et
  décisions du professeur (✅ / ❌ / 🗑) prises directement depuis le Live.
- `escalade-contrats-tv.js` — TV « distribution par couleurs ».

**Conventions** : JavaScript vanilla, modules ES, Tailwind via CDN,
`localStorage` préfixé `eps_arena_*`, pas de framework.

**RGPD** : aucun nom/prénom ne transite sur Firebase — seul un **code anonyme**
circule ; les données nominatives restent en **localStorage** (appareil du prof).
