# Application pour téléphone

`apps/mobile` : l'espace des collaborateurs dans une application Android (`fr.legarec.espace`), puis iPhone, faite avec React Native et Expo (SDK 58). Elle a ses propres écrans et parle directement à l'API.

## Lien avec le serveur
- Une seule adresse : `https://api.legarec.fr/staff` (`src/lib/api.ts`), jamais PostgreSQL. L'API décide des droits et tient le journal, comme pour l'application web.
- **Session** : le cookie HttpOnly de l'API, gardé par Android dans l'espace privé de l'application. Aucune ligne de l'application ne le lit. Mêmes durées que dans l'application web : 30 minutes sans activité, 12 heures au plus, puis code à 4 chiffres ou connexion. Sans « Rester connecté », c'est cette durée qui ferme la session, pas la fermeture de l'application.
- Chaque requête porte l'origine de l'espace, sans laquelle l'API refuse toute modification, et `LegarecApp/<version>` : la session s'appelle « Application Legarec · Android » dans Mon compte.
- **Réponses** : lues avec les schémas de `packages/contracts`. Une réponse inconnue affiche « Application à mettre à jour ».
- **Version minimale** : `MOBILE_MINIMUM` (`packages/contracts/src/mobile.ts`). L'augmenter quand un changement de l'API rend illisible une version déjà installée : l'API lui répond alors 426. L'augmenter **après** la mise à disposition de la nouvelle version, jamais avant.

## Données
- En mémoire seulement : effacées à la déconnexion, au verrouillage et à la fermeture. Rien hors ligne, ni sauvegarde Android, ni image dans les applications récentes (Android 13 et plus).
- Une recherche part dans le corps de la requête, jamais dans l'adresse.

## Écrans
Routes dans `src/app` (Expo Router), éléments communs dans `src/ui/kit.tsx`, couleurs reprises de `tokens.css` (un test les compare), icônes Tabler par `src/ui/icons.ts`. Une page que l'application n'a pas encore s'ouvre dans le navigateur (`routeOf` dans `src/lib/cases.ts` : y ajouter chaque nouvelle page). Lots : `PLAN.md`, « Application Android de l'espace ».

La clé de sécurité n'est pas lue par l'application : à la connexion, prendre le code de l'application d'authentification ou un code de secours.

La barre bleue porte « L. » à droite (`src/ui/Mark.tsx`) : une signature, jamais un bouton, ignorée des lecteurs d'écran.

**Polices** (28/12/2026, `src/ui/fonts.ts`) : l'application embarque celles de l'application web, en fichiers TrueType dans `assets/fonts` avec leurs licences (SIL Open Font License) : Roboto (400, 500, 600, 700, 900) pour tous les textes, Poppins Bold pour le seul nom « Legarec » sous l'emblème de la connexion, Atkinson Hyperlegible (400, 700) pour « Très lisible ». Elles sont déclarées dans `app.config.ts` (plugin `expo-font`, familles Android par graisse) : un changement de police demande donc une nouvelle construction de l'application. React Native n'a pas de police par défaut : `Txt` et les champs de `kit.tsx` nomment la famille (`useFamily()`), comme les titres des barres et les noms de la barre du bas ; un texte écrit hors de `Txt` doit la nommer aussi (`fonts.test.ts` le vérifie, avec les fichiers et les graisses). « Police », dans Menu › Mon compte › Préférences, enregistre `preferences.display.font` du compte, le même réglage que l'application web. Restent dans la police du téléphone : les fenêtres du système (sélecteur de date, partage), les notifications et les widgets.

**Barre du bas** (refonte du 27/12/2026, `src/app/(tabs)/_layout.tsx`) : Accueil, Débiteurs, Relances, Messages, Menu. « Messages » réunit la boîte partagée et les conversations SMS, chacune telle que sa page la montre. Les créanciers, ouverts bien moins souvent, sont dans le menu. Un point or marque ce qui attend une action (relances du jour, accords attendus au contentieux), un point marine les messages non lus ; un lecteur d'écran dit le nombre.

**Débiteurs** (refonte du 27/12/2026, `src/app/(tabs)/debiteurs.tsx`) : la recherche, « Filtres » et les trois points des actions (nouveau débiteur, import, sélection, exports) sur une rangée ; les dépôts à valider en une seule bande, qui s'ouvre d'un toucher ; un retard de plus de 30 jours est écrit en rouge.

