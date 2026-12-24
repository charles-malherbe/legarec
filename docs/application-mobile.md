# Application pour téléphone

`apps/mobile` : l'espace des collaborateurs dans une application Android (`fr.legarec.espace`), puis iPhone, faite avec React Native et Expo (SDK 58). Elle a ses propres écrans et parle directement à l'API.

## Lien avec le serveur
- Une seule adresse : `https://api.legarec.fr/staff` (`src/lib/api.ts`), jamais PostgreSQL. L'API décide des droits et tient le journal, comme pour le site.
- **Session** : le cookie HttpOnly de l'API, gardé par Android dans l'espace privé de l'application. Aucune ligne de l'application ne le lit. Mêmes durées que sur le site : 30 minutes sans activité, 12 heures au plus, puis code à 4 chiffres ou connexion. Sans « Rester connecté », c'est cette durée qui ferme la session, pas la fermeture de l'application.
- Chaque requête porte l'origine de l'espace, sans laquelle l'API refuse toute modification, et `LegarecApp/<version>` : la session s'appelle « Application Legarec · Android » dans Mon compte.
- **Réponses** : lues avec les schémas de `packages/contracts`. Une réponse inconnue affiche « Application à mettre à jour ».
- **Version minimale** : `MOBILE_MINIMUM` (`packages/contracts/src/mobile.ts`). L'augmenter quand un changement de l'API rend illisible une version déjà installée : l'API lui répond alors 426. L'augmenter **après** la mise à disposition de la nouvelle version, jamais avant.

## Données
- En mémoire seulement : effacées à la déconnexion, au verrouillage et à la fermeture. Rien hors ligne, ni sauvegarde Android, ni image dans les applications récentes (Android 13 et plus).
- Une recherche part dans le corps de la requête, jamais dans l'adresse.

## Écrans
Routes dans `src/app` (Expo Router), éléments communs dans `src/ui/kit.tsx`, couleurs reprises de `tokens.css` (un test les compare), icônes Tabler par `src/ui/icons.ts`. Une page que l'application n'a pas encore s'ouvre dans le navigateur (`routeOf` dans `src/lib/cases.ts` : y ajouter chaque nouvelle page). Lots : `PLAN.md`, « Application Android de l'espace ».

La clé de sécurité n'est pas lue par l'application : à la connexion, prendre le code de l'application d'authentification ou un code de secours.

Le menu (`src/lib/menu.ts`) reprend les groupes, les libellés et l'ordre du site. Une page s'y ouvre dans l'application dès qu'elle est dans `PAGES` (`src/lib/cases.ts`) ; sinon elle porte l'icône de lien extérieur et s'ouvre dans le navigateur, après confirmation.

## Modifier
- Une modification passe par `useChange()` (`src/lib/data.ts`) : une clé d'idempotence, gardée si le résultat est inconnu, puis les données affichées sont relues. Une preuve d'identité demandée par l'API est demandée une fois, puis la modification repart.
- Formulaires dans `Sheet`, confirmation dans `useConfirm()` (`src/ui/feedback.tsx`), avec les mêmes textes, détails et refus que le site. Un envoi, un paiement ou un changement d'état est toujours confirmé.
- Un document est écrit dans le dossier privé de l'application, ouvert par la feuille de partage d'Android, puis effacé à la fermeture de la session.
- Le code d'accès du débiteur est lu à part et oublié avec la fiche. Le lien partagé ne le contient jamais.

Restent sur le site pour un dossier : résumé et rédaction par l'IA, demande RGPD, « Préparer le dossier pour le créancier », ajout de factures.

Restent sur le site pour le portefeuille : colonnes proposées par l'IA à l'import, téléchargement de plusieurs documents à la fois (Android n'en ouvre qu'un), aperçu fidèle d'un courrier (l'application en montre le texte ; le PDF s'ouvre depuis Documents).

Le moteur d'Android (Hermes) n'a pas toutes les fonctions d'un navigateur : `src/lib/engine.ts` ajoute celles qui manquent.

