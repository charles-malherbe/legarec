# Questions ouvertes

Claude Code : ajoute ici toute question que la maquette, `HANDOFF.md` ou `DECISIONS.md` ne tranchent pas, avec l'option que tu retiens par défaut en attendant. Quand une question est tranchée, déplace la réponse dans `DECISIONS.md`.

| # | Question | Option par défaut en attendant | Statut |
|---|---|---|---|
| 473 | Comptabilité › Banque : quelle banque tient exactement le compte dédié ? Si elle propose une API entreprise directe, on ajoutera son adaptateur à la couche `BankFeed` ; sinon GoCardless Bank Account Data reste. | GoCardless Bank Account Data (lecture seule, accord de 90 jours) et import CAMT.053 / OFX | Ouverte |
| 474 | Comptabilité › Banque : un crédit porte la référence d'un dossier et le montant exact d'une échéance ou du solde, mais aucun virement « À rapprocher » n'a été annoncé. L'application doit-elle l'enregistrer seule (virement rapproché), ou le proposer seulement ? | Proposé seulement : un clic « Associer », confirmé, l'enregistre et le rapproche | Ouverte |
| 475 | Comptabilité › Commission : un brouillon dont le total est nul ou négatif (reprise d'un chèque impayé sans nouvelle commission le même mois) : émettre un avoir, ou attendre le mois suivant ? | Il attend : « Émettre la facture » reste fermé tant que le total n'est pas positif ; la reprise se déduit du brouillon suivant | Ouverte |
| 476 | Comptabilité › Banque : faut-il aussi accepter un relevé CSV (chaque banque a son format) ? | Non : CAMT.053 et OFX seulement, formats normalisés que toutes les banques françaises fournissent | Ouverte |
| 477 | Comptabilité › Commission : la facture de commission mensuelle doit-elle nommer le débiteur de chaque ligne, comme l'écran de vérification ? | Non : la référence du dossier, la date, le montant payé et le taux (minimisation) ; le débiteur se lit dans l'espace | Ouverte |
