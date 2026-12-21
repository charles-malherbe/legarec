# Legarec pour Claude (MCP)

Un petit serveur MCP qui tourne sur l'ordinateur d'un membre de l'équipe et permet à Claude (Claude Desktop, ou Claude Code pour un développeur) de **lire** Legarec avec le jeton personnel de cette personne.

- **Lecture seule** : Claude recherche et lit, il ne modifie, n'envoie et ne supprime jamais rien. Le serveur n'appelle que les routes `GET /assistant/…` de l'API.
- **Vos droits, rien de plus** : Claude ne voit que ce que vous voyez dans l'Espace (vos dossiers selon votre rôle). Le filtrage est fait par l'API.
- **Aucune donnée sensible** : ni code d'accès des débiteurs, ni IBAN, ni téléphone, ni adresse e-mail, ni note.

## Ce que Claude peut faire

| Outil | Ce qu'il fait |
| --- | --- |
| `legarec_qui_suis_je` | À qui appartient le jeton : nom, rôle, cabinet. |
| `legarec_rechercher` | Recherche un débiteur, un créancier ou une facture (2 à 100 caractères). |
| `legarec_dossier` | Ouvre un dossier : statut, chiffres, factures, dernières étapes, lien vers l'Espace. |
| `legarec_creancier` | Ouvre un créancier : chiffres, mandat, principaux débiteurs, lien vers l'Espace. |
| `legarec_tableau_de_bord` | Les chiffres de votre tableau de bord. |

Exemples de demandes : « Où en est le dossier Dupont ? », « Quelles factures de Fournil SAS ont plus de 60 jours de retard ? », « Résume mon tableau de bord. »

## Installer dans Claude Desktop (membre de l'équipe)

1. **Le Directeur** (ou le Développeur) active une fois pour tout le cabinet « Accès de Claude (MCP) » dans **Paramètres techniques › Intégrations et API**. Tant que l'accès est coupé, tous les jetons sont refusés.
2. Dans l'Espace, ouvrez **Mon compte › Sécurité et connexion › Claude (MCP)** et créez un jeton (par exemple « Claude sur mon ordinateur »). Copiez-le : il n'est affiché qu'une fois.
3. Récupérez le fichier `legarec.mcpb` auprès du Développeur du cabinet, puis double-cliquez dessus : Claude Desktop propose de l'installer.
4. Collez le jeton dans le champ **Jeton personnel**. Laissez **Adresse de l'API** telle quelle.
5. Dans une conversation, demandez par exemple « Qui suis-je dans Legarec ? » pour vérifier la connexion.

## Votre jeton

- Gardez-le **comme un mot de passe** : ne le collez jamais dans une conversation, un e-mail ou un document. Quiconque le détient lit ce que vous lisez.
- Il expire au bout de **90 jours** : créez-en un nouveau dans Mon compte › Sécurité et connexion › Claude (MCP) et remplacez-le dans les réglages de l'extension.
- Vous pouvez le **révoquer** à tout moment dans Mon compte › Sécurité et connexion › Claude (MCP), par exemple si votre ordinateur est perdu. Cinq jetons actifs au plus par personne.
- « Jeton refusé » signifie : jeton expiré, révoqué, mal copié, ou accès de Claude coupé par le cabinet.

## Où vont les données

Ce que Claude lit dans Legarec est transmis à **Claude (Anthropic)**, avec le compte Claude de la personne, comme tout ce qu'elle écrit dans la conversation. N'installez l'extension que si le cabinet l'a autorisé, et uniquement sur un ordinateur professionnel.

Le serveur n'écrit rien sur le disque et n'envoie rien ailleurs qu'à l'API Legarec. Son journal (sortie d'erreur, visible dans les journaux de Claude Desktop) ne contient que des faits techniques : code de réponse, durée. Jamais le jeton ni une donnée lue.

## Développeurs : Claude Code contre l'API locale

1. Lancez l'API et l'Espace en local, puis dans l'Espace local : Paramètres techniques › Intégrations et API › « Accès de Claude (MCP) », et **Mon compte › Sécurité et connexion › Claude (MCP)** pour créer un jeton.
2. Rangez-le dans un fichier lisible par vous seul, jamais dans le dépôt :

   ```sh
   mkdir -p ~/.config/legarec && touch ~/.config/legarec/jeton-dev && chmod 600 ~/.config/legarec/jeton-dev
   # puis collez le jeton dans ce fichier avec un éditeur, seul sur sa ligne
   ```

3. Construisez le serveur : `pnpm --filter @legarec/mcp build` (fichier unique `apps/mcp/dist/server.js`, sans dépendance à installer).
4. Déclarez-le à Claude Code :

   ```sh
   claude mcp add legarec \
     --env LEGAREC_API_URL=http://localhost:3000 \
     --env LEGAREC_TOKEN_FILE=~/.config/legarec/jeton-dev \
     -- node "$PWD/apps/mcp/dist/server.js"
   ```

Configuration, uniquement par variables d'environnement (aucun fichier `.env`) :

| Variable | Rôle |
| --- | --- |
| `LEGAREC_API_URL` | Adresse de l'API, `https://api.legarec.fr` par défaut. `http` n'est admis que pour `localhost` ou `127.0.0.1`. |
| `LEGAREC_TOKEN` | Le jeton (`lgp_…`). |
| `LEGAREC_TOKEN_FILE` | Ou le chemin d'un fichier qui ne contient que le jeton (`~` accepté). |

Commandes :

- `pnpm --filter @legarec/mcp build` : `dist/server.js`.
- `pnpm --filter @legarec/mcp paquet` : construit puis écrit `dist/legarec.mcpb` (extension Claude Desktop). La version vient de `package.json` et doit être la même dans `manifest.json`.
- Tests : `pnpm vitest run --project mcp` (un faux `fetch`, aucun appel réseau).

Les schémas des réponses viennent de `packages/contracts/src/assistant.ts` : toute réponse de l'API qui ne les respecte pas est refusée, et Claude reçoit un message d'erreur au lieu des données.
