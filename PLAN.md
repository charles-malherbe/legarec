# Plan de développement du front-end Legarec

Établi le 24/11/2026 à partir du kit v2.5. L'utilisateur a demandé d'enchaîner les lots sans attendre la validation de ce plan. Cocher chaque ligne quand elle est terminée selon `PROMPT-FRONT.md` (étape 2). La mission API est planifiée en fin de fichier.

## Conventions
- Branches `lot/<lettre>` empilées ; un commit par écran, une PR par lot. `main` est poussée une seule fois par l'utilisateur (kit).
- Écran = route + `features/<domaine>` + schéma `packages/contracts` + handler MSW + tests Vitest + parcours Playwright + axe.
- États communs à tous les écrans de liste : chargement (squelette), vide, aucun résultat, erreur avec « Réessayer », rôle sans accès, délégation, sombre, malvoyant. Ils ne sont pas répétés ci-dessous.
- Composants : tous par `packages/ui`. `SuggestionIA` n'a pas de fichier de maquette : il est tiré de Telephonie, Messagerie et Dossier.
- Versions figées : React 19.3.1, Vite 8.3.8, Mantine 9.8.2, TanStack Table 9.3.1, TanStack Query 5.108.4, React Router 8.5.2, FullCalendar 7.1.5, MSW 3.0.7, Zod 4.6.7, Vitest 5.1.1, Playwright 1.65.1, TypeScript 6.0.3 (questions 30 et 32).

## Lot 0 — Décisions
- [x] Annexe « Architecture » consignée (`docs/architecture.md`), décisions et questions manquantes ajoutées

## Lot A0 — Initialisation
- [x] Monorepo pnpm + Turborepo, TypeScript strict, ESLint, Prettier, `pnpm verifier`, GitHub Actions
- [x] `packages/tokens` : tokens.css, thèmes espace et public, polices locales
- [x] `packages/contracts` : schémas Zod, centimes, rôles, codes 3CX
- [x] `packages/platform` : téléphone, notifications, fichiers, liens
- [x] `packages/ui` : Icone, Bouton, Badge, Statut, Avatar, Champ, Interrupteur, Case, Reglage, Onglets, Carte, Tuile, Alerte, Progression, Indicateur, EtatListe, Pagination, Tableau, Toast, Confirm, PageHeader, Toolbar, PiedDePage, Sidebar, Topbar, SuggestionIA
- [x] Page de démonstration de la bibliothèque (`/bibliotheque`, développement seulement, axe fait) ; non comparée à `Bibliotheque-1440` (mise en page différente)

## Lot A — Socle de l'espace
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Coquille | — | Sidebar, Topbar, PageHeader | session, counts | — | bandeau délégation, tiroir < 1024, recherche cmdk, fin de session (28/30 min), connexion perdue | — |
| [x] Connexion | /connexion | PiedDePage | auth | — | login, code TOTP, clé WebAuthn, mot de passe oublié, réinitialisation, lien expiré, activation en 3 étapes, verrouillage 15 min, mauvais portail | 33 |
| [x] Erreur | /erreur-demo, * | PiedDePage | — | — | 403, 404, 500 | — |
| [x] Main | / | Toolbar, Indicateur | Main | — | par rôle : global (Directeur), équipe (Responsable), personnel (Gestionnaire), technique (Développeur) | tableau du Développeur absent de la maquette |

**État au 24/11/2026.** Coquille, Connexion, Erreur et Main écrits, testés (Vitest) ; axe sans violation et aucun défilement horizontal à 390, 768, 1024 et 1440 px (normal, malvoyant ; sombre à 1440). Écart visuel mesuré alors :
- Erreur : 0,2 % / 0,3 % / 0,6 % (1440 / 1024 / 390) ;
- Main : 7,3 % / 7,0 % / 12,5 % (décalages de quelques pixels, espace fine des montants, bouton « Aa » ajouté à la Topbar, bloc des créanciers) ;
- Connexion : 8,4 % / 10,9 % / 25,0 % (bloc « Démonstration », logo et badge PCI retirés, champs vides, saisie du code par cases au lieu du pavé).

## Lot B — Portefeuille
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Mandants | /creanciers | Tableau, EtatListe | Mandants | — | tri | — |
| [x] Mandant | /creanciers/:id | Onglets | Mandant | — | portefeuille, activité, reversements | — |
| [x] Dossiers | /debiteurs | Tableau, Pagination | Dossiers | relance groupée, passage en contentieux | onglets, sélection, sans gestionnaire | — |
| [x] Dossier | /debiteurs/:id | SuggestionIA, Statut | Dossier | paiement, chèque impayé, relance, code d'accès, demande RGPD, réponse au débiteur | lecture seule Directeur, synthèse IA (masquée si désactivée), factures, échanges, documents, preuves | 2, 11, 21 |

## Lot C — Recouvrement
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Relances | /relances | FullCalendar | Relances | — (Toast Annuler) | mois, semaine, agenda, plafonds et plages dépassés | 5 |
| [x] Echeanciers | /echeanciers | Tableau | Echeanciers | accord créancier, proposition, refus motivé | simulation, au-delà du seuil, dossiers du Directeur | — |
| [x] Contentieux | /contentieux | Tableau | Contentieux | étape de procédure | tableau, liste | 7 |

## Lot D — Communication
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Telephonie | /appels | Alerte, Toast, SuggestionIA | Telephonie | ajout ou remplacement de coordonnées | en appel, attente, transfert, post-appel 60 s, 3CX injoignable, composition prévisualisée, 8 qualifications, IA | 10 |
| [x] Messagerie | /e-mails | SuggestionIA | Messagerie | envoi | dossiers, filtre « Espace débiteur », brouillon IA, échec d'envoi OVH, quota | 4 |
| [x] Sms | /sms | — | Sms | envoi | conversations, « Non rattachés », STOP, compteur 160/70 | 24 |

## Lot E — Pilotage
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Notifications | /notifications | — | Notifications | — (Toast Annuler) | catégories, non lues | — |
| [x] Rapports | /rapports | @mantine/charts | Rapports | — | périodes, envois programmés | — |
| [x] Equipe | /equipe | Avatar | Equipe | désactivation, invitation | rôle unique refusé, poste 3CX | 27 |
| [x] Facturation | /facturation | — | Facturation | émission, contrat à signer | accès refusé, délégation | 6 |

## Lot F — Documents
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Documents | /documents | — | Documents | — | liste, grille, quittances | — |
| [x] Generer | /documents/rediger | — | Generer | envoi simple et groupé, LRAR | simple, groupé, généré | 7 |

## Lot G — Paramètres, compte, aide
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Reglages | /parametres | Reglage, Tuile, Carte | Reglages | secrets, invitations, désactivation | accueil, sections, accès refusé, barre d'enregistrement ; Relances, SMS, Données personnelles, Assistant IA ; section paiement en ligne retirée | 9, 12, 23 |
| [x] Boîtes e-mail OVH | /parametres/techniques/boites | Tableau | mailboxes | toutes les actions ; suppression avec saisie de l'adresse | recouvrement@ protégée, mot de passe affiché une fois, départ en 3 étapes | 28, 29 ; absent de la maquette |
| [x] Modele | /parametres/modeles/:id | — | Modele | soumission | contrôles refusés, alertes, aperçu | 7 |
| [x] Compte | /compte | — | Compte | déconnexion de sessions, retrait de délégation | 2FA TOTP et clé, densité, thèmes | 33 |
| [x] Aide | /aide | — | Aide | — | aucun résultat | — |
| [x] AideArticle | /aide/:slug | — | AideArticle | — | vote | — |

## Lot H — Portails externes
| Écran | Route | Composants propres | MSW | Confirm | États propres | Points ouverts |
|---|---|---|---|---|---|---|
| [x] Portail et Connexion partenaires | partenaires / et /connexion | PiedDePage | Portail | dépôt unique et groupé | cloisonnement par créancier testé | — |
| [x] Dépôt par fichier | partenaires /depot | Dropzone | import-report | création | lignes valides et en erreur | — |
| [x] Accord sur échéancier | partenaires /echeanciers/:id | — | plan | accord, refus | déjà répondu | absent de la maquette |
| [x] Accès à mon dossier | paiement /acces | Champ | access | — | SIREN invalide, 5 échecs, 10 échecs, code par SMS sur demande | absent |
| [x] Accès limité | paiement /acces-limite | Dropzone | access | envoi | aucune donnée sur la dette | absent |
| [x] Payer réorganisé | paiement /:id | Onglets, Dropzone | Payer | demandes guidées, message | accueil, messages, payer (virement, chèque), échéancier, quittances | 6 |
| [x] Mentions légales, Confidentialité, Cookies | /mentions-legales, /confidentialite, /cookies | PiedDePage | — | — | textes relus et validés par le cabinet ; valeurs entre crochets | — |

## Lot I — E-mails (apps/api)
- [x] Copie du kit et de staff-message, service de rendu, schémas Zod, tests et snapshots
- [x] Rédaction d'un message (fiche débiteur, E-mails), envoi OVH simulé par MSW

