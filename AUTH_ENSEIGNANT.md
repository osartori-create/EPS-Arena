# EPS-Arena — Comptes enseignants et comptes de groupe

Ce document décrit la mise en place de l'authentification (e-mail / mot de passe)
et des règles de sécurité de la Realtime Database.

**Principe directeur : un espace de données par COMPTE, pas par établissement.**
Chaque professeur écrit dans `data/profs/<son uid>`. Deux collègues qui se
partagent un iPad ne peuvent donc plus viser le même dossier : changer de
professeur, c'est changer d'uid.

> ### ⚠️ Comptes de groupe : masqués
>
> Depuis les **sessions de classe** (« Publier la classe » → lien/QR `?s=…` →
> « Terminer », voir `TUTORIEL_CONTRATS_KIOSK.md`), un iPad rejoint une séance
> **sans aucun compte**. Le bloc d'administration **📱 Comptes de groupe
> (iPads)** et le bouton **🔑** des pages kiosk sont donc **masqués** :
> `AFFICHER_COMPTES_GROUPE = false` dans `src/js/config/constants.js`.
>
> - Usage courant : ne rien jumeler, publier une session.
> - Pour rouvrir le jumelage : passer ce drapeau à `true`. Aucun autre
>   changement — les comptes existants, leurs `grants` et les liens déjà
>   distribués restent valides.
>
> La session n'est pas propre aux Contrats : `maitre.html` propose le même
> bouton **📡 Publier la classe** pour toutes les activités, et son QR ouvre
> `eleve.html?s=<jeton>` (verrou « ⏹ Terminer » compris). Le code partagé est
> `src/js/core/session-classe.js` + `src/js/core/session-firebase.js`.
>
> Les sections ci-dessous décrivent le mécanisme complet, conservé tel quel.

---

## 1. Ce que ça change, ce que ça ne change pas

**Ce qui change**

- Un professeur crée un **compte** (e-mail + mot de passe). La création
  **ouvre immédiatement son espace** : il n'y a plus de « code prof » à
  revendiquer.
- L'adresse doit être une **vraie boîte** : c'est ce qui rend la
  **récupération du mot de passe** possible sans passer par la console.
- Les iPads de kiosk reçoivent un **compte de groupe** : un compte dédié,
  créé par le professeur, dont le droit pointe vers **son** espace
  (`grants/<uid>/proprio`).

**Ce qui ne change pas**

- L'application continue de lire **une seule clé** dans le navigateur
  (`eps_arena_profCode`, qui contient désormais l'uid) : après connexion elle
  la réécrit et recharge, exactement comme avant.
- Cette clé est **vérifiée à chaque chargement** (`core/espace-local.js`) : si
  l'appareil adresse encore un autre espace — ancien code prof conservé après
  la migration, autre compte sur le même iPad — elle est réécrite et la page
  recharge, une seule fois. Sans ce contrôle, une session restaurée par
  Firebase ne repassait jamais par la connexion : l'appareil visait un dossier
  inexistant et **tous les modules paraissaient vides**, sans aucune erreur.
- Aucun module métier n'a été modifié. Les 130 chemins déjà écrits dans les
  modules (`${getEtab()}/profs/${uid}/…`) restent valides tels quels.
- Élèves, évaluations, photos, groupes, carnet restent **locaux** (localStorage
  et IndexedDB), et la sauvegarde JSON (`Administration → Synchronisation`)
  continue de fonctionner à l'identique.
- Le mot de passe n'est **jamais** stocké dans la base : Firebase
  Authentication ne conserve qu'une empreinte salée, et la page ne réécrit
  jamais le mot de passe dans un fichier.

---

## 2. Le modèle de données

Trois nœuds, plus les données :

```
data/profs/<uid>/…                            ← séances d'un professeur
owners/<uid>   = { email, createdAt, groupes } ← sa fiche
grants/<uid>   = { proprio: <uidProf>, gid }   ← compte de groupe (iPad)
```

- `data/profs/<uid>` : l'espace de travail. `<uid>` est l'identifiant Firebase
  du compte — stable, jamais l'e-mail (qui peut changer et qui est une donnée
  personnelle).
- `owners` : la fiche du professeur. Elle matérialise l'espace (« ce compte
  est propriétaire ») et sert à retrouver ses comptes de groupe. Son champ
  `email` n'est qu'un **reflet** de l'adresse Firebase : il ne sert jamais à
  autoriser quoi que ce soit.
