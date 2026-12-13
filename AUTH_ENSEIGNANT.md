# EPS-Arena — Comptes enseignants et comptes de groupe

Ce document décrit la mise en place de l'authentification (e-mail / mot de passe)
et des règles de sécurité de la Realtime Database.

**Principe directeur : aucune donnée n'est déplacée.** L'adresse des données
reste `etablissements/<RNE>/profs/<code>`. L'authentification ajoute une
serrure, elle ne change pas la maison.

---

## 1. Ce que ça change, ce que ça ne change pas

**Ce qui change**

- Un professeur crée un **compte** (e-mail + mot de passe) puis **revendique**
  son code prof. À partir de ce moment, lui seul peut écrire dans
  `etablissements/<RNE>/profs/<code>`.
- L'adresse doit être une **vraie boîte** : Firebase envoie un lien de
  vérification, exigé avant la revendication du code. C'est aussi ce qui rend
  la **récupération du mot de passe** possible sans passer par la console.
- Les iPads de kiosk reçoivent un **compte de groupe** : un compte dédié,
  créé par le professeur, qui n'ouvre que ses propres séances.

**Ce qui ne change pas**

- Le champ « Code Prof » et le RNE restent les clés d'adressage : après
  connexion, l'application les réécrit dans le navigateur et recharge, comme
  elle le faisait déjà quand on changeait le code à la main.
- Aucun module métier n'a été modifié. Les données existantes ne bougent pas.
- Élèves, évaluations, photos, groupes, carnet restent **locaux** (localStorage
  et IndexedDB), et la sauvegarde JSON (`Administration → Synchronisation`)
  continue de fonctionner à l'identique.
- Le mot de passe n'est **jamais** stocké dans la base : Firebase
  Authentication ne conserve qu'une empreinte salée, et la page ne réécrit
  jamais le mot de passe dans un fichier.

---

## 2. Le modèle de données

Quatre nœuds, en plus des données existantes :

```
owners/<uid>                  = { rne, codeProf, email, createdAt, groupes }
claims/<RNE>/<code>           = <uid>        ← premier revendicateur
grants/<uid>                  = { rne, codeProf, gid, createdAt }
etablissements/<RNE>/profs/<code>/…          ← INCHANGÉ
```

- `owners` : la fiche du professeur. Elle ne donne **aucun** droit sur les
  données ; elle sert à retrouver (RNE, code prof) sur un nouvel appareil.
  Son champ `email` n'est qu'un **reflet** de l'adresse Firebase (mis à jour
  lors d'un changement d'adresse) : il ne sert jamais à autoriser quoi que
  ce soit.
- `claims` : la serrure. Une écriture y est acceptée **une seule fois**,
  puis figée sur l'uid qui l'a posée.
- `grants` : le périmètre d'un compte de groupe. Supprimer ce nœud révoque
  l'iPad immédiatement.

Les règles n'accordent l'accès à `profs/<code>` qu'à deux titulaires :

1. `claims/<RNE>/<code> == auth.uid` (le professeur propriétaire) ;
2. `grants/<auth.uid> == { rne: <RNE>, codeProf: <code> }` (un compte de groupe).

**Aucune règle ne regarde `emailVerified`** — et c'est volontaire. Un jeton
d'authentification n'est rafraîchi qu'à intervalles : une condition sur
`emailVerified` dans les règles pourrait couper l'accès aux séances d'un
professeur déjà installé. La vérification ne bloque donc **qu'une seule
chose** : la revendication d'un code encore libre (voir la fin du § 3).

---

## 3. Mise en place, dans cet ordre

> ⚠️ **L'ordre est impératif.** Publier les règles finales avant d'avoir
> revendiqué son code coupe l'accès aux données (voir § 6 pour réparer).

### Étape 0 — Sauvegarder et activer le fournisseur

1. `maitre.html` → **⚙️ Administration → 🔁 Synchronisation** →
   « 📤 Télécharger la sauvegarde ». Range le fichier `EPS-Arena_sync_*.json`.
2. Console Firebase → **Authentication → Sign-in method** :
   - **E-mail/Mot de passe** : *Activer* ;
   - **Anonyme** : **laisser activé** (les kiosks déjà déployés en dépendent
     tant que les règles finales ne sont pas publiées).

