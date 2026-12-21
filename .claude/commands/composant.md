---
description: Construire un composant de la bibliothèque Legarec sur shadcn/ui (Radix et Tailwind)
argument-hint: <Composant> (ex. Bouton, Badge, Tableau, Confirm)
---
Construis le composant **$ARGUMENTS** dans `packages/ui`.

1. Lis `maquette/$ARGUMENTS.dc.html` (props dans `data-props`, variantes, états) et sa fiche dans `maquette/captures/composants/Bibliotheque-1440.png` (rubrique $ARGUMENTS : exemples, props, écrans qui l'utilisent).
2. Cherche le composant shadcn/ui (ou la primitive Radix du paquet `radix-ui`) de base le plus proche ; s'il est repris, copie-le dans `packages/ui/src/shadcn/`.
3. Implémente-le en enveloppant ce composant : nom français, props en anglais identiques à la maquette, toutes les variantes et tailles, états (survol, focus visible, désactivé, chargement), accessibilité (rôle, libellés, clavier). Aucune valeur de style en dur : uniquement le thème Legarec (`packages/tokens/src/tailwind.css`, valeurs de `tokens.css`).
4. Ajoute une page de démonstration qui reproduit la fiche du catalogue, et des tests (rendu des variantes, clavier, axe).
5. Compare visuellement la page de démonstration à la capture du composant et corrige les écarts.
6. `pnpm verifier`, commit (message en anglais) sur la branche du lot en cours (`lot/<lettre>`), résumé des choix et des écarts.
