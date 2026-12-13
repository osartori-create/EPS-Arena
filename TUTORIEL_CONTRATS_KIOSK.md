# Tutoriel — ouvrir une séance d'escalade sur les iPads (Contrats)

Public : professeur d'EPS, aucune compétence technique supposée.
Durée de mise en place : **une fois 10 minutes**, puis **deux clics par séance**.

---

## 1. Ce que fait ce dispositif

Un seul geste (**📡 Publier la classe**) et le kiosk des élèves est prêt :

- la configuration des contrats et la classe partent sur Firebase ;
- une **session** s'ouvre, avec un **QR code** ;
- un iPad qui scanne ce QR arrive **directement** dans la bonne classe, sans
  choisir ni l'espace ni la classe.

Un seul geste (**⏹ Terminer la session**) et **tous les iPads branchés sur ce
QR sont bloqués** : plus de code à saisir, plus de contrat à envoyer. La classe
est aussi retirée de la liste des classes publiées.

Aucun compte de groupe n'est nécessaire — et cette option est désormais
**masquée** (bloc « 📱 Comptes de groupe » et bouton 🔑 retirés de
l'interface). Un iPad qui doit fonctionner **sans** rescanner se contente du
lien/QR de session, ouvert une fois puis laissé en place. Un iPad encore
connecté avec un ancien compte de groupe n'affiche plus rien de technique : la
tuile **🔐 Compte enseignant** montre simplement l'écran « Se connecter ».

> ### Ce dispositif n'est plus réservé aux Contrats
>
> Le même mécanisme (**Publier la classe → QR `?s=…` → Terminer**) équipe
> désormais **toutes les activités** depuis `maitre.html` :
> le bouton est en haut de page (onglet Activités, une classe choisie),
> le QR ouvre `eleve.html?s=<jeton>`, et « ⏹ Terminer » verrouille les iPads
> de la même façon.
>
> La logique est partagée : `src/js/core/session-classe.js` (jeton, lien,
> état) et `src/js/core/session-firebase.js` (nœud `sessions/<jeton>`).
> `contrats/session-contrats.js` et `contrats/session-firebase.js` n'en sont
> plus que des re-exports. Côté professeur, le panneau est
> `src/js/ui/prof/session-panneau.js`.
>
> Ce tutoriel décrit pas à pas la variante **Escalade – Contrats**
> (`contrats.html` / `contrats-eleve.html`) ; les gestes sont identiques
> ailleurs, seules la page et la configuration publiée changent.

---

## 2. La toute première fois : publier les règles Firebase

> À faire **une seule fois** (et à refaire seulement si le fichier change).

1. Ouvrir [console.firebase.google.com](https://console.firebase.google.com),
   projet EPS-Arena → **Realtime Database** → onglet **Règles**.
2. Ouvrir le fichier `database.rules.json` du dépôt, **copier tout son
   contenu**, le coller dans l'éditeur (remplacer l'existant).
3. Cliquer **Publier**.

Ce fichier contient le nœud `sessions` : sans lui, le QR de session ouvre un
kiosk vide. Il n'est **pas** déployé par GitLab CI — c'est un copier-coller
manuel, volontairement, pour qu'aucun déploiement de page ne puisse modifier les
droits d'accès aux données.

---

## 3. Préparer la classe (une fois par classe)

1. Ouvrir `contrats.html` sur le poste du professeur.
2. Onglet **🏫 Classe** → tuile **🏫 Classe** :
   - créer la classe (`+ Classe`) si elle n'existe pas ;
   - importer la liste d'élèves (**📋 Liste élèves (SIECLE / INE)**) ;
   - vérifier l'espace utilisé en haut de la page (`data/profs/<uid>`).
3. Tuile **👥 Élèves** : contrôler que chaque élève a bien un **code personnel**
   (1, 2, 3…) et, si besoin, importer les photos (**📸 Import ZIP photos**).
4. Régler les contrats dans l'onglet **⚙️ Contrats** (rôles, niveaux,
   réussites requises). C'est cette configuration qui sera publiée.

---

## 4. Pendant la séance : les deux gestes

### 4.1 Ouvrir

1. Choisir la classe dans le sélecteur **en haut** de la page.
2. Onglet **🏫 Classe** → tuile **📡 Session** (ouverte par défaut).
3. Cliquer **📡 Publier la classe**.

Le panneau affiche alors :

- un **QR code** (à faire scanner par les iPads) ;
- le **lien** en clair, si un iPad ne veut pas scanner ;
- l'heure d'ouverture et le rappel de la fermeture automatique (8 h).

Chaque iPad qui scanne le QR entre **directement** dans la classe. L'écran
affiche un bandeau vert « 📡 Session de la classe 306 — pilotée par le
professeur » : l'élève n'a plus qu'à saisir son code personnel.

