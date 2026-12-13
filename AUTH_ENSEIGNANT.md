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
- `claims` : la serrure. Une écriture y est acceptée **une seule fois**,
  puis figée sur l'uid qui l'a posée.
- `grants` : le périmètre d'un compte de groupe. Supprimer ce nœud révoque
  l'iPad immédiatement.

Les règles n'accordent l'accès à `profs/<code>` qu'à deux titulaires :

1. `claims/<RNE>/<code> == auth.uid` (le professeur propriétaire) ;
2. `grants/<auth.uid> == { rne: <RNE>, codeProf: <code> }` (un compte de groupe).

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
   - L'adresse n'a pas besoin d'être réelle : elle sert d'identifiant.
   - **Note-la** : c'est elle qui permet de récupérer l'accès depuis un autre
     appareil.
2. Le formulaire de revendication s'affiche, prérempli avec le RNE et le code
   prof déjà utilisés sur cet appareil. Clique sur « Revendiquer ce code ».
3. La page recharge. **Vérifie que tes classes, tes séances et tes élèves sont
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

---

## 4. Pannes courantes

| Message | Cause | Solution |
|---|---|---|
| « Le fournisseur E-mail/Mot de passe n'est pas activé… » | Étape 0.2 oubliée | Console → Authentication → Sign-in method |
| « Ce code est déjà revendiqué par un autre compte » | Le code a déjà un titulaire | Utiliser un autre code (ou contacter le titulaire) |
| « Les règles de la base refusent cette opération » | Compte sans `claims` ni `grants` | Se connecter / re-jumeler l'iPad |
| Le kiosk affiche « Aucune classe publiée » | Session anonyme sous les règles finales | Jumeler l'iPad (étape 4) |
| Le bloc Compte enseignant reste sur « Lecture du compte… » | `auth` indisponible (réseau, blocage) | Vérifier la connexion, recharger |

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
- **Pas de récupération de mot de passe sans boîte mail réelle.** Si l'adresse
  du compte est fictive, la réinitialisation se fait dans la console.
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
- **Compte enseignant inaccessible** (mot de passe perdu, adresse fictive) :
  console → Authentication → utilisateurs → réinitialiser le mot de passe.
  `owners/<uid>` et `claims` restent intacts : le périmètre est conservé.
- **iPad perdu ou prêté** : Administration → Comptes de groupe → **Révoquer**.

---

## 7. Fichiers concernés

| Fichier | Rôle |
|---|---|
| `src/js/core/auth-service.js` | Seul module qui parle d'authentification |
| `src/js/core/groupe-identifiants.js` | Format des identifiants (pur, testé) |
| `src/js/core/groupe-session.js` | Panneau 🔑 des pages kiosk |
| `src/js/ui/prof/compte-enseignant.js` | Bloc d'administration |
| `src/js/core/firebase-service.js` | Amorçage : restaure la session avant tout sign-in anonyme |
| `database.rules.json` | Règles finales |
| `database.rules.etape1.json` | Règles de transition |
| `tests/groupe-identifiants.test.js` | Tests (`npm test`) |
| `tools/verifier-syntaxe.mjs` | Contrôle de syntaxe (`npm run verify`) |

