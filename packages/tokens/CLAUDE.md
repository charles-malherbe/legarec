# packages/tokens

- Source : `maquette/tokens.css` (copie de référence). Exporter : `tokens.css` (variables CSS) et `theme.ts` (`createTheme` Mantine : palette marine en 10 nuances, or, Roboto, rayons, espacements, tailles, ombres, `cssVariablesResolver`).
- Deux variantes de thème : `espace` (dense) et `public` (partenaires, paiement : plus aéré).
- Mode sombre et mode « texte agrandi » (`data-a11y="malvoyant"`) déjà définis dans `tokens.css` : les conserver.
- Tailles du texte et des contrôles en rem, surchargées dans `styles.css` (aucun texte sous 12 px) ; `tokens.css` reste identique à la maquette (test).
- Affichage (décision du 28/11/2026) : `applyDisplay(theme, display)` pose le thème et chaque réglage sur `<html>` (`data-theme`, `data-a11y`, `data-text-size`, `data-contrast`…) et en garde une copie sur l'appareil (`lg-display`, jamais de jeton). `display-early.js`, chargé en tête de page par le plugin Vite `vite-display.ts` (fichier de la page, la CSP refusant les scripts en ligne), la pose avant le rendu.
- Police Roboto (texte, titres et écrans de marque, décision du 27/11/2026) hébergée ici au format woff2 ; ses variables `--font-*` remplacent celles de la maquette dans `styles.css`, `tokens.css` restant identique à `maquette/tokens.css`. Lora reste ici pour les courriers. Aucune police chargée depuis Google Fonts ou un autre service externe.
