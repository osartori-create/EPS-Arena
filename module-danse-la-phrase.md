# Module Danse 5e — « La Phrase »

Module autonome `id: 'danse'` de EPS-Arena, calqué sur `escalade-contrats-*`.
Il met en œuvre le dispositif **Dojo / La Phrase** : un groupe de **3 à 6 élèves**
se compose, tourne **une seule fois** la roue, et chaque danseur reçoit une carte
inducteur (majuscule + verbe physique + qualités + espace + point final), puis le
groupe se synchronise selon **un procédé temporel** tiré au sort, paramétré pour
la taille du groupe : **DÉCALAGE, CANON, UNISSON, VAGUE ou MIROIR**.

Le professeur peut à tout moment **réaffecter la carte d'un danseur** : soit une
carte du catalogue (30), soit une **carte sur mesure** réglée paramètre par
paramètre (voir « Affectation des cartes »).

## Sources pédagogiques

- « Cartes Inducteurs Danse 5e — La Phrase » : 30 cartes phrases + cartes
  collectives (procédés temporels) + cartes espace.
- « Fiche de rôle élève observateur — Danse 5e » : grille à 4 indicateurs,
  profils de groupe, conseils, mémo d'organisation de l'îlot.

Tout le contenu est typographique : il est régénéré en HTML/Tailwind, aucun
asset image n'est nécessaire.

## Identité visuelle

Une seule source de vérité, dans `danse-config.js` :

```js
export const EMOJI_DANSE = '💃🕺';   // icône du module (couple de danseurs)
export const EMOJI_DANSEUR = '🕺';   // icône du rôle danseur (puces, badges)
export const COULEUR_VITESSE = { … } // couleur par famille de vitesse (roue, badges)
```

> ⚠️ Ne jamais utiliser l'emoji « chaussons de ballet » (U+1FA70, roses) :
> jugé trop connoté pour une classe de 5e. Toute nouvelle surface (bouton,
> en-tête, pastille, export) doit importer ces constantes.

### Contraste des pastilles

Une pastille de carte est toujours écrite **sur** la couleur de la carte : la
couleur du texte ne peut donc pas être figée (`text-slate-900` en dur donnait du
noir sur le gris de repli `#64748b` — carte sur mesure sans vitesse reconnue —
ou sur `#475569` — carte non attribuée).

`danse-core.js` expose deux utilitaires de contraste et un style partagé,
utilisés par le kiosk, la roue, le prof, le Live et la TV :

