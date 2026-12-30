# Application de bureau (Windows et Mac)

`apps/desktop` : l'espace des collaborateurs dans une application pour ordinateur (`fr.legarec.bureau`), faite avec Tauri 2, d'après la maquette « Application de bureau (Tauri) ». Elle affiche **les mêmes écrans que l'espace** (`apps/espace`, le vrai `App`) : tout changement de l'application web y arrive avec la version suivante.

## Qui fait quoi
- **Partie écran** (`apps/desktop/src`) : la fenêtre (barre de titre, menu, volet du dossier, barre d'état), la recherche rapide, la fenêtre d'appel, la mise à jour. Elle entoure l'espace par `HostContext` (`apps/espace/src/app/host.tsx`) ; l'application web, lui, n'a pas d'hôte et ne change pas.
- **Partie native** (`apps/desktop/src-tauri`, Rust) : réseau, session, notifications, fenêtres, menus, zone de notification, fichiers, mises à jour. Les règles sans système (adresses permises, cookie, noms de fichiers, nouveautés) sont dans `core`, avec leurs tests.

## Lien avec le serveur
- Une seule adresse : `https://api.legarec.fr/staff` (`net.rs`). La page ne parle jamais elle-même à l'API : elle demande à la partie native, qui refuse toute autre adresse. La connexion, elle aussi, va droit à l'API : rien ne passe par espace.legarec.fr, dont l'application donne seulement le nom dans l'en-tête `Origin`, que l'API exige de ce portail. La barre d'état écrit donc « api.legarec.fr · connecté » (27/12/2026).
- **Session** : le cookie de l'API reste dans la partie native, jamais lisible par la page. En mémoire, donc oublié à la fermeture ; avec « Rester connecté », dans le gestionnaire d'identification de Windows ou le trousseau de macOS, et repris à l'ouverture suivante (28/12/2026 : il ne l'était plus depuis la 1.0.5, voir « Contrat »). Durées et verrouillage de l'application web : rouverte après 30 minutes, l'application demande le code à 4 chiffres, ou le mot de passe s'il n'y a pas de code ; après 12 heures, toujours le mot de passe.
- Chaque requête porte `LegarecDesktop/<version>` : la session s'appelle « Application Legarec · Windows » ou « · macOS » dans Mon compte.
- **Version minimale** : `DESKTOP_MINIMUM` (`packages/contracts/src/desktop.ts`) ; une version plus ancienne reçoit 426. À augmenter après la mise à disposition de la nouvelle version, jamais avant.

## Une vraie application de bureau
- **Notifications** : voir « Notifications » plus bas.
- **Messages de l'application** (`Toast`) : au-dessus de la barre d'état (`--status-bar`), icône dans une pastille ronde, entrée glissée sauf « réduire les animations ». Le même message répété est compté (« 2 fois ») ; un message avec un bouton reste seul.
- Pastille du nombre de notifications sur l'icône de la barre des tâches ou du Dock.
- **Icônes** (`node scripts/icones-bureau.mjs`, `node scripts/icones-avis.mjs`) : chaque petite taille est dessinée pour elle-même, jamais réduite. Dans la barre des menus du Mac, `icons/barre.png` est une image « modèle » (`icon_as_template`) : les flèches de l'emblème en noir sur fond transparent, 44 px pour 22 points, que macOS teinte selon la barre. Ne jamais y mettre de couleur.
- Fermer la fenêtre laisse Legarec dans la zone de notification ; « Quitter Legarec » arrête l'application.
- Ni menu du navigateur au clic droit, ni zoom, ni rechargement de page, ni adresse au survol, ni sélection des menus et des boutons. Clic droit : menu du système (Copier, Coller, ou « Ouvrir le dossier » sur une ligne). F5 ou Ctrl+R relit les données.
- **Ouverture** : une fenêtre reste cachée jusqu'à son premier écran dessiné (`ready`), et prend la couleur du thème (`paint`). Seule la fenêtre principale est créée au démarrage ; la recherche rapide est préparée cinq secondes après, la fenêtre d'appel au premier appel.
- **Connexion** : le cadre de l'écran verrouillé (`CadreMarine`) sur une seule colonne : logo, carte, aide et règles de sécurité. L'heure et la date, sous le logo (à côté dans une fenêtre basse), restent propres à l'écran verrouillé, sans la présentation, l'autre portail ni le pied de page de l'application web (`PagePresentation`, quand un hôte natif est là). Le curseur est dans le premier champ vide ; la fenêtre se déplace par tout le fond marine. Une carte plus haute que la fenêtre défile seule.
- **Identifiant retenu** : avec « Rester connecté », l'identifiant (jamais le mot de passe) est gardé dans `preferences.json`, le fichier de réglages de l'application, et proposé à la connexion suivante ; une connexion sans la case l'efface.
- **Mot de passe oublié** : l'identifiant déjà saisi suit d'un écran à l'autre, dans l'état de la page et jamais dans l'adresse. Après l'envoi, l'écran donne les trois étapes à faire et propose un nouvel envoi au bout d'une minute ; il ne dit jamais si le compte existe.
- **Taille des textes** : celle choisie le 26/12/2026, écrite dans `natif.css` en `rem` ; les textes de l'application web sont plus petits depuis le 29/12/2026. « Taille du texte » s'applique par-dessus.
- **Pas de « Mode malvoyant »** (demande du 26/12/2026) : ni dans le menu du compte ni dans Mon compte › Préférences. Retiré aussi de l'application web le 27/12/2026 ; un ancien choix reste dans le profil sans s'appliquer (`affichageVisible`). La taille du texte, le contraste et le reste se règlent un par un.
- **Affichage** : ni « Mode malvoyant » ni lune avant la connexion ; le dernier affichage de l'ordinateur est gardé. Le thème se choisit une fois connecté ; il est donné au système (`theme`), dont les menus suivent, et « Système » suit Windows ou macOS sans rien recharger (`followTheTheme`).
- La barre des tâches et Alt + Tab portent le nom de la page ; l'icône signale un appel et l'avancée d'une mise à jour.
- Touches sur Windows : Alt + ← et → (page précédente, suivante), Ctrl + W (fermer la fenêtre), Ctrl + , (préférences). Sur Mac, elles sont dans la barre des menus.
- Edge ne garde ni ne propose ce qui est tapé dans un formulaire.
- Un fichier est écrit dans Téléchargements, sans remplacer un fichier du même nom, puis « Ouvrir » ou « Afficher dans le dossier » ; « Demander où enregistrer les fichiers » (menu de l'icône) ouvre « Enregistrer sous ». Un lien extérieur s'ouvre dans le navigateur, une adresse de l'espace dans l'application.
- Tout ce que la page demande au système passe par `apps/desktop/src/native/bridge.ts` : c'est la seule liste des commandes natives (avec `transport.ts` pour la requête elle-même).

## Contrat entre l'écran et la partie native (28/12/2026)
GitHub ouvre l'application sans personne de connecté : rien de ce qui demande une session n'y est essayé, et les tests de l'écran écrivaient eux-mêmes les réponses de la partie native. Un champ lu sous un autre nom (`signed_in` au lieu de `signedIn`) n'était vu par aucun test : depuis la version 1.0.5, une session gardée par « Rester connecté » n'était plus reprise à l'ouverture, et le mot de passe était redemandé à chaque fois. Corrigé, et tenu par trois contrôles :
- **Un seul fichier d'échantillons**, `apps/desktop/src-tauri/core/wire.json`, écrit par Rust d'après ce que serde envoie vraiment (`core/src/wire.rs`, `mailbox.rs`). Les tests Rust le comparent à ce qu'ils écriraient ; `apps/desktop/src/native/wire.test.ts` le lit avec les schémas de `wire.ts`, qui refusent tout champ inconnu. Les types du pont (`bridge.ts`) viennent de ces schémas.
- **Changer ce qui est échangé** : modifier la structure dans `core`, lancer `LEGAREC_WIRE=1 cargo test -p legarec-core` (le fichier est réécrit), puis corriger `wire.ts` jusqu'à ce que `wire.test.ts` passe. Une structure dite à l'écran se déclare dans `core`, jamais dans `src-tauri/src`, dont les tests ne tournent nulle part.
- **Les commandes** : `commands.test.ts` lit les sources Rust. Chaque commande déclarée est inscrite dans `generate_handler!`, appelée par le pont sous le même nom et avec les mêmes arguments, et aucune n'est sans appelant (`toggle_startup`, que seul le menu de l'icône utilisait sans passer par elle, a été retirée). Une nouvelle fonction du pont demande une ligne dans la table `calls` du test.
- La simulation (`dev/simulation.ts`) répond avec les types du contrat : un nom que Rust n'écrit pas n'y compile plus.

