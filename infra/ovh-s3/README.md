# Utilisateurs S3 d'OVHcloud (validés le 11/12/2026)

Un utilisateur par clé, chacun limité à son seul bucket. Chez OVHcloud (Public Cloud › Object Storage › Utilisateurs S3) :

1. Créer l'utilisateur, avec le nom ci-dessous en description et le rôle **ObjectStore operator** (aucun autre rôle).
2. Générer ses clés S3, puis les ranger à l'endroit indiqué (jamais dans Git ni dans un journal).
3. Dans « Politique » de l'utilisateur, importer le fichier JSON de ce dossier, qui remplace toute politique prédéfinie
   (ne pas choisir « Administrateur » ni « Lecture et écriture » : elles ouvriraient tous les buckets du projet).

| Utilisateur | Rôle | Bucket | Politique | Droits | Clés |
|---|---|---|---|---|---|
| `legarec-documents-app` | ObjectStore operator | `legarec-documents` | `legarec-documents-app.json` | lire, écrire, supprimer un objet, lister le bucket | Paramètres techniques › Secrets et clés : `S3_ACCESS_KEY`, `S3_SECRET_KEY` |
| `legarec-appels-app` | ObjectStore operator | `legarec-appels` | `legarec-appels-app.json` | lire, écrire, supprimer un objet, lister le bucket | Secrets et clés : `S3_RECORDINGS_ACCESS_KEY`, `S3_RECORDINGS_SECRET_KEY` |
| `legarec-sauvegardes-ecriture` | ObjectStore operator | `legarec-sauvegardes` | `legarec-sauvegardes-ecriture.json` | lire, écrire, supprimer un objet, lister le bucket | configuration du serveur : `PGBACKREST_REPO1_S3_KEY`, `PGBACKREST_REPO1_S3_KEY_SECRET` |
| `legarec-sauvegardes-lecture` | ObjectStore operator | `legarec-sauvegardes` | `legarec-sauvegardes-lecture.json` | lire, lister le bucket | configuration du serveur (essai de restauration) |

Pas de bucket `legarec-media` (supprimé le 11/12/2026) : `media.legarec.fr` sert la copie de `infra/media` gardée dans l'image de Caddy.

Aucune politique ne donne `s3:DeleteObjectVersion`, ni le droit de changer les versions, le cycle de vie ou la politique d'un
bucket : avec les versions activées, une suppression ne pose qu'un marqueur, et l'objet reste jusqu'à l'échéance de la règle
de cycle de vie du bucket. Ces règles se posent avec le compte du projet, jamais avec ces clés.

À vérifier dans la console au moment de la création : le nom exact du rôle et de l'écran de politique peut varier selon la
version de la console d'OVHcloud.
