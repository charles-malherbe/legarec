# Déploiement

Première partie du lot X. Fichiers préparés par Claude Code, vérifiés par GitHub Actions, **lancés par le cabinet seul** (question 82). Aucune valeur secrète n'est dans ce dépôt. En cas d'écart, `DECISIONS.md` l'emporte.

> **Ne pas mettre en service maintenant.** Les portails construits appellent l'API, qui n'a encore aucune route métier. Voir « Reste à faire », en fin de fichier.

## Vue d'ensemble

| Conteneur | Rôle | Compte | Mémoire | Accès à Internet |
|---|---|---|---|---|
| `caddy` | Seul exposé (80, 443) : HTTPS, en-têtes, routage | 10110 | 192 Mo | oui |
| `espace`, `partenaires`, `paiement` | Fichiers des portails | 10103 | 3 × 48 Mo | non |
| `api` | API | 10101 | 768 Mo | non |
| `worker` | Tâches (même image que l’API), PDF par Chromium, arrêt en 90 s au plus | 10102 | 1 Go | oui |
| `migration` | Une exécution par déploiement | 10104 | 256 Mo | non |
| `postgres` | Base, envoi continu du journal aux sauvegardes | 999 | 1,5 Go | oui (bucket) |
| `sauvegarde`, `essai-restauration` | Une exécution par minuterie | 999 | 384 et 512 Mo | oui (bucket) |
| `restauration` | À la main, base arrêtée | 999 | 384 Mo | oui (bucket) |
| `valkey` | Files d'attente | 10115 | 512 Mo | non |
| `clamav` | Antivirus des fichiers reçus (clamd), joint par le worker seul | 10116 | 2 Go | non |
| `freshclam` | Mise à jour des signatures de l'antivirus (même image) | 10116 | 384 Mo | oui (signatures) |
| `journaux`, `loki` | Journaux techniques, 60 jours | 10113, 10001 | 96 et 384 Mo | non |
| `n8n` | Automatisations (`n8n.legarec.fr`, adresses du cabinet seulement), joint Caddy, l'API et les contrôles internes | 10117 | 1 Go | oui (services appelés par les automatisations) |
| `enrichissement` (facultatif) | Service d'enrichissement (`api.legarec.fr/v1`, adresses du cabinet seulement) : « Enrichissement », plus bas | 10118 | 512 Mo | oui (registres publics, sites d'entreprises ; IPv4 seulement) |

Conteneurs permanents : 8,3 Go au plus (8,8 Go avec `enrichissement`), dont 2,4 Go pour ClamAV et 1 Go pour n8n. Aucun conteneur ne tourne en root, ni sous le compte 1000 (premier compte du serveur). Systèmes de fichiers en lecture seule, aucun droit Linux, réseaux séparés et fermés au serveur lui-même : un portail ne joint pas la base, n8n ne joint de Legarec que l'API et le service d'enrichissement, ce dernier ne joint jamais la base et partage avec l'API un réseau où c'est elle qui l'appelle, et un autre compte du serveur ne joint ni l'API, ni Loki, ni la base.

| Fichiers | Contenu |
|---|---|
| `docker-compose.yml`, `infra/docker/` | Conteneurs et images |
| `infra/caddy/` | Proxy et serveur des portails |
| `infra/postgres/`, `infra/valkey/` | Base, sauvegardes, files |
| `infra/loki/`, `infra/hyperping/` | Journaux et surveillance |
| `infra/systemd/` | Minuteries des sauvegardes, de leur vérification et de l'essai de restauration |
| `infra/valeurs/` | Modèles des fichiers de `/etc/legarec/` (noms seulement) |
| `infra/deployer.sh` | Déploiement, lancé par le cabinet |
| `infra/hyperping/` | Surveillance externe : moniteurs et healthchecks Hyperping |
| `infra/ci/`, `.github/workflows/images.yml` | Essai complet dans GitHub Actions, sans secret ni publication |

## À préparer

### Serveur
- [ ] VPS réservé à Legarec (décision du cabinet) : rien d'autre dessus, ni développement, ni Claude Code ; 8 Go de mémoire au moins. Ports 80 et 443 libres.
- [ ] Docker 28 ou plus récent, Compose 2.30 ou plus récent ; 40 Go de disque libres.
- [ ] Aucun projet Compose nommé `legarec-app` (`docker compose ls`) ni réseau 10.213.0.0/24 ou 10.213.1.0/24 sur ce serveur.
- [ ] Comptes libres : `getent passwd 10001 10101 10102 10103 10104 10110 10111 10113 10114 10115 10116 10117 10118` et `getent group 10120` ne répondent rien ; 999 (PostgreSQL) n'est celui d'aucune personne.
- [ ] Connexion SSH par clé, réservée au cabinet ; aucun compte de ce serveur utilisé pour le développement.
- [ ] Pare-feu : 80/tcp, 443/tcp, 443/udp ouverts ; rien d'autre pour Legarec. Refuser aux réseaux de Docker l'accès aux autres services du serveur.
- [ ] Dépôt cloné dans `/opt/legarec`, propriété de root, hors de portée de Claude Code : `git clone`, branche `main`. Clé de déploiement GitHub en lecture seule.
- [ ] Disque rempli à moins de 90 % : au-delà, Loki n'enregistre plus les journaux (alerte « Collecte »).
- [ ] Fichier d'échange (swap) de 4 Go, pris seulement quand la mémoire manque : sans lui, un manque de mémoire redémarre tout le serveur au lieu de le ralentir (deux redémarrages le 04/12/2026, pendant la construction des images). En place sur le serveur actuel depuis le 07/12/2026.

  ```bash
  sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  ```

  ```bash
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab && echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-legarec-swap.conf && sudo sysctl --system
  ```
- [ ] Horloge synchronisée (double authentification, certificats).

### DNS (enregistrements A, et AAAA si le serveur a une adresse IPv6)
- [ ] `espace`, `partenaires`, `paiement`, `api`, `status`, `n8n`, `media`, `mail` et `www.espace`, `www.partenaires`, `www.paiement`. Pour `mail`, ne pas toucher aux enregistrements MX, SPF et DKIM de Resend.
- `www.legarec.fr` mène déjà à ce serveur ; `legarec.fr` y viendra à la dernière étape de « Site vitrine », ci-dessous.

### Site vitrine (`www.legarec.fr`, 26/12/2026)
Servi par Caddy, depuis la copie d'`apps/site` gardée dans son image : une nouvelle version part avec un déploiement. Dans cet ordre :

- [ ] Garder une copie de l'ancien site WordPress (fichiers et base) chez OVH : il ne sera plus visible.
- [ ] Déployer. `https://www.legarec.fr` s'ouvre alors avec un certificat valide, sans changement DNS. Dans les journaux de Caddy, les échecs de certificat pour `legarec.fr` sont normaux jusqu'à l'étape DNS.
- [ ] Remplir Paramètres techniques › Site vitrine et Paramètres › Cabinet, puis vérifier qu'aucun « À compléter » ne reste dans les mentions légales et la confidentialité.
- [ ] Envoyer un message par le formulaire et le retrouver dans contact@legarec.fr (question 538).
- [ ] DNS chez OVH, zone `legarec.fr` : enregistrement A de `legarec.fr` (sans sous-domaine) → `158.69.191.56` ; AAAA → l'adresse IPv6 de ce serveur, celle d'`espace.legarec.fr`, ou le supprimer. **Ne toucher ni aux MX, ni aux TXT** (SPF, DKIM) : les e-mails en dépendent.
- [ ] Une fois le DNS à jour, demander le certificat tout de suite plutôt que d'attendre le prochain essai :

  ```bash
  legarec restart caddy
  ```

- [ ] `https://legarec.fr` mène à `https://www.legarec.fr`. Retour en arrière : remettre les anciennes adresses A et AAAA.

**Référencement** (29/12/2026), à faire une fois avec le compte Google du cabinet :