**Accueil** (refonte du 27/12/2026, `src/app/(tabs)/index.tsx`) : ce qu'il y a à faire d'abord. « À traiter » en lignes (une par page où quelque chose attend, avec son nombre), puis « Priorités », dont chaque ligne dit où elle mène (« Appeler », « Relancer »…, le mot du serveur) et s'ouvre d'un seul toucher. Les chiffres du cabinet viennent ensuite, dans une seule carte, deux par rangée : en euros entiers, quatre ne tiennent pas sur la largeur d'un téléphone. Puis l'activité récente et les plus gros débiteurs. Une ligne d'activité ouvre le dossier où elle s'est passée (28/12/2026) : l'API donne son adresse dans `feed[].href`, champ facultatif, si bien qu'une ligne sans dossier (un total du mois) ou venue d'une API plus ancienne reste une ligne à lire. L'application web ne change pas.

**Menu** (refonte du 27/12/2026, `src/app/(tabs)/menu.tsx`) : chaque page tient sur une ligne (icône, nom, ce qui attend), deux par rangée ; elles étaient deux fois plus hautes. « Créer » prend la même forme. « Rechercher » n'y est plus : la recherche est en tête de l'accueil. « Verrouiller » et « Se déconnecter » restent en bas du menu, à un toucher.

