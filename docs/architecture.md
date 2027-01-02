# Architecture

Décisions du 24/11/2026, reprises de l'annexe « Architecture » de `PROMPT-FRONT.md` (v2.5). Complétées le 25/11/2026 pour la mission API (questions 65 à 111 de `DECISIONS.md`) ; détail technique : `docs/api.md`. `PROMPT-FRONT.md` et `DECISIONS.md` priment en cas d'écart, la décision la plus récente d'abord.

- Files d'attente : Valkey + BullMQ (VALKEY_URL) ; workers dans un conteneur séparé de l'API ; Valkey avec persistance
  AOF et maxmemory-policy noeviction. Option notée : le backend PostgreSQL de BullMQ 6, plus récent, non retenu pour l'instant.
- Relances programmées : planning dans PostgreSQL (date prévue, statut) ; un job scheduler BullMQ met en file
  les relances échues toutes les 5 minutes environ, avec un identifiant de job fixe (reminder-<id>) ;
  avant l'envoi, le worker vérifie que la relance est toujours due et qu'elle respecte les plages et les plafonds.
- Plafonds de contact : comptés par débiteur, tous créanciers confondus, sur tous les canaux ; au-delà, blocage, avec
  dérogation motivée du Responsable, ou du Directeur sur ses dossiers (question 74).
- Envois : une file par canal (e-mail Resend, e-mail OVH des collaborateurs, SMS Partner, courrier MySendingBox),
  limiteur de débit par fournisseur (et par boîte OVH : quota MX Plan),
  nouvelles tentatives espacées, flows pour les envois groupés ; clé d'idempotence Resend ;
  aucune nouvelle tentative automatique d'un LRAR au statut incertain : vérification manuelle.
- PDF : file dédiée à faible concurrence, un seul Chromium réutilisé, conteneur à mémoire plafonnée ;
  polices Poppins incluses dans la page (`apps/api/templates/pdf/charte`, charte des modèles du cabinet du 06/12/2026).
- E-mails entrants : synchronisation IMAP par interrogation toutes les 1 à 2 minutes, une seule à la fois par boîte
  (ImapFlow) ; état de synchronisation (UIDVALIDITY, dernier UID) en base ; pièces jointes dans S3 ;
  réponses des collaborateurs par SMTP OVH de leur propre boîte (MX Plan, un mot de passe par boîte, chiffré) ;
  recouvrement@legarec.fr synchronisée en réception seule.
