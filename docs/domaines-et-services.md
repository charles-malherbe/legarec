# Domaines et services

## Domaines (seuls ceux-ci existent)
| Adresse | Rôle |
|---|---|
| `legarec.fr` | Domaine principal : site public du cabinet (hors de cette application et hors de Caddy) et boîtes e-mail OVH (`@legarec.fr`, offre MX Plan) |
| `espace.legarec.fr` | Portail interne : collaborateurs (appels, SMS, e-mails, agenda, relances, historique des fichiers…) |
| `partenaires.legarec.fr` | Portail créanciers : avancement des dossiers, dépôt de créances, transmission des pièces, accord sur les échéanciers |
| `paiement.legarec.fr` | Espace débiteur : d'abord échanges avec les collaborateurs (messages, pièces), puis solde, échéancier, RIB et consignes pour les chèques ; liens des courriers et SMS |
| `api.legarec.fr` | API back-end (NestJS), seule porte d'accès aux données |
| `mail.legarec.fr` | Envoi des e-mails automatiques (Resend) ; pas de réception |
| `media.legarec.fr` | Fichiers publics (copie de `infra/media` servie par Caddy ; plus de bucket depuis le 11/12/2026) : `e-mails/v1/` et `e-mails/v2/` (logo d’en-tête des e-mails depuis le 14/12/2026), `marque/`, `documents-publics/` |
| `n8n.legarec.fr` | Automatisations (accès restreint) |