Travail du jour (Relances, Échéanciers, Appels, E-mails, SMS, Contentieux) :
- « Appeler » ouvre le téléphone de l'appareil : l'appel ne passe pas par 3CX, il n'est ni enregistré ni compté par lui. La fiche d'appel le remplace.
- Un e-mail ou un SMS reçu est affiché en texte : jamais de HTML, jamais d'image chargée.
- `useKeepTyped()` (`src/features/useKeepTyped.ts`) fait confirmer « Retour » tant qu'un texte n'est ni envoyé ni enregistré.

Y restent sur le site : IA, grille et glisser-déposer du calendrier, exports, relances groupées des échéanciers, journal des enregistrements, commandes de 3CX, mise en forme et tableau récapitulatif d'un e-mail.

Réglages (Mon compte, Aide, Paramètres, Paramètres techniques, modèles) :
- **Aucun secret** sur le téléphone. Secrets et clés, comptes de service et mots de passe des boîtes n'y montrent que leur état, avec un lien vers le site. La clé de la double authentification et les codes de secours sont affichés à leur création seulement, gardés en mémoire et perdus dès que l'écran se ferme.
- Les articles d'aide et la liste des champs de fusion sont ceux du site (`apps/espace/src/features/help/articles.ts`, `templates/mergeFieldsText.ts`), importés tels quels. Les autres textes de Paramètres sont recopiés dans `src/features/settings` : un texte changé sur le site se change aussi là.
- Un modèle se modifie partie par partie, en texte, avec les contrôles de l'API. Son aperçu en montre les mots (`wordsOf`), jamais la page HTML ; la mise en page se voit dans le PDF.
- Les règles d'enregistrement d'une section (confirmation, « Annuler ») sont dans `src/features/settings/form.ts`.

Y restent sur le site :
- **Mon compte** : clé de sécurité, QR code (la clé est donnée en texte), densité des tableaux, « Mode malvoyant » et autres réglages d'affichage.
- **Aide** : raccourcis clavier.
- **Paramètres techniques** : saisir, renouveler ou révoquer une clé, comptes de service, créer une boîte, changer son mot de passe, étapes du départ d'un collaborateur.
- **Modèles** : importer un fichier, modifier un e-mail transactionnel (Handlebars), aperçu fidèle d'un e-mail.

## Démonstration
`EXPO_PUBLIC_DEMO=1` construit « Legarec démo » (`fr.legarec.espace.demo`), qui s'installe à côté de la vraie : le serveur simulé de l'espace (`apps/espace/src/mocks`) tourne dans l'application, avec des dossiers inventés, sans réseau. Les e-mails transactionnels n'y sont pas. Il est absent de la vraie application (`metro.config.cjs`). Code de verrouillage : 2580.

## Construire
`android/` est écrit par Expo à partir de `app.config.ts` : jamais modifié à la main, jamais dans Git.

GitHub Actions (`.github/workflows/android.yml`) construit les deux applications sur chaque pull request qui touche `apps/mobile`, puis les parcourt sur un téléphone simulé (`infra/ci/android-parcours.mjs`). Artefacts : `legarec-real` et `legarec-demo` (à installer), `ecrans-…` (images). La vraie application n'y lit que la page de connexion : personne ne s'y connecte.

Sur un poste avec Android Studio :

```bash
pnpm --filter @legarec/mobile run prebuild
```

puis `./gradlew :app:assembleRelease` dans `apps/mobile/android`. Icône : `node scripts/icones-android.mjs`.

## Publier sur Google Play (lot 8)
1. **Compte développeur** au nom du cabinet, de type organisation : numéro D-U-N-S (gratuit) et frais d'inscription uniques.
2. **Clé d'importation**, créée une fois, gardée hors de Git et de GitHub Actions, avec une copie en lieu sûr. Les fichiers de GitHub Actions portent la clé publique des essais : Google Play les refuse.
3. **Test interne** dans la Play Console, pour les collaborateurs seulement (question 531). `versionCode` augmente à chaque envoi.

L'identifiant `fr.legarec.espace` ne change plus après le premier envoi (question 530).

## iPhone, ensuite
Le même code. Il faut un Mac avec Xcode, un compte Apple Developer, et l'équivalent iPhone de l'image masquée dans les applications récentes.
