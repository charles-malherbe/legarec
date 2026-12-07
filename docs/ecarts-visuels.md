# Écarts visuels mesurés

Mesures du 07/12/2026 (proposition 25, `lot/ecart-visuel`), à refaire après chaque changement d'écran. L'objectif du plan est un écart de 3 % au plus.

## Comment c'est mesuré

- `pnpm comparer <Ecran>` compare la page entière de l'application à la capture de la maquette (`maquette/captures/`), à 1440, 1024 et 390 px de large : part des pixels dont la couleur diffère nettement. La page la plus courte est complétée en blanc, si bien qu'une différence de hauteur compte aussi.
- `pnpm comparer <Ecran> --reference decidee` compare à la maquette rendue sur place avec les choix décidés depuis : Roboto, titres équilibrés (27/11/2026), 12 px au moins (28/11/2026), aucune capitale forcée (05/12/2026). Détail dans [Lire la maquette](lire-la-maquette.md).
- Contre les captures, l'objectif ne peut plus être atteint sans revenir sur ces décisions : elles déplacent presque chaque ligne. La mesure contre la maquette décidée est celle qui compte, en attendant la réponse du cabinet à la question 377.

## Mesures

| Écran (`pnpm comparer`) | Contre les captures, % (1440 · 1024 · 390) | Contre la maquette décidée, % (1440 · 1024 · 390) | Hauteur à 1440 px, application / maquette décidée |
|---|---|---|---|
| Connexion (`Connexion`) | 8,4 · 11,9 · 37,7 | 7,5 · 10,4 · 38,2 | 900 / 900 px |
| Erreur (`Erreur`) | 1,8 · 2,5 · 6,8 | 0,2 · 0,2 · 0,3 | 900 / 900 px |
| Tableau de bord (`Main`) | 11,7 · 10,3 · 17,2 | 10,5 · 9,6 · 16,9 | 2 073 / 1 896 px |
| Rapports (`Rapports`) | 9,6 · 14,3 · 14,5 | 8,3 · 13,7 · 13,5 | 1 364 / 1 055 px |
| Notifications (`Notifications`) | 8,6 · 10,2 · 13,6 | 4,5 · 10,3 · 12,7 | 1 178 / 1 181 px |
| Équipe (`Equipe`) | 8,2 · 9,5 · 14,7 | 7,9 · 9,2 · 15,3 | 2 797 / 1 914 px |
| Facturation (`Facturation`) | 10,3 · 10,6 · 14,3 | 9,7 · 10,8 · 14,4 | 1 880 / 1 649 px |
| Créanciers (`Mandants`) | 10,2 · 11,5 · 15,3 | 8,8 · 11,0 · 12,8 | 984 / 1 109 px |
| Fiche créancier (`Mandant`) | 8,9 · 7,7 · 12,3 | 7,9 · 7,0 · 11,7 | 1 406 / 1 298 px |
| Débiteurs (`Dossiers`) | 9,3 · 10,8 · 15,7 | 7,9 · 10,0 · 13,9 | 1 048 / 1 032 px |
| Fiche dossier (`Dossier`) | 9,9 · 9,0 · 18,0 | 8,9 · 10,7 · 17,8 | 2 192 / 1 491 px |
| Échéanciers (`Echeanciers`) | 7,3 · 10,3 · 13,2 | 6,4 · 10,6 · 10,4 | 1 651 / 1 297 px |
| Relances (`Relances`) | 12,3 · 12,8 · 15,5 | 10,7 · 12,3 · 14,7 | 1 858 / 1 295 px |
| Appels (`Telephonie`) | 14,1 · 19,6 · 21,9 | 12,4 · 19,8 · 20,3 | 1 238 / 1 283 px |
| E-mails (`Messagerie`) | 10,3 · 9,6 · 15,5 | 9,3 · 9,1 · 15,4 | 1 641 / 1 543 px |
| SMS (`Sms`) | 11,1 · 11,0 · 14,8 | 9,9 · 10,2 · 12,0 | 1 187 / 1 060 px |
| Contentieux (`Contentieux`) | 9,5 · 11,2 · 16,9 | 7,8 · 10,8 · 16,5 | 1 353 / 1 360 px |
| Tous les documents (`Documents`) | 5,1 · 6,9 · 11,8 | 4,6 · 6,7 · 11,4 | 1 283 / 2 804 px |
| Rédiger un courrier (`Generer`) | 18,6 · 17,0 · 26,3 | 12,5 · 14,6 · 26,0 | 1 474 / 1 300 px |
| Paramètres (`Reglages`) | 9,2 · 9,0 · 13,8 | 8,6 · 7,6 · 14,0 | 947 / 1 000 px |
| Modèle (`Modele`) | 12,0 · 10,8 · 18,0 | 11,4 · 10,3 · 18,5 | 1 645 / 1 592 px |
| Mon compte (`Compte`) | 7,1 · 8,8 · 12,0 | 6,2 · 7,9 · 11,8 | 900 / 952 px |
| Centre d’aide (`Aide`) | 7,9 · 10,2 · 13,2 | 7,4 · 9,5 · 12,7 | 3 198 / 1 710 px |
| Article d’aide (`AideArticle`) | 10,2 · 14,0 · 18,1 | 9,7 · 12,4 · 18,1 | 2 412 / 1 880 px |
| Espace créancier (`Portail`) | 18,8 · 21,1 · 25,0 | 18,6 · 21,0 · 24,4 | 1 103 / 966 px |
| Espace de paiement (`Payer`) | 9,0 · 12,2 · 13,3 | 9,5 · 12,6 · 14,4 | 900 / 1 140 px |