## Proxy inverse (Caddy)
Seul service exposé sur Internet (ports 80 et 443) : HTTPS automatique, en-têtes de sécurité, routage des sous-domaines ci-dessus (sauf legarec.fr). Redirections : http → https ; www.espace, www.partenaires, www.paiement → sans www ; mail.legarec.fr → legarec.fr ; racine de media.legarec.fr → legarec.fr ; racine de api.legarec.fr : 404. status.legarec.fr est retiré depuis le 28/11/2026 (ni page d'état ni Grafana). Référence : `kits/caddy/Caddyfile.exemple`.

## Connexion par portail
- `espace` : comptes des collaborateurs. `partenaires` : créanciers. `paiement` : identifiant et code d'accès, sans compte.
- Un compte authentifié sur le mauvais portail est redirigé vers le bon, avec un message. **Seulement après authentification**, pour ne pas révéler l'existence d'un compte. Cette redirection est faite par l'application, pas par Caddy.

## E-mails
| Type | Envoi | Expéditeur | Réponses |
|---|---|---|---|
| 25 e-mails automatiques (`kits/emails-handlebars`) | Resend | Legarec <ne-pas-repondre@mail.legarec.fr> | Non acceptées, sauf relances 1 à 3 : replyTo recouvrement@legarec.fr |
| Message rédigé par un collaborateur dans l'espace (`staff-message`) | SMTP OVH de sa boîte | Prénom NOM <sa boîte>@legarec.fr | Dans sa boîte OVH |
| Réponse depuis la messagerie (hors application) | OVH | Sa boîte professionnelle | Dans sa boîte OVH |

- `recouvrement@legarec.fr` : **réception seule** (réponses aux relances), synchronisée par IMAP. Personne n'écrit depuis cette boîte.
- Chaque collaborateur a sa boîte professionnelle (`initiales@legarec.fr` ou adresse de fonction comme `administratif@`, `support@`) et répond depuis elle.
- OVH MX Plan : SMTP `ssl0.ovh.net` 465 SSL/TLS ; IMAP `ssl0.ovh.net` 993 (le serveur qu’utilise l’application, `OVH_MAIL_HOST` ; corrigé le 11/12/2026) ; quota d'environ 200 e-mails par heure et par boîte. Un mot de passe par boîte, chiffré côté API.
- Gestion des boîtes (création, mot de passe, redirections, réponse automatique, suppression depuis le 10/12/2026 : décision de l'utilisateur qui remplace celle de la question 28) depuis Paramètres techniques, par l'API OVHcloud limitée à `/email/domain/legarec.fr/*`.
- Suivi des ouvertures et des clics : coupé (question 225, à trancher). La décision du 25/11/2026 (question 84) le voulait pour les e-mails aux débiteurs et aux créanciers, les e-mails de compte (invitation, mot de passe, codes) partant d'un second domaine sans suivi ; depuis la décision du 27/11/2026 (question 217), ils partent de mail.legarec.fr avec la même clé que les relances, et Resend règle le suivi pour tout un domaine. Envois par OVH : jamais suivis.
- Signature des messages des collaborateurs : nom, rôle, e-mail, numéro 3CX (standard par défaut) suivi du poste s'il existe, adresse, site. Jamais de numéro de portable.

## Autres services
- **SMS** : SMS Partner (depuis le 07/12/2026, OVHcloud avant), à double sens ; envoi depuis un numéro court de SMS Partner, sans nom d'émetteur, pour recevoir les réponses (question 380) ; mention STOP (`{{> mention_sms}}`).
- **Téléphonie** : 3CX, à l'adresse saisie dans Paramètres techniques › Téléphonie (aucune adresse écrite dans le code), par l'API Call Control (question 71) : appels, files, qualification (codes PROMESSE, ECHEANCIER, RAPPEL, LITIGE, DEJA_PAYE, ABSENT, NON_REPONSE, FAUX_NUMERO). Poste du collaborateur dans son profil ; renvoi vers le mobile réglé dans 3CX.
- **Lettres recommandées et courriers** : MySendingBox. Deux comptes : test et production, choisis par variable d'environnement. Jamais de bascule implicite vers la production.
- **Paiement** : chèque et virement sur le compte dédié uniquement (RIB, référence du dossier). Aucun paiement en ligne.
- **Fichiers** : OVHcloud Object Storage (région Paris, décision du 26/11/2026) : `legarec-documents` (privé, URL présignées), `legarec-sauvegardes` (versioning). Une clé d'accès par bucket.
- **Antivirus** : ClamAV, sur le serveur ; tout fichier reçu reste en quarantaine jusqu'au résultat (question 87).
- **Données d'entreprise** : API publique Recherche d'entreprises (forme juridique d'un débiteur), en tâche de fond, sans clé ; corrigeable à la main (question 80).
- **Vérification des adresses e-mail** : Hunter.io (Email Verifier, `GET https://api.hunter.io/v2/email-verifier`, clé dans l'en-tête `X-API-KEY`), depuis le 13/12/2026. Sous-traitant au sens du RGPD : Hunter Web Services, Inc. (Delaware, États-Unis), serveurs en Belgique, clauses contractuelles types, historique des vérifications gardé 3 mois ; accord de sous-traitance : https://hunter.io/data-processing-agreement (signature et registre : question 453). Il reçoit l'**adresse seule**, jamais le nom du débiteur ni sa dette. Par le worker (file `checks`, 5 adresses par seconde au plus) : à la demande depuis la fiche (« Vérifier l'adresse »), pour chaque adresse nouvelle d'un dossier ouvert, et une fois pour les adresses existantes (Paramètres techniques). Une adresse dite invalide est écartée des envois automatiques comme après un rebond (question 226), jusqu'à ce qu'un collaborateur l'utilise quand même. Mode « Simulée » (réponse tirée de l'adresse, hors production ; rien de vérifié en production) ou « Production » ; nombre de vérifications par mois (100 par défaut, l'offre gratuite : 50 crédits, 0,5 crédit par vérification).
- **BODACC** : API ouverte de la DILA (opendatasoft, jeu `annonces-commerciales`), sans clé. Veille quotidienne des procédures collectives sans aucun SIREN envoyé (07/12/2026) ; depuis le 17/12/2026, lecture des annonces de chaque entreprise débitrice avec son **SIREN seul** (jamais un nom ni une dette, jamais un particulier ni un entrepreneur individuel), par le worker, à l'ouverture du dossier, chaque semaine tant qu'un dossier est ouvert et sur « Actualiser », un appel par seconde au plus ; réglage « BODACC » de Paramètres techniques, simulé hors production. Service public d'information légale, pas un sous-traitant.
- **Clés de ces services** : où les créer, avec quels droits, où les saisir : `docs/api.md`, « Clés et secrets ».
