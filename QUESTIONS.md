# Questions ouvertes

Claude Code : ajoute ici toute question que la maquette, `HANDOFF.md` ou `DECISIONS.md` ne tranchent pas, avec l'option que tu retiens par défaut en attendant. Quand une question est tranchée, déplace la réponse dans `DECISIONS.md`.

| # | Question | Option par défaut en attendant | Statut |
|---|---|---|---|
| 447 | Archives des enregistrements de 3CX sur le serveur SFTP du cabinet (12/12/2026) : sous quel chemin 3CX range-t-il chaque fichier, et est-ce le même que le champ `RecordingUrl` de son API de configuration ? 3CX archive-t-il aussi les transcriptions, et sous quel nom ? Le serveur est-il bien en SFTP (pas FTP en clair ni FTPS) ? | Le fichier est cherché sous « Dossier des archives » + `RecordingUrl` sans son préfixe `recordings/` ; SFTP seulement, clé du serveur vérifiée par son empreinte ; les transcriptions de 3CX ne sont pas lues par Legarec (celles qu'il fait lui-même pour le résumé restent dans sa base, 6 mois). Sans chemin lisible, l'enregistrement n'est pas proposé à l'écoute. | À vérifier avec le cabinet quand 3CX sera branché |
