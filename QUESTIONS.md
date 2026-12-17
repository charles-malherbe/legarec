# Questions ouvertes

Claude Code : ajoute ici toute question que la maquette, `HANDOFF.md` ou `DECISIONS.md` ne tranchent pas, avec l'option que tu retiens par défaut en attendant. Quand une question est tranchée, déplace la réponse dans `DECISIONS.md`.

| # | Question | Option par défaut en attendant | Statut |
|---|---|---|---|
| 466 | Quand le rappel avant échéance part-il ? Le cabinet a fourni le 17/12/2026 un modèle « Rappel avant échéance » (`reminder-0`) : les factures d'un dossier avant leur échéance, avec les moyens de paiement, sans code d'accès. Il est dans Paramètres › Modèles › E-mails transactionnels, mais aucune règle ne l'envoie. | Pas encore envoyé ; proposition : 5 jours avant l'échéance, dans le scénario par défaut. | À confirmer par le cabinet |
| 483 | Commentaires internes d'un dossier (17/12/2026) : faut-il garder les versions successives d'un commentaire modifié ? | Non : seul le dernier texte est gardé, avec « modifié le … » ; le journal d'audit note chaque modification, sans le texte. | À confirmer par le cabinet |
| 484 | Commentaires internes : le Directeur ou le Responsable du recouvrement doivent-ils pouvoir supprimer le commentaire d'un collaborateur (modération), par exemple un propos déplacé sur le débiteur ? | Non : seul l'auteur modifie ou supprime le sien ; le Directeur lit tout. Un commentaire suit la conservation du dossier et part avec ses données. | À confirmer par le cabinet |
| 485 | Commentaires internes : faut-il pouvoir les exporter ou les montrer dans le dossier remis au créancier, ou bien prévenir un collaborateur cité dans un commentaire ? | Non : internes à l'équipe, jamais exportés ni envoyés ; aucune notification. | À confirmer par le cabinet |