- Boîtes OVH : gestion par l'API OVHcloud (appels signés, sans le paquet ovh, qui date de 2019), clé d'application dédiée
  limitée à /email/domain/legarec.fr/* ; aucune action OVH
  lancée par un worker sans demande d'un utilisateur.
- SMS : SMS Partner (07/12/2026, OVHcloud avant) ; expéditeur sous forme de numéro (et non le nom « LEGAREC ») pour recevoir les réponses,
  rattachées au dossier par numéro de téléphone ; numéro court de SMS Partner (question 380 ; avant : numéro
  mobile virtuel d'un compte OVH dédié, question 70). Réponses poussées par SMS Partner vers `/hooks/smspartner/:token`.
- Téléphonie : API Call Control de 3CX (question 71) ; enregistrements repris dans S3 et supprimés à 6 mois
  (supprimés de 3CX après copie ; appel sans annonce jamais repris et supprimé dans 3CX : question 117).
- Contrats : schémas Zod de packages/contracts → OpenAPI produit par NestJS 12 (@nestjs/swagger ; nestjs-zod abandonné, question 66) → types des routes générés
  par openapi-typescript, régénérés et vérifiés par pnpm verifier (en local et dans GitHub Actions).
- Montants : centimes entiers ; taux d'intérêt légal dans une table mise à jour chaque semestre.
- Double authentification : otplib (TOTP) et @simplewebauthn/server.
- Sessions : jeton opaque, haché en base, en cookie __Host- propre à chaque portail ; fermeture après 30 minutes
  d'inactivité ; en-tête Origin contrôlé ; Cache-Control: no-store partout.
- Cloisonnement : filtre dans chaque requête et sécurité par ligne PostgreSQL, activée et forcée sur toutes les tables ;
  clé étrangère composite (dossier, créancier) sur toute table liée à un dossier.
- Actions qui engagent : clé d'idempotence et valeur attendue ; refus (409) si l'état a changé depuis la confirmation.
- Appels externes : jamais dans une transaction ; table outbox, puis BullMQ ; les tâches ne portent que des identifiants
  et sont réservées en base avant d'être exécutées (une seule fois pour ce qui part vers quelqu'un : `docs/api.md`).
- Secrets : clés des services dans un coffre chiffré en base (Paramètres techniques > Secrets) ; valeurs de démarrage dans
  un fichier du serveur ; modes des services, IA et bucket dans Paramètres techniques (07/12/2026) ; aucun .env, en développement
  non plus (docs/api.md, « Clés et secrets »).
- Antivirus : ClamAV ; tout fichier reçu reste en quarantaine jusqu'au résultat (question 87).
- IA : services hébergés en France, OVHcloud AI Endpoints, même fournisseur que le stockage (option C, décisions du 26/11/2026) ; transcription
  après l'appel seulement ; couche fournisseur (interface unique ; adaptateurs Anthropic et compatible OpenAI pour Scaleway et OVH).
  Les deux niveaux de docs/ia.md (Paramètres techniques › Assistant IA) n'ont pas de valeur par défaut : champ vide =
  IA éteinte ; budget et journal de docs/ia.md conservés, avec le coût de chaque appel ;
  seules les données nécessaires sont envoyées ; IA désactivée en production tant que le contrat de sous-traitance
  n'est pas signé.
- Fichiers des dossiers (OVHcloud Object Storage, bucket legarec-documents) : répertoires en français, sans accents ni espaces :
  dossiers/{id}/pieces/, dossiers/{id}/courriers/, dossiers/{id}/accuses-reception/, dossiers/{id}/quittances/,
  dossiers/{id}/emails/, dossiers/{id}/enregistrements/ (question 104), imports/. Noms de fichiers : identifiants générés, nom d'origine conservé en base.
- Sauvegardes : pgBackRest 2.59.3 minimum (projet maintenu, relancé en mai 2026 après l'annonce d'avril),
  chiffrement activé, dépôt dans un bucket séparé (legarec-sauvegardes) avec ses propres clés et le versioning activé ;
  restauration testée chaque semaine dans un conteneur temporaire. Conservation : 56 jours restaurables, 70 jours au
  plus pour une donnée effacée, versions comprises.
- Surveillance : Hyperping seul, hors du serveur (Gatus retiré le 28/11/2026) : portails et API vus de l'extérieur,
  healthchecks de la sauvegarde de la nuit et de l'essai de restauration. Le worker n'a plus que le contrôle de santé de
  son conteneur, qui ne prévient personne.
- Serveur de production : VPS réservé à Legarec, sans développement ni Claude Code (docs/deploiement.md).
- Proxy inverse : Caddy, seul service exposé sur Internet (ports 80 et 443), dans le docker compose de production ;
  un Caddyfile versionné dans le dépôt (infra/caddy/Caddyfile), validé par caddy validate dans GitHub Actions (.github/workflows/images.yml).
  - HTTPS automatique (Let's Encrypt), HTTP redirigé vers HTTPS, HSTS ; en-têtes de sécurité par portail
    (CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy) ; compression ; journaux d'accès JSON
    sans données personnelles ni paramètres de requête.
  - Routage : espace, partenaires et paiement vers leurs conteneurs de fichiers statiques (repli sur index.html pour
    les routes du front) ; api.legarec.fr vers l'API ; n8n.legarec.fr vers son conteneur,
    n8n restreint (adresses IP autorisées ou authentification devant).
  - status.legarec.fr : retiré le 28/11/2026 (ni page d'état ni Grafana).
  - Redirections, une par ligne dans le Caddyfile avec un commentaire, sans transmettre de paramètre ni de donnée
    personnelle :
    - http → https sur tous les sous-domaines (automatique) ;
    - www.espace, www.partenaires, www.paiement → même adresse sans www (301) ;
    - legarec.fr (même adresse pour les pages reprises de l'ancien site, 02/01/2027) et mail.legarec.fr (page web) → www.legarec.fr (301) ; media.legarec.fr/ (racine seule) → www.legarec.fr (302) ;
      api.legarec.fr/ (racine seule) → /docs (302), la documentation de l'API (26/12/2026).
    - www.legarec.fr : le site public (apps/site), copié dans l'image de Caddy (26/12/2026) ; ses scripts sont autorisés par leur empreinte.
  - La redirection d'un compte connecté vers le bon portail reste faite par l'application, pas par Caddy.
  - Les conteneurs internes (API, PostgreSQL, Valkey, workers) ne publient aucun port sur l'hôte.
  - Caddy de développement séparé, avec certificats locaux ; Claude Code ne touche jamais au Caddy de production.
- Journaux : JSON (pino), centralisés dans Loki (60 jours) et lus sur le serveur (docs/deploiement.md) ; données personnelles et bancaires masquées.
- n8n passe par l'API avec un compte de service aux droits limités, jamais directement par PostgreSQL.
- Mises à jour : versions exactes figées ; Renovate (application GitHub) propose les mises à jour regroupées,
  vérifiées par pnpm verifier dans GitHub Actions avant fusion.
- Fichiers publics : media.legarec.fr sert la copie de `infra/media` gardée dans l'image de Caddy (plus de bucket
  legarec-media depuis le 11/12/2026), chemins versionnés, jamais de remplacement ; un nouveau fichier part avec Caddy ;
  documents des dossiers dans legarec-documents (privé), sauvegardes dans legarec-sauvegardes : une clé d'accès par bucket.
- Claude Code : environnement de développement séparé, données fictives, aucun accès aux secrets ni à la production ;
  utilisateur système dédié, sans accès aux fichiers de production ni au groupe docker de la production ;
  déploiement uniquement par pnpm deployer, lancé par moi.