### Étape 1 — Publier les règles de transition

Console Firebase → **Realtime Database → Règles** → coller le contenu de
[`database.rules.etape1.json`](database.rules.etape1.json) → **Publier**.

À ce stade, `owners`, `claims` et `grants` sont déjà verrouillés, mais les
données restent ouvertes à tout compte authentifié : **rien ne casse**, on
peut avancer sans précipitation.

### Étape 2 — Créer le compte du professeur et revendiquer le code

1. `maitre.html` → **Administration → 🔐 Compte enseignant** → « Créer un compte ».
   - Utilise une **vraie adresse** (académique ou personnelle) : un lien de
     vérification y est envoyé immédiatement.
   - Le mot de passe doit faire **6 caractères minimum**, et il n'est stocké
     nulle part : note-le.
2. Ouvre le mail « Vérifie ton adresse » (regarde aussi les indésirables),
   clique sur le lien, puis reviens au bloc du compte et clique sur
   **« ✅ J'ai ouvert le lien »**.
   - Un bandeau orange rappelle l'état tant que l'adresse n'est pas vérifiée.
   - Mail non reçu ? **« 📧 Renvoyer le mail »**.
3. Le formulaire de revendication s'affiche, prérempli avec le RNE et le code
   prof déjà utilisés sur cet appareil. Clique sur « Revendiquer ce code ».
4. La page recharge. **Vérifie que tes classes, tes séances et tes élèves sont
   toujours là.** Ils doivent l'être : rien n'a été déplacé.

### Étape 3 — Publier les règles finales

Console Firebase → **Realtime Database → Règles** → coller le contenu de
[`database.rules.json`](database.rules.json) → **Publier**.

À partir d'ici, un navigateur qui n'est ni le compte du professeur ni un compte
de groupe ne peut plus lire ni écrire les séances. Les écrans TV/kiosk qui
utilisaient une session anonyme doivent être **jumelés** (étape 4).

### Étape 4 — Jumeler les iPads

1. Sur le poste du professeur : **Administration → 🔐 Compte enseignant →
   📱 Comptes de groupe** → donner un libellé (« iPad 1 — 6eA ») → « Créer ».
2. Un panneau affiche **une seule fois** l'e-mail, le mot de passe et un
   **lien de jumelage**, avec un QR et un bouton « 💾 Fichier à AirDrop-er ».
3. Sur l'iPad : AirDrop du fichier (ou ouverture du lien), puis
   **ouvrir le lien** ou coller son contenu dans le panneau 🔑 du kiosk
   (bouton discret en bas à droite).
4. La page recharge : le kiosk travaille exactement comme avant, mais avec un
   compte qui n'ouvre que les séances de ce professeur.

> Le mot de passe n'est affiché qu'une fois : il n'est jamais écrit dans la
> base. Perdu ? **Révoque** le groupe et recrée-le (30 secondes).

### Étape 5 (facultatif) — Fermer les sessions anonymes

Une fois tous les iPads jumelés : Console Firebase → **Authentication →
Sign-in method → Anonyme → Désactiver**.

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

Ce qui reste bloqué sans vérification : **uniquement la revendication d'un
nouveau code**. Un code déjà revendiqué garde son accès, même si l'adresse
n'est pas (ou plus) vérifiée.

---

## 4. Pannes courantes

