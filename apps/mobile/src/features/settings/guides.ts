export interface Guide {
  title: string;
  description?: string;
  steps?: string[];
  /** What happens in each case. */
  cases?: [name: string, text: string][];
  facts?: [name: string, text: string][];
}
/** Under the settings of a service (19/12/2026): how it works, and where the rest is set. Links as in the articles of the help. */
export const GUIDES: Record<string, Guide[]> = {
  telephonie: [
    {
      title: 'D’un appel au dossier',
      steps: [
        'Le collaborateur appelle depuis [Appels](/appels), ou depuis la fiche d’un dossier : son application 3CX compose le numéro.',
        'Avec la licence 8 postes, un débiteur connu qui appelle ouvre la fenêtre « Appel entrant », en cinq secondes au plus.',
        'Avec la licence 8 postes, l’état des postes (disponible, en pause, en appel, absent) est relu toutes les quinze secondes.',
        'Après l’appel, la fiche enregistre le résultat dans l’historique du dossier.',
        'Avec la licence 8 postes, 3CX dépose l’enregistrement sur ce serveur. Il s’écoute dans Legarec pendant six mois, si l’appel a été annoncé comme enregistré.',
      ],
    },
    {
      title: 'Où se règle le reste',
      description: 'Ces points ne se changent pas sur cette page.',
      cases: [
        ['Numéro affiché au débiteur', 'Dans 3CX, règles d’appels sortants.'],
        ['Enregistrement et message d’information', 'Dans 3CX. Les enregistrements sont gardés six mois sur ce serveur.'],
        ['Appel suivant de la file', 'Toujours lancé par un collaborateur, d’un clic : jamais composé tout seul.'],
        ['Dossier du débiteur qui appelle', 'Rien à régler : ouvert par la fenêtre « Appel entrant », avec la licence 8 postes.'],
      ],
      facts: [
        ['Plages et plafonds d’appels', '[Paramètres › Relances](/parametres/relances). Aucun appel les dimanches et jours fériés.'],
        ['Transcription et résumé', '[Paramètres › Assistant IA](/parametres/ia). Faits à la demande, après l’appel.'],
        [
          'Écoute des enregistrements',
          'Directeur, Responsable du recouvrement et Développeur avec la délégation administrative. Chaque écoute est notée au journal d’audit.',
        ],
        ['En savoir plus', '[L’aide sur les appels](/aide/qualifier-un-appel).'],
      ],
    },
  ],
  courriers: [
    {
      title: 'Ce qui part selon le mode',
      cases: [
        ['Les deux en production', 'Le courrier est imprimé, posté et facturé par MySendingBox.'],
        ['L’un des deux en test', 'Le courrier est fabriqué sur le compte test : rien n’est posté ni facturé.'],
        ['Clé absente', 'Rien ne part tant que la clé du mode en cours n’est pas saisie.'],
      ],
    },
    {
      title: 'Du courrier validé à la preuve',
      steps: [
        'Un collaborateur relit le récapitulatif et confirme l’envoi. Rien ne part sans cette confirmation.',
        'MySendingBox imprime et poste, en noir et blanc, au recto.',
        'MySendingBox et La Poste donnent le suivi ; l’application le relit toutes les six heures.',
        'Statut, preuve de dépôt et accusé de réception arrivent dans le dossier et dans [Suivi des courriers](/documents/courriers).',
      ],
    },
    {
      title: 'Règles appliquées à chaque courrier',
      facts: [
        ['Premier courrier', 'Toujours une lettre recommandée avec accusé de réception, pour la relance amiable.'],
        [
          'Adresse',
          'Trois lignes de 45 caractères au plus, puis le code postal et la ville. Une adresse trop longue n’est jamais coupée : le courrier ne part pas.',
        ],
        ['Courrier retourné', 'L’adresse est à vérifier : aucun autre courrier ne part avant sa confirmation ou sa correction.'],
        ['Plafond par débiteur', 'Réglé dans [Paramètres › Relances](/parametres/relances).'],
        ['Texte et signature', '[Modèles de documents](/parametres/modeles) et [Paramètres › Cabinet](/parametres/cabinet).'],
      ],
    },
  ],
  smspartner: [
    {
      title: 'Ce qui part selon le mode',
      cases: [
        ['Production', 'Les SMS partent par SMS Partner, depuis son numéro court. Les réponses arrivent dans la conversation.'],
        ['Simulé', 'Aucun SMS ne part : ni message, ni code d’accès, ni alerte.'],
        ['Production sans clé', 'Les envois attendent la clé SMS Partner : rien ne part.'],
      ],
    },
    {
      title: 'De l’envoi à la réponse',
      steps: [
        'Le SMS part pendant les plages autorisées, jamais le dimanche ni un jour férié.',
        'Son état est relu chaque minute : distribué ou non distribué, en rouge dans la conversation.',
        'Le débiteur répond au numéro court : sa réponse s’affiche dans [SMS](/sms), en moins d’une minute.',
        'S’il répond STOP, plus aucun SMS ne part vers ce numéro.',
      ],
    },
    {
      title: 'Où se règle le reste',
      facts: [
        ['Plages et plafonds', 'Heures d’envoi et nombre de SMS par débiteur : [Paramètres › Relances](/parametres/relances).'],
        ['Mentions et lien de paiement', '[Paramètres › SMS](/parametres/sms).'],
        ['Levée d’un STOP', 'Dans la conversation, à la demande du débiteur. SMS Partner garde sa propre liste : le numéro peut aussi devoir en être retiré.'],
      ],
    },
  ],
  banque: [
    {
      title: 'De la banque à la facture',
      steps: [
        'Le Directeur donne son accord sur la page de sa banque, pour 90 jours. Un rappel part dix jours avant la fin.',
        'Le compte dédié est lu quatre fois par jour. Sans connexion, un relevé CAMT.053 ou OFX s’importe à la main.',
        'Chaque crédit est comparé aux dossiers et, si le pointage est actif, aux factures impayées.',
        'Un collaborateur valide dans [Trésorerie › Banque](/tresorerie?onglet=banque), ou l’application pointe seule un virement sûr.',
      ],
    },
    {
      title: 'Comment un virement est pointé',
      description: 'Les cas, du plus sûr au moins sûr, quand le pointage est actif.',
      cases: [
        ['Numéro de facture et montant exact', 'Sûr. En « Automatique », pointé si un virement « À rapprocher » du même montant attend ; sinon proposé.'],
        ['Payeur reconnu, montant exact, une seule facture', 'Même chose.'],
        ['Plusieurs factures, paiement partiel, petit écart', 'Proposé, à valider ou rejeter.'],
        ['Plusieurs factures possibles', 'Jamais pointé seul : un collaborateur choisit.'],
        ['Rien de tout cela', 'Non identifié, à associer à un dossier à la main.'],
      ],
    },
    {
      title: 'Garanties',
      facts: [
        ['Lecture seule', 'Aucun paiement ne peut être lancé depuis Legarec.'],
        ['Données gardées', 'Date, montant, nom de l’émetteur et libellé, dix ans. Le compte de l’émetteur n’est gardé que sous une empreinte.'],
        ['Erreur de pointage', '« Annuler » reste possible dix minutes pour un pointage automatique, une minute pour une validation.'],
        ['En savoir plus', '[L’aide sur le pointage des virements](/aide/comptabilite#pointage).'],
      ],
    },
  ],
};