### 4.2 Fermer

1. Cliquer **⏹ Terminer la session** (même tuile, ou après avoir rouvert la
   page : la session en cours est retrouvée).
2. Confirmer.

Les iPads passent immédiatement sur **« Session terminée — rends l'iPad »**.
Un rechargement de l'iPad ne rouvre rien : le jeton est oublié.

> **Sur `maitre.html` (toutes les activités), c'est le MÊME bouton en haut de
> page.** Il affiche « 📡 Publier la classe » quand rien n'est ouvert, puis
> devient **« ⏹ Terminer la séance »** dès que la session court — y compris
> après avoir refermé le QR (✖) ou changé d'onglet. La pastille
> **🔗 Session en cours** rouvre le QR sans créer de nouvelle session.

> Un F5 sur le poste du professeur **ne ferme pas** la session : le QR est
> restauré tel quel. C'est volontaire — un rechargement de page ne doit pas
> interrompre une séance.

---

## 5. Ce que voit l'élève

| Moment | Écran |
|---|---|
| Scan du QR | Le kiosk s'ouvre sur la classe, sans rien choisir |
| Saisie du code | Pavé numérique, puis rôle et contrat |
| Fin de contrat | Récapitulatif, enchaînement possible |
| Après « ⏹ Terminer » | « Session terminée », plus aucune saisie possible |

---

## 6. Questions fréquentes

**Le QR ne s'affiche pas.**
La librairie de QR (`qrcode.js`, CDN) n'a pas pu être chargée : la page
fonctionne quand même. Le lien en clair est affiché sous le QR — il suffit de
le recopier dans la barre d'adresse de l'iPad.

**Un iPad affiche « Aucune session » / reste sur le sélecteur de classe.**
Le lien a été ouvert sans le jeton (`?s=…`), ou le jeton n'existe plus.
Rouvrir le QR de la session en cours.

**J'ai fermé la session par erreur.**
Cliquer de nouveau **📡 Publier la classe** : une **nouvelle** session est
créée (nouveau QR). L'ancien lien reste mort — c'est le comportement voulu.

**Le kiosk reste ouvert après « Terminer ».**
Vérifier que l'iPad a du réseau (l'ordre de fermeture arrive par Firebase).
Un iPad hors ligne se verrouillera à sa reconnexion. Pour un iPad ouvert par
un ancien lien `?owner=…&classe=…`, la fermeture passe par le retrait de la
classe publiée : elle aussi doit être reçue en ligne.

**Faut-il créer un compte de groupe par iPad ?**
Non, et l'option n'est plus proposée : le bloc **📱 Comptes de groupe** et le
bouton 🔑 des kiosks sont masqués (`AFFICHER_COMPTES_GROUPE = false` dans
`src/js/config/constants.js`). Un iPad qui doit fonctionner sans rescanner se
contente du lien/QR de session, ouvert une fois et laissé en place.

**Un iPad est resté connecté avec un ancien compte de groupe, que faire ?**
Rien de technique. La tuile **🔐 Compte enseignant** affiche seulement
« Se connecter » : saisis ton adresse personnelle, la session de l'iPad est
remplacée et ton espace redevient accessible normalement.

**Puis-je réutiliser le même QR toute la journée ?**
Oui : la session dure 8 heures. Passé ce délai, elle est réputée fermée et il
faut republier.

**J'ai republié la classe, l'ancien QR ne marche plus.**
C'est voulu : il n'y a **qu'une session à la fois**. Republier ferme la
précédente (sinon son QR resterait valide 8 h et « ⏹ Terminer » ne
verrouillerait que la nouvelle). Les iPads encore ouverts sur l'ancien QR
affichent « Session terminée » : ils doivent scanner le nouveau.

---

## 7. Fichiers concernés (pour le dépannage)

| Fichier | Rôle |
|---|---|
| `contrats.html` | Poste du professeur (tuiles, panneau session, QR) |
| `contrats-eleve.html` | Kiosk élève (écran « Session terminée ») |
| `src/js/contrats/session-contrats.js` | Jeton et lien (module pur, testé) |
| `src/js/contrats/session-firebase.js` | Nœud `sessions/<jeton>` |
| `src/js/contrats/prof.js` | Publier / Terminer, QR, tuiles |
| `src/js/contrats/eleve.js` | Lecture du jeton, verrouillage temps réel |
| `database.rules.json` | Règle du nœud `sessions` (à coller à la main) |
| `tests/session-contrats.test.js` | 20 tests (`node --test`) |

Documentation technique détaillée : `module-contrats-escalade.md` §9.
Comptes et règles : `AUTH_ENSEIGNANT.md`.
