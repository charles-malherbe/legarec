# Plan : des portails lisibles pour les personnes malvoyantes

**27/12/2026 : « Mode malvoyant » retiré des trois portails, à la demande de l'utilisateur.** Les réglages un par un de Mon compte › Préférences (taille du texte, contraste, espacement, police, repères, messages, animations) restent. Ce qui suit est gardé comme historique.

**Statut : validé le 28/11/2026** (« Lancer mise en place du plan malvoyant. »), avec les recommandations de la section 6. Il remplace la décision du 24/11/2026 (« le mode de la maquette suffit, complété par le zoom du navigateur », question 25) et la règle « Mode malvoyant : celui de la maquette, à conserver tel quel » de `PROMPT-FRONT.md`. Demande du cabinet : « Le système avec le bouton actuel n'est pas suffisant. »

Périmètre : les trois portails (espace, partenaires, paiement) et les pages de connexion. Les composants sont partagés (`packages/ui`, `packages/tokens`) : chaque amélioration profite aux trois.

## 1. Ce que fait le bouton aujourd'hui

Un seul réglage, tout ou rien : le bouton « Aa » (barre du haut de l'espace, pages publiques) ou le menu du compte pose `data-a11y="malvoyant"` sur la page. Effets :

- texte agrandi d'environ 20 % ;
- texte gris foncé à la place du gris clair, bordures plus marquées ;
- contour de focus de 3 px, liens soulignés ;
- cibles de 48 px, menu latéral élargi.

Le choix est gardé dans le profil pour l'espace. Pour le portail créancier, l'espace de paiement et les pages de connexion, il est gardé sur l'appareil.

## 2. Audit

Mesuré le 28/11/2026 sur la démo avec Playwright et axe-core 4.14. Huit écrans :

- connexion ;
- tableau de bord ;
- liste des débiteurs ;
- fiche débiteur ;
- appels ;
- mon compte ;
- portail créancier ;
- espace de paiement.

Conditions de test :

- écran de 1440 px ;
- 320 px de large, soit un écran de 1280 px zoomé à 400 % ;
- zoom à 200 % ;
- espacement du texte du critère WCAG 1.4.12 ;
- couleurs forcées (thèmes de contraste de Windows) ;
- réglage « contraste élevé » de l'appareil.

### Ce qui fonctionne

- **axe** : aucune erreur WCAG 2.2 AA sur les huit écrans, en mode malvoyant (contrastes et tailles de cibles compris).
- **Zoom** : à 200 % et à 400 %, aucun défilement horizontal de la page. Le zoom n'est pas bloqué sur mobile.
- **Repères existants** :
  - lien « Aller au contenu » ;
  - focus visible ;
  - avertissement « Majuscules activées » ;
  - animations réduites quand l'appareil le demande ;
  - cibles de 48 px en mode malvoyant.

### Ce qui ne suffit pas

| # | Constat | Mesure | Conséquence |
|---|---|---|---|
| 1 | Agrandissement trop faible | Taille médiane du texte : 13 px, puis 15 px en mode malvoyant (+15 %). Minimum dans l'espace : 11 px (compteurs, raccourcis clavier), puis 13 px. Pages publiques : 12 px, puis 14 px. | Il faut souvent 150 à 200 % à une personne malvoyante. Sans loupe, l'espace reste trop petit. |
| 2 | Un seul réglage, tout ou rien | Texte, contraste, focus et cibles changent ensemble. | Impossible d'avoir un contraste élevé sans agrandir, ou d'agrandir davantage. |
| 3 | Taille du texte du navigateur ignorée | Toutes les tailles sont en pixels (`--fs-base: 14px`). | La personne qui règle son navigateur sur « Très grande police » ne voit aucun changement. |
| 4 | Montants coupés à 400 % | Tableau de bord à 320 px : « 1 284 5… », « 412 30… », « Échu à plus de… ». | Perte d'information, contraire à WCAG 1.4.10. Grave pour des montants dus. |
| 5 | Texte coupé quand on l'espace | 16 textes coupés sur le tableau de bord (sous-titres des indicateurs, champ de recherche), 1 sur les autres écrans de l'espace. | Contraire à WCAG 1.4.12. Les extensions de lecture (espacement, police) coupent le texte. |
| 6 | Couleurs forcées (thèmes de contraste de Windows) | La page en cours dans le menu, le thème choisi (Clair, Sombre, Système) et les boutons enfoncés (dont « Aa ») ne se distinguent plus. L'interrupteur « Mode malvoyant » du menu du compte disparaît entièrement. | Avec un thème de contraste, on ne sait plus où l'on est ni ce qui est activé. |
| 7 | Réglage « contraste élevé » de l'appareil ignoré | Aucune différence (`prefers-contrast: more`). | Il faut chercher le bouton, même quand l'appareil l'a déjà demandé. |
| 8 | Pages publiques toujours claires au départ | Le mode sombre de l'appareil n'est pas suivi. | Éblouissement pour les personnes photophobes. |
| 9 | Portail créancier : choix gardé sur l'appareil seulement | Clés `lg-login-a11y` et `lg-login-dark`. | Il faut le refaire sur chaque appareil, contrairement à la règle « mémorisé dans le profil ». |
| 10 | Le mode s'applique après le chargement | Le petit texte s'affiche d'abord, puis grossit. En mode sombre, la page s'affiche d'abord en clair. | Gênant à chaque ouverture, et éblouissant en mode sombre. |
| 11 | Titre de l'onglet identique sur toutes les pages | « Legarec · Espace » partout. Rien n'annonce le changement de page. | Lecteur d'écran et loupe : on ne sait pas sur quelle page on arrive (RGAA 8.6, WCAG 2.4.2 et 4.1.3). |
| 12 | Messages temporaires trop brefs | Les toasts, dont « Annuler », disparaissent après 8 s. | Avec une loupe, le message s'affiche hors de la zone agrandie et disparaît avant d'être lu. |
| 13 | Boutons à icône seule | Aide, notifications, lune… | Une fois agrandie, une icône seule est difficile à reconnaître. |
| 14 | Graphique des rapports | Il a une description pour les lecteurs d'écran, mais pas de tableau visible. | Les couleurs et la taille des barres ne peuvent pas être agrandies ni lues autrement. |

## 3. Proposition

### 3.1 Un panneau « Affichage » à la place du simple bouton

Le bouton « Aa » reste à sa place validée. Il **ouvre un panneau** au lieu de basculer un seul mode. Le même panneau est disponible :

- dans la barre du haut de l'espace (le menu du compte n'a plus d'interrupteur en double depuis le 28/11/2026 : « Aa » est la seule commande) ;
- sur les pages publiques et de connexion.

L'onglet « Préférences » de Mon compte reprend les mêmes réglages en pleine page.

En tête du panneau, l'interrupteur **« Mode malvoyant »** applique en un clic un préréglage complet. On peut ensuite ajuster chaque réglage :

| Réglage | Choix | Effet |
|---|---|---|
| Taille du texte | 100 %, 110 %, 120 %, 130 %, 140 %, 150 % (13/12/2026, au lieu de 100 à 200 % par pas de 25) | Tout grossit, texte et commandes. Mise en page adaptée dès 150 % (voir 3.3). S'ajoute à la taille choisie dans le navigateur. |
| Contraste | Standard, renforcé, élevé | **Renforcé** : texte d'au moins 7:1 (AAA), plus aucun gris clair, bordures nettes, badges foncés. **Élevé** : noir sur blanc (ou blanc sur noir), sans ombre ni fond teinté. Les états sont donnés par le texte, l'icône et la bordure. |
| Espacement | Standard, aéré | Interligne 1,8, lettres et mots espacés, paragraphes séparés. Rien n'est coupé. |
| Police | Roboto, « très lisible » | Atkinson Hyperlegible, conçue pour les personnes malvoyantes (licence libre SIL OFL, hébergée chez nous comme Roboto). Elle différencie les caractères qui se ressemblent (I, l et 1 ; O et 0 ; B et 8) : utile pour les IBAN, SIRET et références. |
| Repères | Liens soulignés, focus renforcé, icônes avec libellé | Le libellé s'affiche à côté de chaque icône seule (« Aide », « Notifications »…). |
| Messages | Normaux, persistants | Persistants : le toast reste jusqu'à sa fermeture et s'affiche près du contenu. |
| Animations | Selon l'appareil, réduites | « Réduites » coupe les animations, quel que soit le réglage de l'appareil. |
| Thème | Clair, sombre, système | Réglage actuel, inchangé. |

- **Préréglage « Mode malvoyant »** (redéfini le 13/12/2026 par l'utilisateur : « Clair, 110%, Renforcé, Standard, Très lisible, Liens soulignés, Focus renforcé, Icones avec libellé, Persistants, Réduites ») :
  - thème clair ;
  - texte à 130 % (26/12/2026, 110 % avant) ;
  - contraste renforcé ;
  - espacement standard ;
  - police très lisible ;
  - liens soulignés, focus renforcé, icônes avec libellé ;
  - messages persistants ;
  - animations réduites.

  Jusqu'au 13/12/2026 : texte à 150 %, contraste renforcé, espacement aéré, les trois repères et messages persistants. Le retirer revient à l'affichage standard sans changer le thème.

  Un comptage indique s'il a été modifié depuis (« Mode malvoyant · 2 réglages modifiés »).
- **Réinitialiser** remet les valeurs standard.
- **Aperçu immédiat** : chaque réglage s'applique dès qu'il est choisi.
- **Clavier** : le panneau se manipule entièrement au clavier, et le focus revient sur « Aa » à la fermeture.

### 3.2 Respecter les réglages de l'appareil

- **Taille du texte** : les tailles du thème passent en `rem` (une seule source, `packages/tokens`). La taille choisie dans le navigateur ou le système est enfin suivie, et les réglages s'y ajoutent.
- **`prefers-contrast: more`** : le contraste « renforcé » s'applique d'office, sauf choix contraire de la personne.
- **Couleurs forcées** (`forced-colors: active`) : styles dédiés, avec les couleurs du système :
  - page en cours soulignée et encadrée ;
  - choix sélectionné et boutons enfoncés marqués d'un cadre épais ;
  - interrupteurs dessinés avec les couleurs du système, état lisible.
- **Thème de l'appareil** : les pages publiques suivent le mode sombre de l'appareil tant que la personne n'a rien choisi.
- **Animations réduites** : déjà respectées, à garder.

### 3.3 Une mise en page qui tient à grande taille

- **Mise en page compacte dès 150 %** : l'espace bascule automatiquement, même sur grand écran.
  - Menu en tiroir.
  - Indicateurs sur une ou deux colonnes.
  - Tableaux en fiches, une fiche par ligne, comme sur téléphone.
  - Barres d'actions qui ne masquent jamais le contenu.
- **Rien d'essentiel n'est coupé** : montants, noms, références et dates passent à la ligne au lieu de finir par « … ». C'est vrai à toutes les tailles, et en premier dans les indicateurs.
- **Espacement du texte** : les coupures mesurées (indicateurs, champ de recherche) sont corrigées, et un test les empêche de revenir.

### 3.4 Lecteurs d'écran et loupes

- **Titre de page** : chaque page a son titre dans l'onglet, par exemple « Bâtiplus SAS · Débiteurs · Legarec ».
- **Changement de page** :
  - le nouveau titre est annoncé ;
  - le focus va sur le titre de la page.
- **Rapports** : un tableau « Voir les données » accompagne chaque graphique.
- **Icônes avec libellé**, **messages persistants** et **focus renforcé** : voir 3.1. Ce sont les trois réglages qui comptent le plus avec une loupe.

### 3.5 Mémorisation et application sans flash

- **Espace et portail créancier** : dans le profil (API), sur tous les appareils.
  - Pour le portail créancier, c'est un correctif : la règle le prévoyait déjà.
  - L'ancien `lowVision: true` est converti en préréglage « Mode malvoyant ».
- **Espace de paiement et pages de connexion** : sur l'appareil.
  - Le choix fait sur la page de connexion est repris dans le profil à la première connexion, si le profil n'a encore rien.
- **Sans flash** : les réglages de l'appareil sont appliqués avant le premier affichage, par un petit script chargé dans `<head>`, compatible avec la politique de sécurité du contenu.
  - Le script ne garde que des préférences d'affichage. Aucune donnée personnelle, aucun jeton.

## 4. Découpage

Une branche et une PR par lot, chaque lot utilisable seul. L'ordre suit l'utilité.

| Lot | Contenu | Taille | Terminé quand |
|---|---|---|---|
| **M1. Socle** | Tailles en `rem`. Préférences d'affichage dans le contrat, l'API et la base (migration de `lowVision`). Préférences du portail créancier dans le profil. Application sans flash. Titre de chaque page, annonce et focus au changement de page. | moyen | Taille du navigateur suivie. Aucun flash. Chaque page a son titre. Tests du contrat et de l'API. |
| **M2. Panneau « Affichage »** | Le panneau sur les trois portails et la connexion, et Mon compte › Préférences. Taille du texte (5 niveaux), contraste renforcé, espacement, police très lisible, repères, messages, animations, préréglage « Mode malvoyant », « Réinitialiser ». | gros | Chaque réglage fonctionne seul et combiné aux autres. axe sans erreur à chaque niveau. Panneau entièrement utilisable au clavier. |
| **M3. Grande taille** | Mise en page compacte dès 150 %. Rien d'essentiel coupé. Tableaux en fiches. Correction des coupures d'espacement. | moyen | À 200 % sur 1440 px et à 400 % sur 1280 px : aucun montant coupé, aucun défilement horizontal, aucun texte coupé avec l'espacement WCAG. |
| **M4. Contraste élevé et réglages de l'appareil** | Contraste « élevé ». Suivi de `prefers-contrast`. Styles pour les couleurs forcées. Thème de l'appareil sur les pages publiques. Tableau « Voir les données » des rapports. | moyen | axe « contraste renforcé » (AAA, 7:1) sans erreur en contraste renforcé et élevé. États lisibles dans les thèmes de contraste de Windows. |
| **M5. Vérification** | Suite de tests automatiques (section 5). Tests manuels. Corrections. | petit à moyen | Grille de la section 5 entièrement passée, résultats notés dans `DECISIONS.md`. |

## 5. Vérification

**Automatique**, dans `pnpm verifier` et la CI. Pour chaque écran de `scripts/ecrans.json` :

- trois conditions :
  - standard ;
  - « Mode malvoyant » ;
  - texte à 200 % ;
- deux largeurs : 1440 px et 320 px ;
- quatre contrôles :
  - axe WCAG 2.2 AA (et AAA pour le contraste en contraste renforcé) ;
  - aucun défilement horizontal ;
  - aucun montant ni texte essentiel coupé ;
  - espacement WCAG 1.4.12 sans coupure.

S'ajoutent des captures en couleurs forcées et avec `prefers-contrast` pour relecture.

**Manuelle**, avant la mise en ligne de M2 et de M5 :

- **Lecteurs d'écran** :
  - NVDA avec Firefox (Windows) ;
  - VoiceOver avec Safari (macOS et iPhone) ;
  - TalkBack (Android).
- **Loupes** : Loupe Windows et Zoom de macOS, à 200 et 400 %.
- **Thèmes de contraste de Windows** : « Crépuscule » et « Désert ».
- **Réglages du navigateur** : zoom à 400 %, police du navigateur à 24 px.

**Avec des utilisateurs** : idéalement deux ou trois personnes malvoyantes. Par exemple :

- un collaborateur du cabinet concerné ;
- ou une association locale de personnes aveugles et malvoyantes.

Chacune réalise trois parcours :

- se connecter ;
- trouver un dossier et lire son solde ;
- payer (espace de paiement).

### Mise en place (04/12/2026)

- **Automatique** : `e2e/malvoyants.spec.ts`, lancé par `pnpm malvoyants` (les serveurs de développement des trois portails, comme `pnpm e2e`). Pour chaque écran de `scripts/ecrans.json` : les trois conditions, les deux largeurs et les quatre contrôles ci-dessus, plus les captures en couleurs forcées et avec `prefers-contrast` jointes au rapport. Les contrôles de chaque composant (réglages, panneau, fiches des tableaux, seuils en em, contraste élevé) sont dans `pnpm verifier`.
- **À faire avant la mise en ligne** : un premier passage de `pnpm malvoyants`, puis la grille manuelle ci-dessous et les parcours avec des utilisateurs. Résultats à noter dans `DECISIONS.md`.

| Contrôle | État au 04/12/2026 |
|---|---|
| Tests des composants et des écrans (`pnpm verifier`) | vert sur chaque lot |
| `pnpm malvoyants` (axe AA et AAA, défilement, montants coupés, espacement WCAG) | écrit, pas encore lancé (aucun serveur d'aperçu sur la machine de développement) |
| Captures en couleurs forcées et `prefers-contrast` | jointes par `pnpm malvoyants`, à relire |
| NVDA et Firefox, VoiceOver et Safari, TalkBack | à faire |
| Loupe Windows et Zoom de macOS à 200 et 400 % | à faire |
| Thèmes « Crépuscule » et « Désert » de Windows | à faire |
| Zoom du navigateur à 400 %, police du navigateur à 24 px | à faire |
| Parcours avec deux ou trois personnes malvoyantes | à organiser |

## 6. Points validés

Le 28/11/2026, le cabinet a retenu chaque recommandation (en gras).

1. **Remplacer** la décision du 24/11/2026 (question 25) et la règle « à conserver tel quel » par ce plan : **oui**.
2. Le bouton « Aa » ouvre le panneau, avec l'interrupteur « Mode malvoyant » en tête. Alternative : « Aa » reste un interrupteur, et le panneau s'ouvre depuis le menu du compte. **Ouvre le panneau.**
3. Contenu du préréglage « Mode malvoyant » : **texte à 150 %**, ou plus prudent, 125 %. Remplacé le 13/12/2026 par le préréglage décrit plus haut (texte à 110 %, thème clair, police très lisible, animations réduites).
4. Proposer la police « très lisible » (Atkinson Hyperlegible, hébergée localement) : **oui**.
5. Mode standard : plus aucun texte sous 12 px. Aujourd'hui, 11 px dans l'espace (compteurs des onglets et des boutons, raccourcis clavier, mentions légales). C'est un écart léger à la maquette. **Oui.**
6. Ordre des lots : **M1, puis M3** (corrige les montants coupés, utile tout de suite), **puis M2, M4, M5**.

## 7. Plus tard (hors de ce plan)

- **Courriers en gros caractères** pour un débiteur qui le demande : case « Courriers en gros caractères » sur la fiche débiteur. Même modèle, corps 16 pt.
- **PDF balisés** : courriers et quittances lisibles par un lecteur d'écran.
- **Déclaration d'accessibilité** publique : état de conformité au RGAA, contact pour signaler un problème.
