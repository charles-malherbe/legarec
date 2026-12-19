---
paths:
  - "apps/espace/**"
  - "apps/partenaires/**"
  - "apps/paiement/**"
  - "packages/ui/**"
  - "packages/tokens/**"
---

# Règles d'interface

- **Mantine 9.8** uniquement, via le thème Legarec (`packages/tokens`). Avant d'utiliser un composant ou un hook, vérifier son API avec le serveur MCP `mantine`. Aucune couleur, taille ou ombre en dur ; pas de Tailwind.
- Les écrans n'importent jamais `@mantine/core` directement pour les éléments de la bibliothèque : ils passent par `packages/ui` (`Bouton`, `Champ`, `Badge`, `Statut`, `Onglets`, `Tableau`, `Confirm`, `Toast`, `Alerte`, `Indicateur`, `PageHeader`, `Toolbar`…), pour garder un seul endroit où ajuster l'apparence.
- Structure d'une page métier (espace) : `PageHeader` (titre, description, actions, chiffres clés) → `Toolbar` (onglets, recherche, filtres) → contenu.
- Listes : composant `Tableau` (TanStack Table 9 + `Table` Mantine) avec en-têtes collants, états chargement (squelettes), vide, aucun résultat, erreur (`EtatListe`), pagination.
- Formulaires : `@mantine/form` + Zod, libellé, aide et erreur reliés (`aria-describedby`), messages en français.
- Chaque action qui engage passe par `Confirm` (récapitulatif dans `details`). Action réversible : `Toast` avec « Annuler ».
- Données via TanStack Query, types de `packages/contracts`, MSW en développement ; aucun filtrage de sécurité dans le navigateur (l'API décide). Le rôle et les délégations viennent de la session ; un dossier en lecture seule (Directeur) n'affiche aucun bouton d'action ; bandeau « Pour le compte du Directeur » pendant une action déléguée.
- Téléphone, notifications, fichiers générés et liens externes : uniquement via `packages/platform`.
- Aucun secret côté front, jamais de jeton dans localStorage ; aucune donnée personnelle ni code d'accès dans une URL.
- Clavier : tout est atteignable au clavier ; aucun cadre de focus par défaut, même au clavier (décision de l'utilisateur du 14/12/2026, exception voulue à WCAG 2.4.7) : seuls « Focus renforcé » (et le Mode malvoyant) et le contraste élevé du système en montrent un ; raccourcis de la maquette (`HANDOFF.md`, section raccourcis) inactifs pendant la saisie. La page Appels se pilote entièrement au clavier.
- Responsive : 390, 768, 1024, 1440 px sans défilement horizontal de la page ; tableaux défilants dans leur conteneur ; menu en tiroir sous 1024 px. Seuils écrits en `@media (max-width: …px)` : ils suivent aussi la taille du texte du panneau « Affichage » (réécrits en requêtes de conteneur, décision du 04/12/2026) ; à 150 %, la plus grande taille (13/12/2026), les tableaux passent en fiches. Rien d'essentiel (montant, nom, référence, date) ne finit par « … ».
- Deux ambiances : `espace` dense ; `partenaires` et `paiement` aérés ; titres en Roboto comme le reste (décision du 27/11/2026, plus de Lora à l'écran). Affichage : plus de bouton « Aa » (13/12/2026) ; « Mode malvoyant » du menu du compte (avatar, 14/12/2026) et le bouton des écrans publics l'activent en un clic, la lune règle le mode sombre sur les écrans publics, et tous les réglages sont dans Mon compte › Préférences (`ReglagesAffichage`) ; la section « Affichage » du menu du compte porte « Mode malvoyant » et le thème (14/12/2026) ; un bouton à icône seule porte un `<span data-icon-label>` montré avec « Icônes avec libellé ». Onglets d'une page : dans l'adresse (`?onglet=`), et chaque lien qui nomme une section ouvre son onglet.
- Marque : fichiers du kit média (`packages/ui/src/marque`) jamais retouchés ; sur les trois portails, `Logo` dessine l'emblème du kit (tracés de `marque/embleme.ts`, couleurs du kit, contour blanc en négatif) suivi du nom « Legarec » écrit en texte, Poppins Bold, avec l'approche et la couleur du kit, à la taille du lieu (`size` : `sm` barre mobile, `md` menu et en-têtes, `lg` connexion et verrouillage ; l'emblème suit le nom dans les proportions du kit) ; menu replié : l'emblème seul (19/12/2026) ; e-mails et PDF gardent les fichiers du kit ; couleur sur fond clair, négatif sur fond marine ou sombre ; l'or jamais pour du texte (filets, pastilles, icônes seulement).
- Aucune carte, aucun prélèvement SEPA, aucun badge PCI-DSS : paiement par chèque et virement uniquement.
- Textes : reprendre ceux de la maquette mot pour mot. Montants `48 200 €` (espace fine insécable), centimes après un point `13 547.25 €` par défaut (13/12/2026), ou une virgule si le cabinet la choisit dans Paramètres › Cabinet › « Séparateur des centimes » (14/12/2026) : toujours par `formatCents`, jamais un séparateur écrit à la main (`centsMark()` pour un champ prérempli) ; taux et autres nombres gardent la virgule, `10,15 %`, dates `05/12/2026`, SIRET groupé `512 384 920 00027`.
- Aide : un changement d'écran, de libellé, de parcours ou de règle visible met à jour l'article du thème concerné dans `apps/espace/src/features/help/articles.ts`, dans la même PR (libellés exacts, chemins de menu, rôles autorisés ; date `updated`). Un écran nouveau reçoit son article. Les liens s'écrivent `[mots](/route)`.
- Après un écran : `/comparer <Ecran>` et corriger jusqu'à un écart faible ; vérifier avec axe.
- Suggestions IA : composant dédié (bordure et fond violets, icône étincelle, mention « Proposé par l’IA, à vérifier »), actions « Appliquer » / « Ignorer » / « Annuler », jamais d'application automatique.