**Fenêtres d'actions** (refonte du 28/12/2026, `Choices` dans `src/ui/Choices.tsx`) : une fenêtre qui propose plusieurs actions les montre en lignes, chacune avec son icône et son nom, toutes du même poids, comme « Actions du dossier ». Ce qui ne se défait pas (supprimer, passer en contentieux, marquer invalide) est en rouge. C'est le cas des actions de la liste des débiteurs et de leur sélection (« Attribuer à… » compris), des actions des documents et de leur sélection, des actions d'un contact, des autres actions d'une relance. Une fenêtre qui pose une question (« Noter l'appel ? ») ou qui porte un formulaire garde ses boutons. Les libellés n'ont pas changé.

Le menu (`src/lib/menu.ts`) reprend les groupes, les libellés et l'ordre de l'application web ; sa page laisse de côté ce que la barre du bas ouvre déjà (`beyondBar`). Une page s'y ouvre dans l'application dès qu'elle est dans `PAGES` (`src/lib/cases.ts`) ; sinon elle porte l'icône de lien extérieur et s'ouvre dans le navigateur, après confirmation.

## Modifier
- Une modification passe par `useChange()` (`src/lib/data.ts`) : une clé d'idempotence, gardée si le résultat est inconnu, puis les données affichées sont relues. Une preuve d'identité demandée par l'API est demandée une fois, puis la modification repart.
- Formulaires dans `Sheet`, confirmation dans `useConfirm()` (`src/ui/feedback.tsx`), avec les mêmes textes, détails et refus que l'application web. Un envoi, un paiement ou un changement d'état est toujours confirmé.
- Un document est écrit dans le dossier privé de l'application, ouvert par la feuille de partage d'Android, puis effacé à la fermeture de la session.
- Le code d'accès du débiteur est lu à part et oublié avec la fiche. Le lien partagé ne le contient jamais.

Le dossier d'un débiteur (`src/features/cases/CaseScreen.tsx`, refonte du 27/12/2026) :
- En tête, le nom, le statut, puis **le reste à payer** et la prochaine action, quel que soit l'onglet.
- Quatre onglets, tous à l'écran (`Segments` dans `src/ui/kit.tsx`) : Synthèse (contacts, suivi, créancier), Argent (montants, factures, paiements, échéancier), Fil (échanges, commentaires, historique) et Documents. L'API date les échanges, les commentaires et l'historique chacun à sa façon : « Fil » les garde côte à côte, sans les mêler. Ils restent en haut de l'écran quand la page défile. En grands caractères, ils défilent comme des filtres.
- **Barre du dossier** (`CaseBar`, `src/features/cases/Actions.tsx`) : Appeler, Paiement, Relancer et Plus restent en bas de l'écran pendant la lecture. Leur nom seul, sans icône ; un lecteur d'écran dit le numéro appelé. Absente en lecture seule. Sur un téléphone étroit ou en grands caractères, elle passe sur deux rangées.

Restent dans l'application web pour un dossier : résumé et rédaction par l'IA, demande RGPD, « Préparer le dossier pour le créancier », ajout de factures.

Restent dans l'application web pour le portefeuille : colonnes proposées par l'IA à l'import, téléchargement de plusieurs documents à la fois (Android n'en ouvre qu'un), aperçu fidèle d'un courrier (l'application en montre le texte ; le PDF s'ouvre depuis Documents).

Le moteur d'Android (Hermes) n'a pas toutes les fonctions d'un navigateur : `src/lib/engine.ts` ajoute celles qui manquent.

Travail du jour (Relances, Échéanciers, Appels, E-mails, SMS, Contentieux) :
- « Appeler » donne le numéro à l'application 3CX du téléphone : voir « Appels par 3CX » plus bas. Ce que 3CX enregistre, et l'annonce faite au débiteur, se règlent dans 3CX : la fiche d'appel n'annonce jamais d'enregistrement.
- **Relances** (refonte du 27/12/2026) : la recherche et « Filtres » (type, gestionnaire) sur une rangée, « Planifier une relance » en bouton flottant (`Floating`, `src/ui/kit.tsx`). Chaque carte garde un seul bouton ; « Marquer comme faite », « Reporter au lendemain », « Modifier » et « Supprimer » sont dans la liste ouverte par les trois points. Glissée vers la gauche, une carte montre « Reporter », qu'il faut encore toucher : il déplace la relance d'un jour et s'annule.
- L'agenda des relances n'envoie rien lui-même : « Envoyer » ouvre la fenêtre d'envoi du dossier, « Rédiger » la rédaction d'un courrier, et « Marquer comme faite » note seulement la relance.
- Un e-mail ou un SMS reçu est affiché en texte : jamais de HTML, jamais d'image chargée.
- `useKeepTyped()` (`src/features/useKeepTyped.ts`) fait confirmer « Retour » tant qu'un texte n'est ni envoyé ni enregistré.

Y restent dans l'application web : IA, grille et glisser-déposer du calendrier, exports, relances groupées des échéanciers, journal des enregistrements, commandes de 3CX, mise en forme et tableau récapitulatif d'un e-mail.

Pilotage (Rapports, Équipe, Facturation, Trésorerie, Enrichissement) :
- `Allowed` et `canOpen()` (`src/lib/access.ts`) ferment une page au rôle qui n'y a pas droit, comme l'application web ; `Page` avec `director` affiche « Pour le compte du Directeur ».
- Enrichissement et Équipe ne sont dans aucun menu, comme dans l'application web : la recherche les ouvre par leur nom.
- « Préparer l'avoir » passe la facture et le motif en mémoire (`handOver()`), jamais dans une adresse.
- Les graphiques sont des barres simples (`src/ui/charts.tsx`), avec les chiffres écrits.

Restent dans l'application web pour le pilotage : calendrier d'activité d'un collaborateur (l'application donne six mois, mois par mois), écoute des enregistrements d'appels, contrôle de l'adresse e-mail d'un invité, objectifs de l'équipe, journal d'audit, délégations (Paramètres), aperçu d'un document de facturation pendant la saisie, virements d'exemple à pointer quand la banque est en mode « Simulé ».

Réglages (Mon compte, Aide, Paramètres, Paramètres techniques, modèles) :
- **Aucun secret du cabinet** sur le téléphone. Secrets et clés, comptes de service et mots de passe des boîtes n'y montrent que leur état, avec un lien vers l'application web. La clé de la double authentification et les codes de secours sont affichés à leur création seulement, gardés en mémoire et perdus dès que l'écran se ferme.
- **Coffre** (`src/features/account/Vault.tsx`) : les accès personnels du collaborateur, les mêmes que dans l'application web. La liste ne porte aucun mot de passe. Un mot de passe est demandé à l'API un par un, après une preuve d'identité, gardé par la fenêtre ouverte seulement, masqué après 30 secondes et dès qu'une autre application passe devant ; rien n'est écrit sur le téléphone. Copié, il est marqué « sensible » : Android 13 et plus n'en montre pas l'aperçu. Le générateur prend le hasard du système (`src/lib/random.ts`), que React Native ne fournit pas de lui-même.
- Les articles d'aide et la liste des champs de fusion sont ceux de l'application web (`apps/espace/src/features/help/articles.ts`, `templates/mergeFieldsText.ts`), importés tels quels. Les autres textes de Paramètres sont recopiés dans `src/features/settings` : un texte changé dans l'application web se change aussi là.
- Un modèle se modifie partie par partie, en texte, avec les contrôles de l'API. Son aperçu en montre les mots (`wordsOf`), jamais la page HTML ; la mise en page se voit dans le PDF.
- Les règles d'enregistrement d'une section (confirmation, « Annuler ») sont dans `src/features/settings/form.ts`.