- `grants` : le droit d'un compte de groupe. `proprio` désigne l'espace visé ;
  supprimer ce nœud révoque l'iPad immédiatement.

**Aucune règle ne regarde `emailVerified`** — et c'est volontaire. Un jeton
d'authentification n'est rafraîchi qu'à intervalles : une condition sur
`emailVerified` dans les règles pourrait couper l'accès aux séances d'un
professeur déjà installé. La vérification n'est donc plus un contrôle d'accès
du tout ; elle garantit seulement qu'un mot de passe pourra être récupéré.


---

## 3. Mise en place, dans cet ordre

> ⚠️ **L'ordre est impératif.** Les données doivent être migrées AVANT de
> publier les règles finales, sinon l'application cherche `data/` là où il n'y
> a encore rien (voir § 6 pour réparer).

### Étape 0 — Sauvegarder et activer le fournisseur

1. `maitre.html` → **⚙️ Administration → 🔁 Synchronisation** →
   « 📤 Télécharger la sauvegarde ». Range le fichier `EPS-Arena_sync_*.json`.
2. Console Firebase → **Authentication → Sign-in method** :
   - **E-mail/Mot de passe** : *Activer* ;
   - **Anonyme** : **laisser activé** — les iPads élèves en dépendent (ils
     n'ont pas de compte et envoient leurs résultats en session anonyme).

### Étape 1 — Publier les règles de transition

Console Firebase → **Realtime Database → Règles** → coller le contenu de
[`database.rules.etape1.json`](database.rules.etape1.json) → **Publier**.

À ce stade, `owners` et `grants` sont verrouillés, mais les données restent
ouvertes à tout compte authentifié : **rien ne casse**, on peut avancer sans
précipitation.

### Étape 2 — Migrer les données vers `data/profs/<uid>`

1. Console → **Realtime Database → Données → ⋮ → Exporter un JSON** : fais un
   export **frais de la racine** (il doit contenir `owners` et `grants`).
2. Sur le poste de développement :

   ```bash
   node tools/migrer-chemin-a.mjs <export.json>              # simulation
   node tools/migrer-chemin-a.mjs <export.json> --ecrire migration-chemin-a.json
   ```

   Le script affiche ce qu'il va produire, ce qu'il écarte et ce qu'il
   supprime. Il refuse d'écrire si un nœud racine inattendu contient des
   données : mieux vaut s'arrêter que perdre des photos ou des archives.
3. Console → **Données → ⋮ → Importer un JSON**, à la **racine**, avec
   `migration-chemin-a.json`.

L'import **remplace** le contenu de la base : `etablissements` et `claims`
disparaissent, `data/profs/<uid>` apparaît. C'est voulu.

> Le RNE `0681932F` (bac à sable d'un collègue, données vides) est abandonné :
> son contenu reste dans l'export de sauvegarde, et il se recrée en une minute
> si le besoin revient. Aucun mécanisme d'association n'est maintenu.

### Étape 3 — Créer le compte du professeur (ouvre l'espace)

1. `maitre.html` → **Administration → 🔐 Compte enseignant** → « Créer un compte ».
   - Utilise une **vraie adresse** (académique ou personnelle) : un lien de
     vérification y est envoyé immédiatement.
   - Le mot de passe doit faire **6 caractères minimum**, et il n'est stocké
     nulle part : note-le.
   - La création **ouvre l'espace** (`owners/<uid>`) et pointe l'appareil
     dessus : la page recharge directement au bon endroit.
2. Ouvre le mail « Vérifie ton adresse » (regarde aussi les indésirables),
   clique sur le lien, puis reviens au bloc du compte et clique sur
   **« ✅ J'ai ouvert le lien »**. Un bandeau orange rappelle l'état tant que
   l'adresse n'est pas vérifiée — cela ne bloque aucun accès.
3. **Vérifie que tes classes, tes séances et tes élèves sont toujours là.**
   C'est le contrôle qui valide l'étape 2.

> Compte créé avant ce changement (donc avec un code prof) : à la première
> connexion, `assurerEspaceProprietaire()` recrée la fiche manquante et
> l'appareil bascule sur `data/profs/<uid>`.

### Étape 4 — Publier les règles finales

Console Firebase → **Realtime Database → Règles** → coller le contenu de
[`database.rules.json`](database.rules.json) → **Publier**.

Ce que ces règles garantissent :

- `owners` et `grants` ne sont lisibles et modifiables que par leur titulaire,
  et un professeur ne peut créer un `grants` que vers **son** espace.
- L'écriture dans `data/profs/<uid>` est réservée :
  - au **propriétaire** (`auth.uid === uid`),
  - à un **compte de groupe** dont le `grants` pointe vers cet uid,
  - aux **sessions anonymes** (`auth.token.email` absent) — ce sont les iPads
    élèves, qui n'ont pas de compte et doivent envoyer montées, temps et
    passages.
- `sessions/<jeton>` est **lisible par tout compte authentifié** — le jeton
  (~100 bits) est le secret — mais **écrit uniquement par son propriétaire**
  (`newData.proprio === auth.uid`). C'est ce nœud qui porte le lien de session
  « Escalade – Contrats » (`contrats-eleve.html?s=…`) et son verrouillage.
  Aucun `.read` n'existe sur le nœud parent `sessions` : impossible d'énumérer
  les sessions ouvertes.

Conséquence utile : **révoquer un `grants` coupe réellement l'écriture** d'un
compte de groupe, même si son iPad garde sa session ouverte. Sans la clause
`auth.token.email == null`, un simple `auth != null` aurait laissé passer ce
compte révoqué.

Ce que ces règles ne garantissent pas : une session anonyme peut écrire dans
n'importe quel `data/profs/<uid>`. C'est le prix des iPads élèves sans compte.
L'isolation repose donc surtout sur l'**adressage** (chacun écrit dans le
dossier de son uid, désigné par son lien/QR). Voir § 5, « Limites connues ».

> **Ce fichier n'est pas publié automatiquement.** `.gitlab-ci.yml` déploie les
> pages, pas les règles : le contenu de `database.rules.json` doit être **collé
> à la main** dans Console Firebase → Realtime Database → Règles (puis
> « Publier »). Sans ce copier-coller, `sessions/<jeton>` reste inaccessible et
> le QR de session affichera un kiosk vide.

> **Avant de publier**, vérifier la règle dans le simulateur de la console
> (Realtime Database → Règles → Simulateur) sur les trois cas : session
> anonyme (écriture acceptée), compte enseignant sur son uid (acceptée), compte
> de groupe avec `grants` (acceptée), compte de groupe sans `grants` (refusée).

### Étape 5 — Jumeler les iPads *(désactivée par défaut)*

> ⚠️ Cette étape est **masquée** depuis l'arrivée des sessions de classe :
> `AFFICHER_COMPTES_GROUPE = false` (`src/js/config/constants.js`). Le bloc
> « 📱 Comptes de groupe (iPads) » de l'administration n'est plus rendu et le
> bouton 🔑 n'est plus injecté dans les pages kiosk (un lien de jumelage
> ouvert par erreur est ignoré, ses secrets sont effacés de l'adresse).
> Le mécanisme reste entier : repasser le drapeau à `true` rouvre tout ce qui
> est décrit ci-dessous.

1. Sur le poste du professeur : **Administration → 🔐 Compte enseignant →
   📱 Comptes de groupe** → donner un libellé (« iPad 1 — 6eA ») → « Créer ».
2. Un panneau affiche **une seule fois** l'e-mail, le mot de passe et un
   **lien de jumelage** de la forme
   `contrats-eleve.html?owner=<uid>#e=…&p=…`, avec un QR et un bouton
   « 💾 Fichier à AirDrop-er ».
   La liste **« Page ouverte par le lien »** choisit ce que l'iPad ouvrira :
   kiosk Contrats (défaut), kiosk EPS-Arena (`eleve.html`) ou veilleur.
   Le choix est mémorisé sur le poste et s'applique aux liens suivants.
3. Sur l'iPad : AirDrop du fichier (ou ouverture du lien), puis
   **ouvrir le lien** ou coller son contenu dans le panneau 🔑 du kiosk
   (bouton discret en bas à droite).
4. La page recharge : le kiosk travaille exactement comme avant, mais avec un
   compte dont le droit pointe vers **ton** espace.

> Le mot de passe n'est affiché qu'une fois : il n'est jamais écrit dans la
> base. Perdu ? **Révoque** le groupe et recrée-le (30 secondes).

La page `contrats.html` affiche ce même panneau **« 🔐 Compte enseignant »** :
on y lit l'adresse du compte et l'uid de l'espace. Tant qu'un compte est
connecté, le champ « Espace (uid) » y est **verrouillé** sur cet uid — viser un
autre dossier par erreur devient impossible. Sans compte, la page travaille en
démonstration dans l'espace `CONTRATS`. Un iPad jumelé, lui, ne voit plus le
lien « Professeur » : l'administration de l'espace reste sur le poste du
professeur.

> **Cas rare, volontairement muet** : ce panneau n'a **pas** d'état « compte de
> groupe ». Un navigateur encore connecté avec un compte technique d'iPad
> (`grants/<uid>`, adresse `@gym.invalid`) voit l'écran de connexion ordinaire,
> comme un navigateur neuf — et le badge de l'espace affiche seulement
> « espace … · connecté ». Saisir sa propre adresse dans ce formulaire remplace
> la session et reprend la main. Ne pas réintroduire de texte technique
> (adresse `@gym.invalid`, uid, « révoquer ») dans cette tuile.

### ⚠️ Ne pas désactiver la connexion anonyme

Contrairement à ce que laissait croire l'ancienne procédure : **laisser
« Anonyme » activé**. Les iPads élèves n'ont pas de compte et écrivent leurs
résultats en session anonyme. La couper casserait toutes les activités élève.

Contrôle rapide : dans `maitre.html` (connecté), puis sur chaque iPad,
vérifier que les séances s'affichent et qu'une évaluation arrive bien.

### Le risque réel à surveiller : l'iPad resté sur un autre professeur

Puisque l'espace est choisi par l'uid mémorisé sur l'appareil, un iPad jumelé
pour un collègue continue d'écrire dans **son** espace tant qu'on ne le
re-jumelle pas. Concrètement : si Martin note sur l'iPad resté configuré pour
Dupont, les données partent chez Dupont.

Réflexes :
- jumeler les iPads **au moment de la passation**, pas la veille ;
- vérifier le libellé et l'espace affichés dans le panneau 🔑 avant la séance ;
- en cas de doute, recréer le groupe et **rouvrir le lien** : c'est immédiat.

Contrôle rapide : dans `maitre.html` (connecté), puis sur chaque iPad,
vérifier que les séances s'affichent et qu'une évaluation arrive bien.

### Vérification de l'adresse, mot de passe et adresse du compte

Le bloc **🔐 Compte enseignant** ouvre un volet **« 🔧 Sécurité du compte »** :

- **Changer le mot de passe** : mot de passe actuel + nouveau (saisi deux
  fois). Rien n'est écrit dans la base ni sur l'appareil.
- **Changer d'adresse** : un lien de confirmation part vers la **nouvelle**
  adresse ; celle-ci ne remplace l'actuelle qu'une fois le lien ouvert. Une
  faute de frappe ne peut donc pas fermer l'accès au compte.
- **Mot de passe oublié** (écran de connexion) : le lien de réinitialisation
  arrive par courriel — à condition que l'adresse soit vérifiée. Pour un
  compte de groupe, il n'y a pas de boîte : **révoque** le groupe et recrée-le.

Ce qui n'est plus bloqué du tout : la vérification de l'adresse **ne conditionne
plus aucun accès**. Créer un compte ouvre l'espace immédiatement. La
vérification reste utile — sans elle, un mot de passe oublié ne peut pas être
récupéré par courriel.

---

## 4. Pannes courantes

| Message | Cause | Solution |
|---|---|---|
| « Le fournisseur E-mail/Mot de passe n'est pas activé… » | Étape 0.2 oubliée | Console → Authentication → Sign-in method |
| « Les règles de la base refusent cette opération » | Compte sans `owners` ni `grants` | Se connecter / re-jumeler l'iPad |
| Le bloc Compte enseignant affiche « Espace non ouvert » | Fiche `owners/<uid>` absente | Cliquer **« Créer mon espace »** |
| Le kiosk affiche « Aucune classe publiée » alors que les classes existent | iPad jumelé sur l'espace d'un autre professeur | Lire l'espace dans le panneau 🔑, puis re-jumeler |
| Le kiosk écrit mais rien n'apparaît chez le professeur | iPad jamais jumelé : il vise `DEFAULT` | Ouvrir le lien de jumelage (étape 5) |
| « Ce compte de groupe n'a plus d'accès… » | `grants` révoqué | Recréer un compte de groupe et re-jumeler |
| Aucun mail de vérification | Indésirables, adresse erronée, quota | « 📧 Renvoyer le mail » ; sinon corriger l'adresse (§ Sécurité) |
| « Trop de tentatives. Patiente quelques minutes. » | Quota d'envoi de Firebase | Attendre un quart d'heure, puis renvoyer |
| « Reconnecte-toi avant de refaire cette opération » | Session trop ancienne (mot de passe / adresse) | Se déconnecter, se reconnecter, recommencer |

Le panneau 🔑 du kiosk indique toujours la session en cours et l'espace visé
(`e-mail — espace 4AbCdEf…`) : c'est le premier endroit à consulter.

---

## 5. Garanties et limites

**Garanti par les règles**

- `owners/<uid>` et `grants/<uid>` ne sont lisibles et modifiables que par leur
  titulaire.
- Un professeur ne peut créer un `grants` que vers **son** espace
  (`proprio === auth.uid`) : personne ne peut s'attribuer l'espace d'un autre.
- Révoquer un groupe (`supprimer` dans l'interface) coupe l'accès
  immédiatement, même si le mot de passe circule encore.

**Limites connues (à assumer)**

- **`data/` reste ouvert aux sessions anonymes.** Les iPads élèves écrivent
  sans compte ; on ne peut donc pas exiger `auth.uid === <uid>` pour eux. Une
  session anonyme peut, en théorie, écrire dans n'importe quel
  `data/profs/<uid>`. L'isolation est donc une **isolation d'adressage** :
  chaque appareil écrit dans le dossier désigné par son lien, et le risque
  résiduel est un appareil mal jumelé (voir « Le risque réel à surveiller »).
  Les comptes nommés (enseignant, compte de groupe), eux, sont contrôlés :
  un compte de groupe révoqué ne peut plus écrire, même session ouverte.
- **L'uid circule dans le lien et le QR.** Ce n'est pas un secret : il
  n'ouvre rien à lui seul, c'est un nom de dossier.
- **Pas de suppression de compte depuis le navigateur.** Révoquer supprime
  `grants` (donc tout accès), mais le compte Firebase subsiste ; le nettoyage
  se fait dans la console (Authentication → utilisateurs).
- **La récupération suppose une adresse vérifiée.** Une adresse fictive n'a pas
  de boîte : utiliser **Sécurité → Changer d'adresse**, ou la console Firebase
  (Authentication → utilisateurs).
- **Ne jamais mettre l'e-mail dans un chemin.** Il change, et c'est une donnée
  personnelle : l'uid est le seul identifiant stable.
- **Ne jamais passer un uid en majuscules.** Firebase distingue la casse ; un
  uid transformé enverrait les écritures dans un dossier inexistant.

---

## 6. Retour arrière

Les règles sont versionnées par la console Firebase (**Règles → historique**).

- **Accès perdu après publication des règles finales** : republier
  `database.rules.etape1.json`. Toutes les sessions authentifiées retrouvent
  l'accès ; on peut alors diagnostiquer tranquillement.
- **Migration à annuler** : l'export fait à l'étape 2 contient l'ancien arbre
  complet. Le réimporter à la racine restaure `etablissements` et `claims`
  (mais efface `data/` : l'opération est symétrique).
- **Compte enseignant inaccessible** : si l'adresse est vérifiée,
  « Mot de passe oublié » suffit (lien reçu par courriel). Sinon — adresse
  fictive ou perdue — console → Authentication → utilisateurs → réinitialiser
  le mot de passe (ou changer l'adresse). `owners/<uid>` et `data/profs/<uid>`
  restent intacts : l'espace est conservé.
- **iPad perdu ou prêté** : (comptes de groupe seuls) Administration → Comptes
  de groupe → **Révoquer** ; avec les sessions, « ⏹ Terminer » suffit.

---

## 7. Fichiers concernés

| Fichier | Rôle |
|---|---|
| `src/js/config/firebase-config.js` | Racine des chemins (`data`) et uid de l'espace (`getOwnerUid`) |
| `src/js/core/auth-service.js` | Seul module qui parle d'authentification : comptes, espace, vérification d'adresse, mot de passe, changement d'adresse, `owners`, `grants` |
| `src/js/core/groupe-identifiants.js` | Format des identifiants et lien de jumelage (pur, testé) |
| `src/js/core/groupe-session.js` | Panneau 🔑 des pages kiosk |
| `src/js/ui/prof/compte-enseignant.js` | Bloc d'administration |
| `src/js/core/firebase-service.js` | Amorçage : restaure la session avant tout sign-in anonyme |
| `database.rules.json` | Règles finales |
| `database.rules.etape1.json` | Règles de transition |
| `tools/migrer-chemin-a.mjs` | Migration `etablissements/…` → `data/profs/<uid>` |
| `tests/groupe-identifiants.test.js` | Tests (`npm test`) |
| `tools/verifier-syntaxe.mjs` | Contrôle de syntaxe (`npm run verify`) |

