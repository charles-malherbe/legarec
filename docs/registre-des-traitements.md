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
| Source | Données publiques des registres des entreprises (Sirene et RNE), par l'API Recherche d'entreprises de l'État. Seul le SIREN est envoyé. Le SIRET et l'adresse du siège remplissent ceux, vides, d'une société débitrice ou d'un créancier (23/12/2026), jamais ce qui a été saisi |
| Destinataires | Collaborateurs du cabinet qui ont accès au débiteur ou au créancier. Ni le créancier ni le débiteur ne les voient dans leur espace |
| Durée | Représentants : tant qu'un débiteur porte ce SIREN, donc jusqu'à l'anonymisation de ses dossiers (5 ans après leur clôture). Le reste : tant qu'un débiteur ou un créancier porte ce SIREN. Relecture tous les 30 jours quand un dossier est ouvert |
| Sécurité | Droits par rôle appliqués dans la base de données, écriture réservée au service de lecture, sauvegarde avant chaque mise à jour |
| Décision automatique | Aucune : rien n'est bloqué ni remplacé, un badge « Entreprise cessée » avertit le collaborateur |
| Hébergement et transferts | **À compléter par le cabinet** (question 520) |
| Droits des personnes | dpo@legarec.fr |

Deux points à voir avec le DPO :

1. **Information des représentants** (article 14 du RGPD) : la page Confidentialité les mentionne désormais. Faut-il aussi le rappeler dans la mise en demeure qui leur est adressée ?
2. **Opposition** : il n'existe pas de bouton pour retirer un seul représentant ; une demande se traite aujourd'hui à la main, et la relecture mensuelle le réécrirait.

## Formulaire de contact du site vitrine (26/12/2026)

| Rubrique | Contenu |
|---|---|
| Mise en service | À la mise en ligne de www.legarec.fr |
| Finalité | Répondre à un créancier qui veut confier un dossier, ou à un débiteur qui écrit au cabinet |
| Base légale | Mesures précontractuelles à la demande de la personne (créancier) ; intérêt légitime (débiteur). **À confirmer par le DPO** |
| Personnes concernées | Visiteurs du site qui envoient le formulaire |
| Données personnelles | Nom, société, e-mail, téléphone (facultatif), message ; montant, ancienneté et type de débiteur, ou motif et référence du dossier |
| Destinataires | Collaborateurs qui lisent la boîte de réception réglée dans Paramètres techniques › Site vitrine ; Resend, pour l'envoi de l'e-mail |
| Durée | Dans l'application : jusqu'à l'envoi, 30 jours au plus. Dans la boîte e-mail : **à compléter** |
| Sécurité | Envoi chiffré, limite de débit, champ contre les robots, codes d'accès masqués, rien du message dans les journaux |
| Décision automatique | Aucune |
| Droits des personnes | dpo@legarec.fr |

## Lecture par Claude (MCP), du 21 au 23/12/2026 : traitement retiré

Coupé par défaut, ce traitement laissait un membre de l'équipe lire ses dossiers depuis Claude (Anthropic) avec un jeton personnel. Il est retiré du site le 23/12/2026 : jetons et réglage effacés. Si l'accès a été ouvert entre-temps, le journal d'audit garde la liste des dossiers et des créanciers lus par Claude.