Y restent dans l'application web :
- **Mon compte** : clé de sécurité, QR code (la clé est donnée en texte), densité des tableaux, « Mode malvoyant » et autres réglages d'affichage.
- **Aide** : raccourcis clavier.
- **Paramètres techniques** : saisir, renouveler ou révoquer une clé, comptes de service, créer une boîte, changer son mot de passe, étapes du départ d'un collaborateur.
- **Modèles** : importer un fichier, modifier un e-mail transactionnel (Handlebars), aperçu fidèle d'un e-mail.

## Fonctions du téléphone
- **Empreinte ou visage** (`src/lib/biometrics.ts`) : proposé sur l'écran de verrouillage, jamais imposé. Le code à 4 chiffres, une fois accepté par l'API, est gardé chiffré dans le coffre d'Android (Keystore) et rendu seulement à l'empreinte ou au visage de la personne. L'API vérifie toujours le code. Il est effacé à la déconnexion, à la fin de la session, si le code a changé, ou depuis Menu › Session. Ajouter une empreinte au téléphone le rend illisible : le code est redemandé.
- **Liens des e-mails** (`app.config.ts`, `src/app/+native-intent.ts`) : seulement vers les pages que l'application possède, sans leurs paramètres ; jamais l'activation d'un compte ni un nouveau mot de passe. Android ne les confie à l'application qu'une fois `https://espace.legarec.fr/.well-known/assetlinks.json` en ligne, avec l'empreinte de la clé de Google Play (lot 8) ; d'ici là, ils s'ouvrent dans le navigateur.
- **Tablette et téléphone couché** (`src/ui/gutter.ts`) : le contenu reste au milieu, sur 760 points au plus. Le parcours de GitHub Actions se termine à la taille d'une tablette, debout puis couchée.
- **Raccourcis de l'icône** (`withShortcuts`, `app.config.ts`) : appui long sur l'icône, puis Rechercher, Relances, Appels ou Ajouter un document. Ils s'ouvrent comme un lien ; si l'application est verrouillée, la page demandée attend le déverrouillage, 5 minutes au plus (`src/lib/asked.ts`).
- **Recevoir un fichier** : dans une autre application, « Partager », puis Legarec, pour un PDF ou une image (10 Mo et 10 fichiers au plus). `src/features/Arrivals.tsx` le reçoit une fois la session ouverte et ouvre « Ajouter un document » (`src/app/documents/ajouter.tsx`), où l'on choisit le dossier et confirme. Un texte, une adresse ou un chemin vers les fichiers de l'application est refusé (`src/lib/handed.ts`).
- **Photographier un document** : l'appareil photo du téléphone, autorisé au premier usage. La photo reste en mémoire, sans le lieu, l'appareil ni l'heure (`src/lib/photo.ts`) ; sa copie est effacée aussitôt.
- **Taille des textes** (`src/ui/kit.tsx`) : 16 points pour lire, 14 au moins (12,5 pour les noms de la barre du bas). Tout texte passe par `Txt` et suit la taille choisie dans les réglages du téléphone ; l'application n'a ni réglage de taille ni « Mode malvoyant » (décision du 26/12/2026). Au-delà de 1,3 fois, les chiffres et les tuiles passent l'un sous l'autre (`useBigText`).
- **Lignes de même hauteur** : dans une liste, chaque ligne prend la hauteur de la plus haute (`src/ui/even.tsx`), sans couper son contenu. `Row` et les cartes de `PagedList` le font seules ; une ligne faite d'autres éléments se met dans `Even`. Dans les listes dont chaque ligne ouvre une page, le nom et les lignes de détail tiennent sur une ligne, deux en grands caractères. L'étape `lignes` du parcours mesure six listes.
- **« L. » au même endroit** : les pages ont la barre d'Android, les cinq onglets celle de l'application ; `src/ui/bar.ts` leur donne la même hauteur, accueil compris, et la barre ne défile jamais. Sur tablette, les deux barres gardent leur fond sur toute la largeur et rangent leur contenu au bord des cartes : `src/ui/TabletBar.tsx` en haut, `tabsOf` pour les onglets du bas. L'étape `marque` du parcours compare la position, à un pixel près, sur téléphone et sur tablette (`infra/ci/android-marque.mjs`).
- **Couleurs des textes** : titres en marine de la charte (`marine-text`), comme sur l'application web. Un bouton inactif prend ses propres couleurs, lisibles, au lieu de devenir transparent. `colors.test.ts` contrôle le contraste (4,5 au moins) de chaque texte sur chaque fond, en clair et en sombre ; le parcours photographie aussi le thème sombre.
- **Appels par 3CX** (`modules/legarec-phone`, en Kotlin ; `src/lib/links.ts`) : le numéro s'affiche dans l'application 3CX (`com.tcx.sipphone14`), quelle que soit l'application d'appel du téléphone ; la personne y appuie sur « Appeler ». Aucune autorisation, aucun appel lancé par Legarec. Si 3CX est absent ou refuse le numéro, l'application le dit et propose « Installer 3CX » (ou « Ouvrir 3CX ») et « Utiliser le téléphone » : elle ne passe **jamais d'elle-même par la ligne du collaborateur**, dont le débiteur verrait le numéro. Mon compte › Préférences, « Appeler avec », choisit pour ce téléphone. Appels : « Ouvrir 3CX », et « Composer un numéro » quand la file est vide. **Appel entrant** : la licence 4 postes ne prévient pas Legarec ; la recherche trouve le débiteur par son numéro entier. Sur l'Android simulé, `infra/ci/android-3cx.sh` fabrique une application d'essai qui porte l'identifiant de 3CX : le vrai 3CX reste à essayer sur un vrai téléphone.
- **Après un appel** passé depuis un dossier, l'application propose de noter le résultat (`src/features/cases/AfterCall.tsx`) : fiche d'appel si le débiteur est à appeler aujourd'hui, note, échéancier ou paiement. Android ne dit pas si l'appel a eu lieu : rien n'est écrit sans la personne.
- **Vibration légère** à la fin d'une action, à un refus et à la sélection par appui long (`src/lib/feel.ts`), selon les réglages du téléphone et sans autorisation.
- **Notifications** (`src/lib/push.ts`) : proposées une fois sur la page Notifications, puis réglées dans Mon compte › Notifications, « Sur ce téléphone ». Elles arrivent même application fermée, et disent ce qui s'est passé, jamais qui, quel dossier ni combien. Toucher l'une d'elles ouvre la page Notifications, après le verrouillage s'il y a lieu. Elles suivent « Dans l'app » et « Ne pas déranger », et s'arrêtent dès que la session est fermée, ici ou depuis « Sessions actives ». **Rien n'arrive tant que le cabinet n'a pas de projet Firebase** : voir « Firebase » plus bas.
- **Couleurs par sujet** (`src/features/notices.ts`), les mêmes que sur l'application web et l'ordinateur : paiement vert, message bleu, échéance ambre, contentieux rouge, créancier marine, système gris. La page Notifications (`GET /notifications`) les range par jour et par sujet ; les icônes des widgets les reprennent. Le sujet est toujours écrit : la couleur ne fait que le répéter.
- **Widget de l'écran d'accueil** (`modules/legarec-widget`, en Kotlin ; `src/features/HomeWidget.tsx`) : « À traiter », sur fond clair, ou sombre avec le thème du téléphone. En grand, « relances du jour » et, pour qui les valide, « dépôts à valider », sur un fond ambre et marine pâle quand quelque chose attend, gris sinon ; dessous, appels en file, e-mails et SMS non lus, accords attendus au contentieux ; une loupe ouvre la recherche. Sa taille est bloquée à 4 cases sur 2 (`resizeMode="none"`), comme celle du widget du Directeur ; si les cases d'un téléphone sont trop basses, seule la première ligne reste. Des nombres et l'heure de lecture, jamais un nom, un dossier ni un montant. L'application les lui donne quand elle les lit ; le widget n'appelle jamais le serveur et ne tient aucune session. Le lendemain, ou après la déconnexion, il demande d'ouvrir Legarec. Toucher un nombre ouvre sa page, derrière le verrouillage. On l'ajoute depuis Mon compte › Préférences, ou depuis la liste des widgets du téléphone. Ses couleurs sont celles de `packages/tokens` (`widget.test.ts`).
- **Widget du Directeur** (`FirmWidget.kt` ; `src/lib/firmWidget.ts`) : « Le cabinet », pour qui voit tout le cabinet (`directs`), à ajouter depuis Mon compte › Préférences. Au départ : part de l'objectif du mois avec sa barre, paiements du mois, débiteurs, dossiers en retard de plus de 30 jours, délai moyen. **Aucun montant n'est donné au widget tant que la personne n'a pas activé « Montrer les montants »** (recouvré, encours, retards) ; ce choix vaut pour elle, sur ce téléphone. Il vient de `GET /dashboard`, déjà lu par l'accueil. Déconnecté, il se vide ; pour un autre rôle, il dit qu'il est réservé au Directeur.
- **Gestes** (`src/ui/SwipeRow.tsx`, `Sheet` dans `src/ui/feedback.tsx`) : une ligne de Débiteurs ou d'Appels glissée vers la gauche montre « Appeler » ; il faut encore le toucher. Glissée vers la droite, une ligne de Débiteurs montre « Relancer », qui ouvre le dossier sur la fenêtre d'une relance : rien ne part de la liste. 3CX s'ouvre, avec le dossier ou la fiche d'appel dessous. Glisser ne déclenche jamais rien par lui-même, et un raccourci n'est jamais un envoi, un paiement ou un changement d'état. Un lecteur d'écran propose la même action sur la ligne. Une fenêtre se ferme en tirant son titre vers le bas.
- **Vitesse** : React Compiler (`experiments.reactCompiler`) ne redessine que ce qui change ; il laisse de côté, sans le dire, un composant qui contient `try … finally` ou une valeur par défaut calculée. Une fiche ouverte depuis Débiteurs montre aussitôt ce que la liste sait déjà (`knownCase`), puis la forme du reste (`Outline`). **Un dossier n'est jamais lu avant d'être ouvert** : le serveur note qui le consulte.
- **Hors connexion** (`src/features/Offline.tsx`) : un bandeau le dit ; au retour du réseau, ce qui est à l'écran est relu tout seul. Les compteurs et la cloche sont relus chaque minute quand l'application est devant, sans prolonger la session (`useShell`).

