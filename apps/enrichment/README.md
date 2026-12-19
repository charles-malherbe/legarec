# Service d'enrichissement (`apps/enrichment`)

Complète une fiche contact ou entreprise (nom, domaine, SIREN ou SIRET) avec ce qui lui manque : informations de la société, e-mail professionnel, téléphone. Chaque valeur est vérifiée à sa source et rendue avec sa provenance. Il sert les clients internes du cabinet (CRM, n8n, équipe) sous `https://api.legarec.fr/v1/…`, à côté de l'API de l'application, qu'il ne touche pas.

Service séparé (décision du 18/12/2026) : son propre conteneur, son propre fichier SQLite, aucun accès à la base des dossiers. Un crawler de sites non fiables et un vérificateur SMTP ne tournent pas dans le processus qui détient les dossiers.

## Avancement

| Lot | Contenu | État |
|---|---|---|
| 1 | Socle : configuration, clés d'API, limites de débit, liste d'opposition, logs sans données personnelles, protection SSRF, `/health` | fait |
| 2 | Modèle de données et orchestrateur (statuts, confiance, fusion sans écrasement, résultat partiel) | fait |
| 3 | Registre (API Recherche d'entreprises), SIREN/SIRET, NAF rév. 2 et NAF 2025 | fait |
| 4 | TVA intracommunautaire et VIES | fait |
| 5 | Site officiel (robots.txt, mentions légales, JSON-LD, liens `tel:` et `mailto:`) | à venir |
| 6 | Téléphones | à venir |
| 7a | Vérification d'adresses e-mail (`POST /v1/verify`, `/v1/verify/batch`), sonde SMTP sans envoi | fait, SMTP coupé |
| 7 | E-mail nominatif (formats, puis `Verifier.probeDomain` du lot 7a) | à venir |
| 8 | Jobs, CSV, webhook signé | à venir |
| 9 | CLI d'enrichissement, connecteur CRM | à venir |
| 10 | Déploiement (Compose, Caddy, sauvegardes, smoke test) | à venir, avec accord |
| 11 | Activation du SMTP réel (HELO, A, PTR, SPF, listes noires) | à venir, avec accord |

## Développement

Node 26 et pnpm, depuis la racine du dépôt :

```bash
pnpm install
pnpm exec vitest run --project enrichment     # tests, sans aucun accès réseau
pnpm --filter @legarec/enrichment typecheck
pnpm --filter @legarec/enrichment build
pnpm --filter @legarec/enrichment test:integration   # à la main : interroge les vrais services publics
```

Les tests bloquent tout accès réseau hors de la boucle locale (`test/setup.ts`) : une requête HTTP, une résolution DNS ou une connexion SMTP oubliée échoue au lieu de partir. Aucune connexion SMTP réelle n'a lieu en développement ni en test.

## Configuration

Variables listées dans [`env.example`](env.example). En production, le fichier `/etc/legarec/enrichment.env` du serveur, hors du dépôt. Une valeur invalide arrête le service au démarrage ; le message nomme la variable, jamais sa valeur.

`ENRICHMENT_HASH_KEY` (32 caractères au moins, tirés au hasard) protège la liste d'opposition et les clés d'API : la changer rend la liste inopérante et invalide toutes les clés. Elle se garde avec les sauvegardes.

## Clés d'API

Une clé par client interne (CRM, n8n, équipe), créée en ligne de commande, affichée une seule fois, conservée sous forme d'empreinte HMAC uniquement. Chaque clé a sa limite de débit (requêtes par minute) ; une clé administratrice peut, seule, retirer une entrée de la liste d'opposition.

```bash
node dist/cli.js keys create --name n8n --rate 120 --webhook https://n8n.legarec.fr
node dist/cli.js keys create --name administration --admin
node dist/cli.js keys list
node dist/cli.js keys revoke n8n
```

En production, ces commandes se lancent dans le conteneur du service (procédure au lot 10).

Appel : en-tête `Authorization: Bearer lgr_…`. Sans clé, avec une clé inconnue ou révoquée : 401. Clé non administratrice sur une route réservée : 403. Débit dépassé : 429 avec `Retry-After`.

## Enrichir une fiche

`POST /v1/enrich`, une fiche à la fois, en synchrone :

```bash
curl -X POST https://api.legarec.fr/v1/enrich -H "Authorization: Bearer $CLE" -H 'Content-Type: application/json' \
  -d '{"record":{"company":"Exemple SA","postalCode":"75008","phone":"01 23 45 67 89"},"options":{"overwrite":false}}'
```

**Entrée** (`record`) : `firstName`, `lastName`, `company`, `website` (site ou domaine), `siren`, `siret`, `email`, `phone`, `postalCode`, `city`, `country` (deux lettres, `FR` par défaut). Tous optionnels, une cellule vide vaut absence, mais il faut au moins une entreprise, un site, un SIREN, un SIRET, un e-mail ou un téléphone lisible : sinon 422. Un champ inconnu est refusé (422).

**Options** : `overwrite` (faux par défaut) ; `timeoutMs`, qui raccourcit le délai sans jamais dépasser `ENRICHMENT_SYNC_TIMEOUT_MS` (15 secondes par défaut).

**Réponse** : `complete` et `fields`, et `refusedBy` quand la fiche est refusée (`OPT_OUT_LIST` : notre liste ; `REGISTER` : une opposition inscrite au registre). Chaque champ porte `value`, `status`, `confidence`, `source`, `sourceUrl`, `method`, `checkedAt` et `retryable`. Ne figurent que les champs fournis et ceux qu'une source active sait remplir. À la fin du délai, la réponse reste un 200 avec ce qui a été trouvé : `complete` est faux, et les champs que les sources n'ont pas fini de chercher sont `INCOMPLETE`.

### Statuts

| Code | Sens | `value` |
|---|---|---|
| `VERIFIED` | vérifié : confirmé à sa source | la valeur |
| `PROBABLE` | probable : trouvé, pas entièrement confirmé | la valeur |
| `AMBIGUOUS` | ambigu : plusieurs valeurs possibles, dans `candidates`, aucune choisie | la valeur fournie, ou `null` |
| `CONFLICT` | conflit : la source dit autre chose, dans `found` avec sa provenance | la valeur fournie, gardée |
| `INVALID` | invalide : valeur fournie mal formée, ou démentie par sa source | la valeur fournie, gardée |
| `UNVERIFIED` | non vérifié : rien ne confirme ni ne dément la valeur fournie | la valeur fournie |
| `UNKNOWN` | inconnu : la source n'a pas répondu ou n'a pas pu trancher | la valeur fournie, ou `null` |
| `INCOMPLETE` | non terminé : le délai est passé avant la fin de la recherche | la valeur fournie, ou `null` |
| `NOT_FOUND` | introuvable : cherché, pas trouvé | `null` |
| `OPTED_OUT` | exclu par opposition | `null` |

`retryable` vrai : redemander plus tard peut en dire davantage.

Une valeur fournie n'est jamais remplacée. Avec `overwrite`, elle l'est seulement si une valeur unique a été trouvée ; l'ancienne est rendue dans `replaced`. Deux écritures d'une même valeur (« 01.23.45.67.89 » et « +33 1 23 45 67 89 ») ne font pas un conflit : celle de l'appelant est gardée.

### Confiance

De 0 à 1, calculée ainsi :

1. Chaque source donne une confiance à ce qu'elle trouve, selon sa méthode (le barème de chaque source est écrit avec son lot).
2. Les sources indépendantes qui disent la même valeur s'additionnent : `1 − Π(1 − c)`. Une source qui se répète compte une fois.
3. `VERIFIED` exige une méthode qui fait autorité et une confiance d'au moins 0,9. Sans elle, la confiance est plafonnée à 0,89, quel que soit le nombre de sources.
4. En dessous de 0,5, la valeur est écartée.
5. Deux valeurs de même rang à moins de 0,15 l'une de l'autre sont `AMBIGUOUS`. Une valeur vérifiée l'emporte sur une valeur probable.
6. `confidence` est `null` quand rien n'a été établi sur la valeur rendue (conflit, ambiguïté, valeur non vérifiée).

## Sources

### Registre (`registry`)

API Recherche d'entreprises (`recherche-entreprises.api.gouv.fr`), documentation lue le 18/12/2026 : sans clé, 7 requêtes par seconde et par adresse IP au plus, puis 429 avec `Retry-After`. Le service en envoie 5 par seconde (`ENRICHMENT_REGISTRY_RATE_PER_SECOND`), car l'application interroge la même API depuis le même serveur ; il respecte `Retry-After` et garde les réponses en cache. Pour la France seulement.

**Champs remplis** : `siren`, `siret`, `headOfficeSiret`, `company`, `legalName`, `nafCode`, `nafLabel`, `nafRevision`, `naf2025Code`, `naf2025Label`, `headcountRange`, `createdOn`, `address`, `administrativeStatus` (`ACTIVE`, `CLOSED`, `ESTABLISHMENT_CLOSED`), `managers` (nom et qualité, sans date de naissance ni nationalité, commissaires aux comptes exclus).

- **Clé des numéros** : un SIREN ou un SIRET dont la clé est fausse est `INVALID` (`checksum`) et n'est jamais demandé. Les établissements de La Poste suivent leur propre règle (somme des chiffres multiple de 5).
- **SIRET** : s'il est fourni et juste, il est gardé, et `address` est la sienne ; sinon, c'est celui du siège. `headOfficeSiret` est toujours celui du siège.
- **Numéro absent du registre** : `UNKNOWN`, pas `INVALID`, car l'API ne montre pas les entreprises non diffusibles.
- **Nom et SIREN qui ne concordent pas** : `company` est `CONFLICT` avec le nom du registre, le SIREN reste `PROBABLE`, et rien d'autre de cette entreprise n'est rempli (candidats seulement).
- **NAF** : Sirene passe de la NAF rév. 2 à la NAF 2025 le 1ᵉʳ janvier 2027. D'ici là l'API donne les deux ; ensuite, le champ principal change de nomenclature et le second disparaît. Le service lit la nomenclature dans le code lui-même (dernière lettre), sans dépendre de la date : `nafCode` est le code en vigueur, `nafRevision` dit lequel, `naf2025Code` est toujours le code NAF 2025.

**Barème du registre.** Par numéro : 0,99. Par nom, accents, casse, ordre des mots et forme commerciale (SAS, SARL…) ignorés ; une enseigne compte moins qu'une raison sociale ; « SCI » compte comme un mot.

| Nom | Même code postal ou ville | Lieu non fourni ou masqué | Autre lieu |
|---|---|---|---|
| identique | 0,92, vérifié | 0,75 | candidat |
| très proche (0,85 et plus) | 0,75 | 0,55 | candidat |
| proche (0,6 et plus) | candidat | candidat | écarté |

Une entreprise cessée perd 0,2. Deux entreprises à moins de 0,15 : `AMBIGUOUS`, cinq candidats au plus dans `siren`.

**Opposition inscrite au registre** : une entreprise peut y refuser la prospection commerciale (article R. 123-320 du Code de commerce) ou demander une diffusion partielle. Avec `ENRICHMENT_PURPOSE=prospecting` (par défaut), elle n'est pas traitée du tout (`refusedBy: REGISTER`). Avec `other`, si la finalité n'est pas la prospection, ce refus ne s'applique pas. Le choix dépend de la finalité écrite au registre des traitements (question 521). Notre liste d'opposition vaut dans les deux cas.

### TVA intracommunautaire (`vies`)

Après le registre, pour une entreprise française dont le SIREN est connu et qui n'a pas cessé. Remplit `vatNumber`.

Le numéro est calculé (FR, clé de deux chiffres, SIREN ; clé = (12 + 3 × (SIREN mod 97)) mod 97), puis contrôlé auprès de VIES, par son service REST (contrat et réponses réelles relus le 19/12/2026). Il n'est rendu que si VIES le dit actif :

| VIES | `vatNumber` |
|---|---|
| actif | le numéro, `VERIFIED`, jamais plus sûr que le SIREN dont il vient (`PROBABLE` si le SIREN l'est) |
| inactif ou absent | `null`, `NOT_FOUND` |
| indisponible, saturé, réponse inattendue | `null`, `UNKNOWN`, `retryable` |
| trop lent pour le délai | `null`, `INCOMPLETE`, `retryable` |

- VIES répond souvent en plusieurs secondes, parfois jamais. La demande continue après la réponse à l'appelant (25 secondes au plus) et son résultat entre en cache : le nouvel essai est immédiat.
- Saturation (`MS_MAX_CONCURRENT_REQ`, `GLOBAL_MAX_CONCURRENT_REQ`) : deux nouveaux essais, après 1 puis 3 secondes. Blocage : plus aucune demande pendant une heure.
- Cache : un numéro actif, la durée du cache ; un numéro inactif, un jour.
- Le nom et l'adresse que renvoie VIES ne sont ni lus ni gardés.
- **Conditions d'utilisation de VIES** : elles réservent le service à la vérification des clients d'une opération intracommunautaire et interdisent toute autre extraction (question 527). `ENRICHMENT_VIES_ENABLED=false` coupe la source ; `vatNumber` disparaît alors des réponses.

## Vérification d'adresses e-mail

Équivalent de Hunter ou verify-email.org, dans `src/verify/` (19/12/2026). **Aucun e-mail n'est jamais envoyé** : la conversation SMTP s'arrête après `RCPT TO`, et le code refuse d'écrire `DATA` ou `BDAT` (`ForbiddenCommand`), comme tout saut de ligne dans une commande.

### Routes

Derrière une clé, comme tout le service : `Authorization: Bearer <clé>` ou `X-API-Key: <clé>` (mêmes clés, comparées par leur empreinte HMAC ; 401 si la clé manque ou ne vaut rien).

```bash
curl -s https://api.legarec.fr/v1/verify -H "X-API-Key: $CLE" -H 'content-type: application/json' \
  -d '{"email":"jean.dupont@exemple.fr","smtp":true}'
curl -s https://api.legarec.fr/v1/verify/batch -H "X-API-Key: $CLE" -H 'content-type: application/json' \
  -d '{"emails":["a@exemple.fr","b@exemple.fr"],"smtp":false}'   # → {count, summary: {statut: nombre}, results}
```

L'adresse passe dans le corps, jamais dans l'URL (`GET /v1/verify?email=…` n'existe pas, 404) : une adresse est une donnée personnelle, et une URL se retrouve dans les journaux des proxys. Un lot compte au plus `ENRICHMENT_VERIFY_MAX_BATCH` adresses (422 au-delà), vérifiées ensemble ; les tests SMTP restent dans leurs limites communes.

### Étapes, dans l'ordre

1. **Syntaxe** : RFC 5322 par la grammaire de la bibliothèque `email-addresses` (RFC 6532 pour les caractères non ASCII), longueurs de la RFC 5321 (64 et 254), sans nom affiché, commentaire ni littéral d'adresse IP. Domaine en minuscules, IDN en punycode. Invalide : `undeliverable`.
2. **Indicateurs** : `disposable` (liste intégrée et `data/disposable_domains.txt`, lu au démarrage, sous-domaines compris), `role` (partie locale avant un « + » : support, contact, info, admin, noreply, rh, compta, sales…), `free_provider` (gmail.com, outlook.fr, orange.fr, free.fr, laposte.net…), `suggestion` (domaine à moins de 0,82 de similarité Ratcliff-Obershelp d'un fournisseur gratuit : gmial.com → gmail.com).
3. **Liste d'opposition** : une adresse ou un domaine opposé n'est ni résolu ni sondé (`unknown`) ; la liste est relue avant de sonder et avant de répondre.
4. **DNS** : MX par priorité ; NXDOMAIN → `undeliverable`, mais seulement si le résolveur répond encore pour gmail.com (contrôle gardé 60 s) : sinon `unknown`. Sans MX, repli sur A/AAAA (RFC 5321) ; « null MX » (RFC 7505) ou aucun hôte → `undeliverable` ; délai dépassé → `unknown`.
5. **Jetable avec MX valides** : `risky`, sans test SMTP.
6. **Test SMTP** (si demandé et permis) : au plus `ENRICHMENT_SMTP_MAX_MX` serveurs, port 25. EHLO `ENRICHMENT_SMTP_HELO_HOSTNAME` (HELO en repli), STARTTLS s'il est proposé (un échec : la conversation reprend en clair), `MAIL FROM:<ENRICHMENT_SMTP_MAIL_FROM>`, `RCPT TO:<adresse>`, puis, si elle est acceptée, une adresse aléatoire du même domaine (`zz-<16 caractères>`) : acceptée aussi, le domaine accepte tout (`accept_all`). QUIT.
   - 2xx : `accepted` ; 5xx : `rejected`, sauf un refus qui vise notre adresse IP ou notre nom (spamhaus, blacklist, blocked, policy, rbl, ptr, reverse dns, helo, rate limit, too many, try again later, access denied, ou un code 5.7.x) : `unknown`, sans essayer d'autre serveur ;
   - 4xx (greylisting) : `unknown` ; serveur injoignable ou muet : le suivant, puis `unknown` ;
   - `MAIL FROM` refusé : `unknown`, avec l'invitation à vérifier l'expéditeur et la réputation de l'adresse IP.
   - Limites : `ENRICHMENT_SMTP_CONCURRENCY` conversations à la fois, `ENRICHMENT_SMTP_PER_HOST` avec un même serveur, `ENRICHMENT_SMTP_MAX_PER_DOMAIN_PER_DAY` par domaine et par jour (compteur en base, sous l'empreinte du domaine).
   - Connexion à une adresse IP publique seulement (`src/net/addresses.ts`), résolue puis ouverte telle quelle. Node fait tout cela sans bloquer : sockets et DNS sont asynchrones, aucun thread n'est nécessaire.
7. **Caches en mémoire** (`ENRICHMENT_VERIFY_CACHE_TTL_SECONDS`, 1 heure) : MX par domaine (réponses sûres seulement) et catch-all par domaine (connu, l'adresse aléatoire n'est plus demandée). Le service n'a pas de Redis : il ne partage pas le Valkey de l'application, et son SQLite garde les réponses de plus longue durée.

### Statut et score

| Test SMTP | Statut |
|---|---|
| refusé | `undeliverable` |
| inconnu, non demandé ou coupé | `unknown` |
| accepté, domaine catch-all | `risky` |
| accepté | `deliverable` |

Score de 0 à 100 : 95 (`deliverable`), 55 (`risky`), 40 (`unknown`), 0 (`undeliverable`) ; −30 si jetable, −10 si rôle, −20 si faute de frappe probable ; borné à 0 et 100, toujours 0 pour `undeliverable`.

Réponse : `{email, normalized, status, reason, score, suggestion, checks: {syntax, domain_exists, mx_records, mx_hosts, smtp_check, smtp_code, smtp_message, accept_all, disposable, role, free_provider}, duration_ms}`, `reason` en français.

Pour les sources (lot 7), `Verifier.probeDomain(domaine, adresses)` pose plusieurs adresses d'un domaine dans une seule conversation, catch-all d'abord, jusqu'à la première acceptée : `valid`, `invalid`, `catch-all` ou `unknown` (`retryable` après un 4xx). Sans test SMTP, jamais `valid`.

### Réglages

`ENRICHMENT_SMTP_CHECK` (`false`), `ENRICHMENT_SMTP_HELO_HOSTNAME` (obligatoire avec le test, un nom avec un point), `ENRICHMENT_SMTP_MAIL_FROM` (`verification@verif.legarec.fr`), `ENRICHMENT_SMTP_PORT` (25), `ENRICHMENT_SMTP_TIMEOUT` (10 s), `ENRICHMENT_SMTP_MAX_MX` (2), `ENRICHMENT_SMTP_CONCURRENCY` (10), `ENRICHMENT_SMTP_PER_HOST` (2), `ENRICHMENT_SMTP_MAX_PER_DOMAIN_PER_DAY` (200), `ENRICHMENT_DNS_TIMEOUT` (5 s), `ENRICHMENT_VERIFY_CACHE_TTL_SECONDS` (3600), `ENRICHMENT_VERIFY_MAX_BATCH` (100), `ENRICHMENT_DISPOSABLE_DOMAINS_FILE` (`./data/disposable_domains.txt`). Les noms suivent la convention du service (préfixe `ENRICHMENT_`).

### Prérequis de production (lot 11, chacun avec accord)

- **Port 25 sortant ouvert** : souvent fermé chez AWS, GCP, Azure et sur les box Internet. Il est ouvert sur le serveur actuel (vérifié le 18/12/2026).
- **Reverse DNS** : le PTR de l'adresse IP qui sonde doit pointer vers `ENRICHMENT_SMTP_HELO_HOSTNAME`, et ce nom vers cette adresse. Aujourd'hui le PTR est générique (`vps-….vps.ovh.ca`) : beaucoup de serveurs refusent alors (→ `unknown`).
- **MAIL FROM sur un domaine du cabinet**, avec un SPF qui autorise l'adresse IP (question 525).
- **Adresse IP dédiée**, distincte de celle qui envoie les vrais e-mails du cabinet (OVH, Resend) : un serveur qui juge nos tests abusifs met cette adresse en liste noire, pas celle de nos envois.
- **Limites du procédé** : Gmail, Outlook, Yahoo et de nombreux serveurs d'entreprise acceptent toute adresse au `RCPT TO` ou bloquent les tests : leurs adresses sortent `risky` ou `unknown`, jamais garanties. Un `deliverable` reste une probabilité.
- **RGPD** : une adresse nominative est une donnée personnelle. Le test ne la conserve pas (ni en base, ni dans le journal, ni dans une URL) ; la base légale, l'information des personnes et le droit d'opposition sont ceux du service (section « Obligations RGPD »). Tester en masse des adresses obtenues sans lien avec une finalité légitime n'est pas permis.

### Tests

`test/verify.test.ts` : DNS simulé, et un faux serveur SMTP local (`test/smtp-server.ts`, sur la boucle locale) qui accepte une adresse précise et refuse les autres en 550, ou accepte tout (catch-all), et compte tout `DATA` reçu : chaque test vérifie qu'il n'en a reçu aucun. `test/verify.http.test.ts` : clés (401), corps seulement, lot et résumé, journal sans adresse.

## Liste d'opposition

E-mails, domaines et SIREN dont le titulaire refuse le traitement. Seules leurs empreintes HMAC sont conservées, jamais les valeurs.

- Consultée avant tout traitement : aucune requête, sonde SMTP comprise, vers un domaine ou une entreprise opposés.
- Consultée de nouveau avant de répondre : un e-mail trouvé qui figure dans la liste n'est jamais renvoyé.
- Une fiche refusée arrête tout : aucune source n'est appelée, aucune valeur n'est renvoyée (`OPTED_OUT`), même si le refus n'est découvert qu'en route (le registre donne le SIREN d'un nom) ou ajouté pendant le traitement. Un e-mail seulement trouvé est retenu seul.
- Refuser un domaine refuse aussi ses sous-domaines (`boutique.exemple.fr` pour `exemple.fr`).
- Un e-mail est refusé par sa propre entrée ou par celle de son domaine ; un SIRET, par le SIREN qu'il contient.

```bash
curl -X POST https://api.legarec.fr/v1/optout -H "Authorization: Bearer $CLE" -H 'Content-Type: application/json' \
  -d '{"type":"email","value":"prenom.nom@exemple.fr"}'          # 204, qu'elle y soit déjà ou non
curl -X DELETE https://api.legarec.fr/v1/optout -H "Authorization: Bearer $CLE_ADMIN" -H 'Content-Type: application/json' \
  -d '{"type":"domain","value":"exemple.fr"}'                     # 204, 404 si absente, 403 sans clé admin
```

La valeur voyage dans le corps de la requête, jamais dans l'URL : elle n'atteint aucun journal d'accès.

## Journaux

Le journal n'écrit qu'une liste fermée de champs techniques (route déclarée, statut, durée, identifiant de la clé, type d'erreur) et rejette toute valeur qui n'a pas la forme d'un mot technique. Ni l'URL demandée, ni le corps, ni le message d'une erreur n'y entrent : un e-mail, un nom, un téléphone ou un domaine ne peut pas y apparaître, même par erreur. Un test le vérifie.

## Requêtes sortantes (protection SSRF)

Toute requête sortante (crawl, redirections, registres, webhooks) passe par `safeFetch` :

- http et https seulement, ports 80 et 443, aucun identifiant dans l'URL ;
- toutes les adresses du nom doivent être publiques : une seule adresse privée, locale ou réservée (IPv4 ou IPv6, formes mappées, NAT64, 6to4 et Teredo comprises) suffit à refuser ;
- la connexion part vers l'adresse vérifiée, sans nouvelle résolution du nom, et l'adresse réellement jointe par le socket est contrôlée à son tour ;
- chaque redirection est vérifiée de la même façon, cinq au plus, aucune pour un webhook ;
- temps et taille de réponse bornés, pas de compression acceptée.

## Données conservées

Liste fermée, toutes les durées sont réglables :

| Donnée | Durée |
|---|---|
| Clés d'API (empreintes) | jusqu'à révocation, puis la ligne reste pour mémoire |
| Liste d'opposition (empreintes) | jusqu'au retrait par une clé administratrice |
| Jobs et leurs résultats | `ENRICHMENT_JOBS_RETENTION_DAYS` (30 jours par défaut) |
| Cache des vérifications (registre, VIES, MX, SMTP) | `ENRICHMENT_CACHE_RETENTION_DAYS` (30 jours par défaut) |
| Format d'e-mail validé par domaine (jamais d'adresse) | tant qu'il sert |
| Nombre de tests SMTP par domaine et par jour (empreinte du domaine) | le jour même, puis effacé |
| MX et catch-all d'un domaine (en mémoire, jamais sur disque) | `ENRICHMENT_VERIFY_CACHE_TTL_SECONDS` (1 heure) |

Aucune base de contacts n'est constituée.

## Obligations RGPD de Legarec (à faire valider par le DPO ou un juriste)

Legarec est responsable du traitement. Usage B2B uniquement.

- **Base légale** : intérêt légitime, avec une mise en balance des intérêts écrite (finalité, nécessité, attentes raisonnables des personnes, garanties : liste d'opposition, minimisation, durées courtes).
- **Information des personnes** : au plus tard un mois après la collecte, ou dès le premier contact (article 14 du RGPD), avec la source des données et le moyen de s'opposer.
- **Droit d'opposition** : la liste d'opposition et ses endpoints ; toute demande reçue y est ajoutée sans délai.
- **Registre des traitements** : ajouter ce traitement (finalité, catégories de données, sources, destinataires, durées, mesures de sécurité).
- **Durées de conservation** : celles du tableau ci-dessus, à confirmer.
- **Sous-traitants** : contrat (article 28) avec l'hébergeur et chaque fournisseur tiers activé.
- **Hébergement** : le serveur actuel est chez OVH à Beauharnois (Canada), hors de l'UE (question 520 de `QUESTIONS.md`).
- **Analyse d'impact (AIPD)** : à envisager (collecte à grande échelle, croisement de sources, personnes non informées au moment de la collecte).
- **Entreprises individuelles** : le nom d'un entrepreneur individuel est une donnée personnelle ; le registre signale celles qui refusent la diffusion commerciale (`statut_diffusion`, `opposition_diffusion_commerciale`), que le service respecte quand la finalité est la prospection (voir « Registre »).
