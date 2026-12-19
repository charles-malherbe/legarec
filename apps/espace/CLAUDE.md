# apps/espace

espace.legarec.fr — portail interne des collaborateurs. Ambiance dense. Écrans : Main, Rapports, Notifications, Equipe, Facturation, Mandants, Mandant, Dossiers, Dossier, Echeanciers, Relances, Telephonie, Messagerie, Sms, Contentieux, Documents, Generer, Reglages, Modele, Compte, Aide, AideArticle, Connexion (portail espace), Erreur.

- Règles : `.claude/rules/front.md` (chargées automatiquement) ; composants uniquement via `packages/ui`.
- Rôles et délégations (`CLAUDE.md`) : lecture seule du Directeur sur les dossiers qui ne lui sont pas attribués ; Développeur : tous les droits du Directeur, en son nom (19/12/2026) : tous les écrans, tous les dossiers en lecture, actions sur ceux qui ne sont pas d'un Directeur ; bandeau « Pour le compte du Directeur » pour le Responsable sous délégation ; tableaux de bord par rôle.
- Paramètres techniques : boîtes e-mail OVH (Développeur et Directeur).
- Routes et captures de référence : `scripts/ecrans.json`, `maquette/captures/`.
- Données simulées (MSW) : `maquette/donnees-demo/<Ecran>.json`.