## Démonstration
`EXPO_PUBLIC_DEMO=1` construit « Legarec démo » (`fr.legarec.espace.demo`), qui s'installe à côté de la vraie : le serveur simulé de l'espace (`apps/espace/src/mocks`) tourne dans l'application, avec des dossiers inventés, sans réseau. Les e-mails transactionnels n'y sont pas. Il est absent de la vraie application (`metro.config.cjs`). Code de verrouillage : 2580.

## Construire
`android/` est écrit par Expo à partir de `app.config.ts` : jamais modifié à la main, jamais dans Git. Le code Android du cabinet est dans `modules/`, qu'Expo trouve seul.

GitHub Actions (`.github/workflows/android.yml`) construit les deux applications sur chaque pull request qui touche `apps/mobile`, puis les parcourt sur un téléphone simulé (`infra/ci/android-parcours.mjs`). Le travail `mesures` compare la démonstration à celle de la branche de départ, tour à tour sur la même machine (`infra/ci/android-mesures.mjs`) : ouverture, liste, recherche et fiche. Le tableau est sur la page de l'exécution ; il compare deux versions et ne dit rien d'un vrai téléphone. Artefacts : `legarec-real` et `legarec-demo` (à installer), `ecrans-…` (images). La vraie application n'y lit que la page de connexion : personne ne s'y connecte.