**Lecture abandonnée** : une page quittée avant sa réponse, ou une recherche tapée plus loin, arrête la requête dans la partie native aussi (`x-id`, commande `leave`) : plus rien n'est téléchargé pour personne. Seules les lectures (`GET`) s'abandonnent ; une modification va toujours à son terme et sa réponse est lue.

**Réglages de l'ordinateur** : `preferences.json` est écrit à côté puis mis à sa place, un changement après l'autre. Un ordinateur éteint pendant l'écriture garde les réglages d'avant, jamais un fichier coupé, qui serait lu comme l'absence de tout réglage (identifiant retenu, délai de verrouillage, widget).

**Trois défauts trouvés à la relecture du même jour**, aucun visible sur GitHub puisqu'il faut une session, un second lancement ou un appel :
- **Mise à jour imposée** (l'API répond 426 quand la version est trop ancienne, à chaque réponse, soit toutes les 5 secondes une fois connecté) : chaque refus faisait chercher la mise à jour de nouveau, et chaque recherche jetait le fichier déjà téléchargé. « Redémarrer », pressé après quelques secondes, n'avait plus rien à installer. Le fichier est maintenant gardé tant que la version trouvée est la même (`core/src/updates.rs`), une installation refusée par le système garde aussi son fichier pour « Réessayer », et la fenêtre ne cherche plus tant qu'elle est ouverte. Sans effet tant que la version minimale reste 1.0.0 (`packages/contracts/src/desktop.ts`) : c'est en la relevant que le défaut aurait bloqué tout le monde.
- **Second lancement** (icône du bureau ou du menu Démarrer pendant que Legarec tourne dans la zone de notification) : la fenêtre revenait sur le tableau de bord, et un formulaire en cours était perdu. Elle revient maintenant sur la page qu'elle montrait ; seul un lien `legarec://` ou `mailto:` change de page.
- **Appel dit par le poste** : la fenêtre se ferme seule après 45 secondes. Le minuteur d'un premier appel fermait aussi l'appel suivant du même numéro, arrivé entre-temps. Chaque changement d'appel est compté (`Signals.calls`) : un minuteur ne ferme que l'appel pour lequel il est parti.

**Copie d'un message envoyé** (« Mes messageries ») : quand le serveur ne désigne aucun dossier d'envoi (`\Sent`), la copie n'allait nulle part, sans rien dire. Elle va maintenant dans le dossier nommé comme tel (`sent_folder` dans `core/src/mailbox.rs` : « Sent », « Sent Messages », « Envoyés », « Éléments envoyés »…, sous la boîte de réception aussi), et dans aucun autre : faute d'un tel nom, aucune copie plutôt qu'un dossier choisi au hasard. Non essayé sur de vraies boîtes.

## Améliorations natives (25/12/2026)
- **Liens `legarec://`** : `legarec://debiteurs/<identifiant>`, `legarec://relances`, `legarec://rechercher`. N'importe qui peut en écrire un : il ouvre une page et ne fait rien d'autre, sans paramètre (sauf `accuse`), règles dans `core/src/addresses.rs`. Déclarés par l'installateur (`plugins.deep-link` de `tauri.conf.json`), donnés à l'application déjà ouverte ; une page demandée avant la connexion attend dans `App.page`, puis `take_page`.
- **Copier le lien** (clic droit sur un dossier) : le lien de l'application et l'adresse de l'espace, sans aucun nom.
- **Menu de l'icône** (`shortcuts.rs`) : quatre liens `legarec://`, dans les « Tâches » de la barre des tâches et dans le menu du Dock.
- **Impression** : « Imprimer » de `VisionneuseDocument`, seulement quand l'hôte natif donne `print`. Les pages sont dessinées à 200 points par pouce dans `[data-print]` (`packages/ui/src/impression.ts`), seules visibles sur le papier, puis la fenêtre d'impression du système s'ouvre. Rien n'est écrit sur le disque.
- **Fenêtre principale à taille unique** (`whole` dans `windows.rs`, demande du 26/12/2026) : tout l'écran, sauf la barre des tâches ou le Dock. Ni « Agrandir » ni déplacement à la souris ; restaurée, déplacée ou mise de côté par les touches du système, elle reprend sa place après 150 ms. Elle se réduit et se ferme comme avant. Sur deux écrans, Windows + Maj + flèche la fait passer de l'un à l'autre. Les dossiers ouverts à part, le widget, la recherche et l'appel gardent leur taille.
- **Dispositions de Windows 11** (`snap.rs`), pour un dossier dans sa propre fenêtre : une fenêtre sans dessin, posée sur « Agrandir », dit au système que c'est le bouton. Rien ne change sur Windows 10. GitHub ne l'essaie plus : il faut être connecté pour ouvrir un dossier.
- **Processeurs ARM** : construite et ouverte sur un vrai Windows 11 ARM. **Sans connexion** : un second installateur (`-hors-connexion-setup.exe`, environ 200 Mo) contient WebView2. GitHub ne peut pas l'essayer, WebView2 y étant déjà installé.

## Pages dans l'application (25/12/2026)
**Référence visuelle**, choisie par l'utilisateur le 25/12/2026 : [`application-bureau-reference.png`](application-bureau-reference.png) (Débiteurs, 1280 × 800, données de démonstration). En cas de doute ou de défaut d'affichage, revenir à elle : une seule barre et un seul logo, menu à gauche, liste au centre, dossier choisi à droite, barre d'état en bas. Sous 1024 px (à la taille du texte), faute de place, le menu se réduit à ses icônes et le volet du dossier disparaît.

Les écrans restent ceux de l'espace ; l'application web n'est pas modifié. Quatre moyens, à reprendre pour un nouvel écran :
- `AffichageCompact` (`packages/ui`), vrai dans l'application : `Toolbar` réunit trois filtres ou plus sous « Filtres » et ne répète pas « Tous les créanciers » ; `Pagination` n'écrit que le compte quand tout tient sur une page ; une page y choisit `Avis` (une ligne) à la place d'une grande alerte.
- `data-panes` sur le conteneur des volets d'une page : ils remplissent la fenêtre et défilent chacun (`any` : toujours ; `wide` : à partir de 1280 px). Les styles de la page sont sous `:global(html[data-frame])`.
- `SidePane` de l'hôte : le détail d'une ligne au bord de la fenêtre dès 87,5rem, à sa place dans la page sinon.
- **Barre verticale** (`MenuBureau`, `packages/ui`, réécrite le 26/12/2026) : mêmes rubriques, mêmes noms et même ordre que l'application web, dont `Sidebar` ne sert plus ici. Entière ou réduite à ses icônes (Ctrl + B), jamais en tiroir ; dans une fenêtre étroite, elle s'ouvre par-dessus la page. Flèches, Début et Fin d'une entrée à l'autre. La page ouverte est sur fond marine, texte et icône blancs (27/12/2026) : les pages n'ont pas de titre ; une rubrique repliée qui la contient le montre à sa place. Créancier actif en bas.
- **Barre horizontale** (`Topbar`, `desktop`, et `TitleLead`) : à gauche « L. », le bouton du menu, page précédente et page suivante, puis l'endroit où l'on est ; au milieu de la fenêtre, la recherche ; à droite « Créer », les notifications, le compte et les boutons de la fenêtre. Une seule ligne à toutes les largeurs.
- Bandeau « Pour le compte du Directeur » : au-dessus de la page, le menu ne descend plus.

## Appels avec 3CX (26/12/2026)
La licence actuelle (4 extensions) ne donne pas l'API de 3CX : les deux applications du poste se parlent directement.
- **Appel entrant** : l'application 3CX de Windows lance un programme quand un appel sonne. Programme : `Legarec.exe` ; paramètres : `legarec://appel/%CallerNumber%`. `Link::Call` ne garde que 6 à 20 chiffres (un `+` devant) : numéro masqué ou poste interne, rien ne se passe. Le lien ne fait jamais passer la fenêtre principale devant.
- `signals::told` demande le dossier à `POST /staff/calls/incoming` (droits de la personne connectée ; numéro dans le corps, jamais dans une adresse web ni un journal). Dossier trouvé : fenêtre d'appel en haut à droite, celle de 3CX étant en bas. Numéro inconnu : « Rechercher » ou « Fermer ». API plus ancienne, rôle sans appels, session fermée ou écran verrouillé : rien.
- « Ouvrir le dossier » note l'appel (`PUT /staff/calls/incoming` avec `caseId`, `app.note_incoming_call`). Sans réponse de votre part, « Appel reçu » suit le choix fait pour « Appels sans réponse » (par défaut, sans bandeau). « Ne pas déranger » : cette notification seulement.
- **Appel sortant** depuis un dossier : `startCall(numéro, dossier)` ouvre `tel:` puis la fenêtre d'appel, son chronomètre et son résultat. La page Appels garde les siens.
- **Réglages** : clic sur « 3CX » dans la barre d'état (Mac : menu Appel). `phone.rs` lit l'application qui ouvre `tel:` ; « Essayer » suit le même chemin qu'un vrai appel.
- Les notifications sont silencieuses pendant un appel suivi par Legarec.
- **Résultat de l'appel** (`CallSheet.tsx`) : les huit résultats se notent dans la fenêtre d'appel, par clic ou par leur touche, avec la même route que la page « Appels ». Les factures d'une promesse sont lues dans le dossier. Aucun envoi depuis cette fenêtre.
- **Page « Appels »** (réécrite) : trois colonnes sur toute la hauteur : la file et sa recherche, l'appel réuni à ses outils (script, historique, clavier), la fiche. Statistiques et explication de la licence à la demande. L'état suit le débiteur par son dossier, jamais par sa place dans une file relue pendant l'appel ; la fin du compte à rebours compose vraiment le numéro ; quitter une fiche non enregistrée demande une confirmation. Clic droit de la file : menu du système (`nativeHost().menu`).
- **« Appels » selon la place** (27/12/2026, `usePlace.ts`) : `all` (grand écran, ou téléphone en une colonne) montre toutes les parties ; `aside` (1280 à 1599 px de large, ou moins de 860 px de haut) garde la fiche et met la file, le script, l'historique, les coordonnées et le clavier sous des onglets à côté ; `tabs` (768 à 1279 px) met aussi la fiche sous un onglet, dans la barre de la page. Une partie masquée reste montée : ce qui est saisi n'est pas perdu.
- Le nom exact des réglages de 3CX reste à vérifier sur un vrai poste.

## Notifications (réécrites le 26/12/2026)
- **Règles** : `core/src/notices.rs`, sans système, testé partout. `Desk` retient ce qui est connu, affiché ou remis à plus tard ; `place` choisit un seul endroit : bandeau du système, son centre, la fenêtre de Legarec, ou la cloche seule.
- **Une seule porte** : `notices::say`. Fenêtre principale devant : événement `notice`, carte `NoticeCard` tenue par `useCards` (`Toast.tsx`). Sinon, le système. Jamais les deux.
- **Choix d'une notification** : `notices::act` (`open`, `read`, `later`), le même depuis Windows, macOS ou la carte. Ouvrir ou « Marquer comme lue » envoie `POST /staff/notifications/read`, puis `notices-read` fait relire la cloche. Lue ailleurs, elle est retirée de Windows et de la fenêtre (`notice-gone`).
- **Au-delà de trois** à la fois : une seule, qui compte par sujet (« 3 paiements · 1 réponse »).
- **Réglages de l'ordinateur** : `Choices`, dans `preferences.json`. Un choix par sujet, son, noms et montants, durée de « Plus tard ». L'ancien `sounds` est repris une fois. « Ne pas déranger » : `do_not_disturb` (sans limite) ou `quiet_until`.
- **Windows** : `core/src/toast.rs`. Groupe par sujet (`header`, qui ouvre `legarec://notifications`), icône du sujet, nom (`tag`) pour remplacer ou retirer. `notice_allowed` lit si Windows les bloque. Oubliées au redémarrage de l'ordinateur.
- **macOS** : `mac-notification-sys` ne sait ni nommer ni retirer une notification, et ne dit pas si elles sont permises. Le centre de notifications récent d'Apple demande un certificat (question 532).
- **Vie privée** : retirées à la déconnexion et au verrouillage, avec celles remises à plus tard ; seul le résumé chiffré du verrouillage de Windows reste. Rien n'est écrit sur le disque. Les e-mails ne donnent ni expéditeur ni objet.
- **Couleurs du widget et des notifications** : fond gris clair `--ground` et lignes `--line` (`natif.css`), tuiles blanches, une couleur par sujet (`tones.module.css`), la même dans la carte, le centre et le widget.
- **Icônes** : `node scripts/icones-avis.mjs`, mêmes couleurs que `apps/desktop/src/notices/kinds.ts`.
- **Lecture** : `/shell` toutes les 30 secondes. L'API n'envoie rien d'elle-même : une notification peut avoir ce retard.
- **Centre** : `NoticeCentre`, à la place de la liste sous la cloche (`Topbar`, `desktop.Centre`). L'application web garde sa liste.

## E-mails (26/12/2026)
- **Liens `mailto:`** : `core/src/letters.rs` lit la première adresse, l'objet et le texte (longueurs du formulaire) ; copies et fichiers demandés par le lien sont ignorés. `windows::write` ouvre le formulaire dans E-mails : le contenu passe par `take_page` puis l'état de l'historique, jamais par une adresse. Rien ne part sans « Envoyer » et sa confirmation. Un message en cours n'est jamais remplacé.
- Legarec est **proposé** pour les adresses e-mail, jamais imposé : `installer.nsh` l'inscrit dans « Applications par défaut » de Windows (utilisateur courant), `tauri.macos.conf.json` parmi les logiciels de courrier du Mac. Ne pas ajouter `mailto` aux schémas de `tauri.conf.json` : l'installateur Windows le prendrait d'office.
- **Liste par jour** (29/12/2026) : `PaneRow` (`MessageList.tsx`) ne sert que la fenêtre ; le jour vient de l'heure donnée par l'API (`time`), et l'objet, sur une ligne, se lit en entier dans le message.
- **Nouveaux e-mails** : le compteur `unreadEmails` de `/shell` qui augmente donne une notification, sans expéditeur ni objet (elle se voit sur l'écran verrouillé de l'ordinateur). Elle compte tous ceux arrivés et pas encore vus (`Unread`, dans `core`) ; rien si la page E-mails est devant (`reads_emails`), dont la liste est relue.
- « Écrire un e-mail » : icône de la barre des tâches ou du Dock, menu Fichier du Mac ; clic droit sur une adresse ; adresse tapée dans la recherche rapide.

## Mes messageries (26/12/2026)
- E-mails › « Mes messageries » (d'abord « Boîtes personnelles »), **dans l'application seulement** (`HostContext.OwnMailbox`) : un navigateur ne sait pas parler à un serveur de messagerie. Jusqu'à huit adresses par collaborateur et par ordinateur ; l'adresse ouverte n'entre jamais dans l'URL.
- `src-tauri/mail` (`legarec-mail`, testé sans système face à un faux serveur) : lecture par IMAP (993), envoi par SMTP (465, sinon 587), toujours chiffrés, certificat toujours vérifié. L'ordinateur parle **directement au fournisseur** : rien ne passe par l'API, rien n'est rattaché à un dossier ni donné à l'IA, aucun message n'est écrit sur le disque.
- Le compte et son mot de passe sont dans le coffre du système (`courrier:<identifiant du collaborateur>:<1 à 8>`, un nom par boîte : le coffre de Windows limite la taille d'un texte), jamais rendus à l'écran. Ajouter une adresse déjà là remplace son mot de passe et garde sa signature. La connexion se ferme avec la session ou l'écran verrouillé.
- Un message s'affiche **en texte simple** : ni image distante, ni lien actif, ni script. Une pièce jointe est marquée « venue d'Internet » (contrôle de Windows et de macOS) ; un programme reçoit `.txt`.
- L'envoi passe par `Confirm`. Sans confirmation du fournisseur, rien n'est renvoyé : l'écran demande de regarder les messages envoyés.
- **Réglages de la boîte** (`MailSettings.tsx`, commande `mail_change`) : nom (en majuscules) et prénom, forcés à la frappe (`NameFields.tsx`), signature (800 caractères, `courrier:…:signature` dans le coffre), signature aussi dans les réponses, serveurs, nouveau mot de passe. Les serveurs ne sont essayés que s'ils changent, ou le mot de passe ; un refus ne garde rien. Une réponse place la signature au-dessus du message cité ; changer « De » change la signature, sauf si elle a été réécrite.
- **Signature en couleurs** (`SignaturePage.tsx`, « Créer ma signature » dans les réglages : une page à leur place, pas une fenêtre) : nom, prénom, fonction (liste `RoleField.tsx`, ou écrite avec « Autre… »), téléphone, poste, adresse postale (d'après un SIREN : `FicheSirene`, écrit et gardé seulement si « Afficher le SIREN dans la signature » est coché) et deux couleurs, sans aucune image, avec l'aperçu à côté des champs, toujours visible. `card.ts` dessine l'aperçu **et** le message envoyé : tableau et styles en ligne, les seuls que toutes les messageries affichent de même. Téléphone (`tel:`) et adresse (`mailto:`) sont des liens, dans la couleur principale. Tout ce qui est saisi est échappé. L'aperçu est un cadre sans script (`sandbox`).
  - Un message signé ainsi part en deux versions (`multipart/alternative`) : texte simple, et mise en forme. Dans le message, la signature reste du texte ; si elle est retouchée, il part en texte simple, et l'écran le dit.
  - Une adresse @legarec.fr a **le modèle du cabinet**, dessiné une seule fois (`firmSignatureHtml`, `packages/contracts/src/signature.ts`) pour l'application, les e-mails de l'espace et « Mon compte › Profil » : trait or, couleurs et mention de confidentialité fixes, ni image ni site. Fonction, téléphone, poste et adresse du cabinet viennent de `GET /emails` et se corrigent.
  - Ce qu'elle dit est dans le coffre (`courrier:…:carte`). « Retirer cette boîte » l'efface.
- **Tester la connexion** (commande `mail_test`, `try_out` dans `legarec-mail`) : les deux serveurs en même temps, une réponse pour chacun (`Tried`), rien d'envoyé ni de gardé. L'ajout et le changement de serveur passent par le même essai. Dans les réglages, sans nouveau mot de passe, celui du coffre sert, sans passer par l'écran.
- **Messages non lus** (commande `mail_unread`, `mail/unread.ts`) : demandés à chaque serveur toutes les deux minutes par la fenêtre principale, tant que la session est ouverte. Une boîte dont le mot de passe est refusé n'est plus essayée d'elle-même jusqu'à ce qu'on l'ouvre ou qu'on la règle : un fournisseur bloque un compte qui insiste. Le menu ne compte que la messagerie du cabinet.
- Fournisseurs connus : `apps/desktop/src/mail/providers.ts`. Gmail, iCloud et Yahoo demandent un mot de passe d'application. **Outlook, Hotmail et Live** n'acceptent plus de mot de passe : il faut déclarer Legarec chez Microsoft (question 535).
- Pas encore : suppression, classement, recherche, autres dossiers que la boîte de réception, pièce jointe à l'envoi.

## Mots de passe copiés (26/12/2026)
`copySecret` (`packages/platform`) : dans l'application, un mot de passe ou un jeton copié n'entre ni dans l'historique du presse-papiers (Windows + V) ni dans celui partagé entre appareils, et s'efface après une minute s'il y est encore. Dans un navigateur, la copie reste ordinaire.

## Documents (26/12/2026)
- **Bibliothèque** (« Tous les documents » avant le 29/12/2026), réécrite le 27/12/2026 : trois volets dans la hauteur de la fenêtre (`data-panes="any"`, `Library.module.css`), selon la place de la page et non de l'écran. Catégories (icônes seules sous 58 rem, icônes et noms dès 90 rem), liste (la date a sa colonne dès 44 rem, sinon sous le statut), document choisi (`DocumentPane` : onglets « Aperçu », « Détails », « Historique », boutons en bas). L'import prend la place du document et reste monté une fois ouvert, pour ne perdre ni fichiers ni envoi. L'application web garde sa page (`DocumentDetail`) ; `useSharing.ts` porte le partage et l'envoi pour les deux et pour le clic droit.
- Le lecteur PDF recalcule la largeur de la page quand son cadre change (`ResizeObserver`) : dessiné encore masqué, il affichait parfois « -5 % ». Sous 23 rem, sa barre garde l'essentiel sur une ligne.
- Menu du système au clic droit, double-clic, Entrée, Ctrl + O et Suppr (`useDocumentActions.ts`) : `NativeHost.menu` (commande `choose`, `menus::choice`) dessine le menu dont un écran donne les lignes et rend celle choisie ; `NativeHost.openFile` enregistre le fichier puis l'ouvre avec le programme de l'ordinateur. Rien de tout cela dans un navigateur.
- **Rédaction** : la barre d'envoi reste au bas des étapes ; `?dossier=<id>` choisit le débiteur, sans jamais le remplacer par un autre s'il manque à la liste. L'aperçu vient de l'API (`POST /documents/compose/preview`, `letterWriter`) : la page même qui devient le PDF, avec l'image de la signature du cabinet, sans le code d'accès. La recherche du destinataire porte sur tous les dossiers (`POST /documents/compose/recipients`). Les deux demandent l'API déployée ; sans elle, l'envoi reste possible.

## Page « E-mails » et barre du haut (26/12/2026)

- **Chiffres masqués** à l'ouverture ; « Statistiques » les affiche en une bande fine (`statsSize="line"` de `PageHeader`). Rien n'est gardé d'une ouverture à l'autre.
- **Réécrite le 27/12/2026** : trois volets dans la hauteur de la fenêtre (`MailWindow.module.css`), selon la place de la page. `MailColumn` réunit les dossiers du cabinet et « Mes messageries » (`HostContext.OwnMailbox` reçoit `firm`, le chemin du retour) ; icônes seules sous 58 rem. `MessagePane` garde en vue l'objet, le dossier et les actions ; la réponse et le transfert s'écrivent dessous (`ReplyPanel dock`, par un portail React), sur demande (« Répondre », touche R, clic droit).
- Les flèches montrent chaque message ; il est marqué lu 1,5 s plus tard s'il reste affiché, car cette marque vaut pour tout le cabinet. Dans « Non lus », le message lu reste tant qu'il est à l'écran (application web comprise).
- **SMS** (« Conversations SMS » avant le 29/12/2026 ; page du 27/12/2026) reprend la même fenêtre : `SmsPane` (`features/sms`). Le numéro est masqué par l'API ; « Appeler » le retrouve parmi les contacts du dossier (`numberOf`), sinon ouvre ces contacts. Un texte commencé reste dans sa conversation (application web comprise).
- `useMailActions.ts` : archivage partagé avec l'application web, et menu du clic droit.
- Barre du haut : sous 900 px, la recherche prend la place entre « L. » et la cloche au lieu du milieu ; sous 480 px, sa loupe seule. La fenêtre principale n'est jamais aussi étroite, sauf très fort agrandissement de l'écran.

## Tête des pages (26/12/2026)
- `EcranApplication` (`packages/ui`) entoure la page dans `DesktopFrame` et dit à `PageHeader` quelle entrée du menu est choisie. Une page du menu n'écrit ni titre ni sous-titre ; son `h1` reste lu par les lecteurs d'écran. Une étape à l'intérieur d'une page du menu garde le sien avec `titled`.
- Un sous-titre qui contient un nombre et l'état d'un service vont dans la barre d'état (`FaitsDePage`). Sans barre de filtres, le nombre reste à gauche des boutons (Tous les documents).
- `Toolbar main` reçoit les boutons de la page et, dessous, ses chiffres en bande fine. Elle reste en haut quand la page défile. Une nouvelle page met `main` sur sa barre principale, une seule par page. Une page à sections soulignées sans cette barre les entoure de `LigneSections`, qui prend les boutons au bout de leur ligne (Trésorerie, 27/12/2026).
- Tailles (27/12/2026) : 32 px pour un bouton, un champ ou une liste ; 8 px au-dessus et au-dessous des textes d'une ligne de tableau, deux lignes de texte par cellule au plus ; 8 px entre les éléments d'une barre. Un message qui attend une action tient sur une ligne (`Avis` au lieu d'`Alerte` quand `AffichageCompact`).
- `small` sur une action : son icône seule dans la barre.
- Lignes d'une même hauteur : `lignesEgales` (`packages/ui`), déjà dans `Tableau` et `ListeElements`. Un texte trop long se raccourcit à l'écriture (`lastStep`, dans `DocumentList`), jamais par une coupure : une date ou un montant coupé fait échouer `e2e/malvoyants.spec.ts`.
- L'application web garde ses titres : rien ne change sans `EcranApplication`.

## Verrouillage (26/12/2026)
- Règles de l'API inchangées : 30 minutes sans activité verrouillent la session (code à 4 chiffres) ou la ferment (sans code) ; 12 heures au plus après la connexion. « Rester connecté » garde seulement le cookie après la fermeture.
- **Délai de cet ordinateur** : 5, 10, 15 ou 30 minutes (`preferences.json`, `lock_after` ; `PortalHost.lockAfter`, `useIdle`), seulement avec un code : personne n'est déconnecté après quelques minutes. Un clic, une touche ou le défilement comptent.
- **Avec l'ordinateur** (`presence.rs`) : l'état de l'écran du système est lu toutes les 3 secondes (`WTSSessionInfoEx` ; `CGSSessionScreenIsLocked`). La fenêtre principale verrouille alors la session par l'API ; un appel suivi par Legarec se termine d'abord. Sans code, rien.
- « Verrouiller » : Ctrl + L, ⌘ L, menu de l'icône, menu du compte. Réglages : Mon compte › Sécurité et connexion (`LockSettings`).
- **Saisie du code** (27/12/2026, `EcranVerrouillage`, même écran dans l'application web) : pas de bouton, le 4e chiffre envoie le code. Une touche vaut le chiffre de sa place (`event.code`) : rangée du haut d'un clavier français sans Maj, pavé numérique sans Verr. Num. Les chiffres tapés après un clic à côté des cases vont au code ; la fenêtre retrouvée remet le clavier dans les cases.
- **Connexion** (27/12/2026) : l'identifiant gardé par « Rester connecté » est affiché avec ses initiales et « Changer », seul le mot de passe est demandé ; refusé, il est sélectionné. La phrase sur l'invitation reste dans « Aide à la connexion ».
- **Chiffres une fois verrouillé** (27/12/2026) : l'API ne répond plus derrière le verrou. La partie native garde les cinq compteurs du dernier `/shell` et son heure (`signals::Day`), en mémoire seulement, oubliés à la déconnexion. `LockFigures` les lit par `locked_day` et les place entre la date et la carte (`PortalHost.LockFigures`, `EcranVerrouillage.figures`) ; rien si rien n'a été lu. `POST /auth/lock` accepté ferme tout de suite ce que tient la partie native.
- **Résumé au verrouillage de Windows** : `presence.rs` attend que l'API ait verrouillé la session (6 secondes au plus), car le verrouillage retire les notifications, puis `signals::away` en montre une, silencieuse, sans les zéros ; `signals::back` la retire au retour. Rien si Legarec était déjà verrouillé, pendant un appel, avec « Ne pas déranger », ou si le sujet « Legarec » est désactivé. Windows la montre sur son écran verrouillé selon ses propres réglages. Pas sur macOS, qui ne sait pas la retirer.
- Un seul réglage pour les deux, par ordinateur : `lock_figures`, activé au départ.

## Couleurs, icône et nom (26/12/2026)
- Jamais de texte bleu sur un fond bleu pâle : badges bleus et gris blancs avec un filet, ligne choisie blanche avec un trait à gauche, entrée active du menu neutre.
- Barre de l'application, fenêtre d'un dossier et recherche rapide : « L. » écrit en texte (`Initiale`), sans logo.

## Widget (26/12/2026)
- Fenêtre `widget` (`DayWidget.tsx`) : `/dashboard` et `/shell`, demandés chaque minute comme questions d'arrière-plan (elles ne prolongent pas la session). L'API choisit les chiffres selon le rôle : cabinet, équipe ou dossiers de la personne.
- **Deux cartes** (27/12/2026), comme les widgets Android : « À traiter » (deux grandes tuiles, puis les compteurs) et le mois du cabinet, de l'équipe ou de la personne. La fenêtre est transparente : le bureau se voit entre les cartes. « Masquer les montants », « Toujours devant » et « Fermer » prennent la place de l'heure au survol ou au clavier. Fenêtre de 360 px de large, sa hauteur suit le contenu (`fit.ts`).
- Messages affichés dans l'application (`Toast`, `data-application`) : fond gris clair neutre ; ceux des trois applications web restent marine.
- Montants masqués au départ, aucun nom de débiteur, rien sur le disque. `preferences.json` garde seulement : ouvert ou non, devant ou non, montants ou non, position.
- `windows::widget` l'ouvre quand la session s'ouvre ; `signals::close` le détruit au verrouillage et à la déconnexion, au lieu de le cacher. La position gardée est ramenée sur un écran présent.

## Démarrage et rapidité (26/12/2026)
- **Au démarrage, tout part ensemble** (`src/main.tsx`) : les fichiers de l'écran, la réponse de la partie native et, si une session est gardée, `/auth/session`, `/shell` et la première page (`askEarly`, `src/native/transport.ts`). Une réponse demandée d'avance sert une fois, dans les 10 secondes, et s'oublie à la connexion ou à la moindre modification.
- **Une page dont le fichier est déjà lu s'affiche aussitôt** (`lazyPage`, `lazyPart`) : `lazy` de React laissait la place vide 300 ms. Les autres pages et les graphiques sont lus en arrière-plan après l'ouverture ; seule la visionneuse de documents attend d'être demandée (`heavy`).
- Une page quittée depuis moins de 30 minutes revient telle quelle, puis se met à jour. Tout s'efface au verrouillage et à la déconnexion.
- Mesures sur la version compilée, réponses à 120 ms : tableau de bord complet en 0,58 s au lieu de 1,00 s, première ouverture de Facturation en 0,4 s au lieu de 1,6 s (son graphique mesurait chaque étiquette dans la page : `BillingCharts.tsx` les écrit sans mesure). Ce temps ne compte ni l'ouverture de la fenêtre par le système ni la lenteur propre du serveur.

## Limites connues
- **Clé de sécurité** : non proposée. À la connexion, prendre le code de l'application d'authentification ou un code de secours.
- **Appels** : sans l'API de 3CX, Legarec ne décroche ni ne raccroche, et ne sait pas quand un appel cesse de sonner (la fenêtre se ferme après 45 secondes). « Muet » et « Attente » de la maquette n'existent pas dans l'API : absents. Le montant et le retard de l'appelant non plus : la fenêtre montre la référence et le créancier.
- Après 30 minutes sans activité, la session se ferme comme sur l'application web : ni appel ni notification jusqu'à la reconnexion (question 533).
- **Windows et macOS avertissent à l'installation** tant que les fichiers ne sont pas signés par un certificat du cabinet (question 532).

## Travailler dessus
- Écrans sans Rust : `pnpm --filter @legarec/desktop exec vite` (http://localhost:5176), partie native et API simulées ; `?fenetre=recherche` et `?fenetre=appel` pour les petites fenêtres, `?mac` pour l'aspect de macOS.
- Application réelle, sur un poste Windows ou Mac avec Rust : `pnpm --filter @legarec/desktop tauri build`.
- Icônes : `node scripts/icones-bureau.mjs` les redessine depuis l'emblème du kit, sur un carré marine ; jusqu'à 40 px, les flèches seules.
- GitHub Actions (`.github/workflows/bureau.yml`) construit les deux applications, les installe, les ouvre et garde une image de l'écran. Fichiers à prendre dans l'exécution pendant 14 jours : `legarec-windows`, `legarec-windows-arm`, `legarec-mac`, et les installateurs sans connexion. Aucun secret.

## Publier une version
1. Augmenter `version` dans `tauri.conf.json`, `Cargo.toml` et `package.json`.
2. Prendre les fichiers de l'exécution GitHub (Windows x64 et ARM, avec et sans connexion ; Mac, `.dmg` et `.app.tar.gz`) et les mettre dans une version (« release ») GitHub.
3. Mettre leurs adresses dans `DESKTOP` (`apps/espace/src/features/application/ApplicationPage.tsx`) : les boutons de `/app` s'activent.

**Mises à jour automatiques** : actives depuis la 1.0.2 (25/12/2026), clé publique du cabinet dans `src-tauri/update-key.pub`. Chaque poste lit `latest.json` dans la version GitHub `bureau`, vingt secondes après l'ouverture, puis chaque heure et au retour de la fenêtre au premier plan (au plus une fois par quart d'heure ; toutes les six heures seulement jusqu'à la 1.0.12). Après « Plus tard », la même version n'est reproposée qu'au bout de six heures, ou sur demande : « Rechercher une mise à jour », dans la barre d'état en bas de la fenêtre, ou dans le menu de l'icône. Le poste n'installe qu'un fichier signé par la clé du cabinet pour ce numéro de version exact (`requireSignedVersion`) : personne ne peut faire passer une ancienne version pour une nouvelle.
1. **Une seule fois** (fait le 25/12/2026), sur l'ordinateur du cabinet (Node nécessaire) : `npx @tauri-apps/cli@2.13.1 signer generate -w legarec-mises-a-jour.key`. Garder le fichier `.key` et son mot de passe hors de Git, de GitHub et du serveur, avec une copie sûre. Seul le contenu de `legarec-mises-a-jour.key.pub` va dans `src-tauri/update-key.pub`.
2. **À chaque version**, une fois ses fichiers publiés dans `bureau-v<version>` : `node signer-bureau.mjs <version> legarec-mises-a-jour.key` (`scripts/signer-bureau.mjs`, à copier seul sur cet ordinateur). Il télécharge les fichiers publiés, les signe et écrit `latest.json`, sans aucun secret.
3. Mettre ce `latest.json` dans la version GitHub `bureau` : les postes se voient proposer la mise à jour.

Une version installée avant la clé ne se met pas à jour seule : chaque poste installe une dernière fois l'application à la main. La clé perdue, les postes déjà installés ne se mettent plus à jour seuls.

## Page « Relances » (27/12/2026)
- `features/reminders` : `RemindersPage` (état et barre), `AgendaCalendar` (FullCalendar), `DayPane` (le jour choisi), `useReminderActions` (les mêmes actions pour les boutons, le glisser et le clic droit), `days.ts` (dates, sans heure ni fuseau). Même API et mêmes droits.
- Dans l'application (`AffichageCompact`), `data-panes="any"` : le calendrier prend la hauteur de la fenêtre (`fill`), un mois de six semaines compris, et montre autant de relances par jour qu'il en tient ; le reste est dans « + n en plus » et dans le volet. « Planifier » et « Modifier » prennent la place du volet, jamais une fenêtre.
- Clic droit : `nativeHost().menu`, avec les lignes grisées selon `canAct`, `done` et `ownedBy`. Aucun menu dans un navigateur.
- Clavier : porté par la section « Calendrier » elle-même, car FullCalendar est redessiné à chaque période et perdrait le focus.

## Sections d'une page (27/12/2026)
- `VoletSections` (`packages/ui`) : la colonne des sections et leur contenu, chacun avec son défilement (`data-panes="any"`). Prend des groupes d'entrées (`href` pour une page, `onPress` sinon, `notice` pour un point, `count` pour un nombre). Sous 56 rem, les icônes seules, si chaque entrée en a une.
- Pages : Paramètres du cabinet et Paramètres techniques (`SettingsPage`), Mon compte (`AccountPage`), Centre de notifications (`NotificationsPage`), Aide et articles (`HelpWindow`). Dans l'application web, ces pages ne changent pas. Les éditeurs de modèle, qui ont besoin de toute la largeur, n'ont pas la colonne.
- Aide : le support, l'état des services, les raccourcis et les nouveautés sont des entrées de la colonne, aux mêmes adresses (`/aide#contact`).

## Listes et fiches (27/12/2026)
- `VoletDetail` (`packages/ui`) : une liste et ce qui y est choisi, chacun avec son défilement ; sous 56 rem, le volet passe par-dessus la droite de la liste. Pages : Contentieux, Échéanciers (liste et calendrier), Suivi des courriers (`LetterPane`). Il remplace `SidePane`, l'ancien volet du cadre, que seul Contentieux utilisait.
- Créanciers : un tableau (`CreditorTable`) à la place des cartes de l'application web.
- Fiches débiteur et créancier : `layout.file` et `layout.filePanes` avec `data-panes="any"`. `CaseSituation` reprend dans le volet ce que l'en-tête de l'application web dit sous le nom.

## Écrans d'erreur (28/12/2026)
Demande de l'utilisateur : « Réécrire pour Tauri v2 […] page erreur 501 404 », puis « Récrire en partant de zéro ». Les écrans d'erreur de l'application ne sont plus les pages du web : ils sont écrits dans `apps/desktop/src/errors/`, pour la fenêtre. L'application web garde `PageErreur` et `PageMaintenance` à l'identique.
- **`cases.ts`** : ce qui s'est passé, lu dans ce qui a échoué. Réponse de l'API (`ApiError`) : 403 « Accès réservé », 404 « Page introuvable », 429 « Trop de demandes à la fois », 500 « Un incident technique est en cours », 501 « Fonction pas encore disponible », 502, 503 et 504 « Le service est momentanément indisponible ». Demande qui n'a pas quitté l'ordinateur (`TypeError`, comme `transport.ts` le lève) : « Connexion impossible ». Écran qui casse à l'affichage : « Cet écran n'a pas pu s'afficher ». « Erreur NNN » n'est écrit que si le service a vraiment répondu ce numéro.
- **`Failure.tsx`**, deux places. Dans le cadre (`framed`) : le menu, les barres et la recherche restent, l'écran prend la place de la page, sans carte, sans en-tête ni pied de page. Hors du cadre (session non vérifiée) : sur le marine de la connexion (`CadreMarine`), avec les seules actions qui ne demandent pas d'être connecté. Dans la fenêtre d'un dossier (`CaseFailure`) : « Fermer la fenêtre ».
- **« Copier les détails »** : une ligne pour le support (version, titre, numéro de l'erreur, référence de l'API, date et heure). Ni adresse, ni nom, ni donnée d'un dossier.
- **`MaintenanceWindow.tsx`** : la maintenance sur le même marine, avec le message du cabinet, le retour prévu et le temps restant (« dans 25 min »), sans compte à rebours ; l'application redemande une fois, d'elle-même, à l'heure dite.
- **Branchement** par l'hôte seulement (`PortalHost.Failure`, `PortalHost.Maintenance`, `apps/espace/src/app/host.tsx`) : `ErrorScreen` (`features/error/ErrorPage.tsx`) rend l'écran de l'hôte s'il en donne un, sinon `PageErreur`. Avec un hôte, le cadre de l'espace entoure aussi une adresse inconnue (route `*` dans le Shell) et un écran qui casse (`ErrorBoundary framed` autour de la page) ; dans un navigateur, ni l'un ni l'autre ne change.
- **Essayer** : `/erreur-demo?code=403`, `404`, `429`, `500`, `501`, `502`, `503`, `504`, `session` ou `reseau`.

## Un seul champ de recherche (28/12/2026)
Demande de l'utilisateur : le champ de la barre du haut rend celui des pages inutile. Dans l'application, aucune page ne dessine de champ de recherche.
- **`useRechercheDePage`** (`packages/ui/src/EcranApplication.tsx`) : une page qui filtre sa liste par des mots les confie à la fenêtre (`EcranApplication onSearch`) ; le crochet répond vrai quand la fenêtre les a pris, toujours faux dans un navigateur. `Toolbar` l'appelle pour toute barre qui a `onQuery` ; les colonnes de `SettingsPage` et de `HelpWindow` aussi.
- **`usePageSearch`** (`apps/desktop/src/frame/DesktopFrame.tsx`) : ajoute aux résultats de la recherche de la fenêtre, en dernier, une ligne par recherche de page (groupe « Dans cette page », sorte `filter`) ; la choisir appelle `onQuery` de la page. En dernier, pour qu'Entrée ouvre toujours le premier dossier trouvé ; seule quand rien d'autre ne correspond.
- **`FiltreActif`** (`Toolbar.tsx`) : les mots gardés, avec la croix « Effacer la recherche ».
- Non concernés : les champs d'une carte ou d'un dialogue, qui filtrent une liste courte sur place.

## Paramètres : deux familles (28/12/2026)
Dans la fenêtre, `SettingsPage` donne à `VoletSections` ses `families` (« Cabinet », « Technique ») : un sélecteur en tête de colonne, pour le Directeur et le Développeur, à la place du lien de bas de colonne. La vue d'ensemble est titrée (`titled`) et décrite par `TITLES[scope].window`. `TWINS` relie les sections réglées des deux côtés (`sms` et `smspartner`, `ia` et `assistant`) par une ligne qui dit ce que la page règle et mène à l'autre. Le catalogue (`settingsCatalogue.ts`) et les droits ne changent pas.

## Liste des débiteurs (28/12/2026)
Demande de l'utilisateur : « Réécrire la page liste des débiteurs pour Tauri v2 en partant de zéro ». La page de l'application n'est plus celle du web avec des cas particuliers : elle est écrite dans `apps/desktop/src/debtors/` et donnée à l'espace par l'hôte (`PortalHost.Debtors`, à la place de `CasePane` et `hasCasePane`). L'application web garde `features/cases/CasesPage.tsx`, débarrassée de ses branches pour le bureau.

- `DebtorsWindow.tsx` : la page. Barre de la page (`PageHeader`, `Toolbar`) avec les statuts, les filtres et les actions, la liste, le dossier choisi à côté, les actions groupées.
- `DebtorList.tsx` et `.module.css` : la liste. Un vrai `<table>`, une ligne par débiteur (40 px), titres qui restent en vue, défilement propre, pied avec le nombre de débiteurs. Les colonnes se retirent par requêtes de conteneur quand la place manque (prochaine action, score de risque, factures, identifiant, puis suivi et retard) ; sous 60 rem, l'identifiant et les factures passent sous le nom. Le nom garde 12 rem au moins.
- `rows.ts` : tri (`sorted`, `nextSort`) et déplacement au clavier (`moved`), sans React.
- `DebtorPane.tsx` : le dossier choisi (ancien `frame/CasePane.tsx`), avec le score de risque, ce qui manque à la fiche et « Ouvrir le dossier ».

**Règles partagées avec le web** : `apps/espace/src/features/cases/caseList.tsx` porte ce que les deux pages ont en commun, pour qu'aucune règle ne soit écrite deux fois : onglets et filtres, droits (`useCaseRoles`), recherche (`useCaseSearch`, la recherche part dans le corps de la requête, jamais dans l'adresse), chiffres du portefeuille (`portfolioFigures`) et actions groupées (`GroupActions` : relance, contentieux, attribution, avec leurs confirmations).

**Clavier** : une seule ligne est atteinte par Tab (la ligne choisie) ; ↑ ↓ Page préc. Page suiv. Début Fin déplacent le choix, Entrée ouvre, Espace coche, Ctrl + A coche tout ce sur quoi le rôle peut agir, Échap décoche. Le nom reste un lien vers `/debiteurs/:id` : le clic droit du système trouve ainsi le dossier (`native/feel.ts`).

**Pas de pages** : l'API rend jusqu'à 500 dossiers d'un coup et ignore `page` et `size` ; la liste les montre tous et le pied dit quand `total` dépasse ce qui est montré. Le tri par colonne se fait sur les lignes reçues.

## Mon compte (28/12/2026)
Demande de l'utilisateur : « Réécrire la partie accéder à mon compte et sous page ». La page de l'application est la sienne : `apps/desktop/src/account/AccountWindow.tsx`, donnée par l'hôte (`PortalHost.Account`). L'application web garde `features/account/AccountPage.tsx` et ses onglets, sans branche pour le bureau.

- En tête de colonne : qui est connecté (initiales, nom, rôle). L'en-tête de page ne le répète pas.
- Sections rangées par sujet, avec leurs noms validés : « Moi » (Profil, Activité), « Sécurité » (Sécurité et connexion, Coffre), « Réglages » (Notifications, Préférences), « Cabinet » (Kit média). La section reste dans l'adresse (`?onglet=`).
- Point orange sur « Sécurité et connexion » tant que la double authentification n'est pas activée.
- À droite : le nom de la section, une phrase sur ce qu'elle contient, puis « Dans cette section » : un bouton par partie quand il y en a plus de deux (`useParts` lit les titres des cartes une fois dessinées, pour ne pas les écrire deux fois).
- Le contenu de chaque section (`AccountSection`) vient de l'application web : mot de passe, double authentification, sessions, coffre, notifications, préférences et kit média gardent une seule écriture de leurs règles. Largeur limitée à 60 rem, comme une fenêtre de réglages.
- Le menu du compte n'est pas changé : la décision du 13/12/2026 en a retiré les liens vers les sections.

## Assistant IA (28/12/2026)
Demande de l'utilisateur : « Améliorer IA dans application Tauri v2 ». Deux apports propres à l'application, sans nouvelle route ni nouvel appel au fournisseur, et sans rien appliquer à la place d'une personne (`docs/ia.md`) :

- **Synthèse du dossier dans le volet du débiteur choisi** (`debtors/DebtorPane.tsx`) : le volet lit déjà `/cases/:id` pour le dossier choisi ; quand il porte une synthèse (`aiSummary`), elle est montrée par `SuggestionIA` (« Rédigé par l’IA, à vérifier avant de s’y fier. »), en lecture seule. « Régénérer » et « Signaler une erreur » restent sur le dossier.
- **Notification quand le résumé d'un appel est prêt** (`ai/ready.ts`, `PortalHost.aiReady`) : `QualificationPanel` prévient l'hôte quand le résumé demandé par « Résumer » arrive ; l'application envoie une notification de l'ordinateur « Assistant IA » seulement si sa fenêtre n'est pas au premier plan. Le texte ne nomme aucun débiteur. L'application web ne donne pas `aiReady` : rien n'y change.

Pistes non faites, à décider : la même notification pour le rapport rédigé au créancier et pour la synthèse régénérée ; les propositions en attente dans la barre d'état.

