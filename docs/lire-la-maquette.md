# Lire la maquette

## Où regarder
- **Apparence** : `maquette/captures/<section>/<Ecran>-<largeur>.png` (1440, 1024, 390). C'est la référence pour les comparaisons.
- **Structure, états, interactions** : `maquette/<Ecran>.dc.html`.
- **Données de démonstration** : `maquette/donnees-demo/<Ecran>.json` (valeurs calculées par `renderVals()` à l'état initial, fonctions retirées). Elles mélangent données métier et valeurs d'affichage (couleurs, libellés) : n'en garder que les données métier pour les mocks.
- **Composants** : catalogue `maquette/captures/composants/Bibliotheque-1440.png` et fichiers `maquette/<Composant>.dc.html`.
- **Fondations** : `maquette/tokens.css` et `captures/composants/Composants-1440.png`.
- **Champs de fusion des modèles** : `maquette/champs-de-fusion.json`.

## Format `.dc.html`
- `<x-dc>…</x-dc>` : gabarit. `{{valeur}}` = donnée, `<sc-if value="{{x}}">` = affichage conditionnel, `<sc-for list="{{items}}" as="i">` = boucle, `<dc-import name="Bouton" label="…" on-press="{{fn}}">` = composant enfant (attributs kebab-case → props camelCase).
- `<script type="text/x-dc">` : classe avec `state` et `renderVals()`, qui calcule toutes les valeurs du gabarit. On y trouve les données de démo, les états (chargement, vide, erreur) et les interactions.
- À ignorer : `style="display: contents"` sur les instances, attributs `hint-*`, blocs `/* tokens:start … tokens:end */` (copie de `tokens.css`), boutons `data-hors-perimetre` (volontairement inactifs).
- `support.js`, chargé en tête de chaque fichier, est le moteur de l'outil de maquette : **il n'est pas fourni, ne pas le chercher.**

## Aperçu local sans support.js
```
cd maquette && python3 -m http.server 8000
# http://localhost:8000/apercu.html            → liste des écrans
# http://localhost:8000/apercu.html?f=Dossiers.dc.html&state=Dossiers.dc.html:loading=false
```
Rendu statique (pas de clic ni de saisie). Paramètres : `&theme=dark`, `&a11y=malvoyant`, `&state=Fichier.dc.html:cle=valeur;Autre.dc.html:cle=valeur`. Attendre `window.__done === true` avant une capture.

## Comparer avec les choix décidés
Les captures datent d'avant plusieurs choix généraux de `DECISIONS.md` :
- Roboto pour le texte et les titres au lieu d'Inter et de Lora (27/11/2026) ;
- titres en lignes de longueur égale, paragraphes sans mot seul en dernière ligne (27/11/2026) ;
- aucun texte sous 12 px (28/11/2026) ;
- aucune capitale forcée ni lettres espacées (05/12/2026).

Contre les captures, chaque écran garde donc plusieurs points d'écart dus à ces seuls choix.

`pnpm comparer <Ecran> --reference decidee` rend la maquette sur place, par `apercu.html`, avec ces quatre choix, puis la compare à l'application. Restent les écarts propres à l'écran : blocs ajoutés ou retirés par une décision, données, et vrais défauts. L'écran Erreur, qu'aucune décision n'a changé ailleurs, y est à 0,2 %.

- Sans ces choix, le rendu sur place reproduit les captures à la même hauteur, à 2 à 4 % près (Erreur, Tableau de bord, Débiteurs, Équipe, Appels). Ce bruit vient des polices chargées par l'outil de maquette.
- Les écrans et l'en-tête de page qui s'ouvrent en chargement (`loading: true`) sont rendus chargés, comme sur les captures.
- Les chiffres d'exemple de l'en-tête de page (« Indicateur · 42 · Détail »), que la maquette montre sur un écran sans chiffres clés (Notifications, Documents, Rédiger un courrier), sont retirés : ce ne sont pas des données de l'écran, et aucun écran ne les affiche.
- Les captures restent la référence par défaut (`--reference captures`).
- Mesures des écrans et causes connues des écarts : [Écarts visuels mesurés](ecarts-visuels.md).