Sur un poste avec Android Studio :

```bash
pnpm --filter @legarec/mobile run prebuild
```

puis `./gradlew :app:assembleRelease` dans `apps/mobile/android`. Icône : `node scripts/icones-android.mjs` (« L. », L marine et point or sur blanc ; version d'une seule couleur pour les icônes à thème d'Android 13 ; L blanc et point or sur bleu nuit à l'ouverture).

## Firebase (notifications)
Sans lui, l'application se construit et marche : elle répond seulement « Les notifications ne sont pas encore disponibles sur ce téléphone. » Une seule fois, le cabinet :

1. Crée un projet sur `console.firebase.google.com`, avec le compte Google du cabinet, **sans Google Analytics**.
2. Y ajoute une application Android, identifiant `fr.legarec.espace`, puis télécharge `google-services.json`. Ce fichier va dans `apps/mobile/` avant de construire une nouvelle version : il finit dans l'application, ce n'est pas un secret. La démonstration n'en a pas.
3. Crée la clé du serveur : Paramètres du projet › Comptes de service › Générer une nouvelle clé privée. **Celle-ci est un secret** : un Directeur ou un Développeur colle le contenu du fichier dans Paramètres techniques › Secrets et clés, ligne « Firebase (notifications des téléphones) », puis efface le fichier. Jamais dans Git, GitHub ni un message.

Le worker de production envoie chaque minute ce qui est nouveau et non lu (`apps/api/src/modules/push`). Google voit l'adresse du téléphone et la phrase neutre, rien d'autre.

## Publier sur Google Play (lot 8)
Rien n'est envoyé à Google sans l'accord du cabinet. L'application vise Android 16 (niveau 36), exigé par Google Play depuis le 31/08/2026.

### Ce que fait le cabinet, une seule fois
1. **Compte développeur** au nom du cabinet, de type organisation, sur `play.google.com/console` : numéro D-U-N-S (gratuit chez Dun & Bradstreet, jusqu'à 30 jours) et frais d'inscription. Le nom et l'adresse doivent être les mêmes que chez Dun & Bradstreet, et l'adresse e-mail une adresse du cabinet.
2. **Clé d'importation**, sur l'ordinateur d'un Directeur ou du Développeur, avec une copie en lieu sûr. Jamais dans Git, GitHub Actions ni sur le serveur :

```bash
keytool -genkeypair -keystore legarec-importation.jks -alias legarec -keyalg RSA -keysize 4096 -validity 10000
```

3. Dans la Play Console : créer l'application « Legarec », accepter la signature par Google Play, puis inviter les collaborateurs au **test interne** (100 personnes au plus, décision du 24/12/2026).

### À chaque version
1. Augmenter `versionCode` (et `version`) dans `apps/mobile/app.config.ts`.
2. GitHub › Actions › `android-play` › Run workflow, puis télécharger `legarec-play`.
3. Le signer sur l'ordinateur qui a la clé (`scripts/signer-android.sh legarec-play.aab legarec-importation.jks`, JDK 17 ou plus).
4. Déposer `legarec-play-signe.aab` dans le test interne.

Sous Windows, sans le script : `winget install EclipseAdoptium.Temurin.21.JDK`, puis, dans une nouvelle fenêtre PowerShell et le dossier de la clé, les deux commandes ci-dessous. Le fichier est signé sur place ; c'est lui qui est déposé.

```powershell
jarsigner -keystore legarec-importation.jks -sigalg SHA256withRSA -digestalg SHA-256 legarec-play.aab legarec
jarsigner -verify legarec-play.aab
```

### Liens des e-mails
La Play Console donne l'empreinte SHA-256 de la clé de signature (Intégrité de l'application). Elle va dans `apps/espace/public/.well-known/assetlinks.json`, à créer à ce moment-là : l'adresse existe seulement une fois le fichier en ligne.

### Fiche
| Champ | Texte |
|---|---|
| Nom | Legarec |
| Description courte | L'espace du cabinet Legarec sur téléphone, réservé à ses collaborateurs. |
| Description complète | Legarec est un cabinet de recouvrement amiable. Cette application est réservée à ses collaborateurs : elle ouvre leurs dossiers, relances, appels, messages et rapports, avec les mêmes droits que l'espace en ligne. Un compte ouvert par le cabinet est nécessaire. |
| Catégorie | Professionnel |
| Règles de confidentialité | `https://espace.legarec.fr/confidentialite` |
| Publicité, achats intégrés | Aucun |

La « Sécurité des données » n'est pas demandée pour un test interne. Pour une fiche publique, il faudra la remplir et donner à Google un compte de démonstration, sans données réelles.

## iPhone, ensuite
Le même code. Il faut un Mac avec Xcode, un compte Apple Developer, et l'équivalent iPhone de l'image masquée dans les applications récentes.
