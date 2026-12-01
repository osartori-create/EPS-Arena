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

L'évaluation est **centrée sur l'élève** : il déclare son niveau (rôle 🪞 **Je
m'évalue**), un camarade juge observe un passage et **confirme ou ajuste** ce
niveau. La progression officielle est donc l'auto-évaluation ; le score parlant
n'est qu'un indicateur secondaire (voir « Auto-évaluation »).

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
| `danse-config.js` | 30 cartes, 5 procédés (gabarits paramétriques), espace, mémo, grille, profils, conseils, 15 contrats, rôles (dont 🪞 auto-évaluation), config par défaut + `normaliserConfigDanse()` (migration des configs déjà transmises) |
| `danse-core.js` | Logique pure : niveau officiel (`niveauOfficiel`, `derniereAutoeval`, `autoevalPrecedente`, `contratDepuisAutoeval`), scores parlants (11 à 44, secondaires), validation de contrat/groupe, progression, tirages équilibrés, `genererProcede(id, n)`, cartes (`lettreCarte`, `libelleCarte`) et cartes sur mesure (`normaliserCartePerso`, `resoudreCarte`, `VOCABULAIRE_CARTE`), appariement `pairesCodeCarte()` + libellés `libelleCode` / `libellePlace` / `libelleContrat` / `libelleCarteLongue` / `signatureCarte` |
| `danse-firebase.js` | Chemins RTDB + relais anonyme (codes uniquement), `setDanseAutoeval()` pour le niveau officiel |
| `danse-tirages.js` | Groupes (composition, cartes, procédé, espace) + persistance ; migration `trios` → `groupes` ; `affecterCarteGroupe()` |
| `danse-roue.js` | Roue du destin gestuelle (canvas), révélation des cartes, feux d'artifice, fanfare, `jouerTic()` |
| `danse-kiosk.js` | Kiosk élève : composition du groupe → roue → Danseur / 🪞 Je m'évalue (grille tap-to-place des 15 niveaux) / Juge / Observateur |
| `danse-live.js` | Live « Mur des niveaux » + fiche élève locale (historique des auto-évaluations) |
| `danse-tv.js` | TV : répartition des niveaux par **couleur de contrat** (une carte par couleur, une barre par niveau, avatars des élèves), carte « Niveau non déclaré », score parlant secondaire et groupes |
| `danse-prof.js` | Interface prof (Config, Contrats, Groupes, Séance, Séquence) + transmission |
| `danse-exports.js` | Export Excel 4 feuilles (dont « Auto-évaluations ») + archivage Grist |

Connecteur grilles : `src/js/modules/grilles/connecteurs/danse.js`.


## Auto-évaluation (progression officielle)

L'évaluation du module est **centrée sur l'élève** : il déclare lui-même le
contrat qu'il estime avoir atteint, et le juge ne fait que **confirmer ou
ajuster**. Le niveau auto-déclaré est donc la progression officielle ; le score
parlant (grille du juge) devient un indicateur secondaire.

| Étape | Qui | Où | Effet |
| --- | --- | --- | --- |
| 1. Je déclare mon niveau | élève | kiosk, rôle 🪞 **Je m'évalue** | écrit `autoevals/<code>/<seance>` avec `source: 'eleve'` |
| 2. J'observe un passage | élève juge | kiosk, rôle ⚖️ **Je juge** | grille à 4 indicateurs, **un seul passage** |
| 3. Je confirme / j'ajuste | élève juge | même écran, après la grille | réécrit le **même** nœud avec `source: 'juge'` |
| 4. Je consulte | professeur | onglet **Séance**, Live, TV, export | lit le niveau officiel (et l'archive des séances) |

- L'écran **Je m'évalue** est une grille **tap-to-place** : deux emplacements en
  haut (`🪞 Mon niveau`, obligatoire, et `👥 Niveau du groupe`, facultatif avec
  un ✖ pour le retirer), puis les 15 contrats en **5 lignes de couleur × 3
  cartes**. Chaque carte affiche sa couleur, son libellé (`Vert N°2`), son
  titre, son **descriptif complet**, ses repères `exé x/4 · int y/4` et ses
  exigences éventuelles ; les cartes posées portent `✓ moi` / `👥 groupe`.
- L'élève touche un emplacement (surligné) puis une carte ; aucun glisser-déposer
  (peu fiable sur iPad). L'emplacement choisi reste visible en haut de l'écran
  (`sticky`) pendant le défilement de la grille.
- L'envoi reste **désactivé** tant que `moi` n'est pas choisi : un élève qui ne
  s'est jamais évalué n'a aucune carte présélectionnée. La séance en cours ou,
  à défaut, la précédente, sert de rappel et pré-remplit la grille.
- Le **niveau du groupe** est facultatif : il décrit le collectif (procédé,
  espace), pas la progression individuelle.
- Le juge voit le **niveau annoncé en indice** et ne peut que le confirmer ou en
  choisir un autre : `✅ Je confirme` / `✏️ J'ajuste`.
- Quand le juge ajuste, la déclaration de l'élève n'est pas perdue : elle reste
  l'historique des séances précédentes, et la tentative enregistre
  `contratAnnonce` (niveau annoncé) et `decision` (`confirmer` / `ajuster`).
- Un élève qui ne s'est jamais auto-évalué retombe sur `contratSuivant()` (repli
  historique), sans écrire de niveau à sa place.

Helpers purs correspondants (`danse-core.js`) :

| Fonction | Rôle |
| --- | --- |
| `autoevalsDuCode(autoevals, code)` | entrées d'un code, la plus récente d'abord |
| `derniereAutoeval(autoevals, code)` | dernière déclaration toutes séances |
| `autoevalDeSeance(autoevals, code, seance)` | version courante d'une séance (nœud que le juge réécrit) |
| `autoevalPrecedente(autoevals, code, seance)` | séance précédente la plus proche (archive) |
| `contratDepuisAutoeval(autoeval, contrats)` | fiche du contrat (couleur, libellé `Jaune N°2`) |
| `niveauOfficiel(autoevals, code, contrats)` | niveau de progression, `null` sans auto-évaluation |

## Score parlant (indicateur secondaire)

> Le score ne décide plus du passage d'un contrat : il documente la qualité
> observée du passage et alimente le conseil donné à l'élève.

Deux axes notés par le juge sur 4 (grille à 4 indicateurs, 3 cases chacun) :

```
exécution      = 1 + contacts tatami (0-2) + point final (0-2)        → 1..4
interprétation = 1 + contraste (0-2) + espace/organisation (0-2)      → 1..4
score parlant  = exécution × 10 + interprétation                      → 11..44
```

`evaluerContratDanse(contrat, notes, declarees)` continue de calculer
`valide` (`exécution ≥ cible` **et** `interprétation ≥ cible` **et** exigences
remplies) : cette valeur ne sert plus qu'à l'historique, au taux de réussite de
l'onglet **Séquence** et à la colonne « Contrat validé au score » de l'export.
La progression, elle, vient exclusivement de l'auto-évaluation.

## Les 15 contrats

5 couleurs × 3 niveaux, du plus accessible au plus exigeant :

| Couleur | Palier | Contrats |
| --- | --- | --- |
| Jaune | Premiers pas | 11 / 12 / 21 |
| Vert | En mouvement | 22 / 23 / 32 |
| Bleu | Le danseur | 33 / 34 / 43 |
| Rouge | L'interprète | 44 · 44 + contraste · 44 + orientations |
| Noir | L'artiste | 44 + contacts/statue · 44 + procédé/mémoire · 44 + regard public/création |

## Modes d'observation (« à par défaut » / verrou prof)

Ces deux modes ne changent **pas** la progression (qui vient de l'auto-évaluation) :
ils règlent le statut de l'observation du juge.

- **À par défaut** (`modeDefaut: 'individuel'`) : l'observation est enregistrée
  avec `valideParProf: true`.
- **Verrou prof** (`validationProfRequise: true`) : l'observation est écrite avec
  `valideParProf: false` ; le professeur l'entérine dans l'onglet **Séance**.

Dans les deux cas, le niveau affiché à l'élève reste celui de son auto-évaluation
(ou de l'ajustement du juge, qui est la même information).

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

### Vocabulaire affiché : place (D), code, carte (lettre)

Trois repères se croisent sur les écrans (position du danseur, code personnel,
carte du catalogue) : ils sont **toujours étiquetés**, et une carte ne s'écrit
**jamais en chiffres** — un nombre ressemblerait au code personnel de l'élève.

| Repère | Exemple | Sens | Origine |
| --- | --- | --- | --- |
| place | `D5` | position du danseur dans le groupe (ordre du procédé) | calculée, jamais stockée |
| code | `code 1115` | numéro personnel anonyme de l'élève (`codeAutoEval`) | Firebase |
| carte | `AB` | carte 28 du catalogue (paquet de 30), affichée par sa lettre | `groupe.cartes[i]` (entier) |
| carte | `SUR MESURE` | carte composée par le professeur (aucune lettre) | `groupe.cartes[i]` (objet `perso`) |

`lettreCarte(n)` (`danse-core.js`) est la **source unique** de l'étiquette :
1 → `A`, 8 → `H`, 26 → `Z`, puis 27 → `AA`, 28 → `AB`, 29 → `AC`, 30 → `AD`
(notation des colonnes de tableur). Le numéro reste un **entier** dans Firebase,
dans `groupe.cartes` et dans la logique de tirage : seule l'étiquette change,
aucune donnée à migrer. Comme `libelleCarte()` renvoie cette lettre, la table du
kiosk, l'accordéon des cartes, la roue (secteurs et badges), l'interface prof,
la TV, le Live et la colonne `Carte du danseur` de l'export Excel suivent tous.
Les **contrats** (`Jaune`, `Jaune N°2`…) gardent leur numéro : ce ne sont pas
des cartes, et ce numéro ne peut plus être confondu avec une lettre.

`pairesCodeCarte(groupe)` (dans `danse-core.js`) est la **source unique** de
l'appariement : `[{ place, index, code, ref, carte }]`, index toujours alignés
(une référence invalide laisse un trou au lieu de décaler les cartes des
danseurs suivants). Tous les écrans « qui a quelle carte ? » en découlent :
kiosk (Rôles, Danseur, Juge), roue du destin, prof, Live, TV et Excel.
Le kiosk n'affiche que les codes (RGPD) ; le prof, le Live et la TV résolvent
le nom en local (prénom + initiale).

### Affectation des cartes (onglet Groupes)

Chaque danseur est listé sur une ligne `D1 · 👤 code 1234 · 🎴 H ▸ · 🔄 · ✖` :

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
timeline. Aucune carte n'y est nommée par un nombre : on parle de « la carte de
D3 » — les cartes sont désignées par leur place, jamais par une étiquette qui
se confondrait avec le code personnel d'un élève.

## Mise en scène du tirage

À la première entrée du groupe au kiosk (localStorage :
`eps_arena_danse_tirage_v2_<classe>`, clé = id du groupe) :

1. **Roue du destin** — secteurs colorés par famille de vitesse, libellés
   par la lettre de la carte (`A`…`AD`, ou `SUR MESURE` pour une carte créée par
   le professeur). L'élève
   **glisse la roue au doigt** (Pointer Events, `touch-action:none`) :
   la rotation suit le doigt, la vitesse du geste détermine le nombre de tours
   (3 à 12), puis la roue décélère et s'arrête sur la carte du groupe.
   Le bouton « Tourner la roue » reste disponible (souris / accessibilité).
2. **Feux d'artifice + fanfare** (canvas et Web Audio, aucun fichier son).
3. **Révélation** — « 🎴 La phrase de notre groupe — N cartes » : les cartes
   apparaissent une par une (300 ms, `jouerTic()`), chacune avec son étiquette
   (`AB` / `SUR MESURE`), le `code` du danseur qui la danse et ses 5 contraintes
   dans une grille défilante, puis « ✅ C'est parti ».

Désactivable dans Config (`miseEnScene: false`) : le groupe est alors créé sans
animation et l'on arrive directement sur les rôles. La roue ne se rejoue pas :
le tirage est définitif (l'enseignant reste maître des cartes via l'onglet
**Groupes**).

## Rôles au kiosk

| Rôle | Écran |
| --- | --- |
| 🕺 Danseur | Son **niveau officiel** (auto-évalué) + rappel de la séance précédente, table « Qui danse quelle carte ? » (`D1` · `code 1115` · `AB`), les N cartes en accordéon (5 contraintes chacune), procédé paramétré (ordres + déroulé), espace, rappel de sa carte, raccourci 🪞 |
| 🪞 Je m'évalue | Les 15 contrats groupés par couleur, sélecteur **Mon niveau** + **niveau du groupe** facultatif, rappel de la séance précédente, aperçu du contrat choisi, historique des auto-évaluations, bouton 📤 |
| ⚖️ Juge | Code du danseur jugé, **niveau annoncé** en indice (provenance + niveau de groupe + séance précédente), table du groupe observé (`🎯 observé`), cartes + procédé, grille 4 indicateurs × **1 passage**, exigences, 1 conseil, score indicatif, puis `✅ Je confirme` / `✏️ J'ajuste` |
| 👁️ Observateur | Fiche de rôle complète : règle d'or, protocole, grille, profils, conseils, mémo, cartes espace |

L'ordre du menu suit `ROLES_DANSE` (`danse-config.js`) et chaque rôle peut être
fermé depuis l'onglet **Config** (`role.actif`).

Le compte à rebours « point final » a été retiré du kiosk : la durée reste un
réglage du professeur (`dureePointFinal`, utilisée dans les procédés et la carte
sur mesure), mais les élèves gèrent le « STATUE ! » avec l'enseignant.

## TV (mode diffusion)

La TV est calquée sur la TV **Contrats** de l'escalade (`escalade-contrats-tv.js`) :
même mur anthracite (`#0f172a`), mêmes cartes arrondies (`#1e293b`, bordure
`#334155`), mêmes **barres colorées remplies d'avatars**.

- **Une carte par couleur** de la progression (Jaune → Noir), avec son emoji et
  son palier (`🌱 Jaune — Premiers pas`), puis **une barre par niveau** de la
  couleur (`N°1`, `N°2`, `N°3`) : libellé à gauche, barre à la couleur du
  contrat, **avatars des élèves** à l'intérieur, effectif et pourcentage à
  droite. Toutes les barres partagent la même échelle (le plus gros effectif de
  la classe fait 100 %) : la progression de la classe se lit d'un coup d'œil,
  du jaune au noir.
- La carte **🪞 Niveau non déclaré** referme le mur et compte les élèves sans
  auto-évaluation ni score validé — aucun niveau n'est inventé.
- Niveau affiché = **niveau officiel** (`niveauOfficiel`), avec repli sur le
  dernier contrat validé au score du juge (`contratAtteint`, lui-même filtré par
  `tentativesBadge` en mode verrou prof).
- Second rideau, sous le mur : **🏅 Meilleur score parlant** (indicateur
  secondaire, 6 premiers) et **👥 Groupes de la séance** (place `D1`, nom résolu
  en local, `code 1115`, carte `AB` / `SUR MESURE`, procédé).
- Les **photos** sont résolues en local (`getPhotoUrl`) et mises en cache : le
  mur se rafraîchit à chaque validation kiosk sans re-résoudre les images, et un
  rendu asynchrone ancien ne peut pas écraser un rendu plus récent (jeton de
  rendu). Le conteneur défile verticalement et **conserve sa position de
  défilement** entre deux rafraîchissements.
- Contraste : le titre d'une carte et le libellé de ses barres utilisent
  `teinteSurFondSombre()` (le contrat **Noir** s'affiche en gris clair sur le
  mur, jamais en `#111827`), et les barres portent une bordure blanche
  translucide pour rester visibles sur le noir.

## Modèle de données Firebase

```
<etab>/profs/<profCode>/<classe>/config              → { activite: 'danse' }
<etab>/profs/<profCode>/<classe>/danse/config        → configuration (contrats, groupes, modes)
<etab>/profs/<profCode>/<classe>/danse/tentatives    → push { code, juge, contrat, contratAnnonce, decision,
                                                              notes, cartes, scoreParlant, … }
<etab>/profs/<profCode>/<classe>/danse/autoevals     → {
    '1115': {
      1: { moi: 'jaune-1', groupe: null,       source: 'eleve', seance: 1, timestamp: … },
      2: { moi: 'vert-1',  groupe: 'jaune-2',  source: 'eleve', seance: 2, timestamp: … },
      3: { moi: 'vert-2',  groupe: 'jaune-2',  source: 'juge',  seance: 3, timestamp: … }
    }
  }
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

`autoevals/<code>/<seance>` est **le niveau officiel** : un nœud par séance, que
le juge réécrit (`source: 'juge'`) après avoir confirmé ou ajusté la déclaration
de l'élève. `moi` = identifiant du contrat (`jaune-1`…`noir-3`), `groupe` =
contrat estimé pour le groupe (facultatif, conservé lors d'un ajustement),
`timestamp` posé par l'écrivain. Aucune donnée nominative : code + identifiants
de contrat uniquement.

`groupe.cartes` est une liste de **références de cartes**, alignée sur
`groupe.codes` :

- un **entier** = numéro du catalogue (`7`, `22`…), affiché par sa lettre (`G`, `V`…), unique dans la classe ;
- un **objet** = carte sur mesure, de même forme que `CARTES_PHRASE`, avec
  `n: 0` et `perso: true` (`majuscule`, `verbe`, `qualites`, `espace`,
  `pointFinal`, `dureePointFinal`). Elle traverse sans adaptation
  `lignesCarte()`, la roue, le kiosk, la TV et les exports.

`normaliserTirages()` migre silencieusement l'ancien format `trios` vers
`groupes` ; `cartes[code]` n'est conservé que pour les tirages individuels
historiques (et le mode solo).

## RGPD

- Aucun nom, prénom, photo ou identifiant réel dans Firebase : **uniquement le
  code personnel** (`codeAutoEval`) côté kiosk, des codes danseur/juge et des
  identifiants de contrat (`autoevals`) ou des cartes (`tirages`).
- La résolution code → nom est faite **en local** (prof, Live, TV, exports).
- La configuration et les tirages sont non personnels ; les auto-évaluations ne
  contiennent aucun texte libre (uniquement `moi`, `groupe`, `source`, `seance`,
  `timestamp`).
- L'archivage Grist reprend les mêmes règles que les autres modules (repli
  Excel local si Grist n'est pas configuré).

## Connecteur grilles

`calculerNiveauxDanse(classe, eleveId, config, { niveau })` retourne :

| Clé | Valeur |
| --- | --- |
| `danse` | niveau global 1-4 (moyenne arrondie des deux axes) |
| `danse_execution` | meilleure exécution observée (1-4) |
| `danse_interpretation` | meilleure interprétation observée (1-4) |
| `danse_contrat` | niveau contrat **officiel** (auto-évaluation, ajustée par le juge) ramené sur 1-4 ; repli sur le score du juge si l'élève ne s'est jamais auto-évalué |
| `danse_score` | meilleur score parlant |
| `danse_badge` | libellé du niveau (`Vert N°1`) |

Le connecteur lit désormais **deux** nœuds (`tentatives` et `autoevals`) et ne
résout qu'une fois les deux reçus. Les clés `danse_execution`,
`danse_interpretation` et `danse_score` restent issues de la grille
d'observation ; `danse` ne bascule sur `danse_contrat` que si aucune observation
n'existe.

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

# Aucun « N° » de carte ne doit subsister : seul le suffixe de contrat en garde un
Select-String -Path src\js\modules\danse\*.js -Pattern 'N°'
```

Contrôles effectués lors de la refonte « auto-évaluation » (trois harnais Node
jetables, supprimés après validation : `danse-config.js` + `danse-core.js`,
`danse-exports.js` avec des stubs des services et de Firebase, et l'écran kiosk
🪞 **Je m'évalue** avec les fonctions extraites de `danse-kiosk.js` et un DOM
factice) :

- `libelleContrat()` → `Jaune N°2`, `Noir N°3` ; `infoContrat()` donne le rang, le
  numéro dans la couleur, la couleur et le suffixe, et renvoie `null` pour un
  contrat absent de la liste (aucune pastille classée -1) ;
- `autoevalsDuCode()` : tri du plus récent au plus ancien, code inconnu ou vide →
  `[]` ; `derniereAutoeval()`, `autoevalDeSeance()`, `autoevalPrecedente()`
  (séance 3 → séance 2, séance 2 → séance 1, séance 1 → `null`) ;
- `niveauOfficiel()` : `Vert N°2` avec sa couleur et son niveau de groupe, `null`
  sans auto-évaluation ou si le contrat stocké n'existe plus ; `contratAtteint()`
  (repli au score) inchangé ;
- `normaliserConfigDanse()` : une configuration ancienne (sans rôle `autoeval`)
  reçoit le rôle **ouvert**, un rôle volontairement fermé reste fermé, les
  contrats modifiés et la séance courante sont conservés ;
- `ROLES_DANSE` = `danseur`, `autoeval`, `juge`, `observateur` ; la config par
  défaut donne 15 contrats au rôle danseur et aucun au rôle auto-évaluation ;
- export **Auto-évaluations** : une ligne par code × séance, tri code puis séance,
  nom résolu en local, niveau lisible (`Vert N°2`), source (`élève` / `juge`),
  niveau de groupe, horodatage ISO, code sans élève → nom vide ;
- export **Contrats atteints** : `niveau_auto` / `niveau_source` /
  `niveau_groupe` / `niveau_precedent` viennent de l'auto-évaluation,
  `contrat_atteint` du score, couleur = celle du niveau officiel, élève sans code
  → colonnes vides ;
- écran kiosk 🪞 : **15 cartes** (une par contrat), 5 groupes de couleur,
  descriptif complet, repères `exé x/4 · int y/4`, exigences, marqueurs
  `✓ moi` / `👥 groupe` ; emplacement `Mon niveau` surligné quand il est actif,
  `Niveau du groupe` avec son bouton ✖ ; plus aucun `<select>` ; envoi
  **désactivé** sans niveau personnel et actif dès qu'une carte est posée.

Contrôles effectués lors de la refonte de la **TV** (harnais Node jetable,
supprimé après validation : `danse-tv.js` avec `danse-config.js`,
`danse-core.js`, `danse-tirages.js` et `danse-live.js` copiés dans un dossier
temporaire, un faux `danse-firebase.js` en mémoire et un faux
`admin-service.js` fournissant élèves et photos) — **29 contrôles** :

- 5 cartes de couleur avec leur palier (`🌱 Jaune — Premiers pas` …), **15
  barres** `N°1`…`N°3`, 6 avatars (2 photos locales, 4 replis 👤) ;
- répartition : quatre auto-évaluations (`jaune-1`, `jaune-2`, `vert-2`,
  `noir-1`), **repli score du juge** (un élève jamais auto-évalué rangé dans
  `Bleu N°1`), et un élève sans rien dans l'unique barre **Aucun** de la carte
  « Niveau non déclaré » ;
- pourcentages sur l'effectif total, barres à l'échelle du plus gros effectif,
  aucun `undefined` dans le HTML ;
- contraste : en-tête Jaune dans sa couleur, en-tête Noir éclairci (`#e2e8f0`),
  barre noire bordée de blanc ;
- second rideau : score parlant marqué « indicateur secondaire », groupes
  (`Groupe 1`, `Alice M.`) ; classe vide → message dédié ; le désabonnement
  renvoyé par `renderDanseTV()` est bien une fonction.

Contrôles effectués lors de l'implémentation des groupes (harnais Node jetable,
supprimé après validation, avec un faux `danse-firebase.js` en mémoire) :

- `lettreCarte()` : 1 → `A`, 8 → `H`, 26 → `Z`, 27 → `AA`, 28 → `AB`, 30 → `AD`
  (30 lettres distinctes), refus hors catalogue (`0`, `31`, valeur non numérique) ;
  `libelleCarte()` renvoie la lettre, `libelleCarteLongue()` → `carte H`, et une
  carte sur mesure reste `SUR MESURE` / `carte sur mesure` ; plus aucun `N°` de
  carte dans le module (seuls les contrats gardent un numéro, ex. `Jaune N°2`) ;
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
- `pairesCodeCarte()` : `code 1115` / `D5` / `AB` / `SUR MESURE` toujours
  étiquetés, appariement conservé quand une référence est invalide au milieu
  (aucun décalage de carte), nombre de lignes = nombre de codes ; aucun
  « carte 1 » ni « cartes 1 → 3 » nu dans les procédés générés (n = 1…6) ;
- export Excel : colonnes `Place (D)`, `Carte du danseur` (`AB` / `SUR MESURE`)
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
Pour les exports, copier en plus `danse-exports.js` dans une arborescence
`src/js/modules/danse/` avec des stubs de `services/{admin,export,archive}-service.js`
et de `core/firebase-service.js`.

