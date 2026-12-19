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
| 5 | Site officiel (robots.txt, mentions légales, JSON-LD, liens `tel:` et `mailto:`) | fait |
| 6 | Téléphones | fait |
| 7 | E-mail nominatif (formats, MX, SMTP simulé, catch-all) | à venir |
| 8 | Jobs, CSV, webhook signé | fait |
| 9 | CLI d'enrichissement, connecteur CRM | fait (connecteur Airtable) |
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

### Plusieurs fiches, en arrière-plan

| Route | Rôle |
|---|---|
| `POST /v1/enrich/batch` | `{"records":[{"reference":"A1","company":"…"}],"options":{"overwrite":false},"webhook":"https://…"}` : 202 avec l'identifiant du job. `reference`, facultatif, revient tel quel |
| `POST /v1/jobs/csv` | un fichier CSV, envoyé tel quel dans le corps (`Content-Type: text/csv`), 10 Mo au plus |
| `GET /v1/jobs/{id}` | avancement et résultats déjà obtenus, 100 à la fois (`offset`, `limit` jusqu'à 500) |
| `GET /v1/jobs/{id}/csv` | le fichier enrichi, une fois le job terminé (409 avant) |
| `DELETE /v1/jobs/{id}` | efface tout de suite le job et ses résultats |

- Un job n'est visible que par la clé qui l'a créé ; pour les autres, il n'existe pas (404).
- 5 000 fiches par job (`ENRICHMENT_JOBS_MAX_RECORDS`), 3 traitées à la fois (`ENRICHMENT_JOBS_CONCURRENCY`), les jobs servis à tour de rôle. File pleine : 429, `QUEUE_FULL`.
- Une fiche dont une valeur peut encore être obtenue (`retryable`) est reprise après 5 puis 30 minutes. Le job se termine ensuite, au bout de 40 minutes environ au plus tard si une source reste en panne.
- Un redémarrage ne perd rien : le travail reprend où il en était.
- La liste d'opposition est relue quand les résultats sont lus : une opposition reçue entre-temps s'applique.

### CSV

```bash
curl -X POST https://api.legarec.fr/v1/jobs/csv -H "Authorization: Bearer $CLE" -H 'Content-Type: text/csv' --data-binary @fiches.csv
curl https://api.legarec.fr/v1/jobs/$ID/csv -H "Authorization: Bearer $CLE" -o fiches-enrichies.csv
```

Exemple fictif : [`exemples/fiches.csv`](exemples/fiches.csv) (points-virgules, Windows-1252).

- **Lecture** : séparateur `;`, `,`, tabulation ou `|` ; UTF-8 avec ou sans BOM, UTF-16, Windows-1252. Colonnes reconnues par leur nom, en français ou en anglais, et rendues dans `columns` ; les autres se désignent : `?columns=company:Donneur d'ordre,email:Courriel 2` (à encoder dans l'URL). « Nom » seul, sans « Prénom » ni colonne d'entreprise, est le nom de l'entreprise. Les zéros initiaux perdus par Excel (code postal, téléphone, SIREN) sont rétablis pour la France.
- **Écriture** : colonnes d'origine, puis « Enrichissement » (terminé, partiel, exclu par opposition, ligne inexploitable), puis les valeurs, puis leur provenance. Une valeur d'origine n'est jamais remplacée.
- **`format=excel`** (par défaut) : UTF-8 avec BOM et `;`. Téléphones, SIRET et zéros initiaux sont écrits `="+33199001234"`, la seule forme qu'un Excel affiche entière. **`format=plain`** : pour un programme ou n8n, valeurs brutes et codes en anglais.
- **Formules** : une cellule qui commence par `=`, `+`, `-` ou `@` sans être un nombre ni un téléphone est précédée d'une apostrophe, colonnes d'origine comprises.
- Une fiche exclue garde ses colonnes d'origine, qui sont celles de l'appelant ; rien n'y est ajouté.

### Notification de fin

Avec `webhook`, une requête `POST` annonce la fin du job : `{"event":"job.finished","job":{"id":"…","total":12,"finishedAt":"…"}}`. Elle ne contient aucun résultat : le client les lit ensuite avec sa clé. L'adresse doit être sur l'origine autorisée à la création de la clé (`--webhook`), en https et publique, sinon 422 ; n8n se joint donc par son nom public, pas par son adresse Docker.

Signature : en-tête `X-Legarec-Signature: t=<secondes>,v1=<HMAC-SHA-256 hexadécimal de « t.corps »>`. Le secret s'affiche à la création de la clé, ou avec `keys webhook-secret <nom>`. Le destinataire recalcule la signature et refuse une date de plus de cinq minutes. Sans réponse 2xx : quatre nouveaux essais, après 1, 5, 30 minutes puis 2 heures.

### Ligne de commande

```bash
node dist/cli.js csv fiches.csv --out fiches-enrichies.csv                 # sur cette machine
node dist/cli.js csv fiches.csv --out fiches-enrichies.csv --api https://api.legarec.fr   # par le service
node dist/cli.js crm correspondance.json                                    # essai : montre, n'écrit rien
node dist/cli.js crm correspondance.json --write --limit 50
```

- `csv` : `--format excel|plain`, `--overwrite`, `--columns company:Donneur d'ordre`. Un fichier existant n'est jamais écrasé. Avec `--api`, la clé vient de `ENRICHMENT_API_KEY` et le job est effacé du service une fois le fichier rapporté. Sans `--api`, la commande utilise la base du service de cette machine, donc sa liste d'opposition et son cache.
- `crm` : lit les fiches incomplètes d'une base **Airtable** et complète les cellules vides. Modèle de correspondance : [`exemples/crm-airtable.json`](exemples/crm-airtable.json) ; la vraie se garde hors du dépôt. Jeton personnel Airtable dans `ENRICHMENT_CRM_TOKEN`, droits `data.records:read` et `data.records:write` limités à cette base.
  - **Sans `--write`, rien n'est écrit** : les changements sont affichés.
  - Une cellule remplie n'est jamais modifiée. La fiche est relue juste avant l'écriture, au cas où quelqu'un l'aurait complétée entre-temps.
  - Seules les valeurs `VERIFIED` sont écrites ; `"minimum": "PROBABLE"` accepte aussi les probables.
  - La provenance de chaque valeur va dans une colonne de texte long, au-dessus de ce qu'elle contient déjà.
  - Un autre CRM demande une classe de plus, qui sait lire une page, relire une fiche et écrire des cellules (`src/crm/crm.ts`).

### Contrat OpenAPI

`GET /v1/openapi.json`, avec une clé, si `ENRICHMENT_DOCS=true`. Coupé par défaut et en production : la route n'existe pas.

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

### Site officiel (`website`)

Après le registre. Remplit `domain`, `phone`, `genericEmail`, et `siren` quand personne ne le connaît ; `address` seulement si le registre n'en donne pas.

**Trouver le site**, dans cet ordre : le site fourni ; le domaine d'un e-mail professionnel (jamais celui d'une messagerie : Gmail, Orange, Free…) ; à défaut, si le SIREN est connu, quatre domaines au plus formés sur le nom (`monexemple.fr`, `mon-exemple.fr`, `.com`). Avec `ENRICHMENT_BRAVE_SEARCH_KEY` (vide par défaut), le moteur Brave propose ensuite trois sites au plus. Un site deviné ou proposé ne compte que si ses pages montrent le SIREN de l'entreprise.

| Ce que montre le site | `domain` |
|---|---|
| le SIREN connu | 0,97, vérifié |
| aucun SIREN n'était connu, et les mentions légales en donnent un seul pour l'éditeur | 0,92, vérifié ; 0,85 si un nom avait été fourni, que le registre doit encore reconnaître |
| pas de SIREN, mais le nom de l'entreprise dans le titre | 0,85 |
| rien de tout cela | 0,75 (site fourni), 0,70 (domaine de l'e-mail) |
| le SIREN d'une autre entreprise | `UNKNOWN` : rien n'est repris du site |

Téléphone : 0,95 dans les données structurées (JSON-LD), 0,93 dans un lien `tel:`, 0,80 dans le texte. Rien de ce que dit le site n'est plus sûr que le site. Un numéro répété sur plus de pages l'emporte ; sinon `AMBIGUOUS`. Les fax sont écartés.

- **Mentions légales** : elles citent souvent d'autres sociétés. Ce qui concerne l'hébergeur est écarté ; l'éditeur est reconnu aux mots qui précèdent le numéro (« édité par », « créé par », « filiale de »…) et au nom du site. Dans le doute, les SIREN sont des candidats et aucun n'est choisi.
- **Second passage** : quand le site donne le SIREN, le registre puis VIES sont interrogés avec ce numéro.
- **Adresses nominatives** : jamais rendues ni gardées en clair ; seule leur empreinte HMAC sert, au lot 7, à reconnaître une adresse déjà supposée.
- **Politesse** : `User-Agent` `LegarecEnrichment/1.0 (+https://legarec.fr)`, `robots.txt` respecté (RFC 9309, `Crawl-delay` compris), une page à la fois, 5 pages au plus (`ENRICHMENT_SITE_MAX_PAGES`), 1 Mo et 6 secondes par page, 25 secondes en tout. Pour interdire la visite : `User-agent: LegarecEnrichment` puis `Disallow: /`. Un site est relu quand son résultat sort du cache.
- **Jamais visités** : réseaux sociaux (LinkedIn compris), annuaires et places de marché, même par une redirection. Chaque redirection vers un autre domaine repasse par la liste d'opposition, `robots.txt` et la protection SSRF.
- **Limite** : un site qui n'affiche rien sans JavaScript, ou qui refuse les robots (403), ne donne rien ; les protections ne sont jamais contournées.

### Téléphones (`numbering-plan`)

`phoneE164` (« +33199001234 ») et `phoneType` (`FIXED`, `MOBILE`, `VOIP`, `SPECIAL`) du numéro fourni ou trouvé, d'après les plans de numérotation de libphonenumber ; un numéro sans indicatif est lu dans le pays de la fiche (`FR` par défaut). Un numéro fourni qui n'existe dans aucun plan est `INVALID`. Personne n'est appelé : un numéro possible n'est pas forcément attribué.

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
| Jobs et leurs résultats, chiffrés | `ENRICHMENT_JOBS_RETENTION_DAYS` (30 jours par défaut) |
| Cache des vérifications (registre, VIES, coordonnées d’entreprise lues sur les sites, MX, SMTP) | `ENRICHMENT_CACHE_RETENTION_DAYS` (30 jours par défaut) |
| Format d'e-mail validé par domaine (jamais d'adresse) | tant qu'il sert |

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
