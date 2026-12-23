# Application pour téléphone

`apps/mobile` : l'espace des collaborateurs dans une application Android (`fr.legarec.espace`), faite avec Capacitor 9. L'application Apple partira du même dossier (voir plus bas).

## Ce qu'elle fait
- Elle **affiche `https://espace.legarec.fr`** : mêmes écrans, mêmes droits, même connexion, même API. Une mise en ligne de l'espace vaut aussitôt pour l'application, sans passer par Google. Les écrans ne sont pas copiés dans l'application : l'API et l'espace changent ensemble, une copie ancienne ne la comprendrait plus.
- Elle ajoute ce qu'une page ne sait pas faire sur un téléphone :
  - **fichiers** : un PDF ou un export s'ouvre, se garde ou s'envoie par la feuille de partage (`FilesPlugin`, appelé par `saveFile` de `packages/platform`) ; un seul fichier gardé à la fois, effacé au suivant ou au démarrage ;
  - **liens** : un site extérieur s'ouvre dans le navigateur, un numéro dans l'application de téléphone ;
  - **retour** : la page précédente, puis l'écran d'accueil ;
  - **sans réseau** : « Connexion impossible », avec « Réessayer » ; la page de maintenance du serveur reste affichée telle quelle.
- Elle protège les données : ni sauvegarde ni transfert vers un autre téléphone, connexion chiffrée seulement, aucune image dans les applications récentes (Android 13 et plus), session fermée avec l'application sans « Rester connecté ». Les fonctions de Capacitor sur les cookies et le réseau sont coupées (`capacitor.config.json`).

## Ce qu'elle ne fait pas encore
- Notifications (il faut un projet Firebase), déverrouillage par empreinte ou visage, liens des e-mails ouverts dans l'application.
- **Clé de sécurité** : elle ne marche pas encore dans l’application ; à la connexion, prendre le code de l'application d'authentification ou un code de secours.
- Consultation hors ligne : voulue ainsi, aucune donnée de débiteur ne reste sur le téléphone.

## Construire
GitHub Actions (`.github/workflows/android.yml`) construit l'application sur chaque pull request qui la touche, puis l'essaie sur un émulateur (`infra/ci/android.sh`), avec la page de connexion publique seulement. Artefacts : `legarec-essai` (`app-debug.apk`, à installer pour un essai) et `legarec-google-play` (`app-release.aab`, **non signé**).

Sur un poste avec Android Studio 2026.1.4 ou plus récent :

```bash
pnpm --filter @legarec/mobile run sync
```

puis ouvrir `apps/mobile/android`. Icône et écran de démarrage : `node scripts/icones-android.mjs`.

## Publier sur Google Play
1. **Compte développeur** au nom du cabinet, de type organisation : il demande un numéro D-U-N-S (gratuit) et des frais d'inscription uniques. Un compte personnel récent devrait d'abord faire tester l'application par 12 personnes pendant 14 jours.
2. **Clé de signature** (clé d'importation), créée une fois, gardée hors de Git et de GitHub Actions, avec une copie en lieu sûr :
   ```bash
   keytool -genkeypair -v -keystore legarec-importation.jks -alias legarec -keyalg RSA -keysize 4096 -validity 10000
   ```
3. **Signer** le fichier de l'artefact :
   ```bash
   jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore legarec-importation.jks app-release.aab legarec
   ```
4. **Test interne** dans la Play Console : importer le fichier, donner les adresses des collaborateurs, leur envoyer le lien. Rien n'est public (question 531).
5. Chaque nouvel envoi augmente `versionCode` (`apps/mobile/android/app/build.gradle`). Il n'en faut un que si `apps/mobile` change.

L'identifiant `fr.legarec.espace` ne change plus après le premier envoi (question 530).

## Apple, ensuite
Il faut un Mac avec Xcode 27, un compte Apple Developer, `@capacitor/ios` et l'équivalent de `FilesPlugin` en Swift, sous le même nom `Files` : l'espace n'a rien à changer. Risque connu : Apple peut refuser une application qui montre surtout un site ; les notifications et Face ID sont à ajouter avant de la présenter.
