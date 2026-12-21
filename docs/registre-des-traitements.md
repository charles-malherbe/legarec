# Registre des traitements : fiche à ajouter

Le registre du cabinet est tenu hors de ce dépôt, par le Directeur et le DPO. Cette fiche décrit ce que fait l'application ; les points **à compléter** ou **à confirmer** reviennent au cabinet.

## Informations publiques des entreprises (question 530, 20/12/2026)

| Rubrique | Contenu |
|---|---|
| Mise en service | 20/12/2026 |
| Finalité | Recouvrement amiable : ne pas relancer une société fermée, écrire à la bonne adresse, savoir à qui adresser une mise en demeure |
| Rôle de Legarec | Sous-traitant du créancier pour les dossiers de débiteurs, comme l'indique la page Confidentialité ; responsable du traitement pour la gestion de ses clients. **À confirmer par le DPO** |
| Base légale | Intérêt légitime : celui du créancier à recouvrer sa créance, celui du cabinet à tenir à jour ses clients. Mise en balance écrite : **à compléter** |
| Personnes concernées | Représentants des sociétés débitrices ayant un dossier ouvert ; entrepreneurs individuels parmi les créanciers (leur nom est celui de l'entreprise). Jamais les débiteurs particuliers ou entrepreneurs individuels, ni les commissaires aux comptes |
| Données personnelles | Nom et qualité des représentants (dix au plus) ; aucune date de naissance, aucune coordonnée personnelle |
| Autres données | Dénomination, SIREN, SIRET et adresse du siège, état et date de cessation, date de création, forme juridique, activité, effectif, taille, jour de la lecture |
| Source | Données publiques des registres des entreprises (Sirene et RNE), par l'API Recherche d'entreprises de l'État. Seul le SIREN est envoyé |
| Destinataires | Collaborateurs du cabinet qui ont accès au débiteur ou au créancier. Ni le créancier ni le débiteur ne les voient dans leur espace |
| Durée | Représentants : tant qu'un débiteur porte ce SIREN, donc jusqu'à l'anonymisation de ses dossiers (5 ans après leur clôture). Le reste : tant qu'un débiteur ou un créancier porte ce SIREN. Relecture tous les 30 jours quand un dossier est ouvert |
| Sécurité | Droits par rôle appliqués dans la base de données, écriture réservée au service de lecture, sauvegarde avant chaque mise à jour |
| Décision automatique | Aucune : rien n'est bloqué ni remplacé, un badge « Entreprise cessée » avertit le collaborateur |
| Hébergement et transferts | **À compléter par le cabinet** (question 520) |
| Droits des personnes | dpo@legarec.fr |

Deux points à voir avec le DPO :

1. **Information des représentants** (article 14 du RGPD) : la page Confidentialité les mentionne désormais. Faut-il aussi le rappeler dans la mise en demeure qui leur est adressée ?
2. **Opposition** : il n'existe pas de bouton pour retirer un seul représentant ; une demande se traite aujourd'hui à la main, et la relecture mensuelle le réécrirait.

## Lecture par Claude (MCP), 21/12/2026

| Rubrique | Contenu |
|---|---|
| Mise en service | Quand le Directeur ouvre « Accès de Claude (MCP) » dans Paramètres techniques › Intégrations et API (coupé par défaut) |
| Finalité | Aider un membre de l'équipe : retrouver un débiteur, résumer un dossier, lire ses chiffres, depuis Claude |
| Données | Ce que ce membre lit déjà dans l'Espace : nom et identifiant du débiteur, référence, créancier, montants, factures, statut, dernières étapes du dossier. Jamais un code d'accès, un IBAN, un téléphone, une adresse e-mail ni une note |
| Personnes concernées | Débiteurs (entreprises, et particuliers le cas échéant), contacts des créanciers |
| Destinataire | Anthropic, fournisseur de Claude, depuis le poste du membre et sous son propre compte Claude. Conditions d'Anthropic, lieu de traitement et durée de conservation : **à vérifier par le DPO** selon l'offre Claude utilisée par le cabinet |
| Mesures | Jeton personnel de 90 jours, après une preuve d'identité, révocable ; lecture seule ; droits du membre ; chaque dossier et créancier lu noté au journal d'audit ; accès coupé d'un interrupteur |
| Base légale et information des personnes | **À compléter par le DPO** |