- [ ] [Google Search Console](https://search.google.com/search-console) : ajouter la propriété « Domaine » `legarec.fr`, créer chez OVH l'enregistrement TXT donné par Google **sans toucher aux TXT existants** (SPF, DKIM), puis envoyer `https://www.legarec.fr/sitemap.xml` et demander l'indexation de l'accueil et des quatre guides.
- [ ] [Fiche d'établissement Google](https://business.google.com) : même nom, adresse et téléphone que le site, vrais horaires, lien vers `https://www.legarec.fr`.
- [ ] [Bing Webmaster Tools](https://www.bing.com/webmasters) : importer le site depuis Search Console.

Après un changement des scripts de la page, `scripts/site.test.ts` donne leurs nouvelles empreintes, à recopier dans `infra/caddy/Caddyfile` : sans elles, le navigateur les bloque.

### OVHcloud Object Storage (région Paris `eu-west-par`)
Décision du 26/11/2026, au lieu de Scaleway. Adresse du service : `s3.eu-west-par.io.cloud.ovh.net` (déjà écrite dans les modèles de `infra/valeurs/`, avec la région). Sauvegardes chez le même fournisseur que le serveur, sans seconde copie : risque accepté par le cabinet (question 167).
- [ ] Utilisateurs S3 (validés par l'utilisateur le 11/12/2026) : un par clé, nommés dans leur description chez OVHcloud (l'identifiant `user-…` est attribué par OVHcloud) :
  - `legarec-documents-app` : bucket `legarec-documents` ; lire, écrire, supprimer un objet, lister le bucket ; clés `S3_ACCESS_KEY` et `S3_SECRET_KEY` dans Paramètres techniques › Secrets et clés ;
  - `legarec-sauvegardes-ecriture` : bucket `legarec-sauvegardes` ; écrire les sauvegardes, ni effacer une version, ni couper les versions, ni changer le cycle de vie ; `PGBACKREST_REPO1_S3_KEY` et `PGBACKREST_REPO1_S3_KEY_SECRET` dans la configuration du serveur ;
  - `legarec-sauvegardes-lecture` : bucket `legarec-sauvegardes`, lecture seule, pour l'essai de restauration ; configuration du serveur ;
  - rôle **ObjectStore operator** pour chacun, et une politique limitée à son bucket, à importer depuis `infra/ovh-s3/` (un fichier JSON par utilisateur ; procédure dans `infra/ovh-s3/README.md`). Aucune politique ne permet d'effacer une version ni de changer les règles d'un bucket.
- [ ] Bucket `legarec-sauvegardes`, privé, versions activées, **clé propre à ce bucket**. Politique du bucket : cette clé ne peut ni effacer une version, ni couper les versions, ni changer le cycle de vie ; seconde clé, en lecture seule, pour l'essai de restauration.
- [ ] Règle de cycle de vie : versions remplacées ou supprimées effacées après 7 jours.
- [ ] Bucket `legarec-documents`, privé, multi-zones (décision du 26/11/2026), liste du contenu fermée au public, versions activées, règle de cycle de vie : versions remplacées ou supprimées effacées après 70 jours (question 115). Avec les versions, une suppression par l'application (purge, fichier infecté, fichier sans ligne) ne pose qu'un marqueur : l'objet ne disparaît vraiment qu'à l'échéance de cette règle, qui doit donc être en place avant le premier dépôt. **Clé propre à ce bucket** : lire, écrire et supprimer un objet, et lister le bucket (sans ce dernier droit, S3 répond « refusé » au lieu de « absent » pour un fichier qui n'y est pas, et l'application ne lirait plus les fichiers restés sur le disque). À créer dès maintenant, même vide.
- Plus de bucket `legarec-appels` (12/12/2026) : 3CX archive les enregistrements et les transcriptions sur le serveur SFTP du cabinet (voir « 3CX › Archives des enregistrements »). S'il a été créé, il peut être supprimé chez OVHcloud avec son utilisateur `legarec-appels-app`.

### Archives de 3CX sur ce VPS (FTPS par vsftpd, 13/12/2026)
3CX range sur **ce VPS** ses enregistrements, ses sauvegardes et ses messages vocaux, par **FTPS implicite** (vsftpd, port 990, nom `ftp.legarec.fr`). Legarec ne lit que les enregistrements, pour « Écouter ». Place : 51 Go libres au 12/12/2026, donc enregistrements en MP3 (environ 50 Go pour 6 mois) et peu de sauvegardes de 3CX gardées.
- [x] Enregistrement DNS `ftp.legarec.fr` → `158.69.191.56` (A), chez OVH.
- [x] Compte `3cxftpuser`, sans terminal (`/usr/sbin/nologin`), groupe `legarec-archives` (**10130**, donné au conteneur de l'API par `group_add`) ; mot de passe donné par le cabinet, jamais lu par Claude Code, saisi dans 3CX seulement. Les comptes SFTP `legarec-3cx` et `legarec-lecture` du 12/12/2026 sont supprimés (13/12/2026), avec leurs réglages SSH (`AllowUsers debian` seul).
- [x] Dossiers sous `/srv/sftp` (à root, 755) : `enregistrements` (`3cxftpuser:legarec-archives`, 2750 : 3CX écrit, l'API lit), `sauvegardes` et `vocaux` (`3cxftpuser`, 700 : invisibles de Legarec).
- [x] vsftpd : `infra/vsftpd/vsftpd.conf` → `/etc/vsftpd.conf`, `infra/vsftpd/pam-vsftpd-legarec` → `/etc/pam.d/vsftpd-legarec`, `/etc/vsftpd.userlist` = `3cxftpuser`. FTPS implicite sur 990 (3CX ne laisse pas changer le port avec `ftps://`), TLS 1.0 refusé, un seul compte, enfermé dans `/srv/sftp`, fichiers en 640, mode passif sur 40000 à 40009.
- [x] Certificat : celui de `ftp.legarec.fr`, obtenu et renouvelé par Caddy (bloc réservé, clé RSA), copié vers vsftpd chaque nuit à 4 h 15 par `infra/vsftpd/certificat.sh` (installé en `/usr/local/sbin/legarec-ftp-certificat`, `/etc/cron.d/legarec-ftp-certificat`), qui redémarre vsftpd s'il a changé.
- [x] Pare-feu (`/etc/nftables.conf`) : ports 990 et 40000 à 40009 ouverts au seul ensemble `ftp3cx` (178.128.204.156, adresse de `legarec.on3cx.fr`) ; anciens fichiers dans `/root`.
- [x] Effacement des enregistrements après 6 mois : `/etc/cron.d/legarec-archives` (`find … -mtime +183 -delete`, chaque nuit à 3 h 30) : Legarec n'y efface rien. Sauvegardes et messages vocaux : conservation réglée dans 3CX.
- [x] Dans 3CX : `ftps://ftp.legarec.fr`, port 990, `3cxftpuser`, dossiers `/enregistrements`, `/sauvegardes`, `/vocaux`, « Valider le certificat » coché ; connexion réussie le 13/12/2026 à 01 h 11 (UTC).
- **Lecture par Legarec** : l'API n'a pas de sortie vers Internet (réseaux fermés, question 205). Elle lit le dossier directement, monté **en lecture seule** dans son conteneur (`/srv/sftp/enregistrements:/archives:ro`, `ARCHIVES_DIR`), par le groupe 10130 : ni réseau, ni compte, ni mot de passe. Les réglages « Archives des enregistrements » de Paramètres techniques › Téléphonie et `RECORDINGS_SFTP_PASSWORD` ne servent pas tant que les archives sont sur ce VPS.

### Resend
- [ ] Clé dédiée aux alertes, droit d'envoi seulement, domaine `mail.legarec.fr`.
- [ ] **Webhook des relances** (suivi de la distribution, des rebonds et des plaintes ; règle un envoi « incertain »). À faire par le cabinet, une fois l'API en ligne :
  1. Resend > Webhooks > « Add Webhook ». Adresse : `https://api.legarec.fr/hooks/resend`.
  2. Événements à cocher : `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`. **Ne pas cocher** `email.opened` ni `email.clicked` : ils ne sont pas suivis (question 225) ; cochés par erreur, ils sont reçus et ignorés. Laisser coupé, de même, le suivi des ouvertures et des clics du domaine (Resend > Domains, coupé par défaut) : il vaudrait pour tous les e-mails du domaine, e-mails de compte compris (question 217).
  3. Copier le secret de signature du webhook (`whsec_…`) **en entier**, `whsec_` compris, sans espace ni retour à la ligne, et le coller dans Paramètres techniques > Secrets, sous `RESEND_WEBHOOK_SECRET` (« Resend (webhooks) »). Il ne va dans aucun fichier du serveur. Un secret mal copié n'est pas signalé à la saisie : tous les événements sont alors refusés (401), comme sans secret (étape 4) ; l'essai de l'étape 6 le montre.
  4. Tant que ce secret n'est pas saisi, l'API **refuse tous les événements** (401) : Resend réessaie pendant environ une journée (délais croissants), puis désactive le webhook et prévient par e-mail ; le réactiver alors chez Resend. Mieux vaut donc saisir le secret aussitôt le webhook créé.
  5. Renouvellement : « Rotate » chez Resend (l'ancien secret signe encore 24 heures), puis saisir le nouveau dans Secrets.
  6. Essai : envoyer une relance à `delivered@resend.dev` depuis un dossier d'essai ; l'historique du dossier doit dire « Relance distribuée » dans les minutes qui suivent. Avec `bounced@resend.dev`, l'adresse du dossier passe à « Invalide » (question 224).
  - Caddy : rien à changer. `infra/caddy/Caddyfile` laisse passer `/hooks/*` vers l'API (seul `/service` est fermé), comme le Caddyfile de référence du kit ; ses journaux ne gardent que `/hooks`. Pas de filtrage par adresse IP : c'est la signature qui authentifie (Resend publie ses adresses d'envoi, si le cabinet veut un jour les imposer dans Caddy).
  - Un seul webhook par environnement. Un événement qui désigne un envoi d'un autre environnement est ignoré : son étiquette `sending_id` n'existe pas ici. Sauf pour une **copie de la base de production** (restauration d'essai, préproduction) : elle porte les mêmes identifiants. Une telle copie **n'envoie jamais avec une clé de l'équipe Resend de la production** : les événements de ses messages arriveraient au webhook de la production (et inversement), et le premier qui porterait l'étiquette d'un envoi « incertain » le trancherait. Pour essayer des envois depuis une copie : une autre équipe Resend, avec sa clé et son webhook.

### MySendingBox
- [ ] **Webhook des courriers** (suivi : posté, distribué, retourné). À faire par le cabinet, une fois l'API en ligne : adresse `https://api.legarec.fr/hooks/mysendingbox`, dans le compte MySendingBox (`webhook_url` de l'entreprise). Rien à copier : MySendingBox ne signe pas ses webhooks, et l'API ne croit jamais leur contenu ; elle relit la lettre chez MySendingBox avec la clé du coffre (`MYSENDINGBOX_API_KEY`). Sans webhook, le suivi se fait quand même, plus lentement : l'API relit toutes les 6 heures les courriers en route depuis moins de 60 jours. Essai : un courrier réel d'un dossier d'essai doit faire apparaître « Courrier distribué » dans l'historique quelques jours plus tard.

### La Poste
- [ ] **Suivi des lettres recommandées** (API Suivi v2, 06/12/2026). À faire par le cabinet, avant ou après le passage des courriers en production :
  1. Créer un compte sur developer.laposte.fr.
  2. Y créer une application et l'abonner à l'API « Suivi v2 ».
  3. Copier la clé de l'application (`X-Okapi-Key`) et la coller dans Paramètres techniques > Secrets, sous `LAPOSTE_API_KEY` (« La Poste (suivi des lettres recommandées) »). Elle ne va dans aucun fichier du serveur.
  4. Paramètres techniques > Intégrations affiche alors « La Poste · Connecté » si les courriers partent pour de vrai, sinon « Inactif tant que les courriers sont en test » ; sans clé, « Clé à saisir », et seul MySendingBox renseigne le suivi.
  5. Essai : la première lettre recommandée réelle d'un dossier d'essai montre son numéro dans les « Échanges » de la fiche et dans Documents › « Suivi », puis « avisé » ou « distribué ». À confirmer sur ce premier courrier : MySendingBox donne le numéro une fois la lettre déposée (`postage_speed=D1`).

## Valeurs à fournir

Un fichier par conteneur dans `/etc/legarec/`, d'après `infra/valeurs/*.exemple`. Valeurs saisies par le cabinet, en SSH, hors de Claude Code ; copie dans le gestionnaire de mots de passe, **jamais avec les sauvegardes**.

| Fichier | Groupe | Valeurs |
|---|---|---|
| `caddy.env` | 10110 | `ACME_EMAIL`, `AUTHORIZED_IPS` (adresses du cabinet, séparées par une espace), `S3_REGION` (`eu-west-par`, déjà écrite) ; facultatif, `BANK_AUTHORIZED_IPS` (18/12/2026) : seules ces adresses ouvrent Comptabilité (`/staff/accounting/*`), absent = ouvert comme avant (`docs/banque-mise-en-service.md`) |
| `api.env` | 10101 | `DATABASE_URL`, `VALKEY_URL`, `VAULT_MASTER_KEY`, `SESSION_SIGNING_KEY`, adresses des portails ; rien d'autre (les modes des services, l'IA et le bucket se règlent dans Paramètres techniques depuis le 07/12/2026 : « Réglages passés dans Paramètres techniques ») |
| `worker.env` | 10102 | `JOBS_DATABASE_URL`, les mêmes `VALKEY_URL`, `VAULT_MASTER_KEY` et `SESSION_SIGNING_KEY` ; rien d'autre (même renvoi) |
| `migration.env` | 10104 | `MIGRATION_DATABASE_URL` |
| `postgres.env` | 999 | `POSTGRES_PASSWORD`, `LEGAREC_OWNER_PASSWORD`, `LEGAREC_APP_PASSWORD`, `LEGAREC_JOBS_PASSWORD` |
| `pgbackrest.env` | 999 | `PGBACKREST_REPO1_S3_REGION`, `PGBACKREST_REPO1_S3_ENDPOINT`, `PGBACKREST_REPO1_S3_KEY`, `PGBACKREST_REPO1_S3_KEY_SECRET`, `PGBACKREST_REPO1_CIPHER_PASS` |
| `restauration.env` | 999 | Les mêmes noms que `pgbackrest.env`, avec la clé en lecture seule |
| `valkey.env` | 10115 | `VALKEY_PASSWORD` |
| `n8n.env` | 10117 | `N8N_ENCRYPTION_KEY` : celle de l'ancien n8n s'il est repris (« n8n », plus bas), sinon `openssl rand -hex 32` |
| `enrichissement.env` (facultatif) | 10118 | `ENRICHMENT_HASH_KEY` ; sa présence met le service en marche (« Enrichissement », plus bas) |
| `hyperping.env` (facultatif) | root, 600 | `HYPERPING_PING_SAUVEGARDE`, `HYPERPING_PING_RESTAURATION` (« Healthchecks », plus bas) |

Dossiers et droits :

```bash
sudo install -d -m 700 /etc/legarec
```

```bash
sudo install -d -o 10113 -g 10113 -m 700 /var/lib/legarec/journaux
```

```bash
sudo install -d -o 10101 -g 10120 -m 2770 /var/lib/legarec/documents
```

Fichiers et valeurs internes, en une fois : `infra/tirer-valeurs.sh` crée les fichiers absents depuis leurs modèles (propriétaire et groupe du tableau), puis tire les mots de passe, les jetons, les clés du coffre et des sessions et la phrase des sauvegardes, et les recopie là où ils reviennent (adresses de la base et de Valkey, même clé pour l'API et le worker, même phrase pour la sauvegarde et la restauration). Il ne remplit qu'une ligne vide : une valeur déjà écrite est gardée, et ce qui en dépend la suit ; deux valeurs qui devraient être identiques et ne le sont pas l'arrêtent. Il n'affiche que des noms, jamais une valeur, et peut être relancé sans risque.

```bash
sudo /opt/legarec/infra/tirer-valeurs.sh
```

Il liste à la fin ce qui reste à écrire à la main (`sudo nano /etc/legarec/<nom>.env`), les valeurs venues de l'extérieur : `ACME_EMAIL` et `AUTHORIZED_IPS` (`caddy.env`), les clés S3 de `pgbackrest.env` et de `restauration.env`, et `N8N_ENCRYPTION_KEY`, reprise de l'ancien n8n (« n8n », plus bas) ; sans ancien n8n à reprendre, `--n8n-neuf` la tire aussi. Sans bucket pour l'instant, `--sauvegardes-locales` met les sauvegardes sur le disque du serveur, et les clés S3 ne sont plus demandées (« Sauvegardes locales », plus bas). Puis copie de toutes les valeurs dans le gestionnaire de mots de passe : `VAULT_MASTER_KEY` perdue, les secrets saisis dans l'application le sont aussi.

À la main, pour un seul fichier (exemple : `api`, groupe 10101) :

```bash
sudo install -o root -g 10101 -m 640 /opt/legarec/infra/valeurs/api.env.exemple /etc/legarec/api.env
```

- Mots de passe et jetons : `openssl rand -hex 32`, sauf `VAULT_MASTER_KEY` et `SESSION_SIGNING_KEY` : `openssl rand -base64 32`.
- Trois mots de passe PostgreSQL différents, repris dans les adresses : `postgresql://legarec_app:…@postgres:5432/legarec` (API), `legarec_jobs` (worker), `legarec_owner` (migrations). Valkey : `redis://:…@valkey:6379/0`.
- Une valeur vide ou encore entre crochets arrête le déploiement.
- Raccourci utilisé plus bas, à taper une fois par session :

  ```bash
  legarec() { sudo docker compose --project-directory /opt/legarec --file /opt/legarec/docker-compose.yml --env-file /etc/legarec/version.env "$@"; }
  ```

- Après modification d'un fichier, recréer son conteneur : `legarec up -d --force-recreate <conteneur>`.
- Nouveau mot de passe d'un compte PostgreSQL : modifier `postgres.env`, recréer `postgres`, lancer `legarec exec postgres legarec-roles`, puis modifier l'adresse dans le fichier du programme et le recréer.
- `VAULT_MASTER_KEY` et `PGBACKREST_REPO1_CIPHER_PASS` perdues : coffre ou sauvegardes illisibles, définitivement.

### Réglages passés dans Paramètres techniques (07/12/2026)
Demande de l'utilisateur : « Ne plus utiliser le fichier .env.example ou .env mais le coffre du site. Si il manque des variables dans le coffre les ajouter. » Tout ce qui règle un service se saisit désormais dans l'espace, par le Directeur ou le Développeur : modifiable sans SSH ni redémarrage (le worker relit chaque minute), inscrit au journal d'audit, et chaque passage en production confirmé avec un récapitulatif et le second facteur. Correspondance et valeurs sûres : `docs/api.md`, « Réglages des services ».

**Ce qui reste dans `/etc/legarec/*.env`, et pourquoi** : ce qu'il faut avant de pouvoir lire la base (accès à PostgreSQL et à Valkey, clé maîtresse du coffre, qui ne peut pas se protéger elle-même, clé de signature des sessions), et ce qui décrit la machine plutôt qu'un service (`NODE_ENV`, `PORT`, `TRUSTED_PROXIES`, `LOG_LEVEL`, adresses des trois portails, `DOCUMENTS_DIR`, `CLAMAV_URL`, `CHROMIUM_PATH` ; `DEV_MAIL_DIR` et `DEV_RECIPIENTS` en développement seulement), plus les mots de passe des conteneurs (PostgreSQL, Valkey, pgBackRest, Caddy, n8n). Une valeur fausse ici empêcherait l'application de démarrer ou ouvrirait la base : elle reste hors de l'écran.

**Une fois, au premier déploiement de cette version**, connecté en Directeur ou en Développeur, dans Paramètres techniques. Recopier la valeur de la ligne du fichier (rien à saisir si la ligne est absente ou vaut déjà la valeur sûre) :

1. E-mails › « Mode des e-mails automatiques » : Production si `worker.env` avait `RESEND_ENV=production`.
2. E-mails › « Mode des boîtes OVH » : Production si `OVH_ENV=production`.
3. Courriers › « Mode du serveur » : Production si `api.env` ou `worker.env` avait `MYSENDINGBOX_ENV=production` (le « Mode des courriers » du Directeur, dans Paramètres du cabinet, reste aussi nécessaire).
4. SMS › « Mode des SMS » : Production si `SMSPARTNER_ENV=production`.
5. Secrets et clés › « Adresse de l’API » : seulement si `API_PUBLIC_URL` n'était pas `https://api.legarec.fr`.
6. Assistant IA : « Fournisseur », « Adresse du fournisseur », « Modèle rapide », « Modèle avancé », les deux prix des jetons, « Modèle de transcription », « Prix d’une minute de son », puis en dernier « Assistant IA en service » (seulement si `AI_ENABLED=true`). Valeurs prises dans `AI_PROVIDER`, `AI_BASE_URL`, `IA_MODELE_RAPIDE`, `IA_MODELE_AVANCE`, `AI_PRICE_INPUT`, `AI_PRICE_OUTPUT`, `AI_TRANSCRIPTION_MODEL`, `AI_PRICE_TRANSCRIPTION`.
7. Stockage des fichiers : « Nom du bucket » et « Région », seulement si `S3_DOCUMENTS_BUCKET` était écrit (question 205 : normalement vide).

Tant que ce n'est pas fait, chaque service est dans son état sûr (e-mails en test, boîtes, courriers et SMS simulés, IA coupée, fichiers sur le disque) : **faire ces saisies juste après le déploiement**, avant les envois de la journée. Puis retirer de `/etc/legarec/api.env` et `/etc/legarec/worker.env` les lignes `RESEND_ENV`, `MYSENDINGBOX_ENV`, `OVH_ENV`, `SMSPARTNER_ENV`, `API_PUBLIC_URL`, `AI_ENABLED`, `AI_PROVIDER`, `AI_BASE_URL`, `IA_MODELE_RAPIDE`, `IA_MODELE_AVANCE`, `AI_PRICE_INPUT`, `AI_PRICE_OUTPUT`, `AI_TRANSCRIPTION_MODEL`, `AI_PRICE_TRANSCRIPTION`, `S3_DOCUMENTS_BUCKET` et `S3_REGION` (jamais celle de `caddy.env`, qui sert à Caddy), puis `legarec up -d --force-recreate api worker`. Une ligne oubliée ne gêne rien : elle est ignorée, et le journal de l'API et du worker la nomme à chaque démarrage (« retired startup value ignored »), sans sa valeur. `deployer.sh` ne les demande plus.

## Ordre de mise en service

1. Serveur, DNS, OVHcloud Object Storage, Resend, fichiers de `/etc/legarec/` (ci-dessus).
2. Dans `/opt/legarec`, à jour sur `main`, déploiement. Le script refuse une copie que root ne possède pas ou une version absente de `main`, contrôle les fichiers, construit les images, démarre la base, **sauvegarde**, met à jour les rôles de la base (`legarec-roles`, sans effet s'ils existent déjà), applique les migrations, puis démarre le reste.

   ```bash
   sudo /opt/legarec/infra/deployer.sh
   ```

3. Première sauvegarde complète, puis essai de restauration.

   ```bash
   legarec run --rm sauvegarde full
   ```

   ```bash
   legarec run --rm essai-restauration
   ```

4. Minuteries : copier `infra/systemd/*` dans `/etc/systemd/system/`, puis les activer.

   ```bash
   sudo systemctl enable --now legarec-sauvegarde.timer legarec-sauvegarde-complete.timer legarec-verification-sauvegardes.timer legarec-essai-restauration.timer
   ```

5. Premier Directeur, une seule fois. Le lien s'affiche une fois dans le terminal ; toujours `exec`, jamais `run`. Ajouter à la fin l'adresse, le prénom et le nom.

   ```bash
   legarec exec worker node --env-file=/run/secrets/worker dist/account.js director
   ```

6. Clé Resend, puis les autres clés, dans Paramètres techniques > Secrets ; puis le webhook Resend et son secret `RESEND_WEBHOOK_SECRET` (« Resend », plus haut).
7. Invitations des collaborateurs, puis des créanciers.

Déploiements suivants : `sudo git -C /opt/legarec checkout main`, `sudo git -C /opt/legarec pull --ff-only`, puis l'étape 2. Pendant les migrations, l'ancienne version répond encore : une migration doit rester compatible avec elle.

Retour en arrière : `sudo git -C /opt/legarec checkout <version précédente>`, puis l'étape 2. Si une migration a été appliquée entre-temps, elle refuse de continuer : restaurer la sauvegarde faite juste avant, ou corriger par une nouvelle version. Ne jamais lancer `docker compose down --volumes`.

**Ménage des images** (07/12/2026) : à la fin de l'étape 2, `deployer.sh` garde les images de la version qui démarre et de celle d'avant (retour en arrière), retire les autres versions des images `legarec/*` et les images sans nom, puis réduit le cache de construction à ses 10 Go les plus récents, pour que la construction suivante reste rapide. Ni les volumes, ni les conteneurs, ni les autres images ne sont touchés. Chaque version laisse 11 images et grossit le cache : le disque était rempli à 84 % le 06/12/2026. Si le ménage échoue, la nouvelle version reste en service et le script le dit : refaire à la main les trois commandes de la fin de `infra/deployer.sh`, précédées de `sudo`. Jamais `docker volume prune` ni `docker system prune --volumes` : un volume détaché peut encore contenir des données (ancien n8n).

### Restaurer la base
À faire à deux, `legarec` étant le raccourci ci-dessus. GitHub Actions rejoue les étapes 3 à 6 à chaque changement, pour le dernier état ; la restauration à un instant précis n'est pas encore essayée automatiquement.
1. Arrêter les minuteries, l'accès et les programmes. Attendre la fin d'une sauvegarde déjà lancée : `sudo docker ps --filter name=sauvegarde` ne liste rien.

   ```bash
   sudo systemctl stop 'legarec-*.timer'
   ```

   ```bash
   legarec stop caddy api worker postgres
   ```

2. Garder l'état actuel. C'est une copie en clair de toute la base : dossier lisible par root seul, à effacer (`sudo rm -r /root/legarec-avant`) dès la restauration vérifiée.

   ```bash
   sudo install -d -m 700 /root/legarec-avant
   ```

   ```bash
   sudo cp -a "$(sudo docker volume inspect --format '{{.Mountpoint}}' legarec-app_postgres-data)" /root/legarec-avant/
   ```

3. Restaurer le dernier état. Pour un instant précis, ajouter l'heure à la fin : `legarec run --rm restauration "2026-12-01 09:00:00+01"`.

   ```bash
   legarec run --rm restauration
   ```

4. Démarrer la base seule.

   ```bash
   legarec up -d --wait postgres
   ```

5. Bloquer les tâches en file, celles prévues plus tard comprises : un courrier, un SMS ou un e-mail peut être parti après l'instant restauré. Elles deviennent « incertaines » ; une personne vérifie chez le fournisseur, dans les 60 jours.

   ```bash
   legarec exec postgres legarec-hold-tasks
   ```

6. Rejouer la purge avant d'ouvrir l'accès (des données effacées sont revenues). Elle affiche le nombre de lignes retirées par type ; si elle dit « Purge incomplète », la relancer avant d'aller plus loin. Elle commence par **suspendre l'effacement des fichiers sans ligne** (les fichiers reçus après l'instant restauré n'ont plus de ligne) et finit par dire combien il y en a, sans en effacer aucun. La suspension dure jusqu'à ce qu'une personne la lève : voir « Fichiers sans ligne », après une restauration. Si le bucket des documents est configuré et que ses clés ont été saisies après l'instant restauré, elles ne sont plus dans le coffre : la purge dit « Purge incomplète » dès qu'un document purgé a un fichier à effacer, la ligne des fichiers sans ligne dit « non comptés », et la tâche de la nuit échoue (`NoKeys`) sans rien effacer, jusqu'à ce que les deux clés soient saisies de nouveau dans Paramètres techniques > Secrets. Puis tout démarrer.

   ```bash
   legarec run --rm --no-deps worker node --env-file=/run/secrets/worker dist/purge.js
   ```

   ```bash
   legarec up -d --wait
   ```

   ```bash
   sudo systemctl start legarec-sauvegarde.timer legarec-sauvegarde-complete.timer legarec-verification-sauvegardes.timer legarec-essai-restauration.timer
   ```

Répétition à blanc : seulement par `legarec run --rm essai-restauration`, jamais sur une autre machine avec `pgbackrest.env`, qui écrirait dans les sauvegardes de production.

## Liste de recette

Après le premier déploiement, puis après chaque changement de ces fichiers.

**Accès**
- [ ] Les trois portails s'ouvrent en HTTPS, cadenas valide, aucune erreur dans la console du navigateur.
- [ ] `http://` et `www.` mènent à l'adresse en `https://` sans `www`, sauf pour le site public : `legarec.fr` mène à `https://www.legarec.fr`.
- [ ] `https://www.legarec.fr` s'ouvre sans erreur dans la console, formulaire compris ; `https://www.legarec.fr/CLAUDE.md` répond 404.
- [ ] `https://api.legarec.fr/health` répond ; `https://api.legarec.fr/service/x` répond 404.
- [ ] Depuis un téléphone hors du Wi-Fi du cabinet : `n8n.legarec.fr` répond 403.
- [ ] En IPv4 et en IPv6 : deux appareils de réseaux différents sont vus avec deux adresses différentes (journal d'audit).

**Sauvegardes**
- [ ] `sauvegarde` et `essai-restauration` en vert dans les contrôles internes ; prochains passages : `systemctl list-timers 'legarec-*'`.
- [ ] Dans le bucket : fichiers présents et illisibles (chiffrés), versions activées, règle de cycle de vie en place.
- [ ] Restauration complète faite une fois, avant les premiers dossiers.

**Surveillance**
- [ ] `legarec stop worker` : alerte reçue en moins de 10 minutes ; `legarec start worker` : message de rétablissement.
- [ ] Contrôle « Documents » en vert dans les contrôles internes (le bucket `legarec-documents` répond 403 à un inconnu). En rouge : bucket pas encore créé, autre région, ou réponse d'OVHcloud différente de celle attendue (jamais essayé, « Bucket des documents »).
- [ ] Journaux lus sur le serveur (« Lire les journaux », ci-dessous) ; chercher un nom, un e-mail, une référence et un lien de courrier connus : aucun résultat.

**Serveur**
- [ ] `legarec ps` : tous en marche ; seul `caddy` publie des ports.
- [ ] Antivirus : un PDF sain déposé dans Documents devient lisible en moins d'une minute ; le fichier d'essai EICAR (eicar.org) renommé en `.pdf` est refusé ou affiché « Bloqué par l’antivirus », jamais lisible.
- [ ] `docker inspect` d'un conteneur : aucune valeur de `/etc/legarec/`.
- [ ] Redémarrage du serveur : tout revient seul.
- [ ] n8n : depuis le cabinet, automatisations et identifiants de l'ancien n8n présents ; contrôle « n8n » au vert dans les contrôles internes.
- [ ] n8n branché sur l'API : compte de service créé, `GET http://api:3000/service/whoami` répond 200 depuis n8n (« Brancher n8n sur l'API »).
- [ ] Depuis un compte sans `sudo` : `/etc/legarec` illisible.

## Conservation

| Données | Durée | Où |
|---|---|---|
| Sauvegardes | 56 jours restaurables (la complète hebdomadaire la plus ancienne reste jusqu'à 7 jours de plus) | `infra/postgres/pgbackrest.conf` |
| Versions du bucket effacées ou remplacées | 7 jours de plus, soit 70 jours au plus pour une donnée effacée | Règle du bucket |
| Journaux techniques | 60 jours | `infra/loki/loki.yaml` |
| Copie locale de Docker (`docker compose logs`) | 2 Mo par conteneur, effacée à chaque déploiement | `docker-compose.yml` |
| Exécutions de n8n | 14 jours, 10 000 au plus | `docker-compose.yml` (`EXECUTIONS_DATA_*`) |

Journaux : ni adresse IP, ni chemin, ni en-tête dans ceux de Caddy ; ni requête, ni valeur dans ceux de PostgreSQL ; ceux de l'API et du worker sont déjà limités (`docs/api.md`).

## Choix faits, à connaître
- **Valeurs lues dans un fichier monté**, jamais dans l'environnement du conteneur : `docker inspect` ne montre rien. `pgbackrest.env` est monté dans deux conteneurs, seule exception : c'est PostgreSQL qui envoie son journal.
- **Journaux sans écran** (28/11/2026) : ni Grafana ni `status.legarec.fr`. Loki les garde 60 jours ; ils se lisent sur le serveur, par un conteneur de passage de l'image de l'API et du worker posé sur le seul réseau des journaux :

  ```bash
  cd /opt/legarec && sudo docker run --rm --network legarec-app_journaux --entrypoint node "legarec/api:$(sed -n 's/^LEGAREC_VERSION=//p' /etc/legarec/version.env)" -e "fetch('http://loki:3100/loki/api/v1/query_range?limit=200&query=' + encodeURIComponent(process.argv[1])).then((r) => r.text()).then((t) => process.stdout.write(t))" '{application="legarec",container=~".*api.*"}'
  ```
- **Journaux** : Docker les remet à un collecteur par un fichier de communication propre à Legarec ; ni accès à Docker, ni lecture des autres conteneurs du serveur.
- **Images construites sur le serveur**, rien n'est publié. Chaque version porte le numéro du commit.
- **Bucket injoignable** : le journal de PostgreSQL attend sur le disque, 8 Go au plus (près de 2 jours à plein débit), puis il est abandonné plutôt que de remplir le disque ; l'alerte arrive avant (26 heures sans sauvegarde).
- **PostgreSQL** n'écrit plus ses lignes ERROR, qui citent souvent des données ; l'API note leur code.

## Sauvegardes locales (en attendant le bucket)

Décision du 27/11/2026 : mise en service possible avant le bucket `legarec-sauvegardes`. Les sauvegardes et le journal (WAL) vont alors dans le volume Docker `legarec-app_sauvegardes-locales`, sur le disque du serveur, chiffrés par la même phrase (`PGBACKREST_REPO1_CIPHER_PASS`), avec la même durée (56 jours), les mêmes minuteries, la même vérification et le même essai de restauration.

**Risque** : elles sont sur le même disque que la base. Elles protègent d'une erreur (ligne effacée, migration ratée, retour à un instant précis), **pas de la perte du serveur ni de son disque**. À passer sur le bucket avant les premières vraies données.

- Mise en place : `sudo /opt/legarec/infra/tirer-valeurs.sh --sauvegardes-locales`. Dans `pgbackrest.env` et `restauration.env`, les lignes `PGBACKREST_REPO1_S3_*` sont remplacées par `PGBACKREST_REPO1_TYPE=posix` et `PGBACKREST_REPO1_PATH=/depot` ; un fichier qui a déjà une clé S3 n'est pas touché. `deployer.sh` ne demande alors plus les clés, et le rappelle à chaque déploiement.
- Le contrôle « Bucket des documents » des contrôles internes alerte tant que le bucket `legarec-documents` n'existe pas : c'est attendu. `media.legarec.fr` sert la copie de `infra/media` gardée dans l'image de Caddy (logos des e-mails, fichiers du kit média) : il n'y a plus de bucket `legarec-media` depuis le 11/12/2026.
- **Passage au bucket**, quand il existe (« À préparer ») :
  1. Dans les deux fichiers, retirer les deux lignes `PGBACKREST_REPO1_TYPE` et `PGBACKREST_REPO1_PATH`, et remettre celles du modèle (`infra/valeurs/pgbackrest.env.exemple`) avec les clés : écriture dans `pgbackrest.env`, lecture seule dans `restauration.env`. La phrase de chiffrement ne change pas.
  2. Redéploiement (étape 2 de « Ordre de mise en service ») : la base envoie désormais son journal au bucket.
  3. Première sauvegarde complète sur le bucket, puis essai de restauration :

     ```bash
     legarec run --rm sauvegarde full
     ```

     ```bash
     legarec run --rm essai-restauration
     ```

  4. Garder le volume `legarec-app_sauvegardes-locales` 56 jours, le temps que le bucket couvre la même durée, puis le supprimer (`sudo docker volume rm legarec-app_sauvegardes-locales`, conteneurs de sauvegarde arrêtés).

## Surveillance externe (Hyperping)

Seule surveillance depuis le retrait de Gatus (28/11/2026). Hyperping (app.hyperping.io) regarde les adresses publiques depuis l'extérieur (Paris, Francfort, Londres, Amsterdam), toutes les 5 minutes, avec l'échéance des certificats (alerte 15 jours avant).

- Moniteurs : `infra/hyperping/moniteurs.json` (espace, partenaires, paiement, `api.legarec.fr/health` avec `"status":"ok"`). Le moniteur « Legarec · Page d'état » d'un compte déjà mis en place est à supprimer à la main dans Hyperping : le script ne supprime rien. Ni donnée personnelle ni secret.
- Mise en place ou changement, par le cabinet, depuis une copie à jour du dépôt :

  ```bash
  infra/hyperping/legarec-hyperping
  ```

  Le script demande la clé API (Project settings › Developers › Create key, « Read & Write ») sans l'afficher, puis crée ou met à jour chaque moniteur par son identifiant : il peut être relancé sans créer de doublon. La clé n'est écrite nulle part ; à créer avec une expiration, ou à révoquer après usage.
- Essai sans clé ni appel : `node infra/hyperping/provisionner.mjs --essai`.
- Alertes : celles du compte Hyperping (e-mail du compte, à régler dans Hyperping) ; aucune donnée ne part vers Hyperping hors des adresses surveillées.
- Tant que HTTPS ne répond pas (certificats absents), les quatre moniteurs sont en panne : c'est attendu.

### Healthchecks (tâches du serveur)
Deux healthchecks Hyperping surveillent les sauvegardes et l'essai de restauration, hors du serveur : chaque tâche réussie envoie un ping (`infra/hyperping/signaler`, après le succès seulement), et Hyperping prévient quand il n'arrive plus.

| Healthcheck (Hyperping › Healthchecks › New) | Période | Délai de grâce | Envoyé par | Variable |
|---|---|---|---|---|
| Legarec · Sauvegarde de la nuit | 1 jour | 8 heures | `legarec-sauvegarde` (lundi à samedi, 1 h 30) et `legarec-sauvegarde-complete` (dimanche, 1 h 30) | `HYPERPING_PING_SAUVEGARDE` |
| Legarec · Essai de restauration | 7 jours | 8 heures | `legarec-essai-restauration` (lundi, 4 h) | `HYPERPING_PING_RESTAURATION` |

Le délai de grâce couvre la durée maximale d'une tâche (6 heures) et le décalage aléatoire de la minuterie (10 minutes).

1. Créer les deux healthchecks dans Hyperping et copier leur adresse de ping (`https://hc.hyperping.io/…`). Cette adresse porte un jeton : elle reste dans le gestionnaire de mots de passe et dans ce fichier, jamais dans le dépôt.
2. Fichier des adresses, lu par systemd seul (root, 600), puis y remplacer les deux valeurs entre crochets :

   ```bash
   sudo install -o root -g root -m 600 /opt/legarec/infra/valeurs/hyperping.env.exemple /etc/legarec/hyperping.env
   ```

3. Unités à jour (étape 4 de « Ordre de mise en service »), puis relecture par systemd :

   ```bash
   sudo cp /opt/legarec/infra/systemd/* /etc/systemd/system/ && sudo systemctl daemon-reload
   ```

4. Premier ping sans attendre la nuit (une sauvegarde incrémentale, de quelques minutes) :

   ```bash
   sudo systemctl start legarec-sauvegarde.service
   ```

Le fichier est facultatif : sans lui, ou avec une ligne vide, rien ne part et la tâche n'en est pas gênée. Une valeur encore entre crochets ou une adresse autre que `https://hc.hyperping.io/…` n'est jamais appelée : le journal de l'unité le dit (`journalctl -u legarec-sauvegarde`), sans afficher l'adresse. Un ping qui échoue ne fait jamais échouer la tâche : c'est Hyperping qui le remarquera. Rien d'autre ne part vers Hyperping que ce ping vide.

## Documents et PDF (lot N)
- **Dossier des documents** : `/var/lib/legarec/documents`, propriétaire 10101, groupe 10120, droits 2770 (à créer avant le premier déploiement ; `deployer.sh` le vérifie). L'API et le worker y écrivent et y lisent par ce groupe commun ; aucun autre conteneur ne le voit. Monté sur `/documents` (`DOCUMENTS_DIR`). À sauvegarder avec la base (copie quotidienne du dossier) tant que le bucket n'est pas en service, puis tant qu'il reste des fichiers dans ce dossier (« Bucket des documents ») ; les images des signatures des Directeurs y restent toujours (12/12/2026), donc la copie quotidienne reste nécessaire même avec le bucket.
- **Fichiers sans ligne** : chaque nuit à 4 h 30, le worker efface du dossier (et du bucket quand il est en service) les fichiers qu'aucune ligne de la base ne désigne : dépôt dont l'enregistrement a échoué, programme arrêté au mauvais moment. Dans le doute, il n'efface pas. Garde-fous : jamais un fichier de moins de **7 jours** (question 230) ; jamais un nom qui n'est pas une clé à sa place (`xx/<clé>`), compté et laissé ; **100 fichiers au plus par nuit**, un seul essai par nuit ; **rien n'est effacé**, et la tâche échoue (erreur `kind: orphan-files` dans le journal du worker, avec `TOO_MANY`, `TOO_LARGE_A_SHARE` ou `NO_ROW_HELD`), s'il y a plus de 20 fichiers sans ligne, ou plus de fichiers sans ligne qu'avec, ou si la base ne détient aucun des fichiers (question 231). Le journal ne porte que des nombres ; il avertit (`warn`) dès qu'un fichier de plus de 7 jours est sans ligne. Aucune alerte pour l'instant : c'est le journal du worker qu'il faut lire.
  - Compter, sans rien effacer : `legarec run --rm --no-deps worker node --env-file=/run/secrets/worker dist/sweep-files.js`. La commande dit combien de fichiers sont sans ligne, combien sont trop récents, combien de noms sont inconnus, et si l'effacement de la nuit est suspendu.
  - Effacer après avoir regardé, au-delà de l'alarme de la nuit : la même commande suivie de `--erase <nombre>`, où `<nombre>` est le nombre de fichiers sans ligne que le comptage vient d'afficher ; tout autre nombre est refusé. 100 fichiers au plus à chaque fois, toujours aucun fichier de moins de 7 jours ; la commande dit combien il en reste et quoi taper. Chaque effacement forcé est inscrit (`orphan-files-forced` dans `retention_runs`, et au journal). **Si la base ne détient aucun des fichiers, la commande refuse aussi** : ce n'est pas la base de ce dossier, vérifier `DOCUMENTS_DIR` et la base avant toute chose.
  - **Après une restauration de la base** : la purge de l'étape 6 a suspendu l'effacement de la nuit. Les fichiers reçus entre l'instant restauré et l'arrêt n'ont plus de ligne et ne sont plus visibles dans l'application ; tant que la suspension dure, aucun n'est effacé, quel que soit leur âge. À faire, sans délai imposé : compter ; copier à part ceux qui doivent être redéposés (pièce d'un créancier, justificatif d'un débiteur : les fichiers de `/var/lib/legarec/documents` dont la date est postérieure à l'instant restauré) ; effacer le reste avec `--erase <nombre>` (seuls les fichiers de plus de 7 jours partent) ou laisser la nuit le faire ; puis lever la suspension : la même commande suivie de `--resume`. Une fois levée, la nuit reprend avec ses garde-fous : plus de 20 fichiers sans ligne, elle refuse encore et il faut `--erase`.
  - **Après une restauration du dossier** (copie quotidienne) : garder les dates des fichiers (`rsync -a`, `cp -a`). Les fichiers des documents purgés reviennent et sont effacés de nouveau par la purge (`document-files`), pas par ce balayage.
  - Noms inconnus : un fichier posé à la main dans le dossier n'est jamais effacé par l'application ; le retirer à la main.
- **Chromium** : paquet Debian de l'image (`CHROMIUM_PATH=/usr/bin/chromium`), utilisé par le worker seul, sans son bac à sable (le conteneur en tient lieu, la page n'exécute aucun script et ne charge rien). Worker : 1 Go de mémoire, 400 processus, `/tmp` de 256 Mo.

## Mode maintenance (12/12/2026)
- Pour une intervention : Paramètres techniques › Maintenance › « Mode maintenance » (Directeur ou Développeur, preuve d'identité). Seuls les Directeurs et les Développeurs gardent l'accès ; les autres voient « Legarec est en maintenance ». Les envois programmés continuent ; le désactiver rouvre l'accès à tous en quelques secondes.
- Pendant un déploiement, un portail qui ne répond pas donne la même page, servie par Caddy (`infra/caddy/maintenance`), sans rien à activer.

## Antivirus (ClamAV)
- **Deux conteneurs, une image** (`clamav/clamav` 1.5.5 officielle, désignée par son empreinte, `infra/docker/clamav.Dockerfile`), lancés sans root par le script `/init-unprivileged` de l'image : `clamav` ne lance que clamd (`CLAMAV_NO_FRESHCLAMD=true`), `freshclam` ne lance que la mise à jour des signatures (`CLAMAV_NO_CLAMD=true`). Celui qui lit des fichiers hostiles n'a donc aucune sortie vers Internet, et celui qui a une sortie n'écoute rien et ne lit aucun fichier. Mêmes protections pour les deux (compte 10116, lecture seule, aucun droit Linux). Réglages dans l'image (`infra/clamav/`) : flux de 20 Mo au plus (un fichier fait 15 Mo au plus), un seul jeu de signatures en mémoire (`ConcurrentDatabaseReload no`, `TestDatabases no`) pour tenir dans 2 Go.
- **Réseaux** : `clamav` est sur `antivirus` seul, fermé, partagé avec le worker seul (`CLAMAV_URL=tcp://clamav:3310`, écrit dans `docker-compose.yml` : ce n'est pas un secret) ; ni l'API, ni un portail, ni `freshclam`, ni un autre compte du serveur ne le joignent. `freshclam` est sur `sortie-antivirus` seul, pour télécharger les signatures (`database.clamav.net`) ; ce réseau n'est pas limité à cette adresse : c'est le conteneur qui ne fait rien d'autre.
- **Signatures** : celles du jour de publication de l'image sont dans l'image et sont copiées dans le volume `clamav-data` à sa création, donc clamd démarre sans Internet. `freshclam` les met à jour une fois par jour dans ce volume ; clamd, qu'il ne peut pas prévenir, regarde toutes les 10 minutes (`SelfCheck 600`) et recharge ce qui a changé. Démarrage et rechargement : une à plusieurs minutes, pendant lesquelles les fichiers reçus attendent. **Volume vidé à la main** : clamd ne démarre pas sans signatures, et son script tenterait un téléchargement qu'il ne peut plus faire ; lancer d'abord `legarec up -d freshclam`, attendre la fin du téléchargement dans son journal, puis `legarec up -d clamav`. `freshclam` n'a pas de contrôle de santé (celui de l'image interroge clamd) : des signatures qui ne se mettent plus à jour ne déclenchent aucune alerte, à regarder dans son journal.
- **Archive au-delà des limites d'analyse** (taille, profondeur, nombre de fichiers) : `AlertExceedsMax yes`, clamd répond « FOUND » et non « OK » ; le fichier est alors traité comme infecté (« Bloqué par l’antivirus », fichier effacé), jamais comme sain.
- **Antivirus arrêté ou injoignable** : rien ne se perd et rien ne se lit ; la tâche d'analyse est retentée (`ANTIVIRUS_UNAVAILABLE` ; `STORAGE_UNAVAILABLE` quand c'est le fichier qui ne se lit ou ne s'efface pas), le document reste « analyse antivirus en cours ». Un fichier trouvé infecté est effacé par la même tâche, retentée jusqu'à ce que l'effacement réussisse. Aucune alerte ne signale clamd arrêté (ci-dessous, « Le reste »).
- **Jamais essayé sur un serveur, ni même lancé** : Claude Code n'a pas le droit d'utiliser Docker, et GitHub Actions est à l'arrêt. La séparation en deux conteneurs repose sur la documentation de l'image (variables `CLAMAV_NO_CLAMD` et `CLAMAV_NO_FRESHCLAMD`, premier téléchargement si `main.cvd` manque). `infra/ci/smoke.sh` est écrit pour vérifier que le worker obtient « OK » pour un fichier sain et « FOUND » pour le fichier d'essai EICAR, que ni l'API, ni un portail, ni le serveur ne joignent clamd, que `clamav` n'est que sur `antivirus` et `freshclam` que sur `sortie-antivirus`. À regarder à la première mise en service : démarrage des deux conteneurs, mémoire réellement prise (`docker stats` ; 384 Mo prévus pour `freshclam`, sans mesure), première mise à jour dans le journal de `freshclam`, puis rechargement dans celui de `clamav` dans les 10 minutes.

## n8n (automatisations)

`n8n.legarec.fr`, réservé aux adresses du cabinet par Caddy. Même version (2.48.7) que le n8n déjà installé sur le serveur (`legarec-n8n-1`, projet Compose `legarec`, servi par l'ancien Caddy `legarec-caddy-1`) : ses données se reprennent telles quelles. Base SQLite dans le volume `legarec-app_n8n-data`, jamais dans PostgreSQL. Réseau `automatisations` (Caddy, l'API) et sortie vers Internet à lui seul (`sortie-n8n`), pour les services qu'appellent ses automatisations. Il ne joint ni la base, ni Valkey, ni les journaux. Aucun service extérieur n'appelle ses webhooks : tout `n8n.legarec.fr`, webhooks compris, est réservé aux adresses du cabinet. Exécutions effacées après 14 jours. Contrôle « n8n » dans les contrôles internes.

### Reprise de l'ancien n8n
À faire au premier déploiement, par le cabinet. La clé doit être **celle de l'ancien n8n** : avec une autre, n8n refuse de démarrer, ou ne lit plus les identifiants enregistrés dans les automatisations.

1. Volume et base de l'ancien n8n. Si `DB_TYPE` vaut `postgresdb`, la reprise est autre : s'arrêter et demander.

   ```bash
   sudo docker inspect legarec-n8n-1 --format '{{range .Mounts}}{{.Name}} {{.Destination}}{{println}}{{end}}'
   ```

   ```bash
   sudo docker inspect legarec-n8n-1 --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^DB_TYPE=' || echo 'SQLite'
   ```

   Le volume est celui monté sur `/home/node/.n8n` ; dans la suite, `ANCIEN` est son nom.

2. Sa clé, écrite dans `/etc/legarec/n8n.env` sans passer par l'écran. Elle est dans le fichier `config` du volume, ou dans la variable `N8N_ENCRYPTION_KEY` du conteneur si elle y a été donnée.

   ```bash
   sudo install -o root -g 10117 -m 640 /dev/null /etc/legarec/n8n.env
   ```

   ```bash
   sudo docker run --rm --network none --volume ANCIEN:/ancien:ro alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf sed -n 's/.*"encryptionKey": *"\([^"]*\)".*/N8N_ENCRYPTION_KEY=\1/p' /ancien/config | sudo tee /etc/legarec/n8n.env > /dev/null
   ```

   ```bash
   sudo grep -c '^N8N_ENCRYPTION_KEY=.' /etc/legarec/n8n.env
   ```

   `1` : la clé est en place. `0` : la prendre dans la variable du conteneur (`sudo docker inspect legarec-n8n-1 --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^N8N_ENCRYPTION_KEY='`) et l'écrire dans le fichier. Copie dans le gestionnaire de mots de passe.

3. Arrêter l'ancien Caddy et l'ancien n8n, juste avant le déploiement (les ports 80 et 443 doivent être libres) ; ils ne repartent pas d'eux-mêmes :

   ```bash
   sudo docker update --restart=no legarec-caddy-1 legarec-n8n-1
   ```

   ```bash
   sudo docker stop legarec-caddy-1 legarec-n8n-1
   ```

4. Déploiement (« Ordre de mise en service », étape 2). Le nouveau n8n démarre vide, avec la clé reprise.

5. Copie des données dans son volume, n8n arrêté, puis redémarrage :

   ```bash
   legarec stop n8n
   ```

   ```bash
   sudo docker run --rm --network none --volume ANCIEN:/ancien:ro --volume legarec-app_n8n-data:/nouveau alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf sh -c 'rm -rf /nouveau/* /nouveau/.[!.]* && cp -a /ancien/. /nouveau/ && chown -R 10117:10117 /nouveau && chmod 700 /nouveau'
   ```

   ```bash
   legarec start n8n
   ```

6. Depuis le cabinet : `https://n8n.legarec.fr` montre les automatisations et les comptes de l'ancien n8n, et un identifiant enregistré s'ouvre. Alors seulement, supprimer l'ancien conteneur (`sudo docker rm legarec-n8n-1`) ; garder son volume quelques semaines.

Sans ancien n8n à reprendre : `N8N_ENCRYPTION_KEY` tirée par `openssl rand -hex 32`, et seules les étapes 3 (pour l'ancien Caddy) et 4.

### Brancher n8n sur l'API (comptes de service, 07/12/2026)
n8n appelle l'API par le réseau `automatisations`, à l'adresse interne `http://api:3000/service/…`, jamais par `https://api.legarec.fr` (Caddy répond 404 à `/service` depuis Internet) ni par PostgreSQL. Aucune variable d'environnement : le jeton se crée dans l'application et se range dans les identifiants de n8n, chiffrés par `N8N_ENCRYPTION_KEY`.

1. Dans l'espace, Directeur (ou Développeur avec la délégation technique) : Paramètres techniques › Intégrations et API, carte « Comptes de service », « Créer un compte de service ». Nom (par exemple `n8n`), portées : celles dont les automatisations ont besoin, rien de plus (pour l'instant « Contrôle de la connexion » seule existe ; question 395). Confirmer : le jeton `lgs_…` s'affiche **une seule fois**.
2. Dans n8n (depuis le cabinet), « Credentials » › « New » › « Header Auth » : nom `Legarec API`, « Name » `Authorization`, « Value » `Bearer ` suivi du jeton collé. Enregistrer, puis « Masquer définitivement » dans l'espace. Le jeton ne s'écrit nulle part ailleurs : ni e-mail, ni message, ni fichier, ni gestionnaire de mots de passe (un nouveau se tire en un clic).
3. Essai : un nœud « HTTP Request » `GET http://api:3000/service/whoami`, authentification « Generic Credential Type » › « Header Auth » › `Legarec API`. Réponse attendue : `200` avec le nom et les portées du compte. `401` : jeton mal collé, renouvelé ou révoqué. `403` : le compte n'a pas la portée de la route. `429` : plus de 300 requêtes par minute, ou plus de 20 jetons refusés en 10 minutes depuis n8n ; attendre.
4. Dans l'espace, la colonne « utilisé » du compte passe à « à l'instant ».

Jeton perdu ou exposé : « Renouveler » (l'ancien s'arrête aussitôt, coller le nouveau dans le même identifiant de n8n) ; n8n abandonné : « Révoquer ». Chaque action est au journal d'audit. Renouveler `VAULT_MASTER_KEY` garde les jetons tant que `VAULT_MASTER_KEY_PREVIOUS` est en place ; après son retrait, renouveler les jetons des comptes de service.

## Enrichissement (`api.legarec.fr/v1`)

Service de `apps/enrichment` (son README dit ce qu'il fait). **Éteint tant que `/etc/legarec/enrichissement.env` n'existe pas** : fusionner et déployer ces fichiers ne démarre rien, et `/v1` répond 403 hors du cabinet, la page de maintenance ou 502 dedans. Chaque étape ci-dessous touche la production : le cabinet la lance.

### Mise en marche

1. Contrôler que le réseau est libre (aucune ligne attendue) :

   ```bash
   ip route | grep '10\.213\.1\.'
   ```

2. Créer le fichier et tirer sa clé. La copier dans le gestionnaire de mots de passe : perdue, la liste d'opposition, les clés d'API et les sauvegardes du service sont illisibles.

   ```bash
   sudo /opt/legarec/infra/tirer-valeurs.sh --enrichissement
   ```

3. Rien à ajouter : le fichier est créé avec la finalité recouvrement (`ENRICHMENT_PURPOSE=other`, 19/12/2026) et le contrôle par VIES coupé (`ENRICHMENT_VIES_ENABLED=false`, question 527). Un fichier plus ancien n'est pas réécrit : y mettre ces deux lignes à la main.
4. Déployer (étape 2 de « Ordre de mise en service »). Relancer le script sans rien changer ne change rien.
5. Une clé par client (n8n, poste de travail…) ; elle s'affiche une fois :

   ```bash
   legarec exec enrichissement node --env-file=/run/secrets/enrichissement dist/cli.js keys create --name n8n
   ```

   Mêmes commandes pour `keys list`, `keys revoke`, `optout counts`. Depuis n8n, l'adresse est `http://enrichissement:3100/v1` (réseau interne) ; ailleurs, `https://api.legarec.fr/v1`, depuis une adresse de `AUTHORIZED_IPS` seulement.

6. Page « Enrichissement » de l'espace (Directeur et Responsable). Créer la clé de l'application :

   ```bash
   legarec exec enrichissement node --env-file=/run/secrets/enrichissement dist/cli.js keys create --name espace --rate 600
   ```

   La saisir dans Paramètres techniques › Secrets et clés, ligne « Enrichissement (service de la machine) », « Saisir » (depuis le 19/12/2026 : prise en compte à la requête suivante, sans redémarrage). L'ancienne place, `/etc/legarec/api.env` (`ENRICHMENT_API_KEY=lgr_…`, puis `legarec up -d --force-recreate api`), sert encore tant que le coffre n'en a pas ; une fois la clé dans le coffre, retirer la ligne du fichier. `enrichment` est dans `VITE_FEATURES` depuis le 19/12/2026 : la page n'est plus grisée. Déployée avant que cette clé existe, elle dit que le service n'est pas en marche.

7. Contacts publiés des sociétés (onglet « Contacts » d'un débiteur, 22/12/2026) : facultatif, un compte du cabinet chez Société Contacts. Saisir sa clé dans Paramètres techniques › Secrets et clés, ligne « Société Contacts (contacts des entreprises) » (`SOCIETE_CONTACTS_API_KEY`). Sans elle, rien n'est demandé et l'onglet le dit.

8. Notifications sur les téléphones de l'équipe (24/12/2026) : facultatif, un projet Firebase au nom du cabinet. Marche à suivre dans `docs/application-mobile.md`, « Firebase ». La clé se colle dans Paramètres techniques › Secrets et clés, ligne « Firebase (notifications des téléphones) » (`FCM_SERVICE_ACCOUNT`), et sert dans la minute, sans redémarrage. Le serveur doit pouvoir joindre `oauth2.googleapis.com` et `fcm.googleapis.com`.

### Contrôles après chaque déploiement

Depuis un poste du cabinet (la clé demandée est facultative) :

```bash
infra/enrichissement/verifier.sh cabinet
```

Depuis une autre connexion (partage d'un téléphone, hors du Wi-Fi du cabinet) :

```bash
infra/enrichissement/verifier.sh dehors
```

Sur le serveur :

```bash
sudo /opt/legarec/infra/enrichissement/verifier.sh serveur
```

### Sauvegarde et restauration

Une sauvegarde par jour, faite par le service : clés d'API et liste d'opposition seulement, en empreintes, chiffrées (AES-256-GCM, clé tirée de `ENRICHMENT_HASH_KEY`), gardées 30 jours dans le volume `legarec-app_enrichissement-sauvegardes`. Ni job ni cache. Chaque sauvegarde est relue et restaurée en mémoire avant d'être gardée ; GitHub Actions restaure la dernière sur une base vide à chaque changement. Elles sont sur le disque du serveur : les copier ailleurs pour survivre à sa perte.

```bash
legarec exec enrichissement node --env-file=/run/secrets/enrichissement dist/cli.js backup list
```

Restaurer : même commande avec `backup restore <nom>`. Elle remet ce qui manque, sans rien écraser : une clé révoquée depuis reste révoquée, une opposition reçue depuis reste.

### Arrêt et retour en arrière

- Version précédente : « Retour en arrière » (« Ordre de mise en service »). Une version plus ancienne relit la même base : les tables ajoutées depuis sont ignorées.
- Arrêt immédiat : `legarec stop enrichissement`. Le reste de l'application n'en dépend pas.
- Arrêt durable : arrêter le conteneur, **puis** renommer `/etc/legarec/enrichissement.env`, sinon le déploiement suivant le redémarre. Les volumes restent ; ne pas les supprimer, la liste d'opposition y est.

### Sonde SMTP (lot 11, éteinte)

Elle demande aux serveurs de messagerie si une adresse existe, sans rien envoyer. **Recommandé : pas depuis ce serveur.** Une liste noire toucherait l'adresse de la production, et l'hébergeur peut fermer le port 25 ou suspendre la machine (question 520). Un petit VPS à part, en France, isole ce risque ; les étapes sont les mêmes.

1. Adresse IPv4 du serveur qui sonde : absente des listes noires (Spamhaus, Barracuda, SpamCop), port 25 sortant ouvert.
2. DNS chez OVH, zone `legarec.fr` : `verif` A vers cette adresse ; `verif` MX, les serveurs MX Plan de `legarec.fr` ; `verif` TXT `v=spf1 ip4:<adresse> -all`. Rien d'autre ne change dans la zone, et `legarec.fr` n'est jamais l'expéditeur des tests.
3. Chez l'hébergeur : PTR de l'adresse vers `verif.legarec.fr`.
4. Messagerie OVH : `verification@verif.legarec.fr` existe ou est redirigée (question 525).
5. Adresse de sortie : un serveur qui a plusieurs adresses sort par la principale. Le contrôle ne le voit pas : vérifier que `legarec exec enrichissement node -e "fetch('https://api.ipify.org').then((r) => r.text()).then(console.log)"` affiche bien l'adresse du PTR, sinon régler la traduction d'adresse (SNAT) du réseau `sortie-enrichissement` avant d'aller plus loin.
6. Dans `enrichissement.env` : `ENRICHMENT_SMTP_HELO_HOSTNAME=verif.legarec.fr`, `ENRICHMENT_SMTP_ADDRESS=<adresse>`. Recréer le conteneur, puis contrôler, la sonde encore éteinte :

   ```bash
   legarec exec enrichissement node --env-file=/run/secrets/enrichissement dist/cli.js smtp check
   ```

7. Tout concorde : ajouter `ENRICHMENT_SMTP_CHECK=true`, recréer le conteneur. Au démarrage, le service refait ce contrôle et laisse la sonde coupée à la moindre incohérence (journal : `probe closed`). Retour : remettre `false`, recréer.

## Bucket des documents (`legarec-documents`)
- **État (13/12/2026) : copie des fichiers, faite par le worker.** Les fichiers des documents restent toujours sur le disque du serveur (`/var/lib/legarec/documents`), où l'API les lit et les écrit : elle n'a aucune sortie vers Internet et n'appelle jamais le bucket. Le worker, qui a une sortie, en garde une copie dans le bucket. Avant le 13/12/2026, nommer le bucket envoyait les nouveaux fichiers dans le bucket seul, hors d'atteinte de l'API : aperçus, téléchargements et dépôts échouaient (signalé par l'utilisateur : « L'aperçu n'a pas pu être affiché »). Cette organisation remplace la voie (a) de la question 205 (sortie de l'API vers Internet), jamais mise en place.
- **Fonctionnement** : avec « Nom du bucket » et « Région » (`eu-west-par`) dans Paramètres techniques › Stockage des fichiers, et les deux clés `S3_ACCESS_KEY` et `S3_SECRET_KEY` saisies dans Paramètres techniques > Secrets, chaque fichier écrit par le worker (PDF des courriers, factures, quittances, échéanciers signés…) est copié aussitôt dans le bucket (adresse `s3.eu-west-par.io.cloud.ovh.net`), sous la même clé tirée au hasard que sur le disque. La tâche horaire `copy-files` (file `maintenance`, à la quinzième minute) copie les fichiers reçus par l'API (dépôts, pièces jointes) et ramène sur le disque un fichier que le bucket seul détient (écrit dans le bucket avant le 13/12/2026, ou disque restauré). Elle ne copie que les fichiers des documents et des accords signés des créanciers (`app.copied_files`). Sans nom de bucket : aucune copie hors du serveur. Le nom est relu par le worker toutes les minutes ; les clés sont relues dans le coffre toutes les 5 minutes (30 secondes tant qu'elles manquent).
- **Signatures des Directeurs** (12/12/2026, demande de l'utilisateur) : toujours sur le disque du serveur, comme le logo, jamais copiées dans le bucket, quel que soit le réglage ; le worker les lit et les efface sur ce même disque. **Enregistrements des appels** : jamais dans ce bucket (question 383).
- **Fichiers déjà sur le disque** : ils y restent et y sont lus ; la copie de l'heure les envoie dans le bucket. La purge efface aux deux endroits ; dans le bucket, elle demande d'abord la liste (un objet), ce qui distingue un objet absent d'un bucket absent. Le balayage des fichiers sans ligne (« Documents et PDF ») liste le bucket entier, page par page, puis le disque ; sans les clés du coffre, il échoue sans rien effacer, disque compris.
- **Panne du bucket** : une copie qui échoue n'empêche rien : le fichier est sur le disque, la copie de l'heure suivante réessaie, et le journal dit le seul nom donné par S3 (« file not copied to the bucket » ; `AccessDenied`, `NoSuchBucket`, `TimeoutError`…). Un fichier que le bucket seul détient ne se lit pas tant que le bucket est en panne (`BucketError` : hors d'atteinte, pas absent). La purge échoue si le bucket ne répond pas ou si ses clés manquent (« Purge incomplète », relancée la nuit suivante) plutôt que de compter zéro ; le balayage de la nuit prévient alors le Développeur (`FILES_SWEEP`). Le retrait d'un fichier dont la ligne n'a pas pu être écrite ne fait jamais échouer la requête : ce qui n'a pas pu être retiré est noté au journal (« file left in the storage ») et balayé plus tard.
- **Une seule valeur** (07/12/2026) : le réglage est en base ; depuis le 13/12/2026, seul le worker s'en sert.
- **Surveillance** : aucune depuis le retrait de Gatus (28/11/2026), qui vérifiait sans clé que le bucket répondait 403 (présent et privé). Une clé refusée se voit aux dépôts qui échouent (question 206).
- **Jamais essayé contre un vrai bucket**, ni l'application : aucune clé, et jamais depuis le serveur de développement. Les tests jouent contre un faux client S3, en mémoire. Première vérification réelle, à la mise en service du bucket, avant tout dossier : déposer un PDF dans Documents, le rouvrir, le voir dans le bucket sous `xx/<clé>` (illisible par une adresse publique), puis vérifier qu'un fichier déposé avant la bascule s'ouvre encore. À surveiller ce jour-là : la réponse d'OVHcloud pour un objet absent (`NoSuchKey` attendu ; un « refusé » bloquerait la lecture des fichiers du disque), la liste d'un objet par la clé de l'application (droit de lister), les sommes de contrôle des envois, et la forme d'adresse (le client utilise `legarec-documents.s3.<région>…`).
- En développement et dans les tests : toujours le disque. Hors production, le nom du bucket est ignoré (l'écran l'indique « Sans effet hors production ») : avec des clés dans le coffre, le vrai service d'OVHcloud serait appelé.

## Reste à faire (fin du lot X)

### Avant la mise en service : écrans encore sans API
Une page construite pour la production n'a aucune simulation : elle appelle l'API. État au 04/12/2026 (comparaison des routes simulées et de `packages/contracts/openapi.json`) :

| Portail | Routes appelées | Sur l'API | Manquent |
|---|---|---|---|
| `paiement` | 13 | 13 | — |
| `partenaires` | 19 | 19 | — |
| `espace` | 176 | 169 | 7, ci-dessous (appels) ; `letters`, `document-sending` et `template-tests` n'en attendent plus, ni `mailboxes` (9 routes), `emails` (8 routes) et `sms` (4 routes), 04/12/2026, lot R |

Décision 194, revue le 28/11/2026 (`DECISIONS.md`) : un écran dont les routes manquent ne s'affiche jamais en erreur, et reste accessible. La construction de l'espace **grise** chaque partie encore sans API, avec la mention « Bientôt » : son entrée de menu (sans compteur), son raccourci, sa page dans la recherche et dans « Créer » restent proposés et mènent à une page « Bientôt disponible », qui dit ce que la partie attend sans rien demander à l'API ; ses boutons restent à leur place dans les écrans, grisés : un lien mène à cette page, un bouton dit « Bientôt disponible » au lieu d'agir. Un test ouvre chaque écran et vérifie que chacune de ses requêtes est au contrat (`apps/espace/src/app/features.test.tsx`).

| Partie (nom dans `VITE_FEATURES`) | Grisé, avec « Bientôt » | Routes | Attend |
|---|---|---|---|
| `calls` | Page Appels, avec son entrée et `G A` ; retirés : le compteur « appels en file », le groupe « Téléphone » des raccourcis et la fenêtre d'appel entrant ; « Démarrer ma session d’appels » (tableau de bord, Relances), « Appeler » (relance téléphonique, échanges du dossier, conversation SMS), « Appeler l'expéditeur » (E-mails) | 7, sur l'API depuis `lot/t-telephonie` | **Dans `VITE_FEATURES`** depuis le 07/12/2026, à la demande de l'utilisateur, avant la recette : plus grisé. Les appels ne passent qu'une fois les clés 3CX et l'adresse du serveur 3CX saisies ; la recette du cabinet reste à faire (ci-dessous) |
| `emails` | Page E-mails, avec son entrée et `G M` (sans le compteur « e-mails non lus ») ; dans le dossier, « Écrire un e-mail » et « E-mail » (contact principal, échanges) ; les adresses du dossier et du contact d'un créancier restent affichées, en texte | 8 | **Dans `VITE_FEATURES`** depuis le 06/12/2026, avec `mailboxes` : plus grisé. Sa mise en service attend les clés OVH, `COLLECTION_MAILBOX_PASSWORD` et « Mode des boîtes OVH » sur Production dans Paramètres techniques › E-mails (« E-mails des collaborateurs », plus bas) |
| `sms` | Page « Conversations SMS » (nom du 24/12/2026), avec son entrée et `G S` (sans le compteur « SMS non lus ») ; « SMS » des échanges du dossier | 4 | **Dans `VITE_FEATURES`** depuis le 06/12/2026 : plus grisé. Sa mise en service attend la clé `SMSPARTNER_API_KEY` saisie et « Mode des SMS » sur Production dans Paramètres techniques › SMS (SMS Partner depuis le 07/12/2026, « SMS de l'équipe », plus bas) |
| `mailboxes` | Section « Boîtes e-mail » de Paramètres techniques | 9 | **Dans `VITE_FEATURES`** depuis le 06/12/2026, avec `emails` : plus grisé. Les boîtes ne se créent chez OVH qu'avec « Mode des boîtes OVH » sur Production (Paramètres techniques › E-mails) et les trois clés `OVH_API_*` saisies dans Paramètres techniques > Secrets (« Boîtes OVH », plus bas) |
| `letters` | Page Rédaction, avec son entrée ; « Courrier » de « Créer », « Nouveau courrier » (Documents, dossier), « Envoi groupé » (SMS) | 3 | Ses 3 routes sont sur l'API (04/12/2026) : courrier recommandé, simple, e-mail avec PDF joint, « Télécharger seulement », attestation de solde (PDF seul), envoi groupé du Responsable, brouillon, proposition d'échéancier par la poste ou en PDF. Restent, sans route à ajouter, le lien de signature, l'e-mail de la proposition d'échéancier et l'envoi de l'attestation : l'API les refuse (« ce mode d’envoi n’est pas encore disponible », question 210). **Dans `VITE_FEATURES`** depuis le 07/12/2026, à la demande de l'utilisateur : plus grisé. Un courrier n'est réellement posté qu'avec `MYSENDINGBOX_ENV=production` ; sinon il part sur le compte de test |
| `document-sending` | « Envoyer » du détail d'un document (Documents) | 1 | Sur l'API depuis `lot/q-courriers` (04/12/2026) : le PDF d'un dossier posté tel quel en courrier simple par MySendingBox, avec les règles des courriers. **Dans `VITE_FEATURES`** depuis le 07/12/2026, avec `letters` : plus grisé |
| `template-tests` | « M’envoyer un test » d'un modèle d'e-mail ou de SMS | 1 | Sur l'API depuis `lot/q-courriers` (04/12/2026) pour un modèle d'e-mail (Resend, à sa propre adresse) ; un modèle de SMS est refusé (« ce mode d’envoi n’est pas encore disponible ») jusqu'au lot R (bouton grisé pour un modèle de SMS). **Dans `VITE_FEATURES`** depuis le 07/12/2026, avec `letters` : plus grisé |
| `enrichment` | Page Enrichissement, hors du menu depuis le 22/12/2026 (Directeur et Responsable) | 4 | **Dans `VITE_FEATURES`** depuis le 19/12/2026 : plus grisé. Sa mise en service attend `/etc/legarec/enrichissement.env` et `ENRICHMENT_API_KEY` dans `/etc/legarec/api.env` (« Enrichissement », plus haut) |

Le menu garde toutes ses entrées, leur ordre et leurs libellés ; seules les entrées grisées portent « Bientôt ». Restent, faute de route à appeler : le statut 3CX du menu du compte, les numéros et les boutons « Appeler » du dossier, qui passent l'appel à 3CX (lien `tel:`), et les textes qui citent appels, e-mails ou SMS (question 238). Les priorités du tableau de bord qui mènent à l'une de ces pages sont grisées de même ; les liens des notifications peuvent y mener, jamais à une erreur. Les autres boutons pas encore reliés sont grisés de la même façon dans toutes les constructions, avec « Bientôt disponible. » : « Programmer » (SMS), « Transférer » (E-mails), import de factures et rapport d'un créancier, relevé PDF d'un reversement du portail créancier, RIB de l'espace de paiement. Le portail créancier télécharge les documents partagés et le relevé CSV d'une période (`lot/p-releves`). Les adresses e-mail restent affichées en texte, lisibles, tant que les e-mails ne sont pas prêts. Les exports du tableau de bord, de Débiteurs, de Rapports et d'Équipe sont sur l'API (`lot/exports`, 04/12/2026) : fichier CSV produit par l'API à partir de la liste que voit la personne, journalisé dans l'audit, et ne sont plus grisés. La relance par e-mail est sur l'API, depuis un dossier (`lot/q3`) comme depuis la liste (`lot/q4`), et le rappel d'échéance d'un échéancier aussi (`lot/q-rappel-echeance`, question 221) : « Envoyer un rappel » n'est plus grisé.

**Rendre une partie prête**, une fois ses routes sur l'API (refaire la comparaison ci-dessus) : ajouter son nom à `VITE_FEATURES` dans `docker-compose.yml`, service `espace` (`VITE_FEATURES: 'calls,emails'`, noms séparés par des virgules), puis déployer : la page est reconstruite avec elle, sans « Bientôt », compteur, raccourcis et boutons compris. Un nom inconnu arrête la construction, plutôt que de laisser une partie grisée pour une faute de frappe. Sans nom, une construction de production grise toutes ces parties ; le développement (`pnpm dev`, avec les simulations) les montre toutes prêtes. Voir l'espace tel qu'en production, avec les simulations : `VITE_FEATURES= pnpm --filter @legarec/espace dev` (toutes grisées), ou `VITE_FEATURES=calls pnpm --filter @legarec/espace dev` (les appels seuls prêts). Toutes les parties sont dans `VITE_FEATURES` depuis le 07/12/2026 : le réglage peut être retiré, avec et `apps/espace/src/app/features.ts` (`PLAN.md`, lot X).

Sur l'API depuis `lot/t-telephonie`, les routes de `calls` (`GET /staff/calls`, `GET` et `PUT /staff/calls/incoming`, `POST /staff/calls/:id/hangup`, `POST` et `DELETE /staff/calls/:id/qualification`, `POST /staff/calls/:id/ai-summary`, `POST /staff/calls/:id/ai-decision`, `GET /staff/calls/recordings/:id`), et **dans `VITE_FEATURES`** depuis le 07/12/2026 (demande de l'utilisateur, avant la recette du cabinet avec 3CX, qui reste à faire). La file d'appels vient de l'agenda (relances « Appel » dues), des appels manqués de moins de 7 jours et des appels du jour ; le plafond d'appels par débiteur (2 par semaine par défaut, tous créanciers confondus) retire un débiteur de la file, sauf pour rappeler un appel manqué. 3CX passe par une couche fournisseur : simulée hors production, et en production tant que Paramètres techniques › Téléphonie › « Mode de la téléphonie » vaut « Simulé » (valeur de départ, 11/12/2026 ; passage en production confirmé, preuve d'identité, audit `TELEPHONY_SET_TO_PRODUCTION`) : rien n'est demandé à 3CX, aucun appel ne sonne, aucun enregistrement n'est copié ; en « Production », injoignable tant que les deux clés (`TCX_API_CLIENT_ID`, `TCX_API_CLIENT_SECRET`) et l'adresse de Secrets et clés ne sont pas saisies ; en production, le worker lit les appels qui sonnent toutes les 5 secondes (tâche planifiée `tcx-ringing`, file `maintenance`), l'état des postes toutes les 15 secondes (`tcx-presence`, présence des collègues dans « Transférer via 3CX », question 243) et demande à 3CX de raccrocher (`tcx-drop`). Jamais essayé contre un vrai 3CX (pas de mode test). Enregistrements depuis `lot/t-enregistrements` (question 245) : archivés par 3CX sur le serveur SFTP du cabinet depuis le 12/12/2026 (aucune copie dans Legarec : la tâche `call-recording` note seulement où 3CX range celui d'un appel dont la fiche dit l'annonce faite ; réglé dans Paramètres techniques › Téléphonie, **aucune nouvelle variable**), écoutés dans Équipe › Appels passés et depuis la fiche du dossier (question 385) (`GET /staff/calls/recordings/:id`, Directeur et Responsable, audit), effacés à 6 mois par la purge de la nuit (étape `call-recordings`). Rien n'est supprimé chez 3CX (question 384) : régler sa conservation à 7 jours. Transcriptions des appels résumés gardées 6 mois, chiffrées (question 361) ; résumé demandé par « Résumer » seulement (question 362). Pas encore : envoi du code de résultat à 3CX (question 244), récapitulatif par e-mail ou SMS, lien de paiement par SMS et demande au créancier depuis la fiche (refusés « Pas encore disponible », avec les lots Q et R), aide de l'IA (404). **Recette du cabinet**, en production, clés saisies : (1) un appel sortant depuis la page Appels, « Raccrocher » coupe bien l'appel dans 3CX ; (2) un appel entrant d'un numéro connu ouvre la fenêtre sur le poste qui sonne, « Répondre » et « Ignorer » ; (3) une qualification de chaque sorte, son rappel dans l'agenda et son annulation dans les 10 minutes ; (4) un débiteur appelé deux fois dans la semaine sort de la file ; (5) dans « Transférer via 3CX », chaque collègue a l'état choisi dans 3CX (« Disponible », « En pause », « Absent ») ou « En appel » pendant un appel. Puis ajouter `calls` à `VITE_FEATURES`.

Sur l'API depuis `lot/u3`, sans ce que la base ne sait pas encore : Rapports calcule ses chiffres sur les dossiers réels, sans appels, promesses, honoraires ni rapports programmés (questions 200 à 203) ; Équipe montre le portefeuille et l'encaissé de chacun et dit « Téléphonie non connectée » à la place de la présence et des appels (question 204, lot T).

Sur l'API depuis `lot/s5`, mais incomplets faute de décision : Facturation liste les factures de commission, ses onglets « Devis » et « Contrats » sont vides et « Créer depuis un modèle » répond que la création n'est pas encore disponible (questions 195 et 196) ; les Documents du créancier listent ce que l'équipe lui a partagé et le téléchargent (question 199) ; Reversements donne le relevé CSV de chaque reversement (question 197) ; la convention de mandat signée se dépose sur la fiche du créancier et s'affiche dans son espace (question 198, depuis `feat/convention-mandat`).

### Boîtes OVH (lot R, première partie)
- **Fonctionnement** : Paramètres techniques › Boîtes e-mail lit et change les boîtes par l'API (9 routes). Chaque action (création, mot de passe, redirection, réponse automatique, demande refusée) est confirmée, inscrite au journal d'audit et à l'historique de l'écran, écrite en base, puis faite chez OVH par le worker (tâches `mailbox-*`, file `maintenance`) : l'écran montre « En cours chez OVH », puis « Connectée », ou « Connexion impossible » si OVH a refusé. Aucune boîte ne se supprime depuis l'application ; recouvrement@ ne reçoit qu'à elle seule (ni mot de passe tiré, ni réponse automatique : son mot de passe est `COLLECTION_MAILBOX_PASSWORD`, dans le coffre). Un collaborateur invité reçoit son invitation quand sa boîte existe chez OVH.
- **Mise en service** : clés OVH créées sur `eu.api.ovh.com/createToken` avec les seules règles `/email/domain/legarec.fr/*` (GET, POST, PUT, DELETE), saisies dans Secrets (`OVH_API_APP_KEY`, `OVH_API_APP_SECRET`, `OVH_API_CONSUMER_KEY`), puis « Mode des boîtes OVH » sur Production (Paramètres techniques › E-mails, confirmé avec le second facteur) et `mailboxes` dans `VITE_FEATURES`. Sans les clés, les tâches attendent (`NO_KEY`) sans rien faire. Hors production, le mode Production est sans effet.
- **Jamais essayé contre OVH** : OVH n'a pas de mode test ; les tests jouent contre un faux OVH. Première vérification réelle : créer une boîte d'essai, la voir dans l'espace client OVH, changer son mot de passe, poser puis retirer une redirection et une réponse automatique ; le lendemain matin, vérifier la place occupée de chaque boîte et les boîtes déjà créées chez OVH, inscrites « Mot de passe à mettre à jour ».
- **Recensement de la nuit** (question 239) : la tâche `mailbox-census` (file `maintenance`, 4 h 50) lit chez OVH la liste des boîtes de legarec.fr, la taille et la place occupée de chacune (200 au plus), et met à jour l'écran. Une boîte inconnue de l'application est inscrite sans mot de passe (« Mot de passe à mettre à jour », audit `MAILBOX_FOUND`), au nom du collaborateur dont le compte porte l'adresse ; son invitation part quand on lui donne un mot de passe. Une boîte en « Connexion impossible » qu'OVH possède passe aussi à « Mot de passe à mettre à jour ». Rien n'est supprimé, même une boîte qu'OVH ne liste plus. Les clés OVH doivent aussi permettre GET sur `/email/domain/legarec.fr/account*` (déjà compris dans `/email/domain/legarec.fr/*`).
- **Clé des mots de passe** : `MAILBOX_SECRETS_KEY` se renouvelle depuis Secrets (« Renouveler », sans valeur) ; le worker rechiffre aussitôt les mots de passe des boîtes sous la nouvelle clé (`reseal-mailbox-passwords`), puis chaque nuit ce qui resterait. Les anciennes clés sont gardées : SMTP et IMAP ne s'arrêtent pas pendant le rechiffrement. Un mot de passe qu'aucune clé n'ouvre est compté (« mailbox passwords unreadable » au journal) ; un nouveau mot de passe depuis l'écran le répare.

### E-mails des collaborateurs (lot R, deuxième partie)
- **Fonctionnement** : la page E-mails lit les conversations par l'API (10 routes, dont le transfert à un collègue : question 291). Le worker relève toutes les 5 minutes les boîtes prêtes chez OVH (IMAP, `ssl0.ovh.net:993`) : les boîtes des collaborateurs avec leur mot de passe chiffré, recouvrement@ avec `COLLECTION_MAILBOX_PASSWORD` du coffre. Un message reçu va au dossier dont l'adresse est un contact ; sinon il reste visible du seul titulaire de la boîte (le Responsable pour recouvrement@). Une réponse ou un nouveau message part de la boîte de son auteur (SMTP, `ssl0.ovh.net:465`), avec la signature du modèle `staff-message`, puis sa copie est rangée dans « Éléments envoyés » ; jamais par Resend. Quota : 180 messages par heure et par boîte.
- **Mise en service** : avec les boîtes (« Mode des boîtes OVH » sur Production, « Boîtes OVH ») ; chaque collaborateur qui écrit doit avoir sa boîte créée depuis Paramètres techniques (sinon 409 `NO_MAILBOX`) ; `COLLECTION_MAILBOX_PASSWORD` saisi dans Secrets pour lire recouvrement@ ; `emails` dans `VITE_FEATURES`. La première relève ne reprend que les 14 derniers jours de chaque boîte.
- **Jamais essayé contre OVH** : les tests jouent contre un serveur simulé. Première vérification réelle : une boîte d'essai, un message reçu d'une adresse de contact d'un dossier, une réponse, sa présence dans « Éléments envoyés » du webmail OVH.
- **Reste** : relevé de compte joint (question 240), plafonds de contact et messages de l'espace débiteur (question 241), transfert, suggestions de l'IA.

### SMS de l'équipe (lot R, troisième partie)
- **Fonctionnement** (SMS Partner depuis le 07/12/2026, à la place du compte SMS d'OVH) : la page SMS lit les conversations par l'API (4 routes). Chaque SMS part par `https://api.smspartner.fr/v1/send`, sans nom d'émetteur : il vient d'un numéro court de SMS Partner, auquel le débiteur peut répondre, avec la mention STOP de SMS Partner. SMS Partner pousse chaque réponse vers `https://api.legarec.fr/hooks/smspartner/<jeton>` ; le jeton est tiré de la clé SMS Partner (rien à régler dans le tableau de bord de SMS Partner, l'adresse part avec chaque SMS) ; la réponse est écrite une fois dans `sms_inbox`, et le worker la range chaque minute : au dossier ouvert dont c'est le téléphone, sinon elle attend que le Responsable la rattache. « STOP » reçu bloque tout SMS vers ce numéro. Chaque minute aussi, le worker redemande à SMS Partner, en un seul appel (`/v1/multi-status`, 100 SMS au plus), ce que sont devenus les SMS de l'équipe envoyés depuis 3 jours : « distribué » ou « non distribué » ; sans réponse en 3 jours, le SMS reste « envoyé ».
- **Mise en service** : compte SMS Partner du cabinet ; saisir sa clé dans Secrets (`SMSPARTNER_API_KEY`, carte « SMS Partner ») ; dans Paramètres techniques › SMS, « Mode des SMS » sur Production (et « Adresse de l’API » dans Secrets et clés si l'API n'est pas à `https://api.legarec.fr`) ; `sms` dans `VITE_FEATURES`. Demander à SMS Partner de ne pas retenir nos SMS entre 20 h et 8 h, le dimanche et les jours fériés (retenue des SMS commerciaux ; nos plages de contact s'appliquent déjà, question 381). Sans clé, rien ne part (la tâche attend) et le worker l'écrit à son journal (`NO_KEY`) ; une réponse postée sans clé est refusée (401). Les anciennes clés `OVH_SMS_*` sont effacées du coffre par la migration `20261208010000_sms_partner`.
- **Jamais essayé contre SMS Partner** : les tests jouent contre un compte simulé. Première vérification réelle : un SMS d'un téléphone d'essai enregistré comme contact d'un dossier, une réponse (elle arrive dans la minute), puis « STOP » et une réponse refusée. Un STOP levé dans Legarec peut rester sur la liste STOP de SMS Partner (refus « STOPPED ») : le cabinet le retire aussi dans le tableau de bord de SMS Partner.
- **Code d'accès par SMS** (`lot/r-code-sms`) : « Recevoir mon code par SMS » du portail de paiement part désormais (tâche `access-code-sms`, file `sms`), vers le mobile vérifié le plus récent du débiteur, jamais un numéro en STOP ; simulé tant que la clé `SMSPARTNER_API_KEY` et « Mode des SMS » sur Production ne sont pas là. **Recette du cabinet** : sur un dossier annoncé avec un mobile vérifié, demander le code depuis le portail et vérifier le SMS reçu.
- **Alertes SMS du Directeur** (`lot/r-alertes-sms`) : dépannage d'un compte de l'équipe et échecs en masse au portail de paiement, par SMS au « Mobile (alertes SMS) » que le Directeur saisit dans Mon compte (rien ne part tant qu'il est vide). **Recette du cabinet** : le Directeur saisit son mobile ; le Développeur débloque un compte (Équipe) ; le SMS arrive dans la minute.
- **Plafonds de contact des messages de l'équipe** (`lot/r-plafonds`, question 241) : un SMS ou un e-mail d'un collaborateur à un débiteur compte dans le plafond de son canal (Paramètres › Relances), avec les relances, tous créanciers confondus ; une réponse à un message reçu depuis moins de 7 jours part toujours et ne compte pas. Au-delà : « Plafond de contacts atteint », rien ne part ; le Responsable, ou le Directeur sur ses dossiers, peut « Déroger au plafond » avec un motif.

### Le reste
- **Stockage chez OVHcloud** : fait pour Caddy (`media.legarec.fr`), pgBackRest et les noms des clés (`S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION` de Caddy ; nom et région du bucket des documents dans Paramètres techniques depuis le 07/12/2026). pgBackRest reste en adresses « chemin » (`repo1-s3-uri-style=path`), qu'OVHcloud accepte ; **jamais essayé contre un vrai bucket** : le premier `legarec run --rm sauvegarde full` de la mise en service le dira, avant toute donnée. La migration `storage_secret_names` renomme deux noms de clés : sans effet au premier déploiement ; elle interdit seulement de revenir à une version antérieure une fois une clé de stockage saisie. Le bucket `legarec-documents` est branché dans le code, éteint en production (« Bucket des documents », question 205).
- ClamAV : fait (« Antivirus », ci-dessus). Alerte quand clamd ne répond plus : faite. Le worker, seul à le joindre, lui envoie `PING` toutes les 10 minutes (tâche `antivirus-check`, file `maintenance`) ; deux silences à une minute d'intervalle → notification « Antivirus : ClamAV ne répond plus » au Développeur, une par jour au plus (`app.operations_alert`).
- Chemin des modèles d'e-mails et de PDF : vérifié. Le worker les lit dans `templates/`, à côté de `dist/` (`apps/api/src/worker.ts`), l'API aussi pour les aperçus des e-mails transactionnels (`apps/api/src/main.ts`, 13/12/2026), et l'image copie ce dossier ; `TEMPLATES_DIR` de `renderer.ts` ne sert qu'aux tests.
- n8n : conteneur en place (« n8n », plus haut) ; comptes de service faits (« Brancher n8n sur l'API », plus haut). Reste à ouvrir, une à une, les routes `/service` dont ses automatisations ont besoin (question 395). Questions tranchées : sortie vers Internet, webhooks réservés au cabinet, exécutions gardées 14 jours.
- Bucket des documents : copie par le worker depuis le 13/12/2026 (l'API reste sans sortie, voie (a) de la question 205 abandonnée) ; reste la première vérification réelle. Contrôle du bucket : retiré avec Gatus (28/11/2026) ; une copie en panne se voit au journal et au balayage de la nuit.
- Purge à la demande après une restauration : faite (`dist/purge.js`, étape 6 de « Restaurer la base »).
- Fichiers sans ligne : balayage fait, chaque nuit, suspendu par la purge d'après restauration, et commande `dist/sweep-files.js` (« Documents et PDF », questions 230 et 231). Bucket couvert dans le code, jamais essayé contre un vrai bucket. Alerte : faite. Quand la tâche de la nuit trouve un fichier sans ligne, refuse ou s'arrête, notification au Développeur, une par jour au plus ; les nombres restent dans le journal du worker (`orphan-files`).
- **Condition de mise en service** : `legarec-hold-tasks` ne bloque que les tâches en file (`outbox`). Chaque lot qui ajoute un planning dans PostgreSQL (relances, envois groupés, notifications) l'étend à ses tables, avec un test : sinon une relance déjà partie redeviendrait due. L'agenda des relances (`planned_reminders`, lot Q) n'envoie encore rien de lui-même : à étendre avec l'envoi automatique.
- `pgbackrest verify` chaque semaine : fait (minuterie `legarec-verification-sauvegardes`, dimanche 6 h ; plus surveillée depuis le retrait de Gatus). Reste l'essai automatique d'une restauration à un instant précis.
- Versions du bucket `legarec-documents` : 70 jours (question 115), règle à poser sur le bucket par le cabinet (« À préparer »).
- Contrôle de plusieurs copies de l'API : non prévu, une seule à la fois.
