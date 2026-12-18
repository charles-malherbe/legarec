# Mise en service de la banque et du pointage des virements

Compte dédié du cabinet à la Banque Populaire Méditerranée, lu en **lecture seule** par GoCardless Bank Account Data (agrégateur agréé DSP2), avec l'import manuel d'un relevé en secours (décision du 18/12/2026, `DECISIONS.md`). Référence technique : `docs/api.md`, sections « Banque », « Rapprochement » et « Pointage sur les factures ».

Rien de ceci n'initie un paiement : l'accord demandé à la banque ne porte que sur `details` et `transactions`, et l'API n'a aucune route de paiement.

## 1. Côté GoCardless (une fois)

1. Créer, ou retrouver, le compte du cabinet sur bankaccountdata.gocardless.com (offre gratuite à vérifier dans l'espace : le cabinet n'utilise qu'un seul accès).
2. Vérifier que la **Banque Populaire Méditerranée**, comptes professionnels, figure dans la liste des banques couvertes (« Institutions », pays FR). Noter son identifiant (de la forme `BANQUE_POPULAIRE_…_CCBPFRPP`). Si elle n'y figure pas, passer directement au point 5 : import manuel.
3. Menu « User secrets » : créer une paire **Secret ID / Secret Key**. Ne jamais la copier ailleurs que dans l'écran suivant (ni e-mail, ni fichier, ni dépôt).

## 2. Côté Legarec (Directeur ou Développeur)

1. Paramètres techniques › Secrets : saisir `GOCARDLESS_SECRET_ID` et `GOCARDLESS_SECRET_KEY`. Ils sont chiffrés dans le coffre, jamais réaffichés.
2. Paramètres › Cabinet : vérifier « IBAN du compte dédié » (`firm.cabinet.iban`). Seul ce compte est lu, et un relevé d'un autre compte est refusé.
3. Paramètres techniques › Banque : « Mode de la lecture » sur **Production** (preuve d'identité demandée, noté au journal d'audit). Il reste sans effet hors du serveur de production : les tests et le développement utilisent toujours la banque simulée.
4. Comptabilité › Banque › « Connecter la banque » : choisir la banque. Le Directeur est envoyé sur la page de la banque pour donner son accord, valable **90 jours**. À son retour, le compte est lu toutes les 6 heures, ou à la demande par `POST /staff/accounting/bank/sync` (pas plus d'une fois par demi-heure ; pas encore de bouton dans l'espace).
5. Paramètres techniques › Banque › « Pointage des virements » :
   - **Désactivé** (par défaut) : rien ne change par rapport au 17/12/2026 ;
   - **Propositions** : chaque crédit est proposé sur ses factures (`GET /staff/accounting/bank/proposals`), un collaborateur valide ou rejette (`…/proposals/accept`, `…/proposals/reject`) ; l'import CSV est accepté. L'écran de ces propositions reste à faire dans l'espace : d'ici là, « Associer » de Comptabilité › Banque reste le geste de tous les jours, et il apprend lui aussi le compte de l'émetteur ;
   - **Automatique** : en plus, un crédit sûr (une seule facture possible) dont le virement « À rapprocher » attend dans le dossier est pointé seul, dix minutes plus tard (« Annuler » jusque-là).

   « Écart toléré » (5.00 € par défaut) borne les frais et arrondis d'une proposition. Conseil : rester deux à trois semaines en « Propositions » avant « Automatique ».

## 3. Renouvellement et alertes

- Dix jours avant la fin de l'accord, chaque Directeur reçoit une notification et un e-mail : refaire « Connecter la banque ».
- Si la lecture échoue (banque indisponible, accord retiré ou échu), les Directeurs sont prévenus une fois, par notification et e-mail, jusqu'à la prochaine lecture réussie. En attendant, importer le relevé.
- Rien du compte (IBAN, nom, libellé) n'est écrit dans les journaux : un code seulement (`BANK_FAILED`, `BANK_CONSENT`…).

## 4. Import manuel (secours)

Comptabilité › Banque › « Importer un relevé » : un fichier **CAMT.053** (XML), **OFX** ou **CSV** (le CSV demande « Pointage des virements » sur Propositions ou Automatique), 5 Mo au plus, du compte dédié seulement. Une opération déjà connue n'est jamais ajoutée deux fois : identifiant de la banque, sinon empreinte date + montant + libellé. Le CSV est lu d'après son en-tête (date, libellé, montant ou débit/crédit, émetteur, IBAN, référence ; séparateur `;`, tabulation ou `,`). À caler sur un premier export réel de la banque en ligne (question ouverte dans `QUESTIONS.md`).

## 5. Export pour l'expert-comptable

`GET /staff/accounting/bank/export?from=AAAA-MM-JJ&to=AAAA-MM-JJ` (CSV séparé par des points-virgules, ou `format=xlsx`), 400 jours au plus : une ligne par opération avec son statut, la règle de pointage, le dossier, les factures, la dernière action, son auteur et sa date (heure de Paris). Chaque export est noté au journal d'audit.

## 6. Restriction réseau (recommandée)

api.legarec.fr est joignable depuis Internet : c'est aussi l'API des portails créanciers et débiteurs, on ne peut donc pas la fermer entièrement. Pour limiter Comptabilité (`/staff/accounting/*`) aux postes du cabinet :

1. Relever l'adresse IP publique fixe du cabinet, ou monter un VPN (WireGuard sur le serveur) si l'équipe travaille à distance, et noter sa plage.
2. Ajouter à `/etc/legarec/caddy.env` : `BANK_AUTHORIZED_IPS=203.0.113.7 10.8.0.0/24` (adresses séparées par une espace).
3. Redémarrer Caddy au déploiement suivant. Ailleurs, ces routes répondent 403 ; les autres routes ne changent pas. Sans cette ligne, l'accès reste ouvert comme avant, l'API exigeant toujours une session de l'équipe avec les droits de Facturation.

## 7. Mise en production

La migration `20261218100000_bank_invoice_matching` est additive (colonnes, deux tables, fonctions) ; elle s'applique au déploiement comme les autres. Son retour arrière est écrit à la main dans `down.sql`, jamais lancé par `migrate`. Elle corrige aussi l'avis de fin d'accord, qui aurait fait échouer la lecture du compte dix jours avant la fin de l'accord.