## Après les lots
- [x] Relectures maquette et sécurité, corrections (PR 12 et 13) ; les dernières corrections et les PR 14 et 15 n'ont pas été relues par un agent
- [x] Questions ouvertes du front-end tranchées dans la discussion, décisions dans `DECISIONS.md`
- [ ] `QUESTIONS.md` vide : **non atteint**. Au 05/12/2026, 39 questions attendent le cabinet, chacune avec son option par défaut en place (textes de SMS et d'e-mails, webhooks Resend, écrans masqués sans API, 3CX, PDF encore grisés…) ; les questions tranchées sont reportées dans `DECISIONS.md` (239, 240, 249, 270, 271, 272, 273, 274, 276, 285, 296, 297, 298 le 05/12/2026)
- [x] Réponses juridiques appliquées
- [x] Écart visuel de 3 % au plus, ou expliqué : **atteint par Erreur** (0,2 %) **et par Notifications à 1440 px** (0,7 %) contre la maquette avec les choix décidés (question 377). Les 24 autres écrans ont chacun leur ligne dans `docs/ecarts-visuels.md` (écart mesuré, cause, décision qui le justifie, 07/12/2026, `lot/ecarts-visuels`). Corrigés : Notifications (nombres des catégories, filet de la première ligne), fiche créancier (factures en tableau à 1440 px, en fiches quand la liste passe en fiches), Rédiger un courrier (« Générer et envoyer » sur la ligne des autres boutons)
- [x] GitHub Actions : `verifier` réussi sur les PR 16 à 18 (constaté le 25/11/2026)
- [ ] Téléchargements de PDF désactivés : ils dépendent de l'API (mission API, lots N, P, S et U). Vérifié le 04/12/2026 (lot I) : tous ceux qu'une route sert sont actifs ; restent grisés, sans route : facture du créancier pour le débiteur (question 271), PDF de Rapports (question 272), RIB en PDF (question 273), « Rapport créancier » de la fiche créancier (question 274)
- [ ] Reporté à la mission API : ~~dépôt des logos (`media.legarec.fr`)~~ (en ligne, constaté le 07/12/2026), valeurs entre crochets (Paramètres, variables du serveur, fiches créanciers, numéro SMS) : lots L et N
- [x] Mission API, relevé par la relecture sécurité (repris dans « Points à reprendre du front », en fin de fichier) :
  - [x] SIREN, IBAN et BIC des e-mails lus dans les Paramètres saisis par le Directeur, pas dans l'environnement ; aucun envoi tant qu'une valeur est entre crochets : fait (`emailConfigOf`, `FIRM_INCOMPLETE` sur les relances, messages, modèles et PDF ; vérifié le 04/12/2026)
  - [x] code d'accès retiré de tout message entrant avant stockage, affichage, IA ou journal ; jamais dans une file d'attente ; `Cache-Control: no-store` sur sa route : espace débiteur et `no-store` (lot O), e-mails et SMS reçus et accès limité (lot I, question 270) ; SMS rattaché à la main plus tard : repassé par la tâche `linked-sms-codes` (`lot/points-restants`, 07/12/2026 ; les e-mails ne se rattachent pas à la main)
  - [x] plafonds de contact appliqués par débiteur à tous les envois (fiche, groupé, SMS, e-mails, courriers), contacts réels compris : fait (lots Q, R et T, `CONTACT_CAP`)
  - [x] accès débiteur : limite réelle par adresse IP, alerte au gestionnaire lors d'un blocage : fait (lot O, `DEBTOR_ACCESS_BLOCKED`)
  - [x] invitation d'un collaborateur envoyée après la création de sa boîte : fait (lot R)
  - [x] score de risque : exclure les entrepreneurs individuels, d'après la forme juridique : aucun score n'est calculé (`risk: null` pour tous), rien ne s'affiche
- Les numéros de la colonne « Points ouverts » renvoient à d'anciennes questions, toutes tranchées.

# Plan de la mission API

Validé par le cabinet le 25/11/2026. Architecture, schéma, sécurité, clés et tests : `docs/api.md`. Décisions : `DECISIONS.md` (questions 65 à 111). Points à trancher ou à confirmer : `QUESTIONS.md`.

## Conventions de la mission API
- Une branche `lot/<lettre>` et une PR par lot, un commit par module ; le cabinet fusionne. Le code commence quand le lot J0 est fusionné.
- Accord du cabinet attendu après J (socle), M (argent) et P (portails), et avant Q (premiers envois réels possibles).
- Chaque écran hors maquette est montré au cabinet avant développement.
- Avant chaque PR : `pnpm verifier`, puis `relecteur-securite` et `testeur` sans point bloquant.
- Développement uniquement, jamais la production (secrets, conteneurs, journaux, base, Caddy), jamais Docker ni `pnpm deployer` ; `sudo` pour `apt-get install` seulement, annoncé avant chaque fois. `kits/`, `maquette/`, `.claude/settings.json` et `PROMPT-FRONT.md` ne se modifient pas.

## Lots de la mission API
Les 161 routes simulées se répartissent ainsi :

| Lot | Contenu | Routes reprises |
|---|---|---|
| [x] J0 | Documentation : décisions 65 à 111, points à confirmer, `PLAN.md`, `docs/`, `.claude/rules/api.md` | — |
| [x] J | Socle : services de développement, NestJS, Prisma, rôles et RLS, audit, erreurs, journaux masqués, OpenAPI, outbox, banc de tests, GitHub Actions (services PostgreSQL et Valkey, Node 26), corps de requêtes Zod manquants, en-tête `Idempotency-Key` dans `packages/platform/src/http.ts` | 0 |
| [x] K | Comptes : connexion, 2FA, sessions, invitations, délégations, support, premier Directeur par commande | 40 (`auth`, `account`, `members`, `delegations`, `support-tickets`) |
| [x] L | Portefeuille : paramètres et coffre, créanciers et mandats, débiteurs, dossiers, coordonnées, code d'accès, recherche, notifications. **Écrans** créancier et débiteur | 21 |
| [x] M | Argent : intérêts, paiements, échéanciers (promesses et litiges : avec les appels, T, et l'espace débiteur, O) | 6 |
| [ ] N | Documents : S3 (disque local en développement), antivirus, modèles, PDF, téléchargements, valeurs entre crochets, logos | 16 |
| [x] O | Espace débiteur : accès, messages, demandes, acceptation de l'échéancier | 14 |
| [ ] P | Portail partenaires : dépôts, imports, accords, messages, relevés | 13 |
| [ ] Q | Envois : plafonds, plages, scénarios, relances, Resend, courriers MySendingBox (test) | 7 |
| [ ] R | Boîtes OVH, IMAP et SMTP, e-mails, SMS | 21 |
| [x] S | Facturation, avoirs, reversements. **Écrans** avoir et validation (terminé le 05/12/2026 ; devis et contrats rouverts à la demande de l'utilisateur, question 299) | 2 |
| [ ] T | Téléphonie 3CX Call Control (fait, `lot/t-telephonie`), enregistrements (à faire) | 6 |
| [ ] U | Contentieux, rapports, équipe, tableaux de bord, score de risque | 8 |
| [ ] V | RGPD : registre, exports, anonymisation, purges | 3 |
| [ ] W | IA : couche compatible OpenAI, essai de qualité (OVHcloud), quatre fonctions | 3 |
| [x] X1 | Exploitation, première partie : Dockerfiles, compose, `infra/caddy/Caddyfile`, pgBackRest, Gatus, Loki, `bootstrap.sql` exécuté dans la base de l'application, sonde de santé du worker et délai d'arrêt de 90 secondes ; rien n'est déployé (`docs/deploiement.md`) | — |
| [ ] X | Exploitation, fin : bascule finale, ClamAV et Chromium (après N), n8n (conteneur fait, avec la reprise de l'ancien n8n du serveur, avec sa propre sortie vers Internet, webhooks réservés au cabinet ; comptes de service faits dans `lot/x-comptes-service` : création, renouvellement et révocation dans Paramètres techniques › Intégrations et API, jeton montré une fois, `GET /service/whoami` ; routes métier selon la question 395), purge à la demande après une restauration, tâches planifiées bloquées après une restauration, stockage chez OVHcloud au lieu de Scaleway (fait : variables `S3_*`, pgBackRest, Caddy, conteneur ClamAV, bucket des documents dans le code — `Storage` vers le disque ou le bucket, clés lues dans le coffre, contrôle Gatus sans clé ; le bucket reste éteint en production tant que l'API n'a pas de chemin vers lui, questions 205 et 206 ; jamais essayé contre un vrai bucket ; balayage des fichiers restés dans le stockage sans ligne en base : fait, tâche `sweep-files` de la nuit, disque et bucket, délai de 7 jours, 100 fichiers par nuit, refus au-delà de 20 fichiers, de 50 % ou si la base n'en détient aucun, suspendu après une restauration, commande `dist/sweep-files.js`, questions 230 et 231 ; alerte au Développeur faite, comme pour l'antivirus), écrans sans API masqués à la construction (fait : décision 194, réglage `VITE_FEATURES`, `lot/x8`, questions 233 à 238 ; chaque partie à rallumer avec son lot, Q, R ou T, puis le réglage à retirer) ; liste complète dans `docs/deploiement.md` | — |

**Bascule** : chaque lot ajoute ses préfixes à une liste `VITE_API` (développement) : MSW laisse passer ces routes vers l'API. La valeur par défaut bascule portail par portail : paiement après O, partenaires après P, espace après U. Chaque lot rejoue les mêmes requêtes contre MSW et contre l'API et valide les deux par le même schéma Zod. En mode mixte, un lien vers un écran non branché peut ne pas trouver le dossier (développement seulement). MSW reste pour les tests de composants.

**À fournir par le cabinet, jamais par Claude Code** : clés de test Resend et MySendingBox dans Paramètres techniques › Secrets et clés de l'espace de développement (Q ; plus de `.env` depuis le 07/12/2026), stockage S3 OVHcloud en option (N), voir `docs/api.md`, « Clés et secrets » ; compte SMS avec numéro virtuel (R) ; licence et identifiants 3CX (T) ; valeurs entre crochets (N) ; déploiement (X). Sans elles, les adaptateurs tournent en mode simulé.

## Lot J — Socle (état au 25/11/2026)
- [x] Services de développement sans root ni service système (`infra/dev/services.mjs`), lancement de l'API et du worker (`pnpm --filter @legarec/api dev`)
- [x] NestJS 12, Prisma 7, trois connexions PostgreSQL, 10 rôles sans connexion, RLS forcée ; 13 tables du socle (comptes, délégations, créanciers, débiteurs, dossiers, historique, numérotation, journal, boîte d'envoi et ses clés, webhooks, idempotence, décomptes des purges). Les autres tables arrivent avec leur lot
- [x] Règle d'accès obligatoire par route, matrice d'accès, origine exacte par portail, idempotence, erreurs uniformes, journaux sans donnée personnelle, journal et historique en ajout seul
- [x] Chiffrement AES-256-GCM avec version de clé, clés dérivées par usage ; boîte d'envoi, worker aux droits de l'auteur, tâches réservées en base (une seule exécution pour ce qui part vers quelqu'un), reprise des tâches perdues, purge quotidienne
- [x] OpenAPI et types des routes générés et vérifiés ; corps de toutes les requêtes des portails en Zod (`packages/contracts/src/requests.ts`), contrôlés aussi par les simulations ; clé d'idempotence envoyée par les portails
- [x] GitHub Actions : PostgreSQL 17, Valkey 8.1, Node 26, actions et images désignées par leur empreinte
- [x] Relectures `relecteur-securite` (deux fois) et `testeur` : points bloquants, importants et mineurs corrigés ; les protections retirées une à une (41 essais) font échouer un test, sauf une, doublée par une autre
- Aucune route des portails n'est encore branchée : les écrans restent sur les simulations.

## Lot K — Comptes (état au 25/11/2026)
- [x] Tables des comptes, rôle PostgreSQL de la connexion limité à un compte à la fois, fonctions pour agir sur le compte des autres ; 57 routes, matrice d'accès complète, vraies sessions essayées sur chaque route (compte désactivé, invité, portail fermé, second facteur manquant, autre portail, rôle changé)
- [x] Connexion, second facteur (application, clé de sécurité, codes de secours), sessions, « Rester connecté », nouveau navigateur signalé, mot de passe oublié, invitations, premier Directeur et liens par commande
- [x] Mon compte, équipe, délégations, support (Directeur prévenu dans l'application), questions au support, notifications du support
- [x] E-mails de compte du kit, préparés par le worker et simulés jusqu'au lot Q ; purges (sessions 48 heures, comptes désactivés 2 ans, notifications et questions 2 ans, durées techniques de la question 120)
- [x] Portails : étapes ajoutées à la connexion (second facteur exigé, trop de tentatives, blocage), session tenue ouverte par l'activité, `VITE_API` ; simulations et API rejouent les mêmes requêtes
- [x] Essai complet dans un navigateur contre l'API (connexion, second facteur, lien reçu, support, mauvais portail, blocage)
- [x] Relectures `relecteur-securite` et `testeur` : le point bloquant, les points importants et presque tous les mineurs corrigés ; 327 protections retirées une à une, 315 vues par un test, les 12 autres équivalentes ou doublées. Restent assumés : `attemptsLeft` peut trahir un compte dont le titulaire se connecte entre deux essais ; plus de cinq connexions justes au même instant en bloquent une partie
- [x] Seconde relecture sécurité, demandée par le cabinet : aucun point bloquant ; 2 importants et les mineurs corrigés, avec leurs tests (session relue au moment d'agir, changement de personne dans les portails, ordre des verrous, conservation, Directeur prévenu, déconnexion non reçue)
- Reporté, avec son lot : second facteur et session du débiteur (O), commande de remplacement du Directeur (X, question 124 ; comptes de service faits le 07/12/2026), réauthentification avant une action sensible (L, question 122 : fenêtre montrée avant développement), SMS au Directeur (R, question 113), envoi réel (Q), invitation d'un collaborateur après sa boîte (R), bascule de l'espace (après U).

## Lot L — Portefeuille (état au 25/11/2026)
- [x] Coffre (clés des services, clés internes renouvelables), paramètres du cabinet et techniques, e-mails qui lisent ces paramètres
- [x] Créanciers, mandats et avenants, compte de reversement ; dossiers, factures, coordonnées ; codes d'accès ; recherche, barre du haut, notifications de dossier
- [x] Écrans « Nouveau créancier » et « Nouveau débiteur » (propositions 1 et 2), fenêtre de réauthentification (proposition 3, accord du cabinet)
- [x] Mêmes requêtes rejouées contre les simulations et contre l'API ; matrice d'accès de toutes les routes ; essai complet dans un navigateur contre l'API
- [x] Deux relectures `relecteur-securite` : la première (lot L et corrections tardives du lot K), 2 points bloquants, 5 importants et 12 mineurs ; la seconde (corrections), aucun bloquant, 1 important et 9 mineurs ; tout ce qui relève du lot est corrigé, avec ses tests
- Reporté, avec son lot : dépôt de la convention signée (N), forme juridique par l'API Recherche d'entreprises en tâche de fond (U, avec le score ; d'ici là, saisie à la main), rechiffrement des données sous `VAULT_MASTER_KEY` (X), recherche bornée quand le volume montera (U), envoi du code d'accès (N, O, Q, R)

## Lot M — Argent (état au 26/11/2026)
- [x] Tables `interest_rates`, `payments`, `payment_allocations` (ajout seul, somme vérifiée par PostgreSQL), `receipts`, `payment_plans`, `plan_approvals`, `installments` ; `cases.formal_notice_on`
- [x] Intérêts et imputation en fonctions pures, essayées par `fast-check` ; paiement, encaissement, rapprochement, impayé, quittance numérotée
- [x] Échéanciers : simulation, demande au solde confirmé, validation du Responsable, notification, états des échéances ; taux d'intérêt saisis dans Paramètres (hors maquette, question 146)
- [x] Matrice d'accès, parité simulations et API, tests métier
- Reporté : promesses (lot T, résultat d'appel), litiges (lots O et R), relance d'un échéancier (Q), accord du créancier (P), acceptation du débiteur (O), PDF de la quittance (N)

## Lot N — Documents (état au 26/11/2026)
- [x] Stockage sur disque (volume en production), dépôt avec contrôle du type réel, antivirus en tâche de fond (simulé en développement), liste, téléchargement sous un nom neutre, partage au créancier
- [x] Modèles : catalogue partagé avec la simulation, import contrôlé, soumission, validation, restauration, annulation rattrapable (8 routes) ; relecture sécurité : commentaires porteurs de balises refusés et retirés de l'aperçu, rapport limité à 30 points, contrôle sans coût quadratique, audit avec la version, refus métier en 409. Reportés : aperçu produit par Handlebars lui-même, rattrapage qui garde l'état « restauré », code `LG422` propre (au lieu de 22023)
- [x] PDF par Playwright sans JavaScript ni réseau, valeurs entre crochets (`FIRM_INCOMPLETE`), quittance PDF écrite par le worker
- [x] Courriers PDF (avec les envois, Q), logos (`media.legarec.fr`, en ligne : constaté le 07/12/2026), essai d'un modèle (Q)
- [x] « Aperçu PDF » d'un modèle (`POST /staff/templates/:id/preview`, PDF écrit par le worker sur un exemple de l'aperçu, table `template_previews`) et « Historique » d'un document (`GET /staff/documents/:id/history`, faits du document, envois et téléchargements journalisés, filtrés par les droits du rôle) (`lot/n-apercu`, 04/12/2026). SMS et factures : `NOT_AVAILABLE` jusqu'au lot R et à une mise en page de facture
- [x] Relecture `relecteur-securite` : aucun bloquant ; corrigés : empreinte d'idempotence d'un fichier, rattachement par numéro court, objets compressés des PDF, contenu des DOCX, partage par une fonction SQL, clé de stockage retirée aux rôles externes, téléchargement hors de ses dossiers journalisé, avertissement sur le code d'accès
- Reporté : bucket OVHcloud (X), conteneur ClamAV (X), envoi d'un document (Q), composition des courriers (Q), purge des fichiers sans ligne (fait au lot X : tâche `sweep-files`, `docs/api.md`, « Conservation »), corps lus avant la session sur l'import (limite Caddy, X), tests de cloisonnement des documents pour les rôles externes (O, P), boutons d'action masqués au Directeur dans Documents (contrat sans `canAct`)

## Lot O — Espace débiteur (état au 26/11/2026)
- [x] Connexion par identifiant et code, compteurs et blocage, levée par la régénération, sessions, lecture des dossiers et du solde (4 routes) ; relecture sécurité : connexion en une seule fonction SQL sur une empreinte du code, même travail pour un identifiant inconnu, blocage rattaché au débiteur même avant l'annonce, dixième essai juste sans blocage, échecs espacés comptés, Responsable prévenu sans gestionnaire, purge des sessions, compteurs des débiteurs protégés des autres fonctions, audit
- [x] Messages du portail, pièces du débiteur (analysées, invisibles de l'équipe avant leur message), demandes guidées, réponse de l'équipe, code d'accès retiré du texte reçu (6 routes)
- [x] Compléments de la relecture : compteur aussi par débiteur (10 échecs au total sur ses identifiants, réponse de l'identifiant tapé, question 177), fenêtre glissante de la limite par réseau, alerte au-delà de 200 échecs par heure (Directeur et Développeur dans l'application, une par épisode, réseaux d’au moins 3 échecs suspendus 15 minutes, question 176 ; SMS au lot R), notification « accès bloqué » lisible dans la liste
- [x] Accès limité, liens des courriers, code par SMS (mis en file, envoi au lot R), bascule du portail paiement en développement (4 routes)
- [x] Acceptation de l'échéancier par le débiteur : PDF de la proposition écrit par le worker, « Accepter cet échéancier » avec confirmation et case « J’ai lu », date, adresse IP et empreinte du PDF gardées ; téléchargement de l'échéancier et des quittances (28/11/2026, écran hors maquette montré dans la démo)

## Lot P — Portail des créanciers (état au 26/11/2026)
- [x] Tableau de bord, dossiers, accord sur un échéancier long (4 routes)
- [x] Dépôt d'une créance (dossier sans gestionnaire, fonction SQL), pièces du créancier analysées (2 routes)
- [x] Question 155 : le dépôt attend le Directeur ou le Responsable (onglet « Dépôts à valider » de Débiteurs, alerte du tableau de bord), qui ouvre le dossier ou refuse avec un motif ; 3 routes, table `claim_deposits` purgée 30 jours après la décision
- [x] Imports CSV et Excel (rapport ligne par ligne, confirmation) (2 routes)
- [x] Relecture sécurité : dépôt sans fuite de l'existence d'un SIREN, nom donné gardé sur le dossier et vérifié par l'équipe, nom d'un débiteur nommé par un créancier remplacé par celui de l'équipe, pièces rattachées sous verrou, politiques limitées au créancier, limite de 500 dépôts par jour. Reportés : doublons probables des particuliers, `note_contact` des coordonnées déposées, notification du Responsable, purge des pièces sans dossier (X), même règle de mandat en vigueur pour l'équipe
- [x] Documents (`GET /partner/portal/documents`) : documents partagés par l'équipe sur les dossiers du créancier, sans téléchargement (questions 197 à 199)
- [x] Téléchargement des documents partagés (`GET /partner/portal/documents/:id/file`, `app.partner_file`) et relevé CSV d'une période (`GET /partner/portal/statement`), bouton « CSV » de Reversements, texte de « Relevés et rapports » (questions 197 et 199, `lot/p-releves`)
- [x] Relevé de reversement en PDF (`lot/p-portail`, question 258) : le reversement ligne par ligne (commission HT, TVA, facture, avoirs rendus) puis le relevé de sa période ; portail (Reversements) et espace (Facturation › Reversements), `app.remittance_statement`, `releve-reversement-AAAA-MM-JJ.pdf`, `REMITTANCE_STATEMENT_DOWNLOADED`
- [x] Rapports mensuels (`lot/p-rapports`, question 259) : « Rapports mensuels » de « Relevés et rapports », 12 derniers mois en PDF ou CSV, disponibles le jour de reporting du mandat (`GET /partner/portal/reports`, `app.creditor_reporting`) ; pas d'envoi par e-mail (données de débiteurs, aucun texte validé)
- [x] Portail sans messagerie (question 162) : onglet « Messages », sa page, ses routes simulées et le badge déjà retirés, aide qui renvoie à recouvrement@ et au téléphone
- [x] Convention de mandat signée (question 198, `feat/convention-mandat`) : PDF déposé ou remplacé sur la fiche créancier par le Directeur ou le Responsable (confirmation, type réel, ClamAV, table `creditor_agreements`), affiché et téléchargeable dans « Relevés et rapports » du portail ; audit du dépôt et des téléchargements (question 292)
- [ ] Avis mensuel par e-mail « rapport disponible » (question 259), si le cabinet en valide le texte
- [x] Onglet « Demandes » (`lot/demandes-creancier`, proposition 14, question 261, 07/12/2026) : les demandes du cabinet sur ses dossiers, en attente puis répondues ; réponse avec jusqu'à 10 pièces jointes, après confirmation ; avis par e-mail sans contenu (3 routes, tables `creditor_requests` et `creditor_request_attachments`, migration `20261207230000_creditor_requests`) ; pas une messagerie (question 162)

## Lot R — Messagerie (état au 04/12/2026)
- [x] Boîtes OVH (`mailboxes`, 9 routes, `lot/r-messagerie`) : tables `mailboxes`, `mailbox_redirections`, `mailbox_auto_replies` écrites par des fonctions qui revérifient qui agit ; mot de passe tiré par l'API, montré une fois, chiffré sous `MAILBOX_SECRETS_KEY` ; recouvrement@ protégée ; aucune suppression ; appels signés à OVH limités à `/email/domain/legarec.fr/*`, faits par le worker, simulés sauf `OVH_ENV=production` ; invitation d'un collaborateur quand sa boîte existe ; matrice d'accès, parité simulations et API
- [x] Place occupée lue chez OVH et boîtes déjà créées (`lot/r-boites-ovh`, question 239) : tâche de nuit `mailbox-census`, `app.record_ovh_mailbox()`, boîtes inconnues inscrites « Mot de passe à mettre à jour », invitation du titulaire au premier mot de passe
- [x] Renouvellement de `MAILBOX_SECRETS_KEY` (`lot/r-cle-boites`) : « Renouveler » de Secrets, mots de passe des boîtes rechiffrés par le worker (`reseal-mailbox-passwords`, puis chaque nuit), anciennes clés gardées
- [x] E-mails des collaborateurs (`emails`, 8 routes, `lot/r-emails`) : tables `conversations`, `exchanges`, `email_drafts`, `message_templates` ; relève IMAP toutes les 5 minutes (file `imap`), rattachement au dossier par l’adresse du contact ; envoi par le SMTP OVH de la boîte de l’auteur (file `staff-email`), copie dans « Éléments envoyés », quota de 180 par heure et par boîte, jamais Resend ; simulé sauf `OVH_ENV=production` ; matrice d’accès, parité simulations et API
- [x] E-mails : relevé de compte joint (question 240, lot S), plafonds de contact et messages de l’espace débiteur dans E-mails (question 241), transfert à un collègue (`lot/r-transfert`, question 291) ; restent les suggestions de l’IA (lot W)
- [x] SMS OVH (`sms`, 4 routes, `lot/r-sms`) : canal `SMS` de `conversations` et `exchanges`, table `phone_opt_outs` (STOP) ; relève du compte SMS toutes les 5 minutes (file `sms`), rattachement au dossier par le téléphone du contact, sinon par le Responsable ; réponses par le worker (file `sms`, une seule fois) ; simulé sauf `OVH_ENV=production` ; matrice d’accès, parité simulations et API. Restent : levée d’un STOP
- [x] Plafonds de contact des messages de l’équipe (`lot/r-plafonds`, question 241) : SMS et e-mails des collaborateurs comptés dans le plafond de leur canal avec les relances, réponse de moins de 7 jours exemptée, refus 409 `CONTACT_CAP` annulant toute la requête, dérogation motivée du Responsable ou du Directeur sur ses dossiers (« Déroger au plafond » dans SMS et E-mails)
- [x] Avis au débiteur après une réponse dans son espace (`lot/r-avis-reponse`, question 241) : e-mail validé « Nouveau message » (`PORTAL_NOTICE` dans `sendings`), un par dossier sur 24 heures, hors plafond de contacts, entreprises par e-mail ; particuliers par SMS (`lot/r-avis-sms`, tâche `portal-notice-sms`, question 256, texte à valider : question 260)
- [x] Messages de l’espace débiteur dans E-mails (`lot/r-espace-debiteur`, question 241) : un fil par dossier ouvert où le débiteur a écrit, dans `GET /staff/emails`, avec les e-mails ; lu et répondu par les routes des e-mails, la réponse va dans l’espace débiteur (ni e-mail, ni relevé, ni plafond) ; ni archivé ni reclassé
- [x] Messages sans code d’accès dans E-mails (`lot/r-non-verifies`) : Responsable seul, fils non vérifiés sans dossier, réponse par e-mail de sa boîte à l’adresse laissée (« Votre message à Legarec »)
- [x] Levée d’un STOP SMS (`lot/r-levee-stop`) : « Lever le STOP » de l’écran SMS, Responsable (ou Directeur sur ses dossiers) après confirmation que le débiteur l’a demandé, `POST /staff/sms/:id/stop-lift`, `app.lift_sms_stop()`, audit `SMS_STOP_LIFTED` ; un nouveau STOP arrête de nouveau le numéro (question 264)
- [x] Accusés de réception des SMS (`lot/r-accuses-sms`) : relus à chaque relève par l’API signée d’OVH (`outgoing`), « distribué » (`delivered_at`) ou « non distribué » (`UNDELIVERED`), 3 jours au plus ; taux « Distribués » sur les SMS dont le sort est connu
- [x] Alertes SMS du Directeur (`lot/r-alertes-sms`, questions 113 et 114) : « Mobile (alertes SMS) » de Mon compte (Directeur seul, `alertPhone` de `/staff/account`), tâche planifiée `director-alerts` (file `sms`, chaque minute) : dépannages d’un compte par quelqu’un d’autre et alerte d’échecs en masse au portail de paiement, un SMS pour toutes, texte de la question 247
- [x] Code d’accès par SMS (`lot/r-code-sms`) : tâche `access-code-sms` (file `sms`, une seule fois), code relu chiffré par le worker (`app.access_code_sms`), mobile vérifié le plus récent des dossiers annoncés et ouverts, jamais un numéro en STOP, texte de la question 246 ; aucun échange ni historique ne garde le code

## Points à reprendre du front

| Point | Lot |
|---|---|
| Téléchargements désactivés : RIB, échéancier, quittances, factures (paiement) ; relevés PDF et CSV, documents (partenaires) ; documents, aperçu de modèle, rapports (espace) : URL présignée de 5 minutes, nom de fichier neutre : faits, sauf factures et RIB du portail paiement (questions 271 et 273), PDF de Rapports et « Rapport créancier » (questions 272 et 274), sans route | N, P, S, U |
| Logos : `media.legarec.fr/marque/` et `e-mails/v1/`, déposés par le cabinet ; le kit cite 8 logos officiels, l'écran Kit média en liste 4 : fait, en ligne (constaté le 07/12/2026 : les 2 logos des e-mails, les 12 PNG du kit et son ZIP répondent ; l'écran Kit média liste 3 logos en 4 versions) | N |
| Valeurs entre crochets, toutes lues dans Paramètres : SIREN, TVA, IBAN, BIC, titulaire, banque, ordre et adresse des chèques, adresse du cabinet, capital et RCS, forme juridique, directeur de la publication, hébergeur, taux des pénalités, numéro SMS, adresse du créancier (sa fiche), fournisseur IA, transferts. Tant qu'un crochet subsiste dans un rendu : envoi refusé (`FIRM_INCOMPLETE`) | L, N |
| E-mails : `readEmailConfig` lit les Paramètres et non plus l'environnement : fait (`emailConfigOf`) | L |
| Code d'accès retiré de tout message entrant ; copie masquée des courriers pour le créancier et les lecteurs sans droit d'agir : **sans cela, un créancier verrait le code qui ouvre les dossiers de tous les créanciers du débiteur** : fait (espace débiteur et copie du créancier, lots N et O ; e-mails, SMS et accès limité, lot I) | N, O, R |
| Plafonds sur tous les envois (fiche, groupé, SMS, e-mails, courriers, appels) et fenêtre de dérogation motivée : fait (lots Q, R, T) | Q |
| Blocage d'un accès : notification au gestionnaire, historique : fait | O |
| Invitation d'un collaborateur : le texte annonce l'attente de sa boîte (K) ; l'envoi part avec la création de la boîte : fait | R |
| « Accepter cet échéancier » ; textes « signature électronique » (Échéanciers, Facturation, Rédiger, modèles, aide) : faits le 06/12/2026 (`lot/textes-signature` : Échéanciers, fiche d'appel, Rédiger, modèles de contrat, modèle « Proposition d'échéancier », aide) ; reste la donnée simulée de Documents | O, S |
| Premier courrier : seul un courrier postal compte (fiche, Rédiger, aide, scénarios) : fait (seul le recommandé ; courrier simple refusé avant lui ; étapes des scénarios à revoir, question 216) | Q |
| Forme juridique affichée et corrigeable ; score absent si inconnue, entrepreneur individuel ou particulier | L, U |
| **Valeurs de démonstration figées dans 18 fichiers** : « novembre », « décembre », « 2026 », « ▲ 3 pts », « 8 % HT », 134 070 € d'honoraires, listes de gestionnaires et d'avocats, dates de décembre 2026 dans `letterSchedule` et le simulateur : fait le 06/12/2026 (`lot/valeurs-figees` : SMS, Échéanciers, Débiteurs, tableau de bord, Relances, Facturation, fiche d'appel, Rédiger, Reversements du portail créancier) ; restent les montants d'exemple du modèle de commission et des modèles, jamais émis tels quels | L à U |
| Fiche débiteur : la relance envoie un destinataire libre et des libellés ; devient un contact du dossier et des codes : fait pour l'e-mail (lot Q, question 211) | Q |
| Appel entrant lu une seule fois : interrogation toutes les 5 secondes : fait (`INCOMING_POLL_MS`, page au premier plan seulement) | T |
| Échec d'envoi et quota par boîte : compteur dans Valkey, plus en mémoire : fait, compté en base (`app.queue_staff_email`) | R |
| Écran Secrets : liste de noms attendus, « Renouveler » qui demande la nouvelle valeur, « Révoquer » masqué pour les clés internes, `SESSION_SIGNING_KEY` retirée, « Environnement » réel (108 à 110) : fait (lot L) | L |
| Appels : « Transcription en direct » devient une transcription proposée après l'appel (question 72) : fait pour l'écran (la proposition elle-même vient avec le lot W) | W |
| Tableau des permissions : « Valider un échéancier, une remise ou un abandon de créance », « Ses dossiers » pour le Directeur (question 86) ; « Validations » : accord du créancier après celui du Responsable : fait (lot F1) | M |
| Portail paiement : mêmes règles que les deux autres au changement de personne (`key`, autres onglets, déconnexion non reçue) : fait (lot I), et « Quitter » revient bien à la page d'accès | O |
| Caddy masque les jetons des liens de réinitialisation et d'invitation dans ses journaux (`docs/api.md`) : fait, aucun chemin n'est journalisé, vérifié à chaque changement par GitHub Actions (`infra/ci/smoke.sh`) | X1 |
| Remplaçant : notifications neutres à envoyer avec celles des dossiers (texte de Mon compte déjà ajusté) : fait (`lot/remplacant-notifications`, question 304 : toute notification d'un dossier, une seule non lue à la fois) | L |
| Cloche de la barre du haut : notifications encore simulées (`/shell`), page Notifications déjà réelle : fait (lot L), la cloche lit les notifications par `/shell` | L |
| Tableau de bord : `queryFn` absente de la requête `shell` (erreur dans la console) ; Paramètres : « Annuler » actif pendant l'enregistrement : faits (lot L) | L, U |
| Données personnelles : durées modifiables et anonymisation désactivable à l'écran, alors qu'elles sont fixées : fait (lot I, valeurs affichées et interrupteur verrouillé) ; page Confidentialité à compléter (durées, suivi des e-mails avant de l'activer) | Q, V |
| Synchronisation d'un contact avec l'annuaire 3CX (`HANDOFF.md`) : annuaire commun à toute l'équipe, écart à signaler avant développement | T |

## Risques et limites

- Claude Code ne peut ni lancer Docker ni lire le `.env` : images validées par GitHub Actions seulement, services réels vérifiés par le cabinet avec une liste de recette fournie à chaque lot. OVH et 3CX n'ont pas de mode test trouvé : leur première vraie connexion se fait en production, par le cabinet.
- Perte de `VAULT_MASTER_KEY` : mots de passe de boîtes, codes d'accès, double authentification et clés des services sont à refaire, les IBAN des créanciers à ressaisir, les transcriptions perdues.
- Mémoire du VPS (11,7 Go, 7,5 libres) : ClamAV environ 1,2 Go, modèle local 3 à 4 Go, plus la production. L'essai du lot W le mesure avant tout choix.
- Points juridiques confirmés par le cabinet, juriste (79, 85, 98) ; suivi des e-mails tranché (84). Risque accepté : relances du kit sans rappel du premier courrier.
- Numéro virtuel OVH : si les liens y sont refusés, la question 70 se rouvre.
- Code d'accès court (331 776 combinaisons) : d'où limites, blocage, réponses identiques et exclusion des mots courants. Coordonnées fournies par les créanciers : le code ne part que vers une coordonnée confirmée (question 112).
- Pouvoirs du Développeur sur le compte du Directeur : support complet choisi par le cabinet, Directeur prévenu dans l'application (lot K) et par SMS (lot R) (question 113).
- Les PR sont volumineuses (K, L, R) : un commit par module pour faciliter la relecture.

## Vérification

1. `node infra/dev/services.mjs start` : paquets Debian téléchargés, vérifiés par apt et extraits dans un dossier privé, sans `sudo` ni service, car les ports 5432 et 6379 de la machine sont déjà pris ; les tests refusent ces deux ports.
2. `pnpm verifier` : types, lint, tests unitaires, base réelle, matrice d'accès, contrats, dérive de schéma.
3. `pnpm e2e` contre l'API pour les portails basculés, axe, quatre largeurs ; `/comparer` sur les écrans modifiés.
4. Recette de cloisonnement : deux créanciers, deux gestionnaires, deux débiteurs ; aucune donnée croisée à l'écran, dans l'API ni en SQL.
5. `relecteur-securite` sans point bloquant avant chaque PR.

## Lot U — Pilotage (état au 26/11/2026)
- [x] Tableau de bord de l'espace sur l'API (encours, recouvré, balance âgée, créanciers, débiteurs, fil, priorités marquées par personne), objectifs facultatifs
- [x] Contentieux en suivi minimal (question 163) : passage avec l'accord du créancier en case cochée, étape, juridiction et intervenant, clôture avec son issue, compteur du menu ; écran Contentieux et simulations refaits sur ce suivi ; fiche supprimée avec l'anonymisation du dossier
- [x] Rapports sur l'API (`GET /staff/reports`, `PUT /staff/reports/scheduled/:id`) : recouvré, confié, taux, DSO, irrécouvrable, issue des dossiers clos, résultats par gestionnaire, calculés sur les dossiers que chacun lit ; ni appels, ni promesses, ni honoraires, ni rapport programmé (questions 200 à 203)
- [x] Équipe sur l'API (`GET /staff/team`) : portefeuille suivi et encaissé par gestionnaire ; l'écran dit « Téléphonie non connectée » et ne montre ni présence, ni appels, ni promesses (question 204)
- [x] Exports CSV des listes (`lot/exports`, 04/12/2026) : tableau de bord (`GET /staff/dashboard/export`), Débiteurs (`POST /staff/cases/export`, la recherche dans le corps), Rapports (`GET /staff/reports/export`), Équipe (`GET /staff/team/export`) ; chacun reprend la requête de sa liste, donc les droits et le cloisonnement de PostgreSQL (le Développeur n'exporte aucun dossier, l'Équipe reste au Directeur et au Responsable) ; fichier produit par l'API (`packages/contracts/src/exports.ts`, partagé avec les simulations), nom neutre, journalisé dans l'audit
- [x] Honoraires dans les rapports (`lot/u-honoraires`, 04/12/2026) : montant facturé net des avoirs (`app.report_fees`), au Directeur et au Responsable délégué, dans l'écran et l'export (question 252)
- [x] Rapports programmés (`lot/u-rapports-programmes`, 04/12/2026) : fréquence et destinataires réglés par le Directeur et le Responsable, collaborateurs seulement ; horloge du worker, un e-mail par destinataire avec ses propres chiffres et le CSV de l'écran (Resend, simulé sans clé hors production ; question 253)
- [x] Équipe, promesses et objectifs (`lot/u-equipe`, 04/12/2026) : promesses des fiches d'appel et échéanciers demandés, par gestionnaire, taux tenu sur 30 jours, objectif mensuel d'encaissements ; écran et export (question 254)
- [ ] Équipe : présence, appels passés, joignabilité, objectif d'appels et durées (lecture de 3CX par Call Control, questions 243 et 254 : le fournisseur simulé ne les expose pas) ; score de risque

## Lot V — RGPD (état au 26/11/2026)
- [x] Registre des demandes, réponse motivée, export des données d'un débiteur (journalisé)
- [x] Purges planifiées des tables de la nuit (imports non confirmés, messages sans code, marques du tableau de bord, registre RGPD)
- [x] Anonymisation à la demande d'un débiteur (API, questions 168 et 169), purge des dossiers 5 ans après clôture et de leurs fichiers
- [x] Question 169, réponse du 26/11/2026 : l'historique d'un dossier anonymisé est gardé sans noms (`app.forget_case`, migration `20261127050000_anonymized_history`)
- [x] Purge à 10 ans (fin de l'année de la pièce) des pièces comptables : lots de reversements, factures et avoirs, paiements et imputations, quittances et leurs PDF, documents comptables d'un dossier anonymisé ; registre RGPD à partir de la clôture (question 175)
- [x] `litigation_files` dans `app.forget_case()` (migration `20261127010000_litigation_retention`)
- [x] Écran de l'effacement à la demande (pas d'état dans la maquette) : bouton « Effacer » du registre (Paramètres › RGPD), récapitulatif et `Confirm` ; placement et libellés à valider (question 248)

## Lot S — Facturation et reversements (terminé le 05/12/2026)
- [x] API des reversements : calcul unique en SQL, validation avec valeurs attendues, créancier retenu avec motif, factures de commission, « marquer comme versés »
- [x] Écran « Reversements » (`/facturation/reversements`) : lot à valider, créancier retenu avec motif, validation, virements à faire, « Marquer comme versés »
- [x] Avoirs `AV-AAAA-NNNN` (API et écran Facturation) : bouton « Avoir » sur chaque facture émise, onglet « Avoirs », type « Avoir » dans « + Créer depuis un modèle », brouillons, statuts dérivés « Avoir partiel » et « Annulée par avoir », avoir rendu au prochain reversement (questions 170 à 174)
- [x] Question 172 : un brouillon d'avoir est à son auteur seul (politique `definer_own` de `credit_note_drafts`), qui seul le lit, le modifie, le supprime ou émet l'avoir
- [x] Écran Facturation sur l'API (`GET` et `POST /staff/billing`) : factures de commission réelles, statuts déduits, prochain numéro, chiffres calculés ; création depuis un modèle refusée (409 `NOT_AVAILABLE`), devis et contrats vides (questions 195 et 196)
- [x] Factures saisies à la main (question 298, `lot/s-factures-main`, migration `20261206130000_manual_invoices`) : modèles frais et forfait de « + Créer depuis un modèle › Facture », brouillon sans numéro à son auteur seul, émission confirmée `FA-` à 30 jours, immuable (avoir), « Marquer réglée » (date, chèque ou virement), statuts « Réglée » et « En retard »
- [x] Devis et contrats (question 299, option « Signature notée à la main », `lot/s-devis-contrats`, migration `20261206140000_quotes_contracts`) : rouverts à la demande de l'utilisateur après les questions 196 et 298 ; « + Créer depuis un modèle › Devis » (créancier ou prospect saisi) et « › Contrat » (créancier), brouillon de son auteur, émission confirmée (`DE-`, `CT-`), réponse notée à la main une fois (« Marquer accepté », « Marquer refusé », « Marquer signé »), statuts déduits et chiffres « Devis en attente » et « Contrats » de l'en-tête ; aucune signature électronique
- [x] PDF et « Envoyer » des devis et contrats (question 300 ; gabarit `commercial.hbs` à part de celui des factures)
- [x] PDF de la facture et de l'avoir (`lot/s-pdf-factures`, migration `20261205010000_billing_pdfs`) : bouton « PDF » des onglets Factures et Avoirs, écrit par le worker (gabarit `billing.hbs`), mêmes droits que la facturation, fichier `facture-FA-…pdf` ou `avoir-AV-…pdf`, téléchargement au journal d'audit, mentions des réglages du cabinet (question 249)
- [x] Relevés PDF des créanciers (`lot/s-releves-pdf`, migration `20261205103000_statement_pdfs`) : bouton « PDF » des reversements du portail et des créanciers d'un lot dans Facturation › Reversements, mêmes lignes que le CSV (question 197), servi une fois puis effacé, téléchargement au journal d'audit
- [x] Relevé de compte joint aux e-mails des collaborateurs (`lot/s-releve-email`, migration `20261205110000_email_statement`, question 240) : la case « Joindre le relevé de compte » de la messagerie joint le PDF du dossier, écrit au départ du message
- [x] Envoi d'une facture ou d'un avoir au créancier (`lot/s-envoi-avoir`, migration `20261205123000_billing_email`, V3) : bouton « Envoyer » de Facturation, message depuis la boîte OVH du collaborateur à un contact du créancier, PDF joint au départ
- [x] « Préparer l'avoir » depuis Reversements, détail des encaissements par créancier, PDF des factures et avoirs dans l'espace créancier (`lot/s-avoir-reversements`, migration `20261206100000_remittance_details`) : bouton « Préparer l’avoir » sur chaque créancier versé d'un lot validé (« Virements à faire », « Versés »), qui ouvre Facturation sur l'avoir de sa facture de commission, motif « Correction du reversement du … (paiements jusqu’au …) », brouillons et émission des avoirs existants (rien d'écrit avant « Enregistrer le brouillon » ou « Émettre l’avoir », confirmé avec récapitulatif) ; bouton « Détail » (colonne Encaissements) dans le lot à valider et les lots validés, chaque paiement et les frais d'ouverture (question 156) ; rubrique Reversements du portail, « Factures et avoirs » avec un PDF par document, par la tâche `billing-pdf` de Facturation
- [x] Reprises (chèque impayé après reversement, solde négatif d'un lot) : question 297 (remplace la réponse « aucune pour l'instant » de la question 157) ; un solde négatif est « sous le seuil » et reporté ; l'avoir de la commission se prépare depuis la reprise (R6)
- [x] Envoi des relevés avec la facture au créancier quand les virements sont marqués versés (e-mail `remittance-invoice` du kit)

## Lot Q — Envois (état au 27/11/2026)
- [x] Agenda des relances sur l'API : planifier, déplacer, marquer faite, supprimer ; plafonds tous créanciers confondus, plages et jours fériés
- [x] Question 160 : plages horaires réglables jour par jour dans Paramètres › Relances (appels ; e-mails et SMS), lues par l'API et les simulations (`contactHours`)
- [x] Table `sendings` (migration `20261127100000_sendings`) : une ligne par envoi, écrite avec la requête, sans adresse ni texte d'e-mail ; plafonds comptés par débiteur tous créanciers confondus sous verrou (`app.sent_contacts`) ; clé du fournisseur lue par le worker seul (`app.service_key`) ; lignes supprimées à l'anonymisation du dossier
- [x] Relance par e-mail depuis un dossier (`POST /staff/cases/:id/reminders`) : relances du kit (`reminder-1` à `reminder-3`) vers une adresse du dossier ; refus motivé (409) : plafond, plages et jours fériés, premier courrier postal absent, particulier, dossier clos, valeur du cabinet entre crochets, adresse inconnue (questions 211 à 215)
- [x] Envoi par Resend dans le worker : clé du coffre, jamais journalisée ; sans clé hors production, envoi simulé (`simulated`) ; hors production, seulement vers `@resend.dev` ou `DEV_RECIPIENTS` ; un seul essai, ligne « incertaine » quand la réponse du fournisseur est inconnue, jamais renvoyée ; code d'accès joint seulement vers une adresse confirmée (question 112)
- [x] Fiche du dossier branchée (codes au lieu de libellés, adresse choisie parmi celles du dossier, motif du refus affiché) ; compteur de relances de la fiche et « envoyés cette semaine » de l'agenda réels ; « Rédiger un courrier » envoie des codes de canal (toujours simulé)
- [x] Corrections après la revue de sécurité : coordonnée et document d'un envoi liés à leur dossier par clé étrangère composite ; « une seule fois » tenu par un déclencheur de la base (`QUEUED` → `UNCERTAIN` → `SENT` ou `FAILED`, jamais en arrière) ; colonnes et canal que rien n'écrit retirés (les courriers apporteront les leurs) ; plafond compté au jour du départ ; file `reminders` à essai unique ; aucune ligne ne reste en file (tâche abandonnée ou délai dépassé : `FAILED`, balayage toutes les 5 minutes) ; refus si litige, contentieux ou échéancier respecté (question 218) ; `RESEND_ENV=production` exigé pour écrire à de vrais destinataires ; refus à la demande en production sans clé valide ; « Relance envoyée » écrit au départ réel (question 219) ; limite de 120 demandes par heure et par compte
- [x] Relance groupée depuis la liste des débiteurs (`POST /staff/cases/reminders` et `POST /staff/cases/reminders/preview`, `lot/q4`) : par e-mail, à l'adresse principale, niveau suivant (rappel amiable puis relance ferme, jamais la mise en demeure ni rien après elle), règles de la relance seule dossier par dossier, plafond tenu dans le lot, droits en tout ou rien (404, 403), réponse `sendingOutcome` ; l'écran dit ce qui est parti et pourquoi le reste ne l'est pas (question 220)
- [x] Corrections après la revue de sécurité de `lot/q4` : niveau choisi sous le verrou du débiteur, d'après les seules lignes parties ; une relance à la fois par dossier (`REMINDER_PENDING`, relance seule comprise) ; 7 jours entre deux niveaux (`TOO_SOON`) ; valeur attendue (l'écran confirme « N rappels amiables, M relances fermes » d'après l'aperçu, l'API ne laisse partir que ce niveau : `LEVEL_CHANGED`) ; 100 dossiers par lot, 300 dossiers demandés par heure et par compte ; droits en une requête, lignes écrites en une instruction ; journal d'audit `REMINDERS_GROUPED` ; les dossiers laissés de côté restent sélectionnés
- [x] Simulations des refus d'envoi (`lot/simulations-refus`) : la relance seule, la relance groupée (aperçu et envoi) et le rappel d'échéance refusent comme l'API, avec les mêmes codes, les mêmes statuts et le même ordre. Relance par e-mail : dossier clos, litige ou contentieux, échéancier accepté par le débiteur (« À jour » ou « En défaut », comme l'API), particulier, premier courrier absent, aucune adresse e-mail ; pour la relance seule, destinataire hors du dossier, puis dérogation demandée par un gestionnaire (403) ; ensuite clé `RESEND_API_KEY` absente ou révoquée, plages de Paramètres › Relances, plafond du débiteur (tous créanciers confondus, tenu dans le lot) ; `NO_NEXT_REMINDER` aussi après une mise en demeure par lettre recommandée. Lettre recommandée : dossier clos, suspension, premier courrier, adresse, clé `MYSENDINGBOX_API_KEY`, plafond du mois ; la première lettre d'un dossier ouvert dans les simulations lui donne son premier courrier. Rappel d'échéance : plan d'un dossier non lu (404), échéancier pas encore accepté (`NO_NEXT_INSTALLMENT`), échéance changée, puis dossier clos ou en litige, premier courrier, adresse e-mail, clé, plages et plafond. Les plages sont lues à un moment simulé fixe, le mercredi 25/11/2026 à 10:30, jour simulé des dossiers. Restent différents : `REMINDER_PENDING` (une relance simulée part aussitôt), `FIRM_INCOMPLETE` (les valeurs du cabinet des simulations sont entre crochets tant qu'elles ne sont pas saisies : plus rien ne partirait), plafonds comptés sans semaine ni mois et sur les seules relances et rappels simulés, rappel d'un échéancier dont le dossier n'est pas simulé jugé sur les seules règles du cabinet et le plafond
- [x] Simulation du lien de paiement (`lot/lien-paiement-simulation`, empilée sur `lot/simulations-refus`) : mêmes refus que `PaymentLinks.send` de l'API, dans son ordre : dérogation demandée par un gestionnaire (403, avant tout), dossier introuvable ou en lecture seule, dossier clos, litige ou contentieux (un échéancier n'arrête pas le lien), premier courrier absent, plages de Paramètres › Relances pour le canal, destinataire hors du dossier (adresse, ou mobile ; un fixe : 422), plafond du débiteur avec dérogation motivée (e-mails comptés avec les relances, SMS à part). Non simulés : `STOPPED`, `NO_MAILBOX`, `QUOTA`
- [ ] Échéancier « En défaut » et suspension des relances : l'API refuse toute relance (`PLAN_RESPECTED`, « l'échéancier du dossier est respecté ») sous un échéancier accepté, même avec une échéance impayée, car elle compte tout échéancier actif et n'écrit jamais l'état « en défaut » ; or la maquette suspend « tant que le plan est respecté » et la décision du 26/11/2026 (question 145) met le plan en défaut dès la première échéance impayée. Les simulations suivent l'API ; à trancher par le cabinet, puis à corriger ensemble dans l'API (`suspensionOf`) et dans les simulations
- [x] Après un échec ou une expiration, notification dans l'application à qui a demandé la relance (`SENDING_FAILED`, migration `20261127220000_sending_notices`, écrite par le worker avec l'échec ; une par ligne, tenu par la base ; cinq nommées par heure et par personne, puis une notification d'ensemble, question 222) ; l'historique du dossier dit toujours « Relance non envoyée ». Pas d'e-mail ni de préférence dédiée dans « Mon compte » (libellé à valider)
- [x] Webhooks Resend (`lot/q5`, migration `20261127230000_resend_webhooks`) : `POST /hooks/resend`, signature Svix sur le corps brut avec `RESEND_WEBHOOK_SECRET` du coffre (tout refusé sans secret, une seule réponse 401), 64 Ko, 600 par minute et par réseau, un événement par `svix-id`, identifiants et dates seulement ; rattachement par l'étiquette `sending_id` jointe à chaque relance (à défaut la référence du message) ; un envoi « incertain » est tranché par le premier événement (`SENT` à la date de l'événement, ou `FAILED` si Resend dit que rien n'est parti) ; distribution, rebond et plainte notés sur la ligne et dans l'historique ; rebond définitif, adresse écartée par Resend ou plainte : adresse marquée invalide (question 224) ; échec dont Resend prouve ensuite le départ : la ligne reste `FAILED` et compte comme partie (question 223). À faire par le cabinet : créer le webhook et saisir son secret (`docs/deploiement.md`, « Resend »)
- [x] Corrections après la revue de sécurité de `lot/q5` : une ligne n'échoue avec un code du fournisseur (`PROVIDER_…`) qu'après avoir été prise, et avec aucun autre ensuite (déclencheur `keep_sending`) ; un événement qui nomme une ligne jamais prise (en file, expirée, refusée avant l'appel) est ignoré ; ouvertures, clics et autres événements non suivis ne gardent que leur type, ni date ni identifiant ; la coordonnée est verrouillée avant d'être marquée invalide : un collaborateur qui la change dans une transaction en cours passe d'abord ; copies de la base de production sans la clé de l'équipe Resend de la production, secret collé en entier (`docs/deploiement.md`). Après la relecture des tests : date de la livraison comparée à la seconde, comme Svix ; une ligne en échec dont Resend prouve le départ compte aussi dans « relances envoyées » de la fiche et « envoyés cette semaine » de l'agenda, comme pour le plafond ; question 223 complétée (relance envoyée puis en échec chez Resend). Seconde relecture sécurité : un événement qui nomme une ligne refusée par Resend à l'appel est ignoré ; un événement d'un autre message sous le nom d'une de nos lignes est dit au journal, sans identifiant ; la coordonnée est verrouillée comme pour la modifier (`FOR NO KEY UPDATE`), sans retenir ce qui ne fait que la nommer
- [ ] Suites des webhooks Resend : ouvertures et clics non suivis (question 225) ; aucune notification d'un rebond ou d'une plainte (textes à valider, question 226) ; événement dont la tâche a été abandonnée : reste `RECEIVED`, hors purge, à reprendre à la main ; limite par réseau prise dans la transaction de la requête, comme sur les autres routes (la compter avant d'ouvrir la transaction : changement du socle) et partagée avec les autres clients de Resend (mêmes adresses d'envoi) ; un message parti avant l'étiquette `environment` n'en porte aucune : une copie de la base de production croit encore ses événements (garder sur la ligne en échec la référence du message qui l'a fait échouer en couvrirait une part) ; ouvertures et clics reçus par erreur : leur ligne `IGNORED` garde l'heure de réception, 60 jours (ne rien écrire pour eux reste possible)
- [x] Suites des webhooks Resend, format du secret (`lot/q-resend-suites`) : `RESEND_WEBHOOK_SECRET` refusé à la saisie et au renouvellement s'il n'est pas `whsec_` suivi d'une clé en base64 valide, sans espace ni retour à la ligne (« Collez le secret de signature du webhook Resend en entier, sans espace : il commence par « whsec_ ». », dans le formulaire, l'API et les simulations) ; un secret déjà enregistré mal copié est dit au journal (« webhook secret malformed », sans le secret) avant chaque refus
- [x] Suites des webhooks Resend, fiche du dossier (`feat/resend-delivery-on-case`, question 226) : `GET /staff/cases/:id` donne les adresses e-mail marquées invalides par l'application après Resend et que personne n'a touchées (`invalidEmails`, « Adresse invalide · rebond Resend le JJ/MM » dans les contacts de la fiche), et chaque relance par e-mail dans « Échanges » avec son état (« En attente », « Envoyé », « Distribué », « Non distribué », « Signalé comme indésirable », « Incertain », « Erreur ») et sa raison datée ; règles de lecture partagées avec la page Appels (`reminders/delivery-facts.ts`)
- [x] Suites des webhooks Resend, ce qui se voit (`lot/q-resend-notes`, question 226) : page Appels, note de l'adresse e-mail « rebond Resend le JJ/MM » (maquette), « adresse écartée par Resend le… » ou « signalement comme indésirable le… » quand l'application l'a marquée invalide et que personne n'y a touché depuis, sinon le dernier fait de ses relances (« relance distribuée le… », « relance non distribuée le… », « relance signalée comme indésirable le… ») ; historique des coordonnées écrit en mots au lieu des codes (`INVALIDATED`…)
- [x] Suites des webhooks Resend, étiquette d'environnement (`lot/q-resend-tag`) : chaque relance porte, à côté de `sending_id`, l'étiquette `environment`, l'hôte du portail des collaborateurs (`STAFF_PORTAL_URL`, `espace_legarec_fr` en production) qu'une copie de la base, servie ailleurs, ne partage jamais ; un événement qui nomme un autre environnement, ou une valeur illisible, est gardé `IGNORED` sans rien changer et dit au journal (« resend event of another environment », sans identifiant) ; un événement sans cette étiquette (message parti avant) est pris comme avant
- [x] Suites des webhooks Resend, coordonnée rétablie (`lot/q-resend-restore`, migration `20261205090000_contact_restored`) : `PUT /staff/cases/:id/coordinates/:coordinateId` verrouille la coordonnée avant de la lire (`FOR NO KEY UPDATE`, comme le worker qui la marque invalide) ; une coordonnée invalide remise valide est notée `RESTORED` (« rétabli » dans l'historique des coordonnées) au lieu de « modifiée » ou « vérifiée » ; si l'application l'avait marquée invalide après Resend, l'historique du dossier ajoute « Adresse e-mail rétablie »
- [x] Suites des webhooks Resend, alerte sur les refus répétés (`lot/q-resend-alert`, migration `20261205120000_resend_hook_alerts`, question 255) : chaque 401 (signature refusée) et chaque 429 (débit dépassé) de `/hooks/resend` est compté dans Valkey (`FailureWatch` `hook-resend-refused` et `hook-resend-busy`, 1 heure) hors de la transaction de la requête, annulée par le refus ; au 11e refus de l'heure, le socle (`HookAlerts`) écrit dans sa propre transaction, par `app.hook_alert` (rôle `legarec_hook`, deux types seulement), une notification « Exploitation » à chaque Développeur actif (`RESEND_HOOK_REFUSED` ou `RESEND_HOOK_BUSY`), une seule par type et par jour ; aucun réseau suspendu, ni secret, ni adresse dans la notification
- [x] Envoi « incertain » tranché à la main (`lot/q-envois-incertains`, migration `20261128040000_settle_sendings`) : `GET /staff/sendings/uncertain` et `PUT /staff/sendings/:id/settlement`, encart « Envois incertains » de la page Relances, Responsable ou Directeur sur ses dossiers, après 48 heures
- [x] Envoi « incertain » (`UNCERTAIN`) sans aucun événement de Resend, tant que personne ne l'a tranché : il compte dans le plafond du débiteur au jour de la demande ; il retient les relances par e-mail de son dossier 48 heures, puis compte comme parti pour le niveau et le délai d'une relance groupée (question 220). Issue (`lot/q-envois`, question 262) : un e-mail encore incertain 14 jours après la demande (`UNCERTAIN_SETTLE_DAYS`), sans événement de Resend ni décision dans l'encart « Envois incertains », est noté parti le jour de la demande par le balayage des envois (toutes les 5 minutes) ; historique « Relance notée partie », « … · sans réponse de Resend en 14 jours », au nom de l'application ; plafond, niveau et délai inchangés (ils le lisaient déjà ainsi) ; `UNCERTAIN` → `SENT` seulement, comme le veut `keep_sending`. L'encart le dit. Les recommandés incertains restent tranchés à la main (seul MySendingBox fait un premier courrier)
- [x] Lettre recommandée de la fiche par MySendingBox (`lot/q-courriers`, question 210, premier volet) : PDF du modèle validé classé dans le dossier, clé `test_` hors `MYSENDINGBOX_ENV=production`, premier courrier `LR-AAAA-NNNN` à la première lettre réellement postée, plafond mensuel, un courrier à la fois
- [x] Courriers, suite : courrier recommandé « incertain » tranché à la main (jamais premier courrier) ; webhooks MySendingBox (sans jeton, la lettre relue chez MySendingBox) et relecture toutes les 6 heures : posté, distribué, retourné
- [x] Suivi des lettres recommandées par La Poste, API Suivi v2 (`lot/suivi-laposte`, 06/12/2026, migration `20261207110000_postal_tracking`) : numéro donné par MySendingBox (`tracking_number`), La Poste demandée par le worker avec `LAPOSTE_API_KEY` pour les seules lettres réellement postées, avis de passage (`presented_at`, « Courrier avisé »), courriers dans les « Échanges » de la fiche, Documents › « Suivi » complété, ligne « La Poste » dans Intégrations ; questions 314 à 316
- [x] « Rédiger un courrier », premier volet : `GET` et `POST /staff/documents/compose`, un dossier, recommandé, courrier simple et PDF seul, délai de 8, 15 ou 30 jours
- [x] « Rédiger un courrier » : e-mail avec PDF joint (l'e-mail validé du niveau, le courrier joint et gardé dans le dossier)
- [x] « Rédiger un courrier » : attestation de solde (PDF seul, dossier soldé, clos compris)
- [x] « Rédiger un courrier » : envoi groupé du Responsable (créancier, ancienneté, recompté, dossiers écartés avec leur motif)
- [x] « Rédiger un courrier » : brouillon (PDF gardé dans le dossier, non envoyé)
- [x] « Rédiger un courrier » : proposition d'échéancier (échéancier qui attend son débiteur, par la poste ou PDF)
- [x] Envoi d'un document (`lot/q-courriers`, 04/12/2026, migration `20261204110000_document_sendings`) : `POST /staff/documents/:id/send`, le PDF d'un dossier posté tel quel en courrier simple par MySendingBox (clé `test_` hors `MYSENDINGBOX_ENV=production`), règles d'un courrier simple, ligne `sendings` (`DOCUMENT`) ; refus `TO_FILE`, `NOT_SCANNED`, `CONTAINS_ACCESS_CODE`, `NOT_PDF`, `FILE_TOO_LARGE`
- [x] Essai d'un modèle (`lot/q-courriers`, 04/12/2026) : `POST /staff/templates/:id/test`, modèle d'e-mail rendu avec l'exemple de l'aperçu et les valeurs du cabinet, envoyé par Resend à l'adresse de qui le demande (simulé sans clé hors production) ; modèle de SMS refusé (`NOT_AVAILABLE`) jusqu'au lot R
- [x] Parties `letters`, `document-sending` et `template-tests` de l'espace : toutes leurs routes sur l'API (comparaison du 04/12/2026, `docs/deploiement.md`) ; leur mise en service (`VITE_FEATURES`) reste au cabinet
- [ ] Courriers, suite : ~~lien de signature~~ (fait : `/espace/echeancier`, ouvert après identification), ~~e-mail de la proposition d'échéancier~~ (fait : « Nouveau message » vers l'espace débiteur, question 250), ~~envoi de l'attestation de solde de « Rédiger un courrier »~~ (fait : courrier simple et e-mail « Votre dossier est soldé » avec PDF), ~~original chiffré avec le code~~ (fait : relance par courrier avec le code pour un établissement que l'API Recherche d'entreprises connaît à cette adresse, original chiffré lisible par le Directeur seul, questions 112, 118 et 254), ~~essai d'un modèle de SMS~~ (fait le 11/12/2026, `lot/essai-modele-sms` : au mobile personnel de Mon compte) ; ~~motif d'un refus de « Envoyer » montré dans Documents~~ (fait : sous le document, et dans son historique pour un échec du worker) (question 210)
- [ ] Scénarios automatiques : règles à spécifier (question 216) ; les étapes par défaut envoient un e-mail à J−3 et J+7, avant le premier courrier recommandé (question 83) : à revoir avec le cabinet
- [x] Rappel d'échéance d'un échéancier (`POST /staff/payment-plans/:id/reminder`, `lot/q-rappel-echeance`, question 221) : e-mail `installment-reminder` de la prochaine échéance d'un échéancier actif, à la demande du collaborateur, à l'adresse principale (particulier compris), plafond, plages et une relance à la fois par dossier appliqués, lien vers le portail sans code ; refusé si l'échéance n'est plus celle confirmée (`INSTALLMENT_CHANGED`) ou s'il n'y en a plus (`NO_NEXT_INSTALLMENT`) ; ne compte pas comme une étape des relances (niveau vide). Pas de SMS (lot R), pas d'envoi automatique ; « Envoyer un rappel » n'est plus grisé
- [x] Relance SMS depuis le dossier (« Nouvelle relance », canal SMS, `lot/points-restants`, 07/12/2026, question 387) : par SMS Partner (`app.queue_case_sms`, simulé hors `SMSPARTNER_ENV=production`), texte du modèle « Relance SMS J+21 » en service suivi de « STOP : répondez STOP », vers un mobile du dossier ; règles de la relance e-mail (premier courrier, plages SMS, plafond avec dérogation, STOP, litige, échéancier ou promesse en cours) ; mise en demeure refusée par SMS ; refus `NOTHING_DUE` quand plus rien n’est dû
- [x] Dérogation motivée au plafond de contacts (question 214, `lot/q-derogation-plafond`) : relance par e-mail depuis la fiche, Responsable ou Directeur, motif obligatoire gardé sur l'envoi, historique et journal d'audit sans texte libre, rôle revérifié par la base
- [x] E-mails de compte par Resend, avec la clé et le domaine des relances (question 217, `lot/q-emails-compte`) : invitations, liens de réinitialisation, nouvel appareil, double authentification activée, délégations et demandes de support ; clé `RESEND_API_KEY` lue par le worker pour chaque message, simulés sans clé hors production, en attente en production, `RESEND_ENV=production` pour écrire aux vraies adresses ; un seul essai (file `email`), lien tiré seulement une fois les contrôles passés
- [x] E-mails de compte, suite (`lot/q-envois-compte`) : `RESEND_ACCOUNT_API_KEY` retirée des noms du coffre et des contrats (migration `20261205170000_drop_account_resend_key` : type `secret_name` reconstruit, une clé rangée sous ce nom supprimée) ; un e-mail de compte en échec (refus de Resend, issue inconnue, modèle illisible) est dit au Développeur par une notification « Exploitation » `ACCOUNT_EMAIL_FAILED`, une par jour au plus (migration `20261205171000_account_email_alert`, question 263) ; la tâche garde son code dans `outbox`
- [x] Promesse de paiement qui suspend les relances jusqu'à sa date incluse (question 218, `lot/promesse-suspend-relances`, 06/12/2026) : la dernière promesse notée sur une fiche d'appel ; refus 409 `PROMISE_PENDING` à la demande et au départ (e-mails, courriers simples ou recommandés, rappels d'échéance, relances groupées, Rédiger un courrier, documents envoyés par courrier) ; reprise le lendemain ; « Annuler » de la fiche la retire. Ni la proposition d'échéancier, ni l'attestation de solde, ni l'avis de nouveau message, ni les liens de paiement. Simulations, parité, aide et « Prochaine action » de la fiche d'appel ; libellés à valider par le cabinet

## Lot T — Téléphonie (état au 04/12/2026)
- [x] Table `calls` (appels sortants et entrants, fiche de qualification, codes 3CX), droits par colonne, oubli d'un dossier (`app.forget_case`)
- [x] Routes de la page Appels sur l'API (7) : file du jour, appel entrant, raccrocher, qualification et son annulation (10 minutes), aide de l'IA (404 en attendant)
- [x] Plafond d'appels par débiteur, tous créanciers confondus, appliqué à la file ; rappel d'un appel manqué exempté
- [x] Couche fournisseur 3CX : simulée par défaut, Call Control (jeton, état des postes, raccrocher) en production seulement, clés du coffre
- [ ] Recette du cabinet en production, puis `calls` dans `VITE_FEATURES` (`docs/deploiement.md`)
- [x] Fiche d'appel, résultat « Litige » : le motif et « Suspendre les relances automatiques le temps de l'analyse » ne sont pas lus par l'API ; le dossier ne passe pas en litige, ses relances restent possibles (une contestation venue de l'espace débiteur, elle, le met en litige) : fait (`lot/fiche-appel-litige`) : case cochée, le dossier passe en litige (`app.dispute_by_call`, mêmes exceptions que la contestation du débiteur), « Passage en litige » et le motif de la liste fermée `CALL_DISPUTE_REASONS` dans l'historique, repris par « Annuler » ; case décochée, seul l'appel est noté. Reste : sortir un dossier du litige depuis l'espace (question 305)
- [ ] Enregistrements et transcriptions (question 245), code de résultat envoyé à 3CX (question 244), synchronisation avec l'annuaire 3CX
  - [x] Présence des collègues dans « Transférer via 3CX » (question 243, proposition 18, `lot/presence-appels`) : lue toutes les 15 secondes en production, « Statut inconnu » sinon
- [x] Récapitulatif, lien de paiement et demande au créancier depuis la fiche (04/12/2026). « Envoyer le récapitulatif » par e-mail de la fiche d’appel fait le 07/12/2026 (`lot/points-restants`, question 386), comme « Demander l’avis du créancier ». Restent : lien personnel `debtor_links` qui préremplit l’identifiant (aucune fonction ne l’émet encore), textes des questions 261 et 265 à valider par le cabinet
  - [x] Récapitulatif des appels sur la fiche (`lot/t-fiche`) : chaque appel dans « Échanges avec le débiteur », titre « Appel sortant · 4 min 32 », « Appel entrant », « Appel sans réponse » ou « Appel manqué », texte du résultat qualifié (montant, date et moyen d’une promesse, durée d’un échéancier, interlocuteur) et de la suite (rappel prévu dans l’agenda) ; notes de la fiche jamais reprises
  - [x] Demande au créancier depuis la fiche (`lot/t-fiche-creancier`, question 261) : e-mail de la boîte OVH du collaborateur au contact principal du créancier, après confirmation, noté dans l’historique ; la case « Demander l’avis du créancier » de la fiche d’appel reste « Pas encore disponible »
  - [x] Remplacée le 07/12/2026 par l’onglet « Demandes » de l’espace créancier (`lot/demandes-creancier`, voir le lot P) : la demande attend dans l’espace du créancier, qui y répond ; carte « Demandes au créancier » sur la fiche, « Annuler la demande » ; plus d’e-mail OVH ni de refus `NO_MAILBOX` ou `QUOTA`
  - [x] « Demander l’avis du créancier » de la fiche d’appel (07/12/2026, `lot/demandes-fiche-appel`, question 352) : case d’un litige cochée par défaut quand l’espace du créancier a un compte actif, grisée sinon ; même demande que depuis la fiche (« Autre demande », texte avec le motif), confirmée avec l’enregistrement ; `CHANGED`, `NO_CREDITOR_ACCOUNT` ou `CASE_CLOSED` refusent toute la fiche
  - [x] Lien de paiement depuis la fiche et pendant l’appel (`lot/t-fiche-lien`, question 265) : e-mail de la boîte OVH du collaborateur ou SMS par OVH, après confirmation, avec les règles d’envoi (litige, premier courrier, plages, plafond, STOP)

## Lot W — IA (état au 26/11/2026)
- [x] Couche fournisseur, garde-fous, budget, journal ; synthèse du dossier (régénérer, signaler)
- [x] Alerte à 80 % du budget au Directeur
- [x] Budget par défaut de 40 € dans le catalogue des paramètres (question 166)
- [x] Synthèse du dossier refaite à l'arrivée d'un événement : tâche d'horloge toutes les 5 minutes, regroupée (5 minutes de calme), une fois par état du dossier, budget, clé et interrupteurs vérifiés avant la mise en file, « Synthèse refaite automatiquement » désactivée par défaut (question 179)
- [x] Journal de l'IA dans Paramètres › Assistant IA sur l'API (`GET /staff/ai/journal`, paginé), Directeur et Développeur, sans référence de dossier pour le Développeur (question 178)
- [ ] Résumé des appels (avec le lot T), tri et brouillons des e-mails (avec le lot R), essai de qualité des modèles chez OVHcloud (option C, cabinet), export du journal de l'IA (question 178)

## Documents à la charte du cabinet (état au 06/12/2026)
Modèles HTML du cabinet du 06/12/2026 : leur mise en page passe dans les PDF de l'application, avec les textes validés (DECISIONS.md, 06/12/2026 ; questions 307 à 313). Plan accepté par « Oui, lance le lot 1 », puis les lots 2 et 3 à la suite.
- [x] Lot 1, courriers (`lot/documents-charte`) : partiel `charte` commun (Poppins 400, 500 et 700, logo du kit média, couleurs), page des courriers (`letter.hbs`), blocs `en_tete`, `mentions_recouvrement` et `signature` ; relances, mise en demeure, attestation de solde, proposition d'échéancier et « Aperçu PDF » d'un modèle
- [x] Lot 2, facturation (`lot/documents-facturation`) : facture et avoir (`billing.hbs`), devis et contrat (`commercial.hbs`) ; « Net à payer TTC » sur une facture ; question 312
- [x] Lot 3, rapport et autres PDF (`lot/documents-rapport`) : rapport de Rapports (`report.hbs`) en Poppins Bold comme le modèle (bandeau, chiffres clés, parties numérotées), Lora et Poppins 600 retirés ; quittance, échéancier, relevé de compte, relevés et rapport mensuel du créancier, relevé de reversement et RIB à la charte, textes inchangés ; question 313
- Hors application (question 307) : compte rendu, proposition commerciale, contrat de travail

## Réponses du cabinet du 18/12/2026 : à faire
Réponses à la page « Questions du cabinet » dont la suite n'est pas construite (DECISIONS.md, 18/12/2026) ; un lot chacune.
- [ ] Question 466 : envoyer « Rappel avant échéance » (`reminder-0`) 5 jours avant l'échéance, dans le scénario par défaut
- [x] Question 485 (`lot/dossier-creancier`) : « Préparer le dossier pour le créancier » dans l'onglet Documents d'un dossier, commentaires internes exclus par défaut et choisis un par un
- [ ] Question 490 : liste des factures de chaque dossier dans l'espace créancier (statut et « Réf. facture »), en lecture seule
- [ ] Question 493 : demande « Copie de facture » dans l'espace de paiement ; elle passe la facture en « Demande de duplicata » jusqu'au dépôt de la copie

## Application Android de l'espace (24/12/2026)
Demande de l'utilisateur : une application Android reliée au serveur, puis iPhone ; la première version publiée contient tout l'espace. React Native et Expo, `apps/mobile`. Une PR par lot. Détail et règles : `docs/application-mobile.md`.
- [x] Lot 1, socle et consultation (`lot/application-android`) : connexion, deuxième étape, verrouillage, accueil, recherche, notifications, débiteurs, fiche débiteur, créanciers, fiche créancier, menu, appel, démonstration
- [x] Lot 2, agir sur un dossier (`lot/mobile-dossiers`) : note, commentaires, relance, paiement reçu, contestation, suspension, échéancier du dossier, lien de paiement, documents (lecture et partage des PDF), demande au créancier, preuve d'identité redemandée
- [x] Lot 3, travail du jour (`lot/mobile-travail`) : Relances, Échéanciers, Appels (file, téléphone de l'appareil, résultat, campagnes), E-mails, SMS, Contentieux
- [x] Lot 4, portefeuille (`lot/mobile-portefeuille`) : filtres et actions groupées des débiteurs, nouveau débiteur, import, dépôts à valider, créer et modifier un créancier, convention, Documents, Rédiger, Courriers
- [x] Lot 5, pilotage (`lot/mobile-pilotage`) : Rapports (sections, rapport créancier, modèles, commentaire), Équipe (activité, comptes, invitations), Facturation (statistiques, documents, avoirs, envoi), Trésorerie (reversements, banque, pointage, commission), Enrichissement
- [x] Lot 6, réglages (`lot/mobile-reglages`) : Mon compte, Aide, Paramètres du cabinet, Paramètres techniques (sans les clés ni les mots de passe), modèles, e-mails transactionnels, champs de fusion
- [ ] Lot 7, téléphone (`lot/mobile-telephone`) : empreinte ou visage, liens des e-mails (côté application), tablette et notifications (`lot/mobile-notifications`) faits ; reste le projet Firebase du cabinet, sans lequel rien n'arrive
- [ ] Fluidité et gestes (`lot/mobile-fluidite`) : React Compiler, fiche affichée dès l'ouverture, ligne et fenêtre à glisser, forme des pages pendant la lecture, mesure avant et après ; reste l'essai sur un vrai téléphone
- [ ] Widget de l'écran d'accueil (`lot/mobile-widget`) : relances du jour et dépôts à valider, compteur « relances aujourd'hui » réparé dans l'API ; à mettre en ligne avant l'application ; reste l'essai sur un vrai téléphone
- [ ] Lot 8, Google Play (`lot/mobile-play`) : fichier `.aab`, signature hors de GitHub et textes de la fiche préparés ; nom, identifiant et test interne validés le 24/12/2026 ; restent le compte Google Play et la clé du cabinet, le test interne, `assetlinks.json`, puis l'iPhone

### Refonte des écrans de l'application Android (27/12/2026)
Demande de l'utilisateur : « Tout, dans l'ordre », six lots proposés le 27/12/2026, une PR par lot, empilées sur `lot/mobile-relance-reelle` (PR 776). Les règles des gestes restent celles de `docs/application-mobile.md` : glisser ne déclenche rien, un raccourci n'est jamais un envoi, un paiement ni un changement d'état.
- [x] Refonte 1, dossier (`lot/mobile-refonte-dossier`) : reste à payer et prochaine action en tête, quatre onglets fixes (Synthèse, Argent, Fil, Documents) au lieu de huit à faire défiler, barre Appeler, Paiement, Relancer, Plus en bas de l'écran
- [x] Refonte 2, relances (`lot/mobile-refonte-relances`) : recherche et « Filtres » sur une rangée, un bouton par carte, « Reporter » au glissement, le reste dans une liste, « Planifier une relance » en bouton flottant
- [x] Refonte 3, barre du bas (`lot/mobile-refonte-barre`) : Accueil, Débiteurs, Relances, Messages (e-mails et SMS), Menu ; Créanciers dans le menu ; point or sur ce qui attend une action, marine sur les messages non lus
- [x] Refonte 4, accueil (`lot/mobile-refonte-accueil`) : « À traiter » en lignes, priorités avec leur action juste dessous, chiffres dans une carte compacte (deux par rangée : quatre montants en euros entiers ne tiennent pas sur un téléphone), activité puis plus gros débiteurs
- [x] Refonte 5, liste des débiteurs (`lot/mobile-refonte-debiteurs`) : recherche, « Filtres » et actions sur une rangée, dépôts à valider en une bande, « Relancer » en glissant vers la droite, retard de plus de 30 jours en rouge
- [x] Refonte 6, menu (`lot/mobile-refonte-menu`) : pages et « Créer » sur une ligne chacune, deux par rangée ; « Rechercher » retiré ; « Session » reste en bas du menu, pour verrouiller d'un toucher
- [x] Refonte 7, fenêtres d'actions (`lot/mobile-refonte-fenetres`, sur `lot/mobile-polices`) : les fenêtres qui empilaient des boutons de même poids (actions de la liste des débiteurs, des documents, de leurs sélections, d'un contact) passent en lignes avec icône, par `Choices` ; « Noter l'appel ? » garde ses boutons
- [x] Refonte 8, activité récente (`lot/mobile-refonte-activite`) : sur l'accueil, une ligne d'activité ouvre son dossier ; l'API ajoute `href` (facultatif) à chaque ligne de `feed` du tableau de bord, l'application web ne change pas

## Application de bureau Windows et Mac (24/12/2026)
Demande de l'utilisateur, d'après la maquette Tauri. Détail et règles : `docs/application-bureau.md`.
- [x] Lot 1 (`lot/application-bureau`) : application complète, notifications du système, construction et essai d'ouverture sur GitHub
- [x] Lot 1 bis (`lot/bureau-natif`) : connexion, ouverture, titres et touches d'une application
- [ ] Lot 2 : essai par le cabinet sur un vrai poste Windows et un vrai Mac, puis première version publiée et boutons de `/app` activés
- [ ] Lot 3 : certificats (question 532), clé des mises à jour automatiques créée par le cabinet