| Fonction | Usage |
| --- | --- |
| `texteSurFond(couleur)` | couleur du texte à poser **sur** un fond coloré (`#0f172a` ou `#ffffff`, celui des deux qui contraste le plus, calcul WCAG) |
| `teinteSurFondSombre(couleur)` | couleur utilisée comme **texte** sur un fond sombre (grand chiffre d'un contrat sur le mur TV) : une teinte trop sombre est remplacée par un gris clair |
| `STYLE_BADGE_CODE` | style inline de la pastille `code 1115` : fond anthracite + bord clair, volontairement neutre (jamais la couleur d'une carte) et indépendant des teintes récentes du CDN Tailwind |

Toutes les couleurs de vitesse du catalogue et des 15 contrats passent 4,5:1
(pire cas : violet « Lancé » à 4,51:1) ; le grand chiffre de la TV reste ≥ 3,9:1
sur le mur.

## Fichiers

Dossier `src/js/modules/danse/` :

| Fichier | Rôle |
| --- | --- |
| `danse-config.js` | 30 cartes, 5 procédés (gabarits paramétriques), espace, mémo, grille, profils, conseils, 15 contrats, config par défaut |
| `danse-core.js` | Logique pure : scores parlants (11 à 44), validation de contrat/groupe, progression, tirages équilibrés, `genererProcede(id, n)`, cartes sur mesure (`normaliserCartePerso`, `resoudreCarte`, `libelleCarte`, `VOCABULAIRE_CARTE`), appariement `pairesCodeCarte()` + libellés `libelleCode` / `libellePlace` / `libelleCarteLongue` / `signatureCarte` |
| `danse-firebase.js` | Chemins RTDB + relais anonyme (codes uniquement) |
| `danse-tirages.js` | Groupes (composition, cartes, procédé, espace) + persistance ; migration `trios` → `groupes` ; `affecterCarteGroupe()` |
| `danse-roue.js` | Roue du destin gestuelle (canvas), révélation des cartes, feux d'artifice, fanfare, `jouerTic()` |
| `danse-kiosk.js` | Kiosk élève : composition du groupe → roue → Danseur / Juge / Observateur |
| `danse-live.js` | Live « Mur des contrats » + fiche élève locale |
| `danse-tv.js` | TV : distribution par couleurs, top scores, groupes |
| `danse-prof.js` | Interface prof (Config, Contrats, Groupes, Séance, Séquence) + transmission |
| `danse-exports.js` | Export Excel 3 feuilles + archivage Grist |

Connecteur grilles : `src/js/modules/grilles/connecteurs/danse.js`.


## Score parlant

Deux axes notés par le juge sur 4 (grille à 4 indicateurs, 3 cases chacun) :

```
exécution      = 1 + contacts tatami (0-2) + point final (0-2)        → 1..4
interprétation = 1 + contraste (0-2) + espace/organisation (0-2)      → 1..4
score parlant  = exécution × 10 + interprétation                      → 11..44
```

Un contrat est validé si `exécution ≥ cible` **et** `interprétation ≥ cible`
**et** toutes ses exigences supplémentaires sont remplies (les exigences
`contacts-2`, `point-final-4s` et `contraste-2` sont déduites de la grille, les
autres sont cochées par le juge).

## Les 15 contrats

5 couleurs × 3 niveaux, du plus accessible au plus exigeant :

| Couleur | Palier | Contrats |
| --- | --- | --- |
| Jaune | Premiers pas | 11 / 12 / 21 |
| Vert | En mouvement | 22 / 23 / 32 |
| Bleu | Le danseur | 33 / 34 / 43 |
| Rouge | L'interprète | 44 · 44 + contraste · 44 + orientations |
| Noir | L'artiste | 44 + contacts/statue · 44 + procédé/mémoire · 44 + regard public/création |

## Deux modes de validation

- **À par défaut** (`modeDefaut: 'individuel'`) : le danseur tente directement le
  contrat suivant, le kiosk enregistre `valideParProf: true`.
- **Verrou prof** (`validationProfRequise: true`) : la tentative est écrite avec
  `valideParProf: false` ; le professeur l'entérine dans l'onglet **Séance**.
  Tant qu'elle n'est pas validée, le danseur reste sur le même contrat.

## Groupes de passage (3 à 6)

| Config | Défaut | Effet |
| --- | --- | --- |
| `groupeMin` / `groupeMax` | 3 / 6 | bornes du groupe (kiosk + prof) |
| `compositionEleve` | `true` | les élèves composent eux-mêmes leur groupe au kiosk |
| `soloAutorise` | `true` | filet de sécurité : 1 danseur seul, 1 carte, pas de procédé |

- Unité de tirage = **le groupe**. Une carte différente par danseur, toutes
  distinctes au niveau de la classe (`tirerCartesPhrase(n, cartesUtilisees)`),
  et **un seul procédé** pour tout le groupe.
- Les cartes du groupe sont la **source unique de vérité** : aucun tirage
  individuel n'est écrit en mode groupe.
- Le professeur peut composer librement (onglet **Groupes**), ajouter/retirer un
  membre, choisir/remplacer une carte, relancer le procédé ou tout le paquet.

### Vocabulaire affiché : place (D), code, carte

Trois nombres différents se croisent sur les écrans (positions du groupe,
numéros personnels des élèves, numéros du catalogue) : ils sont désormais
**toujours étiquetés**, pour qu'aucun ne soit pris pour un autre.

| Repère | Exemple | Sens | Origine |
| --- | --- | --- | --- |
| place | `D5` | position du danseur dans le groupe (ordre du procédé) | calculée, jamais stockée |
| code | `code 1115` | numéro personnel anonyme de l'élève (`codeAutoEval`) | Firebase |
| carte | `N°28` | carte n° 28 du catalogue (paquet de 30) | `groupe.cartes[i]` (entier) |
| carte | `SUR MESURE` | carte composée par le professeur (aucun numéro) | `groupe.cartes[i]` (objet `perso`) |

`pairesCodeCarte(groupe)` (dans `danse-core.js`) est la **source unique** de
l'appariement : `[{ place, index, code, ref, carte }]`, index toujours alignés
(une référence invalide laisse un trou au lieu de décaler les cartes des
danseurs suivants). Tous les écrans « qui a quelle carte ? » en découlent :
kiosk (Rôles, Danseur, Juge), roue du destin, prof, Live, TV et Excel.
Le kiosk n'affiche que les codes (RGPD) ; le prof, le Live et la TV résolvent
le nom en local (prénom + initiale).

### Affectation des cartes (onglet Groupes)

Chaque danseur est listé sur une ligne `D1 · 👤 code 1234 · 🎴 N°7 ▸ · 🔄 · ✖` :

| Bouton | Effet |
| --- | --- |
| 🎴 Carte … ▸ | ouvre le panneau d'affectation de ce danseur |
| 🔄 | remplace sa carte par une carte libre du catalogue (au hasard) |
| ✖ | retire le danseur du groupe |

Le panneau d'affectation propose deux sous-onglets :

1. **📚 Catalogue (30)** — les 30 cartes regroupées en 10 blocs de vitesse
   (fond `COULEUR_VITESSE`). Les cartes déjà attribuées sont grisées et portent
   le nom du groupe qui les détient. Une carte du catalogue ne peut être que
   dans **un seul groupe** de la classe.
2. **✍️ Sur mesure** — 8 sélecteurs (Majuscule, Verbe, Partie visée, Vitesse,
   Énergie, Direction, Forme, Posture finale) dont les options sont dérivées du
   catalogue (`VOCABULAIRE_CARTE`), avec aperçu live des 5 contraintes puis
   « ✍️ Affecter au danseur · code 1234 ».

Règles métier (`affecterCarteGroupe` dans `danse-tirages.js`) :

- une place invalide, une carte inconnue ou une carte du catalogue déjà prise
  (autre groupe **ou** autre danseur du même groupe) renvoient une erreur
  affichée en clair dans le panneau, sans rien écrire ;
- l'ancienne carte de la place redevient **libre** immédiatement ;
- une carte sur mesure (`n: 0, perso: true`) n'appartient pas au paquet de 30 :
  elle peut être réutilisée dans plusieurs groupes et n'est jamais « prise » ;
- `♻️ Cartes` relance tout le groupe avec des cartes du catalogue (les cartes
  sur mesure sont donc remplacées), `🎲 Procédé` ne change que le procédé.

Le kiosk écoute les tirages (`listenDanseTirages`) : une réaffectation faite en
cours de séance rafraîchit l'écran **Rôles** et l'écran **Danseur** sans
interrompre une composition de groupe ni une grille de juge en cours.

### Procédés paramétrés

`genererProcede(id, n, { dureePointFinal })` (dans `danse-core.js`) interpole le
contenu de `danse-config.js` (`{n}`, `{nmoins1}`, `{pf}`) et génère :

| Procédé | Principe (n danseurs) | Ordres générés |
| --- | --- | --- |
| ↔️ DÉCALAGE | tous partent ensemble, cartes décalées | `rotation([1…n], i-1)` par danseur |
| 📣 CANON | phrase commune en cascade | n entrées successives, arrêt commun |
| 🤝 UNISSON | phrase commune exactement ensemble | tous identiques |
| 🌊 VAGUE | chacun danse sa carte seul, les autres en statue, puis tutti | `[i] + [1…n]` par danseur |
| 🪞 MIROIR | paires `D_i` / `D_{n+1-i}` qui se répondent, puis tutti | `pairesMiroir(n)` + final commun |

Le procédé renvoie `{ ordres, phases, principe, regle, exigence }` : le kiosk
affiche les ordres (« D2 : carte de D2 → carte de D3 → carte de D1 ») et la
timeline. Aucun numéro de carte n'est plus affiché nu dans un procédé : on parle
de « la carte de D3 » (les cartes sont nommées par leur place, pas par un
numéro qui ressemblerait à celui du catalogue).

## Mise en scène du tirage

À la première entrée du groupe au kiosk (localStorage :
`eps_arena_danse_tirage_v2_<classe>`, clé = id du groupe) :

1. **Roue du destin** — secteurs colorés par famille de vitesse, libellés
   `N°carte` (ou `SUR MESURE` pour une carte créée par le professeur). L'élève
   **glisse la roue au doigt** (Pointer Events, `touch-action:none`) :
   la rotation suit le doigt, la vitesse du geste détermine le nombre de tours
   (3 à 12), puis la roue décélère et s'arrête sur la carte du groupe.
   Le bouton « Tourner la roue » reste disponible (souris / accessibilité).
2. **Feux d'artifice + fanfare** (canvas et Web Audio, aucun fichier son).
3. **Révélation** — « 🎴 La phrase de notre groupe — N cartes » : les cartes
   apparaissent une par une (300 ms, `jouerTic()`), chacune avec son étiquette
   (`N°28` / `SUR MESURE`), le `code` du danseur qui la danse et ses 5 contraintes
   dans une grille défilante, puis « ✅ C'est parti ».

Désactivable dans Config (`miseEnScene: false`) : le groupe est alors créé sans
animation et l'on arrive directement sur les rôles. La roue ne se rejoue pas :
le tirage est définitif (l'enseignant reste maître des cartes via l'onglet
**Groupes**).

## Rôles au kiosk

| Rôle | Écran |
| --- | --- |
| 🕺 Danseur | Contrat individuel, table « Qui danse quelle carte ? » (`D1` · `code 1115` · `N°28`), les N cartes en accordéon (5 contraintes chacune), procédé paramétré (ordres + déroulé), espace, rappel de sa carte |
| ⚖️ Juge | Code du danseur jugé, table du groupe observé (`🎯 observé` sur la ligne du danseur jugé), cartes + procédé, grille 4 indicateurs × 2 passages, exigences, 1 conseil, score en direct |
| 👁️ Observateur | Fiche de rôle complète : règle d'or, protocole, grille, profils, conseils, mémo, cartes espace |

Le compte à rebours « point final » a été retiré du kiosk : la durée reste un
réglage du professeur (`dureePointFinal`, utilisée dans les procédés et la carte
sur mesure), mais les élèves gèrent le « STATUE ! » avec l'enseignant.

## Modèle de données Firebase

```
<etab>/profs/<profCode>/<classe>/config              → { activite: 'danse' }
<etab>/profs/<profCode>/<classe>/danse/config        → configuration (contrats, groupes, modes)
<etab>/profs/<profCode>/<classe>/danse/tentatives    → push { code, juge, contrat, notes, cartes, … }
<etab>/profs/<profCode>/<classe>/danse/tirages       → {
    seance, maj,
    groupes: {
      'groupe-1': {
        label, codes: ['1234','5678','9012'],
        cartes: [7, 22, { perso: true, n: 0, … }],   // 1 par code, alignées
        organisation: 'vague', espace: { formation, distance, orientation },
        cree, maj
      }
    },
    cartes: { '1234': { cartes: [n], organisation, espace, timestamp } }   // héritage
  }
```

`groupe.cartes` est une liste de **références de cartes**, alignée sur
`groupe.codes` :

- un **entier** = numéro du catalogue (`7`, `22`…), unique dans la classe ;
- un **objet** = carte sur mesure, de même forme que `CARTES_PHRASE`, avec
  `n: 0` et `perso: true` (`majuscule`, `verbe`, `qualites`, `espace`,
  `pointFinal`, `dureePointFinal`). Elle traverse sans adaptation
  `lignesCarte()`, la roue, le kiosk, la TV et les exports.

`normaliserTirages()` migre silencieusement l'ancien format `trios` vers
`groupes` ; `cartes[code]` n'est conservé que pour les tirages individuels
historiques (et le mode solo).

## RGPD

- Aucun nom, prénom, photo ou identifiant réel dans Firebase : **uniquement le
  code personnel** (`codeAutoEval`) côté kiosk, et des codes danseur/juge.
- La résolution code → nom est faite **en local** (prof, Live, TV, exports).
- La configuration et les tirages sont non personnels.
- L'archivage Grist reprend les mêmes règles que les autres modules (repli
  Excel local si Grist n'est pas configuré).

## Connecteur grilles

`calculerNiveauxDanse(classe, eleveId, config, { niveau })` retourne :

| Clé | Valeur |
| --- | --- |
| `danse` | niveau global 1-4 (moyenne arrondie des deux axes) |
| `danse_execution` | meilleure exécution observée (1-4) |
| `danse_interpretation` | meilleure interprétation observée (1-4) |
| `danse_contrat` | niveau contrat ramené sur 1-4 |
| `danse_score` | meilleur score parlant |

Un critère de grille dont le nom contient « danse » (et « exécution »,
« interprétation » ou « contrat ») est rempli automatiquement. Un générateur de
données de test est disponible dans l'interface Grilles.

## Points d'intégration

- `src/js/modules/registry.js` : rien à faire, `danse-prof.js` s'auto-enregistre.
- `src/js/ui/prof/activities.js` : import du module, `viewDanseSettings`, bouton,
  Live, TV, transmission, archivage Grist.
- `maitre.html` : bouton `btnDisc-danse` + `<div id="viewDanseSettings">`.
- `eleve.html` : `<div id="danse-module">`.
- `src/js/ui/eleve/eleve-app.js` : branche `config.activite === 'danse'`.
- `src/js/modules/grilles/grilles-interface.js` et `grilles-import.js` : connecteur.

## Vérifications

```powershell
# Syntaxe de tous les fichiers du module (ESM)
Get-ChildItem src\js\modules\danse\*.js | ForEach-Object { node --check $_.FullName }
```

Contrôles effectués lors de l'implémentation des groupes (harnais Node jetable,
supprimé après validation, avec un faux `danse-firebase.js` en mémoire) :

- 5 procédés générés pour n = 3, 4, 5, 6 : nombre d'ordres, couverture des cartes
  1…n, phases non vides, aucun gabarit `{…}` restant ;
- `rotation()` / `pairesMiroir()` (n pair et impair) ;
- composition d'un groupe : 1 carte distincte par danseur, aucune carte partagée
  entre deux groupes, re-battage signalé quand il reste moins de cartes libres
  que de danseurs ;
- ajout/retrait de membre, remplacement d'une carte, relance des cartes et du
  procédé, suppression d'un groupe (cartes rendues au paquet) ;
- migration silencieuse `trios` → `groupes` et non-régression des tirages
  individuels hérités ;
- solo (1 code, 1 carte, pas de procédé) accepté ou refusé selon `soloAutorise` ;
- cartes sur mesure : normalisation des 8 paramètres (valeurs hors catalogue
  remplacées par la première valeur autorisée), `resoudreCarte()` renvoie
  l'objet complet, `libelleCarte()` renvoie `SUR MESURE`, `validerGroupe()`
  accepte un groupe mêlant numéros et cartes sur mesure ;
- `affecterCarteGroupe()` : affectation d'un numéro libre, d'une carte sur
  mesure (réutilisable dans deux groupes), refus d'une carte du catalogue déjà
  prise (autre groupe / autre danseur du même groupe), ancienne carte libérée ;
- `cartesUtilisees()` ignore les cartes sur mesure (elles ne consomment aucune
  carte du paquet de 30) ;
- `pairesCodeCarte()` : `code 1115` / `D5` / `N°28` / `SUR MESURE` toujours
  étiquetés, appariement conservé quand une référence est invalide au milieu
  (aucun décalage de carte), nombre de lignes = nombre de codes ; aucun
  « carte 1 » ni « cartes 1 → 3 » nu dans les procédés générés (n = 1…6) ;
- export Excel : colonnes `Place (D)`, `Carte du danseur` (`N°28` / `SUR MESURE`)
  et `Signature carte` dans **Contrats atteints** (une ligne par élève, avec nom,
  groupe et place) et **Tirages** (une ligne par danseur), plus `Détail des cartes`
  (5 contraintes par carte, y compris les cartes sur mesure) — plus aucun
  `[object Object]` dans la colonne `Carte` ;
- rendu de l'onglet **Groupes** sans navigateur (DOM factice) : une ligne par
  danseur, 30 cartes du catalogue dont les cartes prises grisées et nommées,
  8 sélecteurs « sur mesure », aperçu live, affectation enregistrée puis
  ancienne carte libérée ;
- kiosk : écran **Rôles** sans « Revoir le tirage », écran **Danseur** sans
  chrono, rafraîchissement automatique sur réaffectation, écrans de saisie
  (composition, juge, observateur) préservés, `cleanupDanseKiosk()` qui libère
  l'abonnement aux tirages ;
- contraste des pastilles : `texteSurFond()` choisit bien la meilleure des deux
  couleurs de texte pour chaque couleur de vitesse et chaque contrat (≥ 4,5:1,
  pire cas 4,51:1), blanc sur `#475569` / `#64748b` / `#111827`, anthracite sur
  orange / jaune / vert vif ; `teinteSurFondSombre()` ne remplace que les teintes
  trop sombres du mur TV ; plus aucun `text-slate-900` ni `bg-slate-950` dans le
  module.

Pour rejouer ces contrôles, recréer un dossier temporaire avec un
`package.json` `{ "type": "module" }`, y copier `danse-config.js`,
`danse-core.js`, `danse-tirages.js` et un faux `danse-firebase.js` exposant
`getDanseTiragesSnapshot` / `setDanseTirages` / `listenDanseTirages` en mémoire.