| Message | Cause | Solution |
|---|---|---|
| « Le fournisseur E-mail/Mot de passe n'est pas activé… » | Étape 0.2 oubliée | Console → Authentication → Sign-in method |
| « Ce code est déjà revendiqué par un autre compte » | Le code a déjà un titulaire | Utiliser un autre code (ou contacter le titulaire) |
| « Les règles de la base refusent cette opération » | Compte sans `claims` ni `grants` | Se connecter / re-jumeler l'iPad |
| Le kiosk affiche « Aucune classe publiée » | Session anonyme sous les règles finales | Jumeler l'iPad (étape 4) |
| Le bloc Compte enseignant reste sur « Lecture du compte… » | Aucun RNE enregistré (la modale RNE bloque l'initialisation) ou `auth` indisponible | Renseigner le RNE dans la modale, puis recharger ; sinon vérifier le réseau |
| « Vérifie d'abord ton adresse e-mail… » | Adresse non vérifiée | Ouvrir le lien reçu, puis « ✅ J'ai ouvert le lien » |
| Aucun mail de vérification | Indésirables, adresse erronée, quota | « 📧 Renvoyer le mail » ; sinon corriger l'adresse (§ Sécurité) |
| « Trop de tentatives. Patiente quelques minutes. » | Quota d'envoi de Firebase | Attendre un quart d'heure, puis renvoyer |
| « Reconnecte-toi avant de refaire cette opération » | Session trop ancienne (mot de passe / adresse) | Se déconnecter, se reconnecter, recommencer |

Le panneau 🔑 du kiosk indique toujours la session en cours
(`e-mail — périmètre RNE / CODE`) : c'est le premier endroit à consulter.

---

## 5. Garanties et limites

**Garanti par les règles**

- Un professeur ne peut pas écrire dans les séances d'un autre code prof.
- Un compte de groupe ne peut pas dépasser le périmètre inscrit dans son
  `grants`.
- Un code prof déjà revendiqué ne peut pas être ravi : `claims` est en
  écriture unique, vérifiée côté serveur.
- Un compte ne peut créer de `grants` que pour un code qu'il possède.
- Révoquer un groupe (`supprimer` dans l'interface) coupe l'accès
  immédiatement, même si le mot de passe circule encore.

**Limites connues (à assumer)**

- **Espace de noms partagé.** N'importe quel porteur d'un compte peut
  revendiquer un `(RNE, code)` encore libre. Revendique ton code dès la
  première connexion ; ensuite il est verrouillé. Le risque résiduel est
  qu'un tiers devine ton RNE **et** ton code avant toi.
- **Pas de suppression de compte depuis le navigateur.** Révoquer supprime
  `grants` (donc tout accès), mais le compte Firebase subsiste ; le nettoyage
  se fait dans la console (Authentication → utilisateurs).
- **La récupération suppose une adresse vérifiée.** Une adresse fictive (compte
  créé avant cette étape) n'a pas de boîte : utiliser **Sécurité → Changer
  d'adresse**, ou la console Firebase (Authentication → utilisateurs).
- **La vérification n'est pas un contrôle d'accès.** Elle ne protège pas les
  séances — ce sont `claims` et `grants` qui le font. Elle garantit seulement
  qu'une adresse réelle existe, donc qu'un mot de passe peut être récupéré.
- **Le kiosk garde (RNE, code prof) en localStorage.** C'est nécessaire au
  fonctionnement hors ligne ; ces deux valeurs ne sont pas des secrets (le
  code prof circule déjà dans le QR élève). Le secret réel est le mot de
  passe, jamais stocké.

---

## 6. Retour arrière

Les règles sont versionnées par la console Firebase (**Règles → historique**).

- **Accès perdu après publication des règles finales** : republier
  `database.rules.etape1.json`. Toutes les sessions authentifiées retrouvent
  l'accès ; on peut alors revendiquer le code tranquillement, puis republier
  la version finale.
- **Compte enseignant inaccessible** : si l'adresse est vérifiée,
  « Mot de passe oublié » suffit (lien reçu par courriel). Sinon — adresse
  fictive ou perdue — console → Authentication → utilisateurs → réinitialiser
  le mot de passe (ou changer l'adresse). `owners/<uid>` et `claims` restent
  intacts : le périmètre est conservé.
- **iPad perdu ou prêté** : Administration → Comptes de groupe → **Révoquer**.

---

## 7. Fichiers concernés

| Fichier | Rôle |
|---|---|
| `src/js/core/auth-service.js` | Seul module qui parle d'authentification : comptes, vérification d'adresse, mot de passe, changement d'adresse, `claims`, `grants` |
| `src/js/core/groupe-identifiants.js` | Format des identifiants (pur, testé) |
| `src/js/core/groupe-session.js` | Panneau 🔑 des pages kiosk |
| `src/js/ui/prof/compte-enseignant.js` | Bloc d'administration |
| `src/js/core/firebase-service.js` | Amorçage : restaure la session avant tout sign-in anonyme |
| `database.rules.json` | Règles finales |
| `database.rules.etape1.json` | Règles de transition |
| `tests/groupe-identifiants.test.js` | Tests (`npm test`) |
| `tools/verifier-syntaxe.mjs` | Contrôle de syntaxe (`npm run verify`) |