## Causes communes, décidées après la maquette

- **Barre du haut sur une seule ligne** à toutes les largeurs (29/11/2026). À 1024 et 390 px, la maquette la passe sur deux lignes, ce qui décale toute la page d'environ 50 px.
- **Menu latéral** : le pied reste à l'écran et seuls les groupes défilent (28/11/2026). Sur une capture de la page entière, le menu s'arrête à la hauteur de la fenêtre. À 1440 × 900, « Rédiger un courrier » est 49 px sous le pli du menu et se lit en le faisant défiler.
- **Marque** : logos et emblème du kit média, jamais recomposés, au lieu du carré « L » de la maquette.
- **Formats** : « Prénom NOM » (05/12/2026), chiffres clés arrondis à l'euro (05/12/2026).
- **Données** : les listes de démonstration de l'application ne sont pas toujours aussi longues que celles de la maquette ; la hauteur des pages change d'autant.

## Écran par écran

- **Erreur** : objectif atteint (0,2 %).
- **Notifications** : corrigé le 07/12/2026, comme la maquette : chaque jour en petit titre au-dessus de sa liste, un rond de couleur par type, le type rappelé sous le texte, fil d'Ariane « Compte › Notifications ». Reste surtout la barre du haut à 1024 et 390 px.
- **Rapports** : couleurs des barres de « Issue des dossiers clos » corrigées le 07/12/2026 (sarcelle, gris ardoise). Reste la carte « Commentaire de la période », ajoutée le 06/12/2026.
- **Connexion** à 390 px : sous 960 px, la présentation se réduit pour que le formulaire arrive sans défiler (27/11/2026) ; plus de bouton SSO (24/11/2026, question 38) ; ni badge PCI-DSS (paiement par chèque et virement seulement), ni accès de démonstration.
- **Tous les documents** : page réécrite à la demande de l'utilisateur (06/12/2026).
- **Appels** à 1024 px : la file reste repliée à droite, avec son propre défilement, là où la maquette empile tout. Signalé, pas changé.
- **Espace créancier** : encart « Votre accord est demandé » (un échéancier au-delà du mandat attend l'accord du créancier dans les données de démonstration), « Délai moyen de recouvrement » retiré (05/12/2026), onglet « Demandes » (07/12/2026).
- **Autres écrans** : écart à expliquer ou à corriger, écran par écran.

## Refaire la mesure

1. Lancer les portails (`pnpm dev`).
2. `pnpm comparer <Ecran> --reference decidee`, puis `pnpm comparer <Ecran>` pour les captures.
3. Ouvrir `.comparaisons/<Ecran>/<largeur>-cote-a-cote.png` : maquette, application et différences en rouge.
