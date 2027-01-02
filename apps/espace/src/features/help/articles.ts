/**
 * The help centre: themes and articles, written from the screens as they are (DECISIONS.md, 04/12/2026).
 * Any pull request that changes a screen, a label, a path or a visible rule updates the article of its theme in the
 * same pull request (CLAUDE.md, Méthode). `help.test.ts` checks that every theme has an article and that every link
 * opens a route of the espace.
 *
 * Inside a text, `[words](/route)` is a link: to a screen of the espace, or to another article (`/aide/<slug>`).
 */
export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'steps'; items: string[] }
  | { kind: 'list'; items: string[] }
  | { kind: 'note'; text: string }
  | { kind: 'table'; head: [string, string]; rows: [string, string][] }
  | { kind: 'faq'; items: [string, string][] };
export type Section = { id: string; title: string; blocks: Block[] };
export type Article = {
  slug: string;
  category: CategoryId;
  title: string;
  summary: string;
  /** Who it is for, said under the title. */
  audience: string;
  /** Badge on the list: the role an action is reserved to. */
  role?: string;
  popular?: boolean;
  /** The screens it describes, as buttons « Ouvrir … ». */
  screens: { label: string; href: string }[];
  sections: Section[];
  related: string[];
  /** Day of the last check against the screens, dd/mm/yyyy. */
  updated: string;
};

export const CATEGORIES = [
  { id: 'start', label: 'Prise en main', text: 'Premiers pas, navigation, recherche et raccourcis', icon: 'layers', tone: 'bleu-pale|marine-text' },
  { id: 'display', label: 'Affichage', text: 'Taille du texte, contraste, thème, repères', icon: 'eye', tone: 'surface-3|text-2' },
  { id: 'cases', label: 'Dossiers et débiteurs', text: 'Créer, affecter et suivre un dossier', icon: 'user', tone: 'surface-3|text-2' },
  {
    id: 'creditors',
    label: 'Créanciers et reversements',
    text: 'Mandats, commissions, relevés, espace créancier',
    icon: 'building',
    tone: 'warning-bg|warning-fg',
  },
  { id: 'deposits', label: 'Dépôts de créances', text: 'Import de factures, dépôts des créanciers à valider', icon: 'upload', tone: 'info-bg|info-fg' },
  { id: 'reminders', label: 'Relances et scénarios', text: 'Agenda, relances automatiques, courriers et LRAR', icon: 'calendar', tone: 'info-bg|info-fg' },
  {
    id: 'payments',
    label: 'Échéanciers et paiements',
    text: 'Plans de paiement, encaissement, rapprochement, quittances',
    icon: 'cheque',
    tone: 'success-bg|success-fg',
  },
  { id: 'billing', label: 'Facturation', text: 'Factures, avoirs, devis, contrats et lots de reversements', icon: 'invoice', tone: 'success-bg|success-fg' },
  { id: 'channels', label: 'Appels, e-mails et SMS', text: 'File d’appels 3CX, boîte de réception, conversations SMS', icon: 'sms', tone: 'teal-bg|teal-fg' },
  { id: 'litigation', label: 'Contentieux', text: 'Mise en demeure, injonction de payer, accord du créancier', icon: 'gavel', tone: 'danger-bg|danger-fg' },
  { id: 'documents', label: 'Documents et modèles', text: 'Rédiger un courrier, classer, modèles et champs de fusion', icon: 'file', tone: 'surface-3|text-2' },
  {
    id: 'reports',
    label: 'Rapports et tableaux de bord',
    text: 'Tableau de bord par rôle, rapports, activité de l’équipe',
    icon: 'chart',
    tone: 'bleu-pale|marine-text',
  },
  {
    id: 'security',
    label: 'Comptes, rôles et sécurité',
    text: 'Connexion, 2FA, permissions, délégations, données personnelles',
    icon: 'shield',
    tone: 'violet-bg|violet-fg',
  },
  { id: 'settings', label: 'Paramètres', text: 'Cabinet, relances, techniques, RGPD, assistant IA', icon: 'sliders', tone: 'surface-3|text-2' },
  { id: 'portals', label: 'Espaces créancier et débiteur', text: 'partenaires.legarec.fr et paiement.legarec.fr', icon: 'external', tone: 'teal-bg|teal-fg' },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]['id'];

const UPDATED = '07/12/2026';
const SOON =
  'Toutes les parties de l’espace sont reliées depuis le 07/12/2026, Appels et Rédaction compris. Un appel n’aboutit qu’une fois la téléphonie 3CX configurée dans Paramètres techniques ; un courrier n’est réellement posté qu’une fois MySendingBox passé en production (sinon, il part sur le compte de test du cabinet). Une partie qui ne serait pas encore reliée garderait son entrée de menu, grisée avec « Bientôt », et sa page afficherait « Bientôt disponible ».';

export const ARTICLES: Article[] = [
  // Prise en main
  {
    slug: 'decouvrir-legarec',
    category: 'start',
    title: 'Découvrir Legarec en 10 minutes',
    summary: 'Ce que contient l’espace des collaborateurs, comment le menu est organisé et par où commencer selon votre rôle.',
    audience: 'Tous les collaborateurs',
    popular: true,
    screens: [{ label: 'Tableau de bord', href: '/' }],
    sections: [
      {
        id: 'portails',
        title: 'Trois espaces',
        blocks: [
          {
            kind: 'list',
            items: [
              'espace.legarec.fr : l’espace des collaborateurs du cabinet, décrit dans ce centre d’aide.',
              'partenaires.legarec.fr : l’espace des créanciers, qui ne voient que leurs propres dossiers.',
              'paiement.legarec.fr : l’espace des débiteurs, ouvert avec une référence de dossier et un code d’accès. Le débiteur n’a pas de compte.',
            ],
          },
        ],
      },
      {
        id: 'applications',
        title: 'Applications pour téléphone et ordinateur',
        blocks: [
          {
            kind: 'p',
            text: 'La page [Applications Legarec](/app) (espace.legarec.fr/app) réunit les téléchargements. Android : scannez le QR code avec le téléphone, ou touchez « Télécharger sur Google Play » ; si la page est introuvable, demandez votre invitation au support. Windows et Mac : téléchargez l’application avec le bouton de votre ordinateur ; le bouton « i » dit quoi faire si Windows ou Mac affiche un avertissement.',
          },
        ],
      },
      {
        id: 'menu',
        title: 'Le menu',
        blocks: [
          {
            kind: 'p',
            text: 'Le menu de gauche commence par « Tableau de bord » et « Rapports », puis regroupe les pages en quatre rubriques, dans cet ordre (depuis le 28/12/2026) :',
          },
          {
            kind: 'table',
            head: ['Rubrique', 'Pages'],
            rows: [
              ['Recouvrement', 'Débiteurs, Relances, Appels, Échéanciers, Contentieux'],
              ['Messages', 'E-mails, SMS'],
              ['Documents', 'Rédaction, Courriers envoyés, Bibliothèque'],
              ['Finances', 'Facturation, Trésorerie (reversements, banque, commission)'],
            ],
          },
          {
            kind: 'p',
            text: 'Paramètres se trouve en bas du menu ; l’icône à côté réduit le menu aux seules icônes, ou l’agrandit. Les liens se resserrent sur un petit écran pour que tout le menu reste visible. Une page que votre rôle n’ouvre pas n’est pas proposée : un Gestionnaire de créances ne voit pas la rubrique Finances. Pour écrire un courrier, « Rédaction » dans la rubrique Documents, ou « Créer › Courrier » en haut de l’écran. La page Créanciers n’est plus dans le menu : ouvrez-la par « Ajouter ou gérer les créanciers » (la liste du créancier, en bas du menu), par le fil d’Ariane d’une fiche ou par la recherche. Un nombre sur fond or attend une action du cabinet : les relances du jour et les accords de créancier en attente au contentieux ; les autres nombres (appels en file, e-mails et SMS non lus, gestionnaires en ligne) informent seulement. Le menu peut être réduit à ses icônes, avec « Réduire le menu » ou d’un clic sur son bord droit (le nom de chaque page s’affiche alors au survol), et chaque rubrique se replie : ces choix sont gardés dans votre profil. Sous 1024 px de large, le menu s’ouvre en tiroir. Dans l’application Windows ou Mac, le bouton du menu est en haut à gauche (Ctrl + B, ou ⌘ + B sur un Mac), à côté de « Page précédente » et « Page suivante » ; les flèches ↑ et ↓ passent d’une page à l’autre du menu.',
          },
          { kind: 'note', text: SOON },
        ],
      },
      {
        id: 'barre',
        title: 'La barre du haut',
        blocks: [
          {
            kind: 'list',
            items: [
              'Le fil d’Ariane indique où vous êtes (par exemple Recouvrement › Débiteurs, ou Créanciers › nom du créancier › nom du débiteur sur une fiche).',
              'La recherche trouve débiteurs, créanciers, factures et pages. Avant toute saisie, elle propose vos derniers dossiers ouverts.',
              '« Créer » range ses actions comme le menu : débiteur, créancier, import de factures, relance planifiée ou échéancier (Recouvrement) ; courrier (Documents), selon vos droits. La lettre affichée à droite ouvre l’action quand la liste est ouverte.',
              'Au survol, le point d’interrogation (« Centre d’aide ») et la cloche disent leur nom. La cloche affiche les notifications, chacune avec l’icône de son sujet (paiement, message, échéance, créancier, système) ; la pastille rouge compte celles non lues (« 99+ » au-delà). Un message d’information ou de réussite se ferme avec sa croix « Masquer le message » ; il revient s’il change. Un avertissement, une erreur ou un message qui demande une action reste affiché. Votre avatar, tout à droite, suivi de votre nom sur un grand écran (1440 px et plus), ouvre le menu du compte, dans cet ordre : votre nom et « Voir mon profil » ; le statut 3CX si vous avez un poste (« Disponible », « En pause », « Absent », côte à côte, le détail du statut choisi en dessous) ; « Affichage », avec le thème (voir [régler l’affichage](/aide/regler-l-affichage)) ; « Raccourcis clavier » ; puis, en bas, « Verrouiller » et « Se déconnecter ».',
              'Le menu de votre compte mène à votre profil par le bouton « Voir mon profil », en haut à droite ; Sécurité et connexion, Notifications et Préférences sont des onglets de [Mon compte](/compte). « Se déconnecter » demande confirmation : ce qui n’est pas enregistré sera perdu.',
              'Un petit « i » à côté d’un titre ou d’un champ ouvre une fenêtre avec les explications complémentaires. Fermez-la avec la croix, la touche Échap ou un clic à côté.',
            ],
          },
        ],
      },
      {
        id: 'role',
        title: 'Par où commencer selon votre rôle',
        blocks: [
          {
            kind: 'table',
            head: ['Rôle', 'Point de départ'],
            rows: [
              ['Gestionnaire de créances', 'Tableau de bord (priorités du jour), puis Relances et Appels'],
              ['Responsable du recouvrement', 'Débiteurs (dossiers à attribuer), Échéanciers (demandes à valider)'],
              ['Directeur', 'Tableau de bord (chiffres globaux), Rapports, Facturation'],
              [
                'Développeur',
                'Tous les droits du Directeur, plus les Paramètres techniques et le support des comptes ; tous les dossiers, lus et traités en son nom, ceux d’un Directeur compris (19/12/2026)',
              ],
            ],
          },
          { kind: 'p', text: 'Le détail des droits est dans [Rôles et permissions : qui peut faire quoi ?](/aide/roles-et-permissions).' },
        ],
      },
      {
        id: 'session',
        title: 'Session et inactivité',
        blocks: [
          {
            kind: 'p',
            text: 'Après 30 minutes d’inactivité, la session se ferme sans confirmation. Un avertissement apparaît avant : choisissez de rester connecté ou de vous déconnecter. Sans connexion internet, un bandeau le signale et propose de réessayer.',
          },
        ],
      },
      {
        id: 'support',
        title: 'Contacter le support',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Aide](/aide#contact), carte « Contacter le support » ; si une recherche ne trouve aucun article, « Contactez le support » y mène avec votre recherche en début de message.',
              'Choisissez le sujet et décrivez votre question (10 à 5 000 caractères), sans nom de débiteur ni référence de dossier.',
              '« Envoyer la demande » montre un récapitulatif (sujet, début du message, adresse de réponse) avant l’envoi.',
              'La demande reçoit un numéro et part au Développeur, avec votre nom et votre rôle (au Directeur quand c’est le Développeur qui écrit). La réponse arrive à votre adresse e-mail.',
            ],
          },
          { kind: 'p', text: 'Au plus 10 demandes par heure et par personne ; au-delà, écrivez à support@legarec.fr.' },
        ],
      },
      {
        id: 'etat-des-services',
        title: 'État des services',
        blocks: [
          {
            kind: 'p',
            text: 'La carte « État des services » de [Aide](/aide#etat-des-services) dit à tous les collaborateurs ce que l’application sait de chaque service. Elle est relue chaque minute, à chaque retour sur la page et quand vous cliquez sur « Actualiser », à droite du titre (son icône tourne pendant la lecture) ; « Vérifié à », sous le titre, donne l’heure de la dernière lecture.',
          },
          {
            kind: 'list',
            items: [
              'En tête, un résumé à lire d’un coup d’œil, avec la couleur et l’icône de l’état le plus urgent : « Tous les services sont en service », « 1 service en incident : Messagerie (OVH) » (les services en incident ou non configurés sont nommés, jusqu’à trois), « 2 services simulés »… Dessous, le nombre de services dans chaque autre état.',
              'Puis les services par famille : Application ; Messages (E-mails automatiques (Resend), Envoi des SMS (SMS Partner), Messagerie (OVH), Téléphonie 3CX) ; Courriers (Courriers et LRAR (MySendingBox)) ; Outils (Assistant IA, Antivirus (ClamAV)). Dans chaque famille, les services en incident passent en premier, puis ceux qui ne sont pas configurés.',
              'Chaque service a sa ligne, séparée de la suivante par un filet : son icône, son nom, son état (une pastille avec son icône et son texte) à droite du nom, ou dessous quand la place manque (colonne de la page Aide, écran étroit, texte agrandi), et, s’il n’est pas « En service », la raison en dessous.',
            ],
          },
          {
            kind: 'table',
            head: ['État', 'Ce qu’il veut dire'],
            rows: [
              ['En service', 'Le service fonctionne pour de vrai, et rien de ce que l’application a enregistré ne dit le contraire.'],
              [
                'Simulé',
                'Rien ne part vraiment : serveur de test, ou mode autre que « Production » dans Paramètres techniques. Les courriers attendent aussi que le Directeur choisisse « Production » dans Paramètres › Cabinet.',
              ],
              ['Non configuré', '« Production » est choisi, mais il manque une clé, l’adresse du standard 3CX ou un réglage de l’assistant.'],
              [
                'Incident',
                'Ce qui a été enregistré montre une panne : clé refusée ou demandes en échec chez le prestataire dans l’heure, tâches en attente depuis plus de 5 minutes, boîte e-mail en erreur ou plus relevée depuis 30 minutes, 3CX qui ne répond plus, fichiers reçus en attente de l’antivirus, antivirus sans réponse dans les dernières 24 heures.',
              ],
              ['Coupé', 'Assistant IA coupé dans Paramètres techniques, ou budget du mois de l’assistant atteint.'],
            ],
          },
          {
            kind: 'list',
            items: [
              'Sous un service qui n’est pas simplement en service, une courte phrase dit pourquoi. Aucune clé, aucun réglage, aucune adresse ni aucune réponse d’un prestataire n’y figure.',
              'Rien n’est demandé aux prestataires pour remplir la carte : elle repose sur ce que l’application et ses tâches de fond ont déjà enregistré. Une tâche en attente depuis plus de 5 minutes signale ainsi un arrêt des envois.',
              'Pour le Directeur et le Développeur, le nom d’un service mène à sa section de Paramètres techniques ([Les Paramètres techniques](/aide/parametres-techniques)).',
              'Si l’état ne peut pas être lu, la carte affiche « État indisponible » et « Réessayer », jamais un état inventé.',
              'Sur la page « Un incident technique est en cours », le lien « État des services » mène à cette carte.',
            ],
          },
        ],
      },
      {
        id: 'pages-d-erreur',
        title: 'Pages d’erreur et de maintenance',
        blocks: [
          {
            kind: 'p',
            text: 'Quand une page ne peut pas s’afficher, Legarec le dit en clair, avec un titre, une courte explication et de quoi repartir. La page indique aussi qui contacter : le support (support@legarec.fr) pour les collaborateurs, le cabinet (01 87 88 02 98) pour les créanciers et les débiteurs.',
          },
          {
            kind: 'table',
            head: ['Page', 'Quand, et pour repartir'],
            rows: [
              [
                '« Page introuvable » (Erreur 404)',
                'Lien ancien, adresse mal recopiée, dossier archivé. « Retour au tableau de bord », « Rechercher un dossier » (ouvre la recherche), « Centre d’aide ».',
              ],
              [
                '« Accès réservé » (Erreur 403)',
                'Page réservée à d’autres rôles ; le menu reste affiché. « Retour au tableau de bord », « Voir mes droits », « Rôles et permissions ».',
              ],
              [
                '« Un incident technique est en cours » (Erreur 500)',
                'Un écran n’a pas pu s’afficher ; ce qui était enregistré est conservé. « Réessayer », « Recharger la page », « Retour au tableau de bord », « État des services ».',
              ],
              ['« Le service ne répond pas »', 'La session n’a pas pu être vérifiée ; la page revient d’elle-même dès que le service répond. « Réessayer ».'],
              [
                '« Legarec est en maintenance »',
                'Mode maintenance activé, ou programmé, dans Paramètres techniques. Le message du cabinet s’il y en a un, le retour prévu et le temps restant ; « Réessayer », « Appeler le 01 87 88 02 98 », « Écrire au support ». Avant une maintenance programmée, un bandeau « Maintenance programmée » l’annonce en haut de chaque page.',
              ],
            ],
          },
          {
            kind: 'list',
            items: [
              'Quand l’API a donné un numéro à la demande qui a échoué, il s’affiche sous « Référence à communiquer au support » : le citer dans le message permet de retrouver l’incident. Sans numéro, rien n’est affiché ; aucune référence n’est inventée.',
              'Aucune page d’erreur n’affiche le détail technique de l’erreur ni une donnée d’un dossier.',
              'Le bouton « Mode sombre » reste en haut de ces pages. Pour les créanciers et les débiteurs, voir [Guide de l’espace créancier](/aide/espace-creancier) et [Questions fréquentes des débiteurs](/aide/espace-debiteur).',
            ],
          },
          {
            kind: 'p',
            text: 'Dans l’application de bureau, ces écrans sont écrits pour la fenêtre, sans en-tête ni pied de page. Une fois connecté, le menu, la barre du haut et la recherche restent en place : l’écran d’erreur prend seulement la place de la page.',
          },
          {
            kind: 'table',
            head: ['Écran de l’application', 'Quand, et pour repartir'],
            rows: [
              [
                '« Page introuvable » (Erreur 404)',
                'Adresse qui ne mène à aucun écran, ou dossier archivé. « Retour au tableau de bord », « Rechercher un dossier », « Centre d’aide ».',
              ],
              [
                '« Accès réservé » (Erreur 403)',
                'Écran réservé à d’autres rôles. « Retour au tableau de bord », « Voir mes droits », « Rôles et permissions ».',
              ],
              [
                '« Cet écran n’a pas pu s’afficher »',
                'Une erreur a interrompu l’écran ; ce qui était enregistré est conservé. « Réessayer », « Recharger la fenêtre », « Retour au tableau de bord ».',
              ],
              [
                '« Connexion impossible »',
                'L’ordinateur ne joint pas le service : vérifiez sa connexion à Internet. L’application reprend d’elle-même ; « Réessayer » demande tout de suite.',
              ],
              [
                '« Le service est momentanément indisponible » (Erreur 502, 503 ou 504)',
                'Le serveur ne répond pas pour l’instant. L’application reprend d’elle-même ; « Réessayer ».',
              ],
              ['« Un incident technique est en cours » (Erreur 500)', 'Le service a rencontré une erreur. « Réessayer », « Recharger la fenêtre ».'],
              ['« Fonction pas encore disponible » (Erreur 501)', 'Le service ne propose pas encore ce qui est demandé ; rien n’a été modifié.'],
              ['« Trop de demandes à la fois » (Erreur 429)', 'Patientez une minute, puis « Réessayer ».'],
              [
                '« Legarec est en maintenance »',
                'Le message du cabinet, le retour prévu et le temps restant ; l’application redemande d’elle-même à l’heure dite.',
              ],
            ],
          },
          {
            kind: 'list',
            items: [
              '« Copier les détails » copie une ligne à coller dans un message au support : la version de l’application, ce qui s’est passé, le numéro de l’erreur et la référence donnée par le service s’il y en a, la date et l’heure. Elle ne contient ni adresse, ni nom, ni donnée d’un dossier.',
              'Dans la fenêtre d’un dossier ouvert à part, l’écran propose « Fermer la fenêtre » : les autres pages sont dans la fenêtre principale.',
            ],
          },
        ],
      },
    ],
    related: ['recherche-et-raccourcis', 'regler-l-affichage', 'roles-et-permissions'],
    // « État des services » (13/12/2026), then its summary and its families (13/12/2026).
    updated: '30/12/2026',
  },
  {
    slug: 'application-de-bureau',
    category: 'start',
    title: 'Utiliser l’application Windows ou Mac',
    summary: 'Les mêmes écrans que l’espace, avec les notifications de votre ordinateur.',
    audience: 'Tous',
    screens: [{ label: 'Débiteurs', href: '/debiteurs' }],
    sections: [
      {
        id: 'installer',
        title: 'Installer l’application',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez espace.legarec.fr/app sur votre ordinateur, puis cliquez sur « Télécharger pour Windows » ou « Télécharger pour Mac ».',
              'Windows : ouvrez le fichier. Si « Windows a protégé votre ordinateur » s’affiche, cliquez sur « Informations complémentaires », puis sur « Exécuter quand même ».',
              'Mac : glissez Legarec dans Applications. Si l’ouverture est refusée, autorisez-la dans Réglages Système › Confidentialité et sécurité.',
            ],
          },
        ],
      },
      {
        id: 'connexion',
        title: 'Se connecter',
        blocks: [
          {
            kind: 'list',
            items: [
              'Vos identifiants, vos droits et vos dossiers sont ceux de l’espace : tout ce que vous faites dans l’application s’y retrouve, et inversement.',
              '« Rester connecté » garde aussi votre identifiant sur cet ordinateur, jamais votre mot de passe : à la prochaine connexion, il s’affiche et il ne reste que le mot de passe à saisir. « Changer » laisse la place à quelqu’un d’autre. Décochez la case en vous connectant pour l’oublier.',
              '« Mot de passe oublié ? » envoie un lien valable 1 heure, qui s’ouvre dans votre navigateur. Choisissez-y votre nouveau mot de passe, puis revenez dans l’application. Vous pouvez demander un autre lien au bout d’une minute ; seul le dernier reçu fonctionne.',
              'La clé de sécurité n’est pas proposée dans l’application : prenez le code de votre application d’authentification, ou un code de secours.',
              'Comme dans l’espace, la session se ferme après 30 minutes sans activité. Les appels et les notifications reprennent quand vous vous reconnectez.',
            ],
          },
        ],
      },
      {
        id: 'notifications',
        title: 'Recevoir les notifications',
        blocks: [
          {
            kind: 'list',
            items: [
              'Quand vous regardez Legarec, une nouvelle notification s’affiche en bas à droite de sa fenêtre. Sinon, c’est un bandeau de Windows ou de macOS, gardé dans son centre de notifications.',
              'Chaque notification propose « Ouvrir » (ou « Ouvrir le dossier »), « Marquer comme lue » et « Plus tard ». Sur Mac, ces choix sont dans son menu « Options ». Ouvrir une notification la marque comme lue partout ; sur Windows, une notification lue ailleurs disparaît.',
              'La cloche, en haut à droite, ouvre le centre de notifications de Legarec : les non lues ont un trait de la couleur de leur sujet et un texte gras. Cliquez sur une ligne pour l’ouvrir.',
              '« Ne pas déranger », dans ce centre, dure 1 heure, jusqu’au lendemain à 8:00, ou jusqu’à ce que vous cliquiez sur « Reprendre ». Les notifications sont alors rangées sans bandeau ni son. Il en va de même pendant un appel.',
              'Dans [Mon compte › Notifications](/compte?onglet=notifications), la carte « Sur cet ordinateur » règle chaque sujet : « Bandeau », « Sans bandeau » ou « Cloche seulement ». Vous y réglez aussi le son, la durée de « Plus tard » et l’affichage des noms et des montants, utile sur un écran partagé.',
              'Rien ne s’affiche ? Cliquez sur « Essayer » dans cette carte. Sur Windows, elle vous prévient si les notifications de Legarec sont bloquées, et ouvre le bon réglage.',
              'Pour les e-mails, une seule notification compte ceux que vous n’avez pas encore vus, sans leur expéditeur. Rien ne s’affiche si vous êtes déjà sur la page [E-mails](/e-mails).',
              '« Plus tard » ne rappelle rien si vous vous êtes déconnecté ou si l’écran a été verrouillé entre-temps.',
              'Fermer la fenêtre ne quitte pas Legarec : l’icône reste dans la zone de notification, en bas à droite sur Windows, en haut sur Mac. Son menu porte « Recherche rapide », « Ne pas déranger », « Son des notifications », « Demander où enregistrer les fichiers », « Lancer au démarrage », « Rechercher une mise à jour… » et « Quitter Legarec ».',
              'Legarec cherche ses mises à jour peu après son ouverture, chaque heure, et quand vous revenez à sa fenêtre. Après « Plus tard », la même version est proposée de nouveau au bout de six heures. Pour la chercher tout de suite : « Rechercher une mise à jour », en bas à droite de la fenêtre, à côté du numéro de version.',
              'Un clic droit sur l’icône de Legarec, dans la barre des tâches ou le Dock, mène à « Rechercher », « Nouveau débiteur », « Appels » et « Relances ».',
            ],
          },
        ],
      },
      {
        id: 'pages',
        title: 'Se repérer dans une page',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans le menu de gauche, la page ouverte est sur fond bleu marine : son nom n’est pas répété au-dessus. Menu réduit, c’est son icône ; rubrique repliée, c’est le nom de la rubrique.',
              'Les filtres et les boutons sont réunis dans une barre, qui reste en haut quand vous faites défiler la page.',
              'Il n’y a qu’un champ de recherche, celui de la barre du haut (Ctrl + K). Il trouve un débiteur, un créancier, une facture, une page, un paramètre ou un article d’aide où que vous soyez. Pour filtrer la liste affichée (un e-mail par son objet, une relance par un nom), tapez les mots puis choisissez la ligne « Dans cette page », par exemple « Filtrer les débiteurs : « dupont » ». Les mots gardés s’affichent dans la barre de la page, avec une croix pour les effacer.',
              'Le nombre de dossiers ou de factures et l’heure de la dernière synchronisation se lisent tout en bas de la fenêtre.',
              'Le bouton « Statistiques » n’affiche que son icône (un graphique), en haut d’une page comme dans une carte : son nom apparaît au survol, et un clic affiche ou masque les chiffres.',
              'Dans [Échéanciers](/echeanciers), [Contentieux](/contentieux) et [Courriers envoyés](/documents/courriers), cliquez sur une ligne ou une carte : son détail et ses actions s’ouvrent dans un volet, à côté de la liste. La croix ou la touche Échap le ferme. [Créanciers](/creanciers) est un tableau : cliquez sur le titre d’une colonne pour trier.',
              'Dans la fiche d’un débiteur ou d’un créancier, le nom, les boutons et les onglets restent en vue. Pour un débiteur, la carte « Où en est le dossier » garde la prochaine action, les relances et les scores à côté de chaque onglet.',
              'Dans [Paramètres](/parametres), [Mon compte](/compte), les [notifications](/notifications) et l’aide, une colonne garde toutes les sections à côté de la page : un clic suffit pour passer de l’une à l’autre. Pour chercher un paramètre ou un article, utilisez la recherche de la barre du haut ; un point orange signale un réglage à compléter. Dans une petite fenêtre, il ne reste que les icônes.',
              'Dans [Paramètres](/parametres), le Directeur et le Développeur voient en tête de la colonne deux familles, « Cabinet » et « Technique » : la première règle l’organisation du cabinet (équipe, recouvrement, documents, finances), la seconde le fonctionnement de l’application (téléphonie, e-mails, services, sécurité). Un clic passe de l’une à l’autre, et la vue d’ensemble porte le nom de la famille affichée. Quand un sujet se règle des deux côtés (SMS, Assistant IA), chaque page dit ce qu’elle règle et mène à l’autre : « SMS, côté technique », « SMS, côté cabinet ».',
            ],
          },
        ],
      },
      {
        id: 'widget',
        title: 'Garder les chiffres du jour à l’écran',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Cliquez sur « Ouvrir le widget », en bas de la fenêtre, ou sur « Widget » dans le menu de l’icône Legarec, près de l’heure.',
              'Deux cartes s’ouvrent, comme les widgets de l’application Android. « À traiter » : relances du jour en grand, à côté des dépôts à valider (Directeur et Responsable) ou des appels en file, puis appels, e-mails et SMS non lus, contentieux. L’autre carte : le mois en cours et son objectif, les débiteurs, les retards de plus de 30 jours et le délai moyen. Cliquez sur un chiffre à traiter pour ouvrir sa page, sur la loupe pour rechercher un débiteur.',
              'Déplacez le widget par le titre d’une carte. Il garde sa place et s’ouvre à chaque connexion, jusqu’à « Fermer le widget ».',
            ],
          },
          {
            kind: 'list',
            items: [
              'Le Directeur voit les chiffres du cabinet, le Responsable ceux de son équipe, un gestionnaire ceux de ses dossiers : les mêmes que sur le [Tableau de bord](/).',
              'Passez la souris sur « À traiter » pour voir l’œil, l’épingle et la croix, à la place de l’heure de lecture. L’œil montre ou masque les montants. Ils sont masqués au départ : toute personne qui passe devant l’écran peut lire le widget. Aucun nom de débiteur n’y figure.',
              'L’épingle garde le widget devant les autres fenêtres, ou le laisse passer derrière.',
              'Les chiffres se mettent à jour chaque minute. Le widget disparaît quand Legarec se verrouille ou se ferme.',
            ],
          },
        ],
      },
      {
        id: 'theme',
        title: 'Choisir le thème clair ou sombre',
        blocks: [
          {
            kind: 'list',
            items: [
              'Sans rien choisir, l’application suit le thème de Windows ou de macOS : c’est le réglage « Système », celui de tout nouveau compte.',
              'Pour en changer, cliquez une fois connecté sur vos initiales en haut à droite, puis sur « Clair », « Sombre » ou « Système ». L’écran de connexion garde le dernier choix fait sur cet ordinateur.',
              'Avec « Système », l’application suit Windows ou macOS, même quand il change pendant la journée. Les menus de l’application prennent le même thème.',
              'La taille du texte, le contraste et les repères se choisissent un par un dans [Mon compte › Préférences](/compte?onglet=preferences), sous « Réglages détaillés ».',
            ],
          },
        ],
      },
      {
        id: 'boite-personnelle',
        title: 'Ajouter mes autres messageries',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans [E-mails](/e-mails), cliquez sur « Mes messageries », en bas de la colonne de gauche, saisissez votre adresse et son mot de passe, puis cliquez sur « Ajouter ma boîte ». « Messagerie du cabinet », en haut de cette colonne, revient à la boîte partagée. « Mes messageries » n’existe que dans l’application.',
              '« Tester la connexion » essaie la réception (IMAP) et l’envoi (SMTP), et dit lequel est refusé ou ne répond pas. Rien n’est enregistré ni envoyé. « Ajouter ma boîte » refait ce test : la boîte n’est ajoutée que si les deux réussissent. Le même bouton se trouve dans « Réglages de la boîte ».',
              'Une pastille montre les messages non lus de chaque adresse, relevés toutes les deux minutes. Une notification annonce les nouveaux, sans dire qui écrit.',
              '« Ajouter une boîte », dans la colonne de gauche, en ajoute d’autres, huit au plus. Un clic sur une adresse de cette colonne ouvre sa boîte ; en écrivant, « De » choisit celle qui envoie.',
              '« Réglages de la boîte » règle, pour chaque adresse, votre nom et votre prénom (tels que vos correspondants les voient), la signature et les serveurs. La signature se place sous vos nouveaux messages ; cochez « Ajouter aussi la signature aux réponses » pour l’avoir partout. Vous pouvez toujours la modifier avant l’envoi.',
              'Dans ces réglages, « Créer ma signature » ouvre une page où composer votre signature : nom, prénom, fonction, téléphone, poste, adresse et deux couleurs. La fonction se choisit dans une liste ; « Autre… » permet de l’écrire. Une adresse @legarec.fr a le modèle de Legarec, le même que vos e-mails envoyés depuis l’espace, dont les couleurs ne changent pas. Pour une autre adresse, tapez un SIREN : « Chercher dans le répertoire Sirene », puis « Reprendre cette adresse », remplit l’adresse postale ; cochez « Afficher le SIREN dans la signature » pour l’écrire dessous. L’aperçu, à côté des champs, montre ce que vos correspondants verront. Chez eux, un clic sur le téléphone ou l’adresse e-mail l’ouvre. Si vous modifiez cette signature dans un message, il part en texte simple, sans couleurs.',
              'Votre mot de passe a changé chez votre fournisseur ? Saisissez-le dans « Réglages de la boîte », sous « Nouveau mot de passe ».',
              'Vous seul voyez ces messages. Ils viennent directement de votre fournisseur, sans passer par Legarec, et ne sont liés à aucun dossier.',
              'Gmail, iCloud et Yahoo refusent votre mot de passe habituel : créez un « mot de passe d’application » dans les réglages de sécurité de votre compte. Les adresses Outlook et Hotmail ne sont pas encore possibles.',
              'Les messages s’affichent en texte simple, sans image. Vous pouvez y répondre et enregistrer leurs pièces jointes.',
              '« Retirer cette boîte », en bas de ses réglages, l’efface de cet ordinateur, avec sa signature. Vos messages restent chez votre fournisseur.',
              'Pour écrire à un débiteur ou à un créancier, prenez toujours « Messagerie du cabinet » : l’envoi est noté dans le dossier.',
            ],
          },
        ],
      },
      {
        id: 'appels-3cx',
        title: 'Téléphoner avec 3CX',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans un dossier, « Appeler » compose le numéro dans 3CX. Une petite fenêtre suit l’appel : cliquez sur « Appel terminé », puis sur son résultat, ou tapez son chiffre (1 à 8). « Absent », « Pas de réponse » et « Mauvais numéro » sont notés aussitôt. Les autres résultats demandent leur détail sur place (montant et factures d’une promesse, mensualités, rappel, motif, référence du paiement), avec vos notes, puis « Enregistrer ». Rien n’est envoyé depuis cette fenêtre : le récapitulatif par e-mail, le SMS et la demande d’avis au créancier se font dans [Appels](/appels) ou depuis le dossier (« Noter dans le dossier »).',
              'Quand un débiteur appelle, Legarec peut montrer son dossier. Cliquez sur « 3CX » tout en bas de la fenêtre, puis copiez dans les réglages de 3CX les deux lignes affichées. Ce réglage se fait une fois par ordinateur Windows.',
              'Décrochez toujours dans 3CX, puis cliquez sur « Ouvrir le dossier ». Si vous ne faites rien, une notification « Appel reçu » garde le lien vers le dossier.',
              '« Essayer », au même endroit, montre ce qui se passe pour un numéro, sans téléphoner.',
              'Dans la recherche rapide, tapez un numéro : Legarec montre le dossier qui le porte et propose de l’appeler. Vous pouvez aussi sélectionner un numéro dans une page, puis faire un clic droit et « Appeler ce numéro ».',
            ],
          },
        ],
      },
      {
        id: 'ecrire-e-mail',
        title: 'Écrire et recevoir des e-mails',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans le menu, une pastille bleue compte les messages non lus à côté de « E-mails » (messagerie du cabinet) et de « SMS ». Menu réduit, elle reste sur l’icône, et le nom affiché au survol dit le nombre ; quand un groupe du menu est refermé, son titre porte le total de ce qui attend dedans. Au-delà de 99, elle affiche « 99+ », et elle disparaît quand tout est lu. « Mes messageries » a la sienne dans la colonne de gauche de la page E-mails.',
              'La page [E-mails](/e-mails) montre trois volets : les dossiers, la liste et le message choisi. La liste range les messages par jour ; un objet trop long y finit par « … » : il se lit en entier au survol ou à l’ouverture du message. « Répondre », ou la touche R, ouvre votre réponse sous le message, qui reste lisible ; « Réduire la réponse » la referme sans rien perdre. Les flèches haut et bas montrent chaque message au passage ; il n’est marqué comme lu, pour tout le cabinet, que si vous vous y arrêtez.',
              'Un clic droit sur un message propose « Répondre », « Transférer », « Archiver » et « Voir le dossier du débiteur ».',
              'La page [SMS](/sms) fonctionne de la même façon : la liste, puis la conversation avec le montant dû et le retard. « Appeler » compose le numéro qui a écrit ; « Proposer un échéancier » s’ouvre sur ce dossier ; « Réponse rapide » remplit votre SMS, et « Modèle » y met un texte du cabinet déjà rempli avec le dossier, à relire avant l’envoi. Ctrl et Entrée envoient, après confirmation.',
              'Une notification annonce les nouveaux e-mails de la messagerie du cabinet, sans montrer qui écrit. Cliquez dessus pour ouvrir [E-mails](/e-mails).',
              'Pour écrire : clic droit sur l’icône de Legarec dans la barre des tâches ou le Dock, puis « Écrire un e-mail ». Une adresse tapée dans la recherche rapide, ou sélectionnée puis cliquée à droite, ouvre aussi un nouveau message.',
              'Legarec peut s’ouvrir quand vous cliquez sur une adresse e-mail dans une autre application. Windows : Paramètres › Applications › Applications par défaut, puis Legarec. Mac : Mail › Réglages › Général, « Logiciel de courrier par défaut ». Le message est prêt, et ne part que si vous l’envoyez.',
              'Un mot de passe copié depuis votre coffre s’efface du presse-papiers au bout d’une minute, et n’entre pas dans son historique.',
            ],
          },
        ],
      },
      {
        id: 'fenetres',
        title: 'Travailler avec plusieurs fenêtres',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans [Débiteurs](/debiteurs), la liste est celle d’un logiciel : une ligne par débiteur, des titres de colonnes qui restent visibles, et autant de colonnes que la fenêtre peut en montrer (dans une fenêtre étroite, l’identifiant et les factures passent sous le nom). Un clic sur une ligne montre le dossier à droite ; un double-clic ou « Ouvrir le dossier » l’ouvre. Le bouton en haut du volet, ou le clic droit sur la ligne, l’ouvre dans sa propre fenêtre. Avec un texte très agrandi, le volet n’a plus la place : un clic ouvre le dossier, et le menu s’ouvre par le bouton à gauche du logo.',
              'Au clavier, dans cette liste : ↑ et ↓ passent d’un débiteur à l’autre, Début et Fin vont au premier et au dernier, Entrée ouvre le dossier, Espace coche la ligne, Ctrl + A coche toutes celles sur lesquelles vous pouvez agir et Échap les décoche. Un clic sur le titre « Débiteur », « Montant dû », « Retard » ou « Score de risque » trie la liste ; un troisième clic rend l’ordre d’origine. La liste montre tous les débiteurs trouvés, sans pages ; au-delà de 500, précisez les filtres ou la recherche.',
              'E-mails, SMS, appels, courriers et modèles remplissent la fenêtre : chaque volet défile seul, et la conversation ou l’aperçu reste visible.',
              'Dans [Contentieux](/contentieux), le suivi du dossier choisi s’affiche à droite quand la fenêtre est assez large, sinon sous le tableau.',
              'Ce qui attend tient sur une ligne en haut de la page : son bouton l’ouvre, « Masquer » le referme. À partir de trois filtres, ils sont réunis sous « Filtres ».',
              'Ctrl + Alt + L (⌥ ⌘ L sur Mac) ouvre la recherche rapide depuis n’importe quelle application.',
              'F5 relit les données de la page.',
              'Sur Windows : Alt + ← et Alt + → pour la page précédente ou suivante, Ctrl + W pour fermer la fenêtre, Ctrl + , pour vos préférences. Sur Mac, ces commandes sont dans la barre des menus.',
              'La fenêtre principale occupe toujours tout l’écran : elle se réduit ou se ferme, sans changer de taille. Avec deux écrans, Windows + Maj + flèche la fait passer de l’un à l’autre. Un dossier ouvert dans sa propre fenêtre se déplace et s’agrandit ; sur Windows 11, laissez la souris sur son bouton « Agrandir » pour le placer à côté d’une autre fenêtre.',
            ],
          },
        ],
      },
      {
        id: 'fichiers',
        title: 'Enregistrer, imprimer et partager',
        blocks: [
          {
            kind: 'list',
            items: [
              'Un fichier va dans votre dossier Téléchargements : le message propose « Ouvrir » et « Afficher dans le dossier ». Pour choisir l’endroit à chaque fois, cochez « Demander où enregistrer les fichiers » dans le menu de l’icône, près de l’horloge.',
              'Pour imprimer un document affiché, cliquez sur l’imprimante de sa barre d’outils, ou appuyez sur Ctrl + P (⌘ P sur Mac). Aucun fichier n’est gardé sur l’ordinateur.',
              'Dans [Débiteurs](/debiteurs), clic droit sur une ligne puis « Copier le lien » : collé dans un e-mail, il ouvre le dossier dans l’application, ou dans le navigateur pour qui ne l’a pas. Il n’ouvre le dossier qu’à une personne connectée qui y a accès.',
            ],
          },
        ],
      },
    ],
    related: ['decouvrir-legarec', 'recherche-et-raccourcis'],
    updated: '28/12/2026',
  },
  {
    slug: 'recherche-et-raccourcis',
    category: 'start',
    title: 'Utiliser la recherche et les raccourcis clavier',
    summary: 'Trouver un dossier en quelques touches et naviguer sans la souris.',
    audience: 'Tous les collaborateurs',
    screens: [],
    sections: [
      {
        id: 'recherche',
        title: 'La recherche',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Appuyez sur « / » ou Ctrl K (Cmd K sur Mac), ou cliquez dans le champ de recherche en haut.',
              'Tapez un nom, un numéro SIRET ou SIREN, un numéro de facture, ou un numéro de téléphone entier pour savoir quel débiteur appelle.',
              'Avant de taper : vos dossiers récents, les actions permises à votre rôle (« Nouveau débiteur », « Nouveau créancier »…) et toutes les pages qui vous sont ouvertes. Une action se trouve aussi en la tapant : « nouveau deb ».',
              'Les résultats sont groupés : Débiteurs, Créanciers, Factures, puis Pages, Paramètres (chaque section, par son titre ou son contenu) et Aide (les articles) ; le nom du groupe reste en haut de la liste quand elle défile. Les mots tapés sont en gras dans chaque résultat. Choisissez avec les flèches ↑ ↓ ou la souris, ouvrez avec Entrée ou un clic ; Échap, ou un clic à côté de la fenêtre, la ferme.',
              'Accents et majuscules ne comptent pas, et chaque mot tapé est cherché, dans n’importe quel ordre : « param tech » trouve « Paramètres techniques », « durand fromagerie » trouve « Fromagerie Durand », et le nom du créancier ajouté à celui du débiteur réduit la liste. Une référence de dossier tapée en entier vient en premier. Tant que la réponse n’est pas arrivée, une roue tourne à la place de la loupe, et « Recherche… » s’affiche si rien n’est encore trouvé.',
              'Si le serveur ne répond pas, un message le dit au-dessus de ce qui est trouvé sans lui (pages, paramètres, aide), avec « Réessayer » : la recherche ne dit jamais « Aucun résultat » à tort. La croix du champ, ou « Effacer la recherche » sous « Aucun résultat pour … », vide le champ.',
              'Sur un téléphone, ou avec un texte agrandi sur un petit écran, la recherche occupe tout l’écran : « Fermer », à droite du champ, la referme.',
            ],
          },
          { kind: 'p', text: 'La recherche ne montre que les dossiers auxquels votre rôle donne accès.' },
          {
            kind: 'p',
            text: 'C’est le seul champ de recherche des listes (28/12/2026) : Débiteurs, Créanciers, Échéanciers, Relances, Appels, E-mails, SMS, Contentieux, Bibliothèque, Courriers envoyés, Facturation, Champs de fusion et les onglets « Activité de l’équipe » et « Collaborateurs » de Rapports n’ont plus le leur. Dans l’application web, leurs onglets et leurs filtres les réduisent ; pour un débiteur précis, ouvrez sa fiche par la recherche : ses factures, ses échanges, ses documents et son échéancier y sont réunis. Dans l’application de bureau, tapez les mots dans la recherche puis choisissez la ligne « Dans cette page » pour filtrer la liste affichée. Les Paramètres, la liste des comptes et l’aide n’ont plus de champ non plus : la recherche du haut trouve un paramètre par son nom et un article par les mots de son texte. Les fenêtres où l’on choisit un dossier et le coffre gardent le leur, car la recherche du haut ne peut pas y répondre.',
          },
        ],
      },
      {
        id: 'raccourcis',
        title: 'Raccourcis clavier',
        blocks: [
          { kind: 'p', text: 'Appuyez sur « ? » pour afficher la liste complète. Les raccourcis sont inactifs pendant la saisie dans un champ.' },
          {
            kind: 'table',
            head: ['Action', 'Touches'],
            rows: [
              ['Rechercher', '/ ou Ctrl K'],
              ['Notifications', 'Maj N'],
              ['Afficher la liste des raccourcis', '?'],
              ['Fermer un menu ou une fenêtre', 'Échap'],
              ['Tableau de bord', 'G puis D'],
              ['Débiteurs', 'G puis B'],
              ['Échéanciers', 'G puis E'],
              ['Relances', 'G puis R'],
              ['Appels', 'G puis A'],
              ['E-mails', 'G puis M'],
              ['SMS', 'G puis S'],
              ['Contentieux', 'G puis J'],
              ['Équipe', 'G puis T'],
              ['Paramètres', 'G puis P'],
              ['Action principale de la page', 'N'],
              ['Choisir l’onglet 1 à 9', '1 … 9'],
              ['Valider une fenêtre de confirmation', 'Entrée'],
            ],
          },
          {
            kind: 'p',
            text: 'Quand la téléphonie est reliée, la page Appels a ses propres touches : D pour décrocher, X pour refuser, M pour couper le micro, H pour raccrocher, 1 à 8 pour choisir un résultat, Ctrl Entrée pour enregistrer la qualification.',
          },
        ],
      },
    ],
    related: ['decouvrir-legarec', 'qualifier-un-appel'],
    updated: '30/12/2026',
  },
  // Affichage
  {
    slug: 'regler-l-affichage',
    category: 'display',
    title: 'Régler l’affichage',
    summary: 'Agrandir le texte, renforcer le contraste ou passer en thème sombre.',
    audience: 'Tous les utilisateurs, collaborateurs, créanciers et débiteurs',
    popular: true,
    screens: [{ label: 'Mon compte › Préférences', href: '/compte?onglet=preferences' }],
    sections: [
      {
        id: 'ouvrir',
        title: 'Où régler l’affichage',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Sans rien régler, l’espace, l’espace créancier, l’espace de paiement et le site www.legarec.fr suivent le thème de votre appareil, clair ou sombre, et changent avec lui sans recharger la page.',
              'Sur les pages publiques, la lune en haut de l’écran règle le mode sombre.',
              'Le menu du compte (le rond à vos initiales) choisit le thème clair, sombre ou système ; « Système », le réglage de départ de chaque compte, suit l’appareil. Tous les autres réglages sont dans [Mon compte › Préférences](/compte?onglet=preferences).',
              'Tous les réglages sont dans [Mon compte › Préférences](/compte?onglet=preferences) : « Thème » en tête, le reste sous « Réglages détaillés », qui s’ouvre d’un clic (et de lui-même quand vous avez réglé un affichage à vous). Chaque changement s’applique tout de suite.',
            ],
          },
          {
            kind: 'p',
            text: 'Les réglages sont gardés dans votre profil et vous suivent sur chaque appareil. « Mode malvoyant » a été retiré le 27/12/2026 : qui l’avait activé retrouve l’affichage standard.',
          },
        ],
      },
      {
        id: 'reglages',
        title: 'Chaque réglage',
        blocks: [
          {
            kind: 'list',
            items: [
              'Sous « Réglages détaillés » : taille du texte, de 100 à 150 % par pas de 10 (100, 110, 120, 130, 140, 150 %).',
              'Contraste.',
              'Espacement.',
              'Police.',
              'Repères : Liens soulignés, Focus renforcé (sans lui, aucun cadre n’entoure l’élément actif, même au clavier ; avec lui, un cadre doré et marine), Icônes avec libellé (le nom s’affiche à côté des boutons qui n’ont qu’une icône, comme « Statistiques », « Exporter », « Importer » et « Actualiser » en haut des pages).',
              'Messages : combien de temps les messages de confirmation restent à l’écran.',
              'Animations.',
            ],
          },
          {
            kind: 'p',
            text: '« Thème » (clair, sombre ou celui de l’appareil) reste visible en tête. À 150 %, la plus grande taille de texte, les tableaux s’affichent en fiches : tout reste lisible sans défilement horizontal. « Réinitialiser » revient à l’affichage standard.',
          },
        ],
      },
      {
        id: 'densite',
        title: 'Densité des tableaux',
        blocks: [
          { kind: 'p', text: 'Dans Mon compte › Préférences, « Densité des tableaux » choisit entre Confortable et Compacte.' },
          {
            kind: 'p',
            text: 'Au-delà de 25 lignes, une liste se découpe en pages : « Lignes par page » propose 25, 50 ou 100, et les flèches passent d’une page à l’autre. Changer un filtre revient à la première page. C’est le cas de toutes les listes longues : débiteurs, documents, échéanciers, contentieux, e-mails, SMS, facturation, reversements, notifications, modèles, registre RGPD, et dans l’espace créancier les dossiers, reversements, factures, documents, rapports et demandes répondues.',
          },
        ],
      },
      {
        id: 'formats',
        title: 'Noms, numéros et adresses',
        blocks: [
          {
            kind: 'list',
            items: [
              'Une personne s’écrit prénom puis NOM : « Marie DUBREUIL », quelle que soit la façon dont elle a été saisie.',
              'Une société s’affiche sous le nom saisi par le cabinet plutôt que la raison sociale du répertoire Sirene, qui ne remplace jamais un nom déjà saisi. Les e-mails, les SMS, la relance amiable et la relance ferme portent aussi ce nom ; la mise en demeure, l’échéancier et la facturation gardent la raison sociale du créancier. Les noms ne sont jamais tout en majuscules (les formes juridiques comme SAS ou SARL restent en capitales, comme les sigles : un mot de 2 à 5 lettres sans voyelle, « LG » ou « GHD », s’écrit en capitales même saisi « Lg » ; « Bd », « St » ou « Mr » restent des abréviations).',
              'Un téléphone de France s’écrit « 01 87 88 02 98 », un numéro étranger avec son indicatif (« +32 2 123 45 67 ») ; un clic l’appelle par votre poste.',
              'Une adresse e-mail s’affiche en minuscules ; un clic ouvre votre messagerie.',
              'SIREN « 512 384 920 », SIRET « 512 384 920 00027 », IBAN par groupes de quatre, BIC en capitales sans espace.',
              'Un numéro qui n’est pas un téléphone (RCS, SIREN, IBAN, référence) n’est jamais un lien : l’extension 3CX du navigateur ne le souligne plus et un clic n’appelle personne ; un iPhone ne le prend plus pour un numéro à appeler. Les vrais numéros de téléphone restent cliquables.',
              'Un montant s’écrit avec une espace fine entre les milliers et, par défaut, un point avant les centimes : « 13 547.25 € », ou « 48 200 € » quand il est rond. Le cabinet peut choisir la virgule (« 13 547,25 € ») dans [Paramètres › Cabinet](/parametres/cabinet), « Séparateur des centimes » : le choix vaut pour tous, dans les trois espaces, les PDF, les e-mails, les SMS et les courriers. Les pourcentages et les taux gardent la virgule (« 10,15 % »). Dans un champ, tapez le montant avec le point ou la virgule : « 1250.50 » et « 1 250,50 » sont lus pareil.',
              'Dans les listes (débiteurs, dépôts à valider, plans de paiement, contentieux, appels, fiche d’un créancier, « Mes dossiers » de l’espace créancier) et dans les statistiques (tableau de bord, rapports, chiffres clés), les montants sont arrondis à l’euro, sans centimes ; le montant exact se lit dans la fiche du dossier. Facturation, avoirs, reversements et comptabilité gardent leurs centimes : l’argent y est facturé, encaissé ou viré.',
            ],
          },
          { kind: 'p', text: 'Seul l’affichage change : ce qui a été saisi est conservé tel quel.' },
          {
            kind: 'list',
            items: [
              'Champ de téléphone : le drapeau et l’indicatif du pays (« +33 ») s’affichent devant le numéro, la France d’abord. Touchez le drapeau pour choisir un autre pays ; la liste se cherche en français (« Belgique », « Irlande ») ou par indicatif. Tapez le numéro comme vous le dites, « 06 12 34 56 78 » : il s’affiche ainsi et il est enregistré comme le cabinet l’écrit. Coller ou taper un numéro avec son indicatif (« +32… ») trouve seul le pays. Là où seul un numéro de France est accepté (coordonnées d’un débiteur, interlocuteur d’un créancier, téléphone du service), le drapeau reste celui de la France. Au clavier d’[Appels](/appels), le drapeau suit le numéro tapé.',
              'Champ de montant, de taux ou de nombre : les milliers se séparent pendant la frappe (« 1 250.50 »), le point ou la virgule sont acceptés pour les décimales, et les flèches haut et bas du clavier ajoutent ou retirent une unité. Rien de ce que vous tapez n’est corrigé en silence : un montant hors limites est signalé sous le champ.',
              'SIREN, SIRET, IBAN et code postal se tapent dans leur format : les espaces s’ajoutent seules (« 512 384 920 00027 », « FR76 3000 6000 0112 3456 7890 189 »), seuls les chiffres (et les lettres de l’IBAN) sont acceptés, et un numéro collé, avec ou sans espaces, remplit le champ.',
              'Code reçu ou affiché (double authentification, code de verrouillage, code de signature, code d’accès du débiteur) : une case par chiffre, ou par lettre ; chaque caractère passe à la case suivante, Retour arrière revient en arrière, les flèches gauche et droite passent d’une case à l’autre, et un code collé (« 123 456 ») remplit toutes les cases.',
            ],
          },
        ],
      },
    ],
    related: ['decouvrir-legarec', 'espace-debiteur'],
    updated: '30/12/2026',
  },
  // Dossiers
  {
    slug: 'creer-un-dossier',
    category: 'cases',
    title: 'Créer un dossier et l’affecter à un gestionnaire',
    summary: 'Ouvrir un dossier pour un débiteur, ses coordonnées et ses factures impayées, puis le confier à un gestionnaire.',
    audience: 'Directeur et Responsable du recouvrement',
    role: 'Responsable',
    screens: [
      { label: 'Nouveau débiteur', href: '/debiteurs/nouveau' },
      { label: 'Débiteurs', href: '/debiteurs' },
    ],
    sections: [
      {
        id: 'creer',
        title: 'Créer le dossier',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Débiteurs](/debiteurs) et cliquez sur « Nouveau » (touche N), ou passez par « Créer › Débiteur ».',
              'Dans la liste, sous le nom de chaque débiteur : son SIRET. Un particulier, ou une entreprise dont le SIRET manque, garde la référence du dossier (LGR-…). La même règle vaut dans tout l’espace, fiche, notifications et tableau de bord compris.',
              '1. Créancier : choisissez le créancier. Il doit avoir un mandat actif.',
              '2. Débiteur : entreprise ou particulier. Pour une entreprise, saisissez son SIRET (14 chiffres) : la recherche dans les registres pré-remplit la fiche.',
              '3. Coordonnées : téléphones, e-mails et adresses (« Ajouter un numéro », « Ajouter une adresse »). Une adresse e-mail est contrôlée quand vous quittez le champ : voir [Adresse e-mail contrôlée à la saisie](/aide/enrichir-un-fichier#adresse-saisie).',
              '4. Factures impayées : une ligne par facture. « N° de facture » vide : il est généré automatiquement (référence du dossier suivie de -F1, -F2…). Un numéro déjà enregistré pour ce créancier, dans ce dossier ou un autre, ou saisi deux fois, est gardé dans « Réf. créancier de la facture » et un numéro est généré ; l’historique du dossier l’indique (« N° de facture déjà enregistré »). Le PDF de la facture se joint ensuite depuis le dossier.',
              '5. Suivi : choisissez le gestionnaire (Moi-même, un gestionnaire, ou « À attribuer ») et le scénario de relance.',
              'Vérifiez le récapitulatif et enregistrez.',
            ],
          },
          {
            kind: 'note',
            text: 'Si le débiteur doit aussi à un autre créancier, un avertissement l’indique avant l’enregistrement.',
          },
        ],
      },
      {
        id: 'entreprise',
        title: 'Voir l’entreprise du débiteur',
        blocks: [
          {
            kind: 'p',
            text: 'Dans un dossier, la carte « Identité de l’entreprise » montre ce que le répertoire de l’Insee dit du SIRET du débiteur : raison sociale, état (« Active » ou « Cessée »), forme juridique, date de création, activité, effectif, taille, numéro de TVA, siège et établissement du SIRET. Une adresse déjà écrite dans « Contacts » n’est pas répétée : si le siège ou l’établissement est à cette adresse, sa ligne n’apparaît pas. En bas de la carte, sous un filet, « Source : Insee et INPI » dit d’où viennent ces informations et le jour où elles ont été lues ; rien n’est modifié dans la fiche.',
          },
          {
            kind: 'list',
            items: [
              'Pour une société, la carte se remplit à l’ouverture du dossier. Pour un entrepreneur individuel, dont le numéro désigne une personne, cliquez sur « Chercher dans le répertoire Sirene ».',
              'Legarec garde aussi ces informations pour chaque entreprise débitrice dont un dossier est ouvert, et pour chaque créancier : il les relit tous les mois, avec le SIREN seul. Si le registre ne répond pas à l’ouverture du dossier, la carte montre la dernière lecture, avec sa date. Rien de ce que vous avez saisi n’est remplacé.',
              'Une entreprise cessée porte « Entreprise cessée » dans la colonne « Statut » de la liste des débiteurs et sur la page du créancier. Rien n’est bloqué : à vous de décider de la suite.',
              'La page d’un créancier, section « Convention et contacts », montre la même carte, sans la direction.',
              'Les particuliers et les entrepreneurs individuels débiteurs ne sont jamais interrogés ainsi ; les dates de naissance publiées par le registre ne sont ni lues ni gardées.',
              '« Entreprise cessée » ou « Établissement fermé » : vérifiez une éventuelle procédure avant toute relance.',
              '« Le dossier diffère du répertoire » : le nom ou le code postal du dossier n’est pas celui du répertoire. Rien n’est modifié de lui-même : « Modifier le débiteur » corrige le dossier après votre confirmation.',
              'Seul le SIRET part vers le répertoire. Pas de carte pour un particulier ni pour un débiteur sans SIRET.',
              'Avant une lettre recommandée, le récapitulatif compare aussi l’adresse du dossier à celle du répertoire : voir [Envoyer une relance, un courrier ou une LRAR](/aide/envoyer-une-relance#fiche).',
            ],
          },
          {
            kind: 'p',
            text: 'Au-dessus de cette carte, « Courrier retourné le 05/12/2026 (adresse erronée) : adresse à vérifier » signale un courrier revenu : aucun courrier ne part tant que l’adresse n’est pas confirmée (« Confirmer l’adresse ») ou corrigée (« Modifier le débiteur »). Voir [Suivre un courrier ou une lettre recommandée](/aide/envoyer-une-relance#suivi-courrier).',
          },
        ],
      },
      {
        id: 'attribuer',
        title: 'Attribuer des dossiers',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Débiteurs](/debiteurs), cochez un ou plusieurs dossiers.',
              'Dans « Actions groupées », ouvrez « Attribuer à… » et cliquez sur le gestionnaire, ou sur « Moi-même » : les dossiers cochés lui sont attribués. La liste montre les comptes actifs de l’équipe (Directeur, Responsable, gestionnaires), comme le filtre « Gestionnaire » de la liste.',
              'Moins de 10 dossiers : c’est fait tout de suite, et « Annuler » dans le message les rend à leurs gestionnaires. À partir de 10 dossiers, une confirmation dit combien.',
            ],
          },
          {
            kind: 'p',
            text: 'Les actions groupées (cases à cocher et barre « Actions groupées ») sont réservées au Directeur, sur les dossiers qui lui sont attribués, sauf l’attribution, ouverte aussi au Responsable qui a la délégation administrative (ci-dessous) : Débiteurs (relance, contentieux, attribution), Échéanciers (« Envoyer un rappel » de la prochaine échéance) et Documents (« Télécharger », « Partager au créancier »). Un envoi ou un partage demande toujours une confirmation ; une autre action, à partir de 10 éléments.',
          },
          {
            kind: 'p',
            text: 'Le Responsable du recouvrement voit aussi l’onglet « Sans gestionnaire » quand des dossiers attendent une attribution. Avec la délégation administrative du Directeur, il coche les dossiers qu’il lit (les siens, ceux des gestionnaires et ceux sans gestionnaire) et les attribue de la même façon, pour le compte du Directeur ; sa barre « Actions groupées » ne propose que l’attribution. Sans cette délégation, il ne peut pas attribuer. Les factures importées en lot arrivent sans gestionnaire.',
          },
        ],
      },
    ],
    related: ['statuts-dossier', 'importer-des-creances', 'roles-et-permissions'],
    updated: '02/01/2027',
  },
  {
    slug: 'statuts-dossier',
    category: 'cases',
    title: 'Comprendre les statuts d’un dossier',
    summary:
      'Les onglets de la liste Débiteurs, les sections d’une fiche, les commentaires internes, le score de risque et ce qu’un Directeur voit en lecture seule.',
    audience: 'Tous les collaborateurs qui ont des dossiers',
    popular: true,
    screens: [{ label: 'Débiteurs', href: '/debiteurs' }],
    sections: [
      {
        id: 'liste',
        title: 'La liste Débiteurs',
        blocks: [
          {
            kind: 'p',
            text: 'Les onglets filtrent les dossiers : Tous, En retard, En relance, Promesse / échéancier, Contestés / bloqués, Réglés. « Contestés / bloqués » réunit les dossiers Contesté, Procédure collective, Injoignable et Suspendu. Le Responsable voit aussi « Sans gestionnaire », et le Directeur comme le Responsable voient « Dépôts à valider » quand des créanciers ont déposé des créances.',
          },
          {
            kind: 'p',
            text: 'Pour trouver un débiteur, utilisez la recherche de la barre du haut (« / » ou Ctrl K) : elle cherche par nom, SIRET, SIREN ou numéro de facture, depuis n’importe quelle page. Comme les autres listes de Legarec, la liste n’a plus son propre champ de recherche (28/12/2026) ; les onglets et les filtres « Ancienneté », « Score de risque », « Fiche » et « Gestionnaire » la réduisent, et « Exporter » enregistre la liste telle qu’elle est affichée. Dans l’application de bureau, la ligne « Dans cette page » de la recherche la filtre aussi par mots ; l’entonnoir ouvre les filtres et affiche le nombre de ceux qui sont utilisés, et « + » crée un débiteur (touche N). Leur nom s’affiche au survol.',
          },
          {
            kind: 'p',
            text: 'Un clic n’importe où sur la ligne d’un débiteur ouvre son dossier, comme un clic sur son nom (Ctrl + clic : dans un nouvel onglet) ; la case à cocher et les factures gardent leur propre clic. Il en va de même dans les autres listes : créanciers, relances du jour, courriers, appels passés. « Statistiques », en haut de la page, affiche les chiffres clés (Encours total, En retard, Promesses à contrôler et Recouvré du mois) et les masque de nouveau ; il en va de même sur les autres pages, où ils sont masqués à chaque ouverture. Les filtres Ancienneté, Score de risque (Faible, Moyen, Élevé, Critique, ou « Non applicable ou non lu »), Fiche et Gestionnaire affinent la liste. « Fiche » trouve les dossiers ouverts à compléter (« À compléter », « Sans SIRET », « Sans adresse », « Sans e-mail », « Sans téléphone ») et écrit sous chaque nom ce qui manque. Le SIRET et l’adresse vides d’une société se remplissent seuls, en quelques minutes, avec ceux de son siège au registre des entreprises, si le nom est le même et si la société n’a pas cessé ; ce que vous avez saisi n’est jamais remplacé, et l’historique du dossier le note. Dans la liste, la colonne « Score de risque » donne en pastille le niveau du score BODACC du débiteur, « Non applicable » pour un particulier ; la note sur 100 est sur sa fiche. La prochaine action ne figure pas dans la liste : elle est sur la fiche du débiteur. « Exporter » télécharge la liste filtrée : choisissez « Fichier Excel » (.xlsx), ou « Fichier CSV » pour un autre logiciel.',
          },
        ],
      },
      {
        id: 'blocages',
        title: 'Contesté, Procédure collective, Injoignable, Suspendu',
        blocks: [
          {
            kind: 'list',
            items: [
              'Quand un débiteur a plusieurs factures, son statut suit la plus importante de celles qui restent dues : une facture contestée d’abord, puis un échéancier, puis une promesse. Chaque facture garde son propre statut, dans l’onglet Factures. « Contentieux », « Procédure collective » et « Suspendu » passent avant.',
              '« Nouveau » : rien n’a encore été fait. Dès le premier courrier, ou dès que le statut d’une facture change, le débiteur passe « En retard » si une échéance est dépassée.',
              '« En relance » : s’affiche seul dès qu’une relance est partie par e-mail ou par courrier ; « Mise en demeure », dès que la mise en demeure est partie. « Promesse » disparaît seule le lendemain du jour promis si le paiement n’est pas arrivé, et « Réglé » s’affiche quand toutes les factures sont payées.',
              'Si une seule facture est contestée, le débiteur s’affiche « Contesté », mais seule cette facture n’est plus réclamée. Les relances continuent pour les autres.',
              '« Contesté » (auparavant « Litige ») : le débiteur conteste la créance, depuis l’espace de paiement ou au téléphone. Relances, rappels d’échéance et liens de paiement sont arrêtés jusqu’à « Lever la contestation », sur la fiche.',
              '« Procédure collective » : s’affiche seul dès qu’une procédure du débiteur est publiée au BODACC (sauvegarde, redressement, liquidation), et disparaît quand le Responsable ou un Directeur lève la suspension. Les relances sont arrêtées et la fiche indique la date limite pour déclarer la créance. Un dossier au contentieux garde « Contentieux ».',
              '« Injoignable » : s’affiche seul quand tous les numéros et adresses e-mail du dossier sont invalides et que les courriers reviennent, ou qu’il n’y a pas d’adresse postale. Ajoutez un contact ou corrigez l’adresse : le dossier retrouve son statut. Un dossier où rien n’a encore été saisi n’est pas « Injoignable ».',
              '« Suspendu » : le créancier demande d’attendre. Sur la fiche, « Autres actions » (« Plus d’actions » sur un écran moins large) puis « Suspendre à la demande du créancier », le motif dans la liste, et la confirmation. Relances, rappels d’échéance, liens de paiement et campagnes d’appels s’arrêtent, et le créancier voit « Suspendu » dans son espace. « Reprendre le recouvrement », en haut de la fiche, rend au dossier le statut qu’il avait.',
            ],
          },
        ],
      },
      {
        id: 'fiche',
        title: 'La fiche d’un dossier',
        blocks: [
          {
            kind: 'list',
            items: [
              'Vue d’ensemble : synthèse, contacts (nom et fonction s’ils sont connus, sinon « Contact principal non renseigné » ; adresse sur deux lignes, rue puis code postal et ville), mandat, scénario de relance, et les 5 dernières actions de l’historique (« Voir tout l’historique » ouvre l’onglet « Historique », page par page, 25 actions par page).',
              'Factures (17/12/2026) : chaque facture du dossier, avec son « N° facture » (celui du créancier), sa « Réf. facture » (la référence Legarec, « LGR- » suivi de 8 lettres et chiffres, unique et jamais modifiée, affichée en deux blocs de quatre, « LGR-7KQ2-MZ9P », pour la lire au téléphone ; la recherche en haut de page la retrouve tapée en minuscules, avec ou sans tirets ni espaces), son échéance et son retard, « Montant principal », « Total à payer » (intérêts et frais compris, avec ce qu’il reste dès qu’un paiement est enregistré) et son statut (sur un téléphone, une fiche par facture). Chaque statut a sa couleur, en pastille ; un clic sur la pastille d’une facture ouvre la liste des statuts. Les pastilles « Statut des factures », au-dessus du tableau, n’affichent que les factures d’un statut (« Tous les statuts » les montre toutes) ; seuls les statuts présents dans le dossier y sont. Un clic sur une facture, ou sur « Détail », ouvre une fenêtre avec son statut, ses dates, son retard, la part déjà payée et le ticket de ses montants : Montant principal + Intérêts + Frais = Total à payer, puis − Total payé = Reste à payer quand un paiement lui a été imputé (« Précédente » et « Suivante » passent d’une facture à l’autre).',
              'Historique : toutes les actions, avec leur auteur. « Afficher » n’en garde qu’une sorte : relances et courriers, appels, e-mails et SMS, paiements et échéanciers, documents, notes, vie du dossier. Une simple lecture du dossier n’y figure pas : celle du Directeur sur le dossier d’un autre est dans le journal des actions. Quand le débiteur se connecte à l’espace de paiement avec son code d’accès, la ligne « Espace consulté le … » (date et heure) s’y ajoute, au plus une fois par jour ; le créancier ne la voit pas.',
              'Échanges : courriers, relances par e-mail, e-mails des collaborateurs et du débiteur, SMS envoyés et reçus, appels (« Écouter » sur un appel dont l’enregistrement est gardé, « Lire la transcription » sur un appel résumé par l’assistant IA, pour le Directeur, le Responsable du recouvrement et le Développeur, chaque écoute et chaque lecture au journal d’audit) et messages de l’espace paiement, du plus récent au plus ancien. Un e-mail porte son objet, un SMS son texte, avec « De … » (l’expéditeur) ou « Par … » (le collaborateur) et son état (« En attente », « Envoyé », « Distribué » pour un SMS confirmé, « Erreur ») ; « Ouvrir la conversation » ouvre sa conversation dans E-mails ou SMS. Un texte reçu s’affiche sans le code d’accès. « Envois automatiques » ne garde que ce qui est parti par Resend (e-mails), SMS Partner (SMS) ou MySendingBox (courriers), le nom du service sur chaque ligne ; les fichiers (copie du courrier, preuve de dépôt, accusé de réception) sont dans l’onglet « Documents » ([Suivre un courrier](/aide/envoyer-une-relance#suivi-courrier)).',
              'Documents : les courriers, pièces et quittances du dossier, par catégorie. Un clic sur un document l’ouvre dans une fenêtre : aperçu, statut, « Télécharger », « Partager au créancier », « Envoyer » et « Historique », comme dans [Bibliothèque](/documents) ; « Fermer » ou Échap y met fin.',
              'Déposer des fichiers dans un dossier : au-dessus des documents d’un dossier ouvert sur lequel vous agissez, glissez des PDF ou des images dans « Déposez des fichiers dans ce dossier » (10 Mo au plus par fichier, plusieurs à la fois), ou utilisez « Choisir des fichiers », puis « Déposer ». La confirmation récapitule le dossier, chaque fichier et sa taille. Chaque fichier affiche ensuite son état : « Envoi en cours… », « Déposé », ou « Refusé » avec la raison ; la liste se met à jour. Un fichier déposé va dans ce dossier seulement, même s’il cite la facture d’un autre dossier : dans « Factures du créancier » s’il cite une seule facture du dossier (le débiteur la télécharge alors dans son espace, une fois le fichier analysé par l’antivirus), sinon dans « Justificatifs et preuves ». Le Directeur, en lecture seule sur le dossier d’un autre collaborateur, ne voit pas cette zone, et un dossier réglé ou irrécouvrable n’en a pas.',
              'Échanges : chaque échange sur une frise, derrière l’icône de son canal, ce que le débiteur a envoyé sur fond bleu ; chaque filtre dit combien il en garde.',
              'Contacts (22/12/2026) : l’interlocuteur principal et l’adresse postale, puis les adresses e-mail et les téléphones du débiteur, avec leur état, « Appeler » ou « Écrire », et « Modifier » pour vérifier un contact, le marquer invalide ou en faire celui par défaut. Quand le dossier ne dit pas à qui est une adresse, l’écran affiche le nom qu’elle laisse deviner (« p.nom@… ») : il est supposé, vérifiez-le avant de vous y fier. « Ajouter un contact » en saisit un. Tant que le débiteur n’a aucune adresse e-mail valide, la carte « Contacts », à droite des autres onglets, le dit et propose « Ajouter une adresse e-mail ». « Contacts proposés » montre ce que l’entreprise publie d’après Société Contacts, le premier e-mail et le premier téléphone étant « Suggéré par défaut » ; rien n’entre dans le dossier sans « Ajouter ». Cette lecture demande une clé dans Secrets et clés, ne concerne que les sociétés et se refait au plus une fois par mois. À l’ouverture de l’onglet, une recherche des e-mails et des téléphones part aussi seule avec le SIRET du débiteur : elle prend quelques minutes, compte dans votre abonnement Société Contacts et se fait au plus une fois par mois et par SIRET. Legarec la suit jusqu’au bout, même si elle dure plusieurs heures : vous pouvez quitter la page. Si elle n’aboutit pas, l’écran dit pourquoi (clé refusée, abonnement, quota atteint, service indisponible, réponse trop longue) et « Relancer la recherche » en lance une autre, comptée elle aussi.',
              'Documents : les catégories, puis la liste, et sous elle la zone pour déposer des fichiers.',
              '« Ajouter une note », dans l’historique : par défaut, la note reste dans l’équipe. Avec « Visible aussi du créancier », et après confirmation, le créancier la lit dans le détail du dossier de son espace (« Note du cabinet ») et dans son rapport mensuel, sans votre nom ; le code d’accès du débiteur y est masqué. Une note ne se modifie ni ne se retire.',
              '« Résumer la conversation avec l’IA », sous la note, lit les derniers échanges du dossier (e-mails, SMS, messages de l’espace paiement, résultats et notes d’appel) et propose un texte de suivi. « Appliquer » le place dans « Note », où vous le relisez et le corrigez ; « Annuler » remet le vôtre. Rien n’entre dans l’historique sans « Ajouter la note ». Les noms et coordonnées connus et le code d’accès sont masqués avant l’envoi à l’IA ; les commentaires internes ne partent jamais. La fonction « Notes de suivi » s’active dans [Paramètres › Assistant IA](/parametres/ia).',
              'Score : pour une entreprise ou un entrepreneur individuel, le score BODACC en jauge, ce qui le fait et les annonces publiées ([détail](/aide/statuts-dossier#score-bodacc)).',
            ],
          },
          {
            kind: 'p',
            text: 'Dans la liste [Débiteurs](/debiteurs), la colonne « Factures » s’ouvre d’un clic (« 3 factures ») : chaque facture avec le numéro du créancier, sa référence Legarec (LGR-…), son échéance et ses jours de retard, ce qui reste à payer et son état ; « Ouvrir les factures du dossier » mène à l’onglet « Factures » de la fiche. Échap referme la bulle.',
          },
          {
            kind: 'p',
            text: 'En tête de la fiche : le nom du débiteur et son statut, les boutons d’action, puis Créancier, SIRET (la référence du dossier pour un particulier ou tant que le SIRET manque), Réf. créancier et Gestionnaire, chacun sous son libellé. Dessous, « Relances envoyées », « Score de risque », « Score BODACC » et « Prochaine action », avec sa date. Les montants de chaque facture sont dans l’onglet « Factures » : « Détail » ouvre une addition posée, montants alignés et toujours avec leurs centimes (Montant principal + Intérêts + Frais = Total à payer, − Total payé = Reste à payer). La carte « Espace paiement » (pour qui agit sur le dossier) donne ce que le débiteur saisit pour se connecter : son identifiant (SIREN d’une entreprise, référence du dossier d’un particulier) et son code d’accès, avec à côté le bouton qui le régénère après confirmation, puis « Ouvrir » et « Copier le lien » vers son espace sur paiement.legarec.fr : une fois le premier courrier envoyé, l’identifiant y est déjà rempli et il ne reste que le code à saisir. Ni l’identifiant ni le code ne se lisent dans ce lien. Dans « Identité de l’entreprise », l’activité tient sur une ligne : le code et l’intitulé court de l’Insee, l’intitulé complet au survol. La carte « Contacts », à droite, réunit l’interlocuteur (ses initiales, son nom et sa fonction), puis les « Téléphones » et les « E-mails » du débiteur, chacun derrière son icône avec sa vérification ; une adresse écartée est barrée, avec « Adresse invalide » et sa raison ; enfin l’adresse postale. Dans l’onglet « Contacts », tout est réuni dans la liste et la carte ne s’affiche pas. Les intérêts et les frais sont ceux que l’application calcule déjà : intérêts de retard au taux du mandat, indemnité de 40 € par facture entre professionnels si le mandat la prévoit, jamais pour un particulier ; un paiement va d’abord aux intérêts, puis au principal de la facture la plus ancienne, puis aux frais. Sous « Relances envoyées », où en est le scénario de relance du dossier : étapes faites sur le total et la prochaine, ou « Aucun scénario de relance ».',
          },
          {
            kind: 'list',
            items: [
              'Statuts d’une facture : « À traiter » (toute nouvelle facture), « En cours de traitement », « Partiellement réglée », « Facture réglée », « Promesse de paiement », « Échéancier », « Demande de duplicata », « Contestée », « Annulée par avoir », « Irrécouvrable ». Pour le changer, cliquez sur la pastille du statut dans la ligne de la facture : un menu montre les statuts possibles dans leur couleur, l’actuel coché ; flèches et Entrée au clavier, Échap pour fermer. « Partiellement réglée » n’y figure que si un paiement a été reçu.',
              '« Contestée » : la facture reste due, mais les relances, les courriers et les campagnes d’appels ne la réclament plus ; s’il ne reste qu’elle à payer, plus aucune relance ne part.',
              '« Annulée par avoir » (le créancier l’annule) et « Irrécouvrable » (close sans paiement) : après confirmation, son montant restant sort du « Reste à payer », sans intérêts ni frais, et la ligne indique le montant retiré. Un autre statut le rétablit. Impossible tant qu’un échéancier est en attente ou en cours sur le dossier. Un dossier avec une facture irrécouvrable ne passe pas seul à « Réglé » et ne reçoit pas d’attestation de solde.',
              'Qui agit sur le dossier change le statut depuis la ligne de la facture ; « Annuler » dans le message qui suit remet le précédent. Chaque changement est noté dans l’historique (« Statut de facture modifié ») et au journal d’audit. Le Directeur, en lecture seule sur le dossier d’un autre collaborateur, voit le statut sans pouvoir le changer.',
              '« À traiter » devient seule « En cours de traitement » dès qu’une relance est partie par e-mail ou par courrier.',
              '« Partiellement réglée » et « Facture réglée » suivent les paiements : une partie, puis tout le principal. Si un chèque revient impayé et qu’il ne reste aucun paiement, la facture redevient « En cours de traitement ».',
              '« Promesse de paiement » s’affiche seule quand un appel est qualifié ainsi, pour les factures à traiter ou en cours. Le lendemain du jour promis, sans paiement complet, la facture redevient « En cours de traitement » ou « Partiellement réglée » ; de même si la qualification est retirée.',
              '« Échéancier » s’affiche seul quand l’échéancier du dossier devient actif, puis disparaît s’il est rompu ou annulé.',
              'Quatre statuts restent votre choix : « Demande de duplicata », « Contestée », « Annulée par avoir » et « Irrécouvrable ». L’application ne les retire pas avant le paiement complet.',
            ],
          },
          {
            kind: 'p',
            text: 'Sauf sur un très grand écran (1680 px et plus), seuls « Enregistrer un paiement » et « Appeler » restent visibles : « Plus d’actions » ouvre les autres (« Proposer un échéancier », « Envoyer une relance », « Envoyer un lien de paiement » et « Modifier le débiteur »). Pour un autre courrier qu’une relance, ouvrez l’onglet « Documents », puis « Nouveau courrier ». « Envoyer une relance », « Envoyer un lien de paiement » et « Suspendre à la demande du créancier » s’ouvrent dans une fenêtre au-dessus de la fiche (Échap ou « Annuler » la ferme). À côté des onglets, « Contacts » montre au plus deux téléphones et deux e-mails, le contact par défaut puis les vérifiés d’abord ; « Voir tous les contacts » ouvre l’onglet « Contacts », qui les donne tous, adresses invalides comprises.',
          },
          {
            kind: 'p',
            text: 'Les boutons d’action : « Proposer un échéancier », « Enregistrer un paiement », « Envoyer une relance », « Envoyer un lien de paiement » et « Appeler ». L’adresse de la fiche porte le SIRET du débiteur (/debiteurs/ suivi du SIRET), suivi de la référence du dossier quand vous lisez plusieurs dossiers de ce débiteur ; pour un particulier ou un entrepreneur individuel, un identifiant interne le remplace. La fiche d’un créancier s’ouvre de même par son SIREN (/creanciers/ suivi du SIREN). Les anciens liens restent valables. La section ouverte est dans l’adresse (?onglet=factures, par exemple) : un lien copié rouvre la même section. « Modifier le débiteur » (Responsable du recouvrement, Directeur et Développeur, sur un dossier où ils agissent) corrige le nom et le type, pour tous les dossiers du débiteur, ainsi que le SIRET, l’adresse et l’interlocuteur de ce dossier, après confirmation ; la modification est notée dans l’historique et au journal d’audit. Une entreprise est identifiée par son SIRET : sans SIRET connu, la fiche affiche « SIRET à compléter ».',
          },
          {
            kind: 'p',
            text: '« Modifier le débiteur » (Directeur et Responsable du recouvrement) ouvre une fenêtre au-dessus du dossier, en deux parties. « Dans tous ses dossiers » : le nom et le type, chez tous les créanciers. « Dans ce dossier seulement » : le SIRET, l’adresse (proposée pendant la saisie), l’interlocuteur et sa fonction ; « Chercher dans le répertoire Sirene » peut reprendre le SIRET et l’adresse du siège. Une confirmation récapitule ce qui change. Fermer la fenêtre avec une saisie en cours demande d’abord si vous voulez la perdre.',
          },
          {
            kind: 'p',
            text: '« Demander au créancier » ouvre une fenêtre au-dessus du dossier (Échap ou « Annuler » la ferme) : choisissez la demande (pièce manquante, accord sur un échéancier ou autre demande) et écrivez le message. Elle dépose la demande dans l’onglet « Demandes » de l’espace créancier, après confirmation : chaque compte actif de cet espace en est averti par un e-mail qui ne dit rien du dossier, et l’envoi est noté dans l’historique. Sans compte actif dans son espace, la demande part par e-mail au contact principal du créancier (le destinataire l’indique, la confirmation le récapitule) : l’e-mail contient la demande, la référence du dossier et celle du créancier, sans lien ni autre donnée du débiteur, et le créancier répond par e-mail à l’adresse du recouvrement ou par téléphone ; n’écrivez dans le message que le nécessaire. Sans compte actif ni contact principal avec une adresse e-mail, la demande ne part pas : ajoutez le contact depuis la fiche du créancier, invitez un compte depuis Rapports › Équipe, ou appelez-le. La carte « Demandes au créancier » de la fiche montre les demandes en attente, puis les réponses ; les pièces jointes du créancier arrivent dans Documents (« Pièce déposée par le créancier »). Chaque réponse est notée dans l’historique et signalée au gestionnaire du dossier, ou au Responsable du recouvrement pour un dossier sans gestionnaire. « Annuler la demande » la retire de l’espace créancier tant qu’elle attend sa réponse, après une confirmation qui récapitule la demande (« Garder la demande » pour renoncer) ; le créancier n’est pas prévenu, et l’e-mail déjà parti au contact principal n’est pas rappelé. Après un courrier revenu, la demande « Adresse à vérifier » part d’elle-même dans l’espace du créancier (voir [Envoyer une relance](/aide/envoyer-une-relance)).',
          },
          {
            kind: 'p',
            text: '« Rédiger avec l’IA », sous le message, propose un texte : notez l’essentiel (« bon de livraison de la facture de septembre »), puis « Appliquer » place la proposition dans « Message », où vous la relisez et la modifiez ; « Annuler » remet votre note. Rien ne part sans « Envoyer la demande » et sa confirmation. Votre note, les montants, les numéros et les dates des factures partent vers le fournisseur d’IA ; les noms et coordonnées connus du dossier et le code d’accès sont masqués avant l’envoi, et la note est effacée dès que l’IA l’a lue. Le bouton est grisé tant que « Demandes au créancier » n’est pas activé dans [Paramètres › Assistant IA](/parametres/ia).',
          },
        ],
      },
      {
        id: 'adresse-e-mail',
        title: 'Adresse e-mail écartée',
        blocks: [
          {
            kind: 'p',
            text: 'Une adresse écartée des envois automatiques s’affiche sous les contacts de la fiche, « Adresse invalide », avec sa raison : un rebond de Resend, ou « vérification Hunter.io le … » pour une adresse écartée avant le 19/12/2026. Ce service de vérification est retiré : plus aucune adresse n’est vérifiée avant l’envoi, seul un rebond écarte une adresse.',
          },
          {
            kind: 'p',
            text: '« Utiliser quand même », à côté d’une adresse écartée par Hunter.io, la remet en service (« Annuler » dans le message qui suit) : l’historique note « Adresse e-mail rétablie ». Aucune n’est remise en service d’elle-même.',
          },
        ],
      },
      {
        id: 'score-risque',
        title: 'Score de risque',
        blocks: [
          {
            kind: 'p',
            text: 'Pour une entreprise dont la forme juridique est connue, les chiffres de la fiche affichent un score de risque et, dessous, les faits qui l’expliquent, par exemple « Élevé », puis « 2 promesses non tenues ». Il est indicatif et n’entraîne aucune décision automatique. Il n’existe ni pour un particulier, ni pour un entrepreneur individuel, ni quand la forme juridique est inconnue, ni pour un dossier clos.',
          },
          {
            kind: 'list',
            items: [
              '« Élevé », en rouge : une procédure collective publiée au BODACC, deux promesses de paiement non tenues, ou plus de 90 jours de retard avec plus de 10 000 € dus.',
              '« Moyen » : une promesse non tenue, ou plus de 60 jours de retard.',
              '« Faible » : dans les autres cas.',
            ],
          },
          {
            kind: 'p',
            text: 'Une promesse est non tenue quand son jour est passé sans que le dossier ait reçu, depuis l’appel, le montant promis ; un chèque impayé ne compte pas. Le retard part de l’échéance de la plus ancienne facture impayée, et le montant est ce qui reste dû en principal.',
          },
        ],
      },
      {
        id: 'score-bodacc',
        title: 'Score BODACC',
        blocks: [
          {
            kind: 'p',
            text: 'Pour une entreprise débitrice dont le SIREN est connu, Legarec lit les annonces publiées au BODACC (Bulletin officiel des annonces civiles et commerciales) : à l’ouverture du dossier, puis chaque semaine tant qu’un dossier est en cours, et quand vous cliquez sur « Actualiser » dans l’onglet « Score de risque » de la fiche (une fois toutes les 10 minutes au plus pour un même débiteur ; « Actualiser » s’affiche pour qui agit sur le dossier ouvert). Seul le SIREN est envoyé à l’API ouverte du BODACC (DILA), jamais le nom du débiteur ni sa dette. Un particulier n’est jamais interrogé : la fiche affiche « Non applicable (particulier) » ; un entrepreneur individuel non plus : « Non applicable (entrepreneur individuel) ».',
          },
          {
            kind: 'p',
            text: 'Le score BODACC est une note de 0 à 100 qui mesure le risque de ne pas recouvrer la créance d’après le BODACC : 0, aucun signe ; 100, le risque le plus élevé. Il est calculé par des règles fixes, sans IA, et n’entraîne aucune décision automatique : il vous informe. Chaque facteur ajoute ses points, jusqu’à 100 :',
          },
          {
            kind: 'list',
            items: [
              'Procédure collective : 90 pour une liquidation clôturée pour insuffisance d’actif, 80 pour une liquidation judiciaire, 70 pour un plan de cession, 60 pour un redressement judiciaire (ou une procédure de rétablissement professionnel), 50 pour une sauvegarde, 40 pour un plan de sauvegarde ou de redressement en cours, 0 une fois la procédure terminée.',
              'Radiation du registre : 80.',
              'Dissolution publiée : 40.',
              'Vente ou cession du fonds par le débiteur depuis moins de deux ans : 25.',
              'Comptes non déposés : 15 quand une société tenue de publier ses comptes (SNC, SARL, SA, SAS), immatriculée depuis plus de deux ans ou d’âge inconnu, n’a publié aucun dépôt des comptes d’un exercice clos depuis moins de deux ans.',
              'Changements récents : 5 par changement de direction, de siège ou de capital publié depuis un an, 15 au plus.',
              'Ancienneté de l’entreprise : 10 si elle est immatriculée depuis moins de deux ans, 5 depuis moins de cinq ans, 0 au-delà ou si aucune immatriculation n’est publiée.',
            ],
          },
          {
            kind: 'p',
            text: 'Niveaux : « Faible » de 0 à 24, « Moyen » de 25 à 49, « Élevé » de 50 à 74, « Critique » de 75 à 100. L’onglet « Score » de la fiche (entreprises et entrepreneurs individuels) montre le score en jauge, de la couleur de son niveau, avec son chiffre et son niveau, puis le place sur l’échelle des quatre niveaux (un repère sur la barre, le niveau atteint en couleur). « Ce qui fait le score » liste les facteurs qui comptent, du plus lourd au plus léger, chacun avec son constat, ses points sur son maximum et une barre ; les facteurs sans point se déplient sous « N facteurs sans point ». Les annonces trouvées suivent en frise, de la plus récente à la plus ancienne : date de publication, type, jugement ou description, tribunal, mandataire judiciaire quand le jugement le nomme, et « Voir l’avis ». Une annonce annulée au BODACC ne compte plus. Le score BODACC ne remplace pas le « Score de risque » affiché en tête de la fiche, qui est celui du dossier et suit ses propres règles. Le créancier ne voit pas le score BODACC.',
          },
          {
            kind: 'note',
            text: 'La lecture se règle dans [Paramètres techniques › Score de risque](/parametres/techniques/bodacc), page ouverte au Développeur et au Directeur : elle montre aussi le calcul, le barème complet (chaque constat et ses points) et « Simuler un score », qui additionne les points des constats choisis sans rien lire ni enregistrer. Hors du serveur de production, les annonces sont simulées.',
          },
        ],
      },
      {
        id: 'lecture',
        title: 'Lecture seule',
        blocks: [
          {
            kind: 'p',
            text: 'Le Directeur lit tous les dossiers mais n’agit que sur les siens. Sur un dossier d’un autre collaborateur, la fiche affiche « Lecture seule » et aucun bouton d’action.',
          },
        ],
      },
      {
        id: 'procedure-collective',
        title: 'Procédure collective publiée au BODACC',
        blocks: [
          {
            kind: 'p',
            text: 'Chaque matin, Legarec lit au BODACC les avis de procédures collectives publiés ces derniers jours (sauvegarde, redressement, liquidation judiciaire, plans, clôtures) et les compare aux SIREN des débiteurs dont un dossier est ouvert : pour cette veille, aucun SIREN n’est envoyé au BODACC, tous les avis du jour sont téléchargés, puis comparés dans Legarec. Un entrepreneur individuel est concerné comme une société, dès que son SIREN est connu. La lecture des annonces de chaque entreprise débitrice ([Score BODACC](/aide/statuts-dossier#score-bodacc)), qui envoie son SIREN seul, trouve aussi une procédure en cours avant l’ouverture du dossier (publiée depuis moins de dix ans et non terminée) : elle suspend le dossier de la même façon.',
          },
          {
            kind: 'list',
            items: [
              'Chaque dossier ouvert du débiteur, quel que soit le créancier, reçoit la ligne « Procédure collective publiée au BODACC » dans son historique, avec la nature du jugement et sa date.',
              'Le gestionnaire du dossier et le Responsable du recouvrement reçoivent une notification, qui rappelle de déclarer la créance au mandataire judiciaire dans les 2 mois de la publication au BODACC. Le créancier la voit sur son dossier, dans Mes dossiers de son espace : « Le débiteur fait l’objet d’une procédure collective », le jugement, la date de publication au BODACC et le délai de deux mois pour déclarer une créance née avant le jugement, avec le rappel que le cabinet suspend ses relances et revient vers lui. Une suspension levée ne s’y affiche plus.',
              'La fiche affiche en rouge « Le débiteur fait l’objet d’une procédure collective ». La première ligne dit quoi faire, par exemple « Déclarez la créance au mandataire judiciaire avant le 20/01/2027 (18 jours restants) », ou que le délai a expiré. Dessous, le jugement, la publication au BODACC, le tribunal et le mandataire judiciaire ou le liquidateur, quand l’avis les donne. La date est calculée à deux mois de la publication au BODACC d’un jugement d’ouverture (article R. 622-24 du Code de commerce ; quatre mois pour un créancier établi hors de France métropolitaine) ; vérifiez-la sur l’avis, avec « Voir l’avis au BODACC ».',
              'Plus rien ne part vers le débiteur : relances, courriers, SMS, rappels d’échéance, liens de paiement et PDF de la page Rédaction sont refusés avec le motif « le débiteur fait l’objet d’une procédure collective », et le débiteur n’est plus proposé dans la file d’[Appels](/appels).',
            ],
          },
          {
            kind: 'p',
            text: '« Lever la suspension » (Responsable du recouvrement, et Directeur sur ses dossiers) rend les envois possibles malgré la procédure, par exemple sur accord du mandataire judiciaire. Le récapitulatif reprend l’avis, sa date de publication et le tribunal ; le motif, de 10 caractères au moins, est conservé dans l’historique du dossier, et la levée est notée au journal d’audit. Elle vaut pour les avis affichés : un nouvel avis publié pour ce débiteur suspend de nouveau le dossier. Une clôture de la procédure ou un plan met l’alerte à jour mais ne lève rien d’elle-même : c’est à vous de décider de la suite (lever la suspension, clôturer le dossier, le rendre au créancier). Après « Lever la suspension », « Annuler » dans le message qui suit rétablit la suspension (pendant 15 minutes, par la personne qui l’a levée) ; l’historique note « Suspension rétablie (procédure collective) » et le journal d’audit la garde.',
          },
        ],
      },
    ],
    related: ['creer-un-dossier', 'envoyer-une-relance', 'enregistrer-un-paiement'],
    updated: '02/01/2027',
  },
  // Créanciers
  {
    slug: 'creer-un-creancier',
    category: 'creditors',
    title: 'Créer un créancier et son mandat',
    summary: 'Fiche, interlocuteurs, mandat, compte de reversement et accès à l’espace créancier.',
    audience: 'Directeur et Responsable du recouvrement',
    role: 'Responsable',
    screens: [
      { label: 'Créanciers', href: '/creanciers' },
      { label: 'Nouveau créancier', href: '/creanciers/nouveau' },
    ],
    sections: [
      {
        id: 'creer',
        title: 'Créer la fiche',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Créanciers](/creanciers) et cliquez sur « Nouveau ».',
              '1. Identité : commencez par le SIREN, le répertoire Sirene remplit le reste (raison sociale, adresse, et le secteur, tiré de l’activité principale). Le créancier n’a pas de SIRET : la liste et la fiche affichent son SIREN.',
              '2. Interlocuteurs : le principal reçoit les relevés, les factures et les demandes d’accord.',
              '3. Mandat : conditions appliquées aux dossiers confiés (commission, durée maximale d’échéancier, accord pour la mise en demeure…).',
              '4. Compte de reversement : IBAN, BIC et titulaire. Réservé au Directeur et, par délégation, au Responsable ; l’IBAN est chiffré.',
              '5. Espace créancier : accès à partenaires.legarec.fr. Les comptes s’invitent ensuite depuis Équipe.',
              'Cliquez sur « Créer le créancier ».',
            ],
          },
        ],
      },
      {
        id: 'page-creancier',
        title: 'La page d’un créancier',
        blocks: [
          {
            kind: 'p',
            text: 'Ouvrez un créancier depuis [Créanciers](/creanciers) : « Portefeuille », « Reversements », « Activité » et « Convention et contacts ». Dans l’application de bureau, « Portefeuille » liste tous ses débiteurs page par page, comme Débiteurs, et la recherche de la barre du haut les filtre ; à droite, sa convention, ses reversements et son interlocuteur. Un clic sur un débiteur le montre à leur place, la croix revient au créancier, un double clic ouvre le dossier.',
          },
        ],
      },
      {
        id: 'siren',
        title: 'Corriger le SIREN',
        blocks: [
          {
            kind: 'p',
            text: 'Un SIREN mal saisi se corrige dans la fiche du créancier : « Modifier » (en haut de la fiche), champ « SIREN » de « 1. Identité », puis « Enregistrer ». Réservé au Directeur et au Responsable du recouvrement. Le nouveau numéro doit être valide et ne pas appartenir à un autre créancier (« Un créancier porte déjà ce SIREN. »). Il figure ensuite sur les courriers et les factures ; « Annuler » dans le message de confirmation remet l’ancien.',
          },
        ],
      },
      {
        id: 'modifier',
        title: 'Modifier la fiche',
        blocks: [
          {
            kind: 'p',
            text: '« Modifier » (en haut de la fiche du créancier) ouvre le même formulaire que la création, dans le même ordre. Dès qu’un champ change, un bandeau en bas de l’écran nomme ce qui n’est pas enregistré : « Enregistrer » l’enregistre, « Annuler » remet la fiche comme elle était. Quitter la page avant d’enregistrer demande une confirmation.',
          },
        ],
      },
      {
        id: 'avenant',
        title: 'Modifier un mandat : l’avenant',
        blocks: [
          {
            kind: 'p',
            text: 'Les conditions d’un mandat ne se corrigent que par un avenant daté. Dans la fiche du créancier, « Modifier » (en haut de la fiche ; la carte « Convention de mandat » n’a plus son propre bouton), puis « Préparer un avenant ». Saisissez les nouvelles conditions et « Enregistrer l’avenant », ou « Abandonner l’avenant ». La carte « 3. Mandat » montre les conditions en vigueur rangées comme dans l’onglet « Convention et contacts », au-dessus des versions du mandat.',
          },
          { kind: 'note', text: 'Sans mandat actif, aucun dossier ne peut être ouvert pour ce créancier.' },
        ],
      },
      {
        id: 'conditions',
        title: 'Lire le mandat : l’onglet « Convention et contacts »',
        blocks: [
          {
            kind: 'p',
            text: 'Dans la fiche du créancier, l’onglet « Convention et contacts » présente le mandat en vigueur dans la carte « Convention de mandat » : le badge « En vigueur », ses dates sous le titre (« Depuis le 12/03/2024 · durée indéterminée », ou « Du … au … » quand le mandat a une fin), puis ses conditions, rangées comme dans le formulaire « 3. Mandat » :',
          },
          {
            kind: 'list',
            items: [
              'Rémunération, en chiffres clés : honoraires amiable (HT du recouvré), honoraires judiciaire (HT) et frais d’ouverture (HT par dossier, ou « Aucun »).',
              'Accords du créancier, ses seuils : échéancier sans accord, remise autorisée, passage en contentieux sur accord écrit ou non, report des reversements sous 100 € (« Prévu par la convention » ou « Non : reversé chaque mois »).',
              'Sommes réclamées au débiteur : intérêts de retard (avec le taux du contrat quand le contrat les fixe) et indemnité forfaitaire de 40 € par facture.',
              'Suivi : le scénario de relance du mandat, du catalogue ou créé par le cabinet (Paramètres › Scénarios de relance), que suivent ses dossiers qui n’en ont pas d’autre, et le jour du rapport mensuel (« Reporting »).',
            ],
          },
          {
            kind: 'p',
            text: 'Quand un avenant est enregistré, la carte annonce le jour où il prend effet : les dossiers ouverts à partir de ce jour suivent ses conditions, les dossiers en cours gardent les leurs. Sans mandat en vigueur, elle le dit, avec le jour où le prochain prend effet. À côté des conditions (dessous sur un écran étroit) : la convention signée (PDF), les reversements au créancier et l’interlocuteur.',
          },
          {
            kind: 'note',
            text: 'Chacun de ceux qui lisent le créancier y voit les mêmes conditions ; seuls le Directeur et le Responsable du recouvrement les changent, par un avenant. Le compte de reversement n’y figure pas : il reste dans « Modifier », carte « 4. Compte de reversement », pour le Directeur et, par délégation, le Responsable du recouvrement, jamais pour le Développeur.',
          },
        ],
      },
      {
        id: 'fiche',
        title: 'La fiche du créancier',
        blocks: [
          {
            kind: 'p',
            text: 'Elle réunit « Débiteurs et factures » (sous le nom de chaque entreprise, son SIRET ; la référence du dossier pour un particulier ou tant que le SIRET est à compléter ; la même liste que dans [Débiteurs](/debiteurs) : un clic sur un titre de colonne trie, un clic sur « 3 factures » ouvre une bulle avec, pour chaque facture, son numéro, sa référence Legarec, celle du créancier, son échéance, son retard, ce qui reste à payer et son statut ; sur un écran étroit, chaque débiteur s’affiche en fiche), « Mandat et contact », les reversements et l’activité sur le portefeuille. « Rapport créancier » (Directeur, ou délégation administrative) télécharge en PDF son rapport du dernier mois entier, le même que son espace lui montre ; le téléchargement est noté au journal d’audit.',
          },
          { kind: 'p', text: 'Le Gestionnaire de créances consulte les créanciers sans pouvoir les modifier.' },
        ],
      },
      {
        id: 'convention-signee',
        title: 'Déposer la convention de mandat signée',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans la fiche du créancier, ouvrez l’onglet « Convention et contacts » : la carte « Convention signée » montre la convention déposée, sa taille et sa date de dépôt.',
              'Déposez le PDF signé (15 Mo au plus), puis « Déposer la convention » ; une fois une convention déposée, « Remplacer la convention ».',
              'Vérifiez le récapitulatif (créancier, fichier, convention remplacée) et confirmez.',
            ],
          },
          {
            kind: 'p',
            text: 'Le fichier est analysé par l’antivirus, puis affiché au créancier dans son espace, rubrique « Relevés et rapports », sous « Convention de mandat ». Pendant l’analyse, la convention précédente reste affichée ; un fichier bloqué par l’antivirus n’est jamais montré. Chaque fichier déposé reste conservé.',
          },
          {
            kind: 'note',
            text: 'Seuls le Directeur et le Responsable du recouvrement déposent ou remplacent la convention ; le Gestionnaire de créances la consulte et la télécharge. Chaque dépôt et chaque téléchargement est inscrit au journal d’audit.',
          },
          {
            kind: 'p',
            text: 'Tant qu’aucune convention n’a été déposée, puis jugée saine par l’antivirus, depuis l’enregistrement du mandat en vigueur, « Modifier » et l’ouverture d’un dossier affichent « Convention signée à déposer ». Après un avenant, son document signé est attendu de la même façon : la colonne « Document » des versions passe de « À déposer » à « Convention signée (PDF) ».',
          },
        ],
      },
    ],
    related: ['releve-de-reversement', 'importer-des-creances', 'espace-creancier'],
    updated: '02/01/2027',
  },
  {
    slug: 'releve-de-reversement',
    category: 'creditors',
    title: 'Comprendre un relevé de reversement',
    summary: 'Comment les sommes encaissées deviennent un virement au créancier, avec sa commission et son relevé.',
    audience: 'Directeur, Responsable par délégation ; à expliquer aux créanciers',
    screens: [{ label: 'Trésorerie › Reversements', href: '/tresorerie' }],
    sections: [
      {
        id: 'calcul',
        title: 'Ce que contient un relevé',
        blocks: [
          {
            kind: 'table',
            head: ['Colonne', 'Signification'],
            rows: [
              ['Encaissé', 'Paiements définitifs : chèques encaissés et virements rapprochés depuis le dernier lot'],
              ['Commission', 'Calculée par l’application selon le mandat du créancier, non modifiable à la main'],
              ['Reprises', 'Chèques revenus impayés après un reversement précédent, repris sur celui-ci'],
              ['Net reversé', 'Encaissé moins la commission et les reprises, plus les avoirs rendus : le montant viré au créancier'],
            ],
          },
          {
            kind: 'p',
            text: 'La fréquence, la commission par défaut et le seuil minimum se règlent dans [Paramètres › Reversements](/parametres/reversements). En dessous du seuil, le montant est reporté au reversement suivant.',
          },
        ],
      },
      {
        id: 'envoi',
        title: 'Envoi au créancier',
        blocks: [
          {
            kind: 'p',
            text: 'Une fois le lot validé et les virements marqués versés, chaque compte actif de l’espace du créancier reçoit un e-mail « Reversement du JJ/MM/AAAA et facture FA-… » : montants encaissés, commission retenue, net viré, compte et période, avec deux liens vers son espace. Aucun débiteur n’y est nommé et aucune pièce n’y est jointe : le relevé (PDF et CSV) et la facture de commission l’attendent dans son espace, rubrique Reversements (« Factures et avoirs » pour les PDF). Un créancier sans espace ouvert ou sans compte actif ne reçoit rien : envoyez-lui la facture depuis Facturation.',
          },
        ],
      },
    ],
    related: ['valider-les-reversements', 'espace-creancier'],
    updated: UPDATED,
  },
  // Dépôts
  {
    slug: 'importer-des-creances',
    category: 'deposits',
    title: 'Importer des créances en lot (CSV ou Excel)',
    summary: 'Ouvrir d’un coup un dossier par débiteur à partir d’un fichier de factures.',
    audience: 'Directeur',
    role: 'Directeur',
    popular: true,
    screens: [{ label: 'Importer des factures', href: '/debiteurs/import' }],
    sections: [
      {
        id: 'etapes',
        title: 'Étape par étape',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Débiteurs](/debiteurs), cliquez sur « Importer ».',
              '1. Créancier : choisissez le créancier. Un fichier par créancier.',
              '2. Fichier des factures : « Télécharger le modèle » si besoin, puis déposez votre fichier CSV ou Excel.',
              'L’adresse peut tenir dans une seule colonne (« 12 rue Haute, 69003 Lyon ») ou en trois (adresse, code_postal, ville) : la rue, le code postal et la ville sont séparés à l’ouverture du dossier. Sans code postal reconnu, l’adresse reste entière dans la rue.',
              'Si le fichier n’a pas les colonnes du modèle, la carte « 3. Colonnes du fichier » s’ouvre : pour chaque colonne du modèle (Débiteur, Adresse, N° de facture, dates, Montant TTC ; SIRET, e-mail, téléphone, Code postal et Ville facultatifs), choisissez la colonne de votre fichier. « Proposer avec l’IA » pré-remplit une correspondance, d’après les seuls noms des colonnes et la forme des valeurs : « Appliquer » la reprend, « Ignorer » l’écarte. Puis « Relire le fichier avec ces colonnes ».',
              'Corrigez les lignes signalées dans « Lignes à corriger » : elles ne sont pas importées tant qu’elles sont en erreur.',
              'Confirmez l’import.',
            ],
          },
          {
            kind: 'p',
            text: 'Chaque débiteur devient un dossier, sans gestionnaire : le Responsable les attribue ensuite (voir [Créer un dossier et l’affecter à un gestionnaire](/aide/creer-un-dossier)).',
          },
        ],
      },
      {
        id: 'notes',
        title: 'Importer des notes',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans « Importer des factures », cliquez sur « Importer des notes », puis déposez un fichier CSV : « Numéro de facture », « Date de la note » et « Note visible du créancier ».',
              'L’aperçu montre chaque note avec son débiteur et sa date. Une note déjà importée n’est pas ajoutée une seconde fois.',
              'Les « Lignes à vérifier » sont laissées de côté : facture inconnue, date impossible ou note vide.',
              'Relisez, puis confirmez : le créancier lira ces notes, et l’historique ne se corrige pas.',
            ],
          },
        ],
      },
    ],
    related: ['valider-un-depot', 'creer-un-dossier'],
    updated: UPDATED,
  },
  {
    slug: 'enrichir-un-fichier',
    category: 'cases',
    title: 'Compléter un fichier d’entreprises et de contacts',
    summary: 'Déposer un CSV, et le récupérer complété : SIREN, adresse, téléphone, site, e-mail, chaque valeur avec sa source.',
    audience: 'Directeur et Responsable du recouvrement',
    role: 'Responsable',
    screens: [{ label: 'Enrichissement', href: '/enrichissement' }],
    sections: [
      {
        id: 'etapes',
        title: 'Étape par étape',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Préparez un fichier CSV (10 Mo et 5 000 lignes au plus) dont la première ligne porte les titres des colonnes. Il faut au moins une société, un SIREN, un SIRET, un site web, un e-mail ou un téléphone ; plus il y a d’éléments (code postal, ville), plus le résultat est sûr.',
              'Ouvrez [Enrichissement](/enrichissement) : la page n’est pas dans le menu, passez par ce lien ou par la recherche. Déposez le fichier puis « Compléter le fichier ». Le message dit les colonnes reconnues.',
              'L’avancement se met à jour seul ; vous pouvez quitter la page. Comptez quelques secondes par ligne.',
              'Une fois le fichier « Terminé », « Télécharger » donne votre fichier, avec les valeurs trouvées dans de nouvelles colonnes. Rien de ce que vous avez saisi n’est remplacé.',
            ],
          },
        ],
      },
      {
        id: 'lire',
        title: 'Lire le résultat',
        blocks: [
          {
            kind: 'table',
            head: ['Statut', 'Ce qu’il veut dire'],
            rows: [
              ['VERIFIED', 'Vérifié à sa source : registre, site de l’entreprise, serveur de messagerie.'],
              ['PROBABLE', 'Probable, à contrôler avant de s’en servir.'],
              ['AMBIGUOUS', 'Plusieurs réponses possibles : aucune n’est choisie, les candidats sont listés.'],
              ['NOT_FOUND', 'Cherché, rien trouvé.'],
              ['UNKNOWN', 'La source n’a pas répondu ou ne peut pas le dire.'],
              ['INVALID', 'La valeur du fichier est fausse (clé d’un SIRET, adresse e-mail refusée…).'],
              ['OPTED_OUT', 'L’entreprise ou la personne a refusé : rien n’est cherché ni montré.'],
            ],
          },
          { kind: 'note', text: 'Aucun dossier ni aucune fiche de l’espace n’est modifié : reportez vous-même ce qui vous sert.' },
        ],
      },
      {
        id: 'donnees',
        title: 'Ce que deviennent les données',
        blocks: [
          {
            kind: 'list',
            items: [
              'Cette page sert au recouvrement : retrouver les coordonnées professionnelles d’une entreprise. Ne vous en servez pas pour prospecter ; une partie des entreprises l’a refusé au registre.',
              'Vos fichiers ne sont visibles que de vous. Ils sont gardés chiffrés, puis effacés au bout de 30 jours ; « Supprimer » les efface tout de suite.',
              'Sources : registre des entreprises et site officiel de l’entreprise. Ni réseaux sociaux ni annuaires achetés.',
              'L’envoi et le téléchargement sont notés au journal d’audit, sans le nom du fichier.',
              'Une personne qui demande à ne plus être recherchée est ajoutée à la liste d’opposition par le Développeur.',
            ],
          },
        ],
      },
      {
        id: 'adresse-saisie',
        title: 'Adresse e-mail contrôlée à la saisie',
        blocks: [
          {
            kind: 'list',
            items: [
              'Quand vous quittez le champ d’une adresse e-mail (débiteur, créancier, compte partenaire, transfert d’un message), l’application dit si son domaine reçoit des e-mails, si l’adresse est jetable, et propose « Corriger » pour une faute de frappe courante (gmial.com).',
              'Le même contrôle aide le créancier qui dépose une créance et le débiteur qui vous écrit depuis l’accès limité.',
              'C’est un conseil : l’adresse peut toujours être enregistrée. Un domaine valide ne prouve pas que la boîte existe ; une adresse fausse se voit alors au premier retour d’e-mail.',
              'Le contrôle est fait par le serveur du cabinet, sans envoyer d’e-mail ni garder l’adresse. S’il ne répond pas, rien ne s’affiche.',
            ],
          },
        ],
      },
    ],
    related: ['importer-des-creances'],
    updated: '22/12/2026',
  },
  {
    slug: 'valider-un-depot',
    category: 'deposits',
    title: 'Valider les créances déposées par un créancier',
    summary: 'Les créances déposées dans l’espace créancier attendent dans « Dépôts à valider » avant de devenir des dossiers.',
    audience: 'Directeur et Responsable du recouvrement',
    role: 'Responsable',
    screens: [{ label: 'Dépôts à valider', href: '/debiteurs?onglet=depots' }],
    sections: [
      {
        id: 'ouvrir',
        title: 'Ouvrir ou refuser un dépôt',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Débiteurs](/debiteurs?onglet=depots), ouvrez l’onglet « Dépôts à valider ». Il n’apparaît que lorsqu’un dépôt attend.',
              'Vérifiez la créance : débiteur, factures et « Contacts (non vérifiés) ».',
              '« Ouvrir le dossier » : le dossier s’ouvre sans gestionnaire, sous le mandat en vigueur du créancier.',
              'Ou « Refuser », avec un motif d’au moins 5 caractères.',
            ],
          },
          {
            kind: 'note',
            text: 'Un refus n’ouvre aucun dossier. Le motif est gardé 30 jours avec le dépôt. Le créancier n’en est pas informé automatiquement : prévenez-le vous-même.',
          },
          {
            kind: 'p',
            text: 'Si un dossier de ce créancier est déjà ouvert pour ce débiteur, refusez le dépôt ou complétez le dossier existant.',
          },
        ],
      },
    ],
    related: ['importer-des-creances', 'espace-creancier'],
    updated: UPDATED,
  },
  // Relances
  {
    slug: 'parametrer-un-scenario',
    category: 'reminders',
    title: 'Paramétrer un scénario de relance',
    summary: 'Créer les scénarios du cabinet, leurs étapes, les suspensions et les plafonds de contacts.',
    audience: 'Directeur et Responsable par délégation',
    role: 'Responsable',
    screens: [
      { label: 'Scénarios de relance', href: '/parametres/scenarios' },
      { label: 'Paramètres › Relances', href: '/parametres/relances' },
    ],
    sections: [
      {
        id: 'etapes',
        title: 'Les étapes',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Paramètres › Scénarios de relance](/parametres/scenarios), la carte « Scénarios de relance » liste les scénarios du cabinet, chacun avec sa clientèle, ses étapes actives et le nombre de mandats en cours et de dossiers ouverts qui le suivent ; sous son nom, une frise donne le jour et le canal de chaque étape (grisée et marquée « désactivée » pour une étape désactivée), et « Voir l’intitulé des étapes » déplie leur intitulé. Les deux du catalogue, « Professionnels (B2B), standard » et « Particuliers (B2C) », gardent leur nom et leur clientèle, et leurs étapes se modifient. Le cabinet ajoute les siens avec « Nouveau scénario », ou part d’un autre avec « Dupliquer » : un nom (60 caractères au plus, jamais deux fois le même), une clientèle (Professionnels ou Particuliers) et de 1 à 12 étapes.',
          },
          {
            kind: 'p',
            text: 'Chaque étape a un jour compté depuis l’échéance de la plus ancienne facture impayée (« 7 » pour J+7, « -3 » pour trois jours avant, de J−30 à J+365), un canal (E-mail, SMS, Appel, Courrier ou LRAR), un intitulé et un interrupteur : une étape désactivée reste dans le scénario sans apparaître sur les dossiers. Dans le formulaire, chaque étape tient sur une ligne : son numéro et ce qu’elle donne (« J+7 · E-mail »), puis « Jour », « Canal », « Intitulé », l’interrupteur « Active » et la corbeille ; sur téléphone, un bloc par étape. Les étapes sont rangées par jour à l’enregistrement. Aucune étape ne part toute seule. Les étapes de « Professionnels (B2B), standard » à la mise en service :',
          },
          {
            kind: 'list',
            items: [
              'J−3 · E-mail · Rappel avant échéance.',
              'J+7 · E-mail · Relance n°1, rappel amiable, avec relevé de compte et lien de paiement.',
              'J+21 · SMS · Relance SMS avec lien de paiement court.',
              'J+30 · E-mail · Relance n°2, relance ferme, avec mention des pénalités de retard.',
              'J+45 · Appel · Appel du gestionnaire, ajouté à la file d’appels.',
              'J+60 · LRAR · Mise en demeure, seulement si le créancier l’autorise.',
            ],
          },
          {
            kind: 'p',
            text: '« Masquer » retire un scénario du cabinet des choix d’un nouveau mandat et d’un nouveau dossier, avec « Annuler » ; ceux qui le suivent le gardent, et « Réafficher » le propose de nouveau. Les deux du catalogue ne se masquent pas, et aucun scénario ne se supprime. Si quelqu’un l’a modifié entre-temps, l’enregistrement est refusé : la liste est à jour, rouvrez-le. Créer, modifier et masquer : le Directeur, ou le Responsable et le Développeur ; toute l’équipe les lit.',
          },
          {
            kind: 'p',
            text: 'Le scénario se choisit dans le mandat d’un créancier (« Scénario de relance », section Suivi), puis à l’ouverture d’un dossier (« Scénario de relance » : celui du mandat, modifiable). Un dossier suit le sien, sinon celui de son mandat.',
          },
          {
            kind: 'p',
            text: 'Aucune étape ne part avant le premier courrier du dossier, toujours une lettre recommandée : ni e-mail ni SMS avant lui.',
          },
          {
            kind: 'p',
            text: 'Dans la fiche d’un dossier, la carte « Scénario de relance » donne le nom du scénario suivi et ses étapes actives, comptées depuis l’échéance de la plus ancienne facture impayée : « faite le … » quand le dossier le prouve (e-mail de relance de ce niveau envoyé, SMS envoyé, appel passé, mise en demeure), jamais parce que la date est passée ; la première étape non faite est la suivante (« à faire depuis le … » si sa date est passée), une fois le premier courrier parti, sauf pendant une suspension (« scénario suspendu ») ; un dossier clos ou au contentieux ne montre que les étapes faites. Le rappel J−3 n’apparaît que pour un dossier ouvert avant lui.',
          },
          {
            kind: 'p',
            text: 'Suspensions : aucune étape ne part quand la créance est contestée, au contentieux ou suspendue à la demande du créancier, tant qu’un échéancier est respecté (pas en défaut), ni jusqu’à la date d’une promesse de paiement notée dans la fiche d’un appel, ce jour compris ; le scénario n’envoie rien non plus le week-end et les jours fériés.',
          },
        ],
      },
      {
        id: 'plafonds',
        title: 'Plafonds et plages horaires',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Paramètres › Relances](/parametres/relances) : nombre maximal d’appels, d’e-mails et de SMS par débiteur et par semaine, de courriers par mois, et plages horaires jour par jour. Jamais le dimanche ni un jour férié. Au-delà d’un plafond, l’agenda prévient et l’envoi automatique attend.',
          },
        ],
      },
    ],
    related: ['agenda-des-relances', 'envoyer-une-relance'],
    updated: '19/12/2026',
  },
  {
    slug: 'agenda-des-relances',
    category: 'reminders',
    title: 'Organiser sa journée avec l’agenda des relances',
    summary: 'Relances automatiques, appels, courriers, échéances et délais judiciaires dans un seul calendrier.',
    audience: 'Gestionnaires et Responsable',
    screens: [{ label: 'Relances', href: '/relances' }],
    sections: [
      {
        id: 'vue',
        title: 'L’agenda',
        blocks: [
          {
            kind: 'list',
            items: [
              'Le calendrier se lit par mois, par semaine, par jour ou en liste. La semaine et le jour sont découpés heure par heure, de 8 h à 20 h ; les flèches de la barre passent au mois, à la semaine ou au jour suivant selon l’affichage. « Aujourd’hui » y revient. Le jour choisi s’affiche à droite, avec « Relances du jour ».',
              'Filtrez par types de relance et, pour le Directeur et le Responsable, par gestionnaire : « Tous les gestionnaires », « Moi-même » ou un collègue parmi les comptes actifs de l’équipe.',
              'Chaque relance s’ouvre (« Ouvrir »), s’appelle (« Appeler ») ou se reporte (« Reporter »). Pour un courrier, « Rédiger » ouvre la page de rédaction sur son débiteur ; pour un e-mail ou un SMS, « Envoyer » ouvre la fenêtre d’envoi de son dossier. « Marquer comme faite » n’envoie rien : la relance est seulement notée comme faite. Une relance planifiée à la main et pas encore faite porte aussi « Modifier » (canal, date, heure, objet ; les plafonds de contact et les plages horaires sont relus, avec « Annuler » dans le message) et « Supprimer » (après confirmation ; l’historique du dossier le note). Une relance faite, une échéance ou un envoi automatique ne se modifie ni ne se supprime.',
              'Faites glisser une relance vers un autre jour ou une autre heure pour la déplacer ; « Annuler » la remet à sa place. Elle ne va jamais avant aujourd’hui.',
              'Au clavier, une fois le calendrier choisi : les flèches changent de jour ou de semaine, Page préc. et Page suiv. de mois (ou de semaine, ou de jour), Début revient à aujourd’hui, Entrée mène aux relances du jour.',
              'Dans l’application de bureau, le calendrier et le jour choisi remplissent la fenêtre. Un clic droit sur une relance propose d’ouvrir le dossier, de la marquer comme faite, de la reporter, de la modifier ou de la supprimer ; sur un jour, d’y planifier une relance. Un double-clic ouvre le dossier, ou planifie sur le jour. « Planifier une relance » et « Modifier » s’ouvrent à la place du jour, sans cacher le calendrier.',
              '« Envois automatiques cette semaine » liste ce que les scénarios vont envoyer.',
              '« Exporter » télécharge votre agenda, un fichier .ics à ouvrir dans Outlook, Google Agenda ou Calendrier : les relances encore à faire et les échéances à venir des dossiers qui vous sont attribués, d’aujourd’hui à trois mois. Chaque rendez-vous porte le type de relance et la référence du dossier, avec le lien vers sa fiche ; jamais le nom du débiteur ni un montant. Le fichier est une copie : refaites l’export après un changement, les rendez-vous déjà importés sont alors mis à jour.',
            ],
          },
          {
            kind: 'p',
            text: '« Planifier une relance » ajoute une relance manuelle : tapez le nom du débiteur, de son créancier, son SIRET ou la référence du dossier, puis choisissez-le dans la liste ; choisissez le canal (Appel, E-mail, SMS, Courrier) et le jour, au besoin d’un clic (« Aujourd’hui », « Demain », « Dans 3 jours », « Dans une semaine ») ; l’objet est proposé selon le canal tant que vous n’en tapez pas un autre, et une phrase redit ce qui sera planifié. Rien ne part avant sa propre confirmation ; un dépassement de plafond ou des heures de contact est signalé à l’enregistrement. « Démarrer ma session d’appels » ouvre la file d’appels. Le nombre de relances du jour s’affiche à côté de Relances dans le menu.',
          },
        ],
      },
    ],
    related: ['parametrer-un-scenario', 'qualifier-un-appel'],
    updated: '02/01/2027',
  },
  {
    slug: 'envoyer-une-relance',
    category: 'reminders',
    title: 'Envoyer une relance, un courrier ou une LRAR',
    summary: 'Relancer un débiteur depuis sa fiche par e-mail, SMS ou courrier recommandé.',
    audience: 'Gestionnaires, Responsable, Directeur sur ses dossiers',
    screens: [
      { label: 'Débiteurs', href: '/debiteurs' },
      { label: 'Rédaction', href: '/documents/rediger' },
    ],
    sections: [
      {
        id: 'fiche',
        title: 'Depuis la fiche du dossier',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez le dossier et cliquez sur « Envoyer une relance ».',
              'Choisissez le canal : E-mail, Courrier recommandé ou SMS. Par SMS, la relance part vers un mobile du dossier avec le texte du modèle « Relance SMS J+21 » en service dans [Paramètres › Modèles](/parametres/modeles), suivi de « STOP : répondez STOP » ; une mise en demeure ne part pas par SMS, ni vers un numéro qui a répondu STOP. Elle rejoint la conversation du numéro dans [SMS](/sms).',
              'Choisissez le modèle. Par e-mail : « Niveau 1 : relance de paiement », « Niveau 2 : deuxième rappel » ou « Niveau 3 : dernier avis avant procédure ». Par courrier recommandé ou SMS : Rappel amiable, Relance ferme ou Mise en demeure.',
              'Par e-mail, l’objet que lira le débiteur est affiché ; « Aperçu de l’e-mail » montre le message entier, avec ses factures et ses montants. Le code de paiement y est masqué : il n’est écrit que dans l’e-mail envoyé. Dans [Rédaction](/documents/rediger), l’envoi « E-mail avec PDF joint » montre l’e-mail et le courrier joint, chacun sous son onglet.',
              'Vérifiez le destinataire : un e-mail ne part qu’à une adresse du dossier.',
              'Cliquez sur « Envoyer la relance » et confirmez le récapitulatif (débiteur, canal, modèle, objet de l’e-mail, destinataire, montant, premier courrier).',
            ],
          },
          {
            kind: 'note',
            text: 'Un e-mail et un courrier recommandé partent avec le texte validé de leur modèle. Une lettre recommandée ne peut plus être annulée une fois envoyée.',
          },
          {
            kind: 'p',
            text: 'Pour chaque lettre recommandée à une entreprise ou à un entrepreneur individuel, depuis la fiche du dossier comme depuis [Rédaction](/documents/rediger) (un seul débiteur), le récapitulatif compare l’adresse du dossier à celle que le répertoire Sirene donne à l’établissement du SIRET, sur la ligne « Répertoire Sirene » : « Adresse identique au répertoire », « Adresse différente du répertoire : … » (avec l’adresse du répertoire), « Établissement fermé au répertoire », « Entreprise cessée au répertoire » ou « Répertoire injoignable ou SIRET inconnu : adresse non comparée ». C’est une information : la lettre peut partir quoi qu’elle dise ; pour corriger l’adresse, « Modifier le débiteur ». Seul le SIRET part vers le répertoire. Pas de ligne pour un particulier, pour un débiteur sans SIRET, ni pour un envoi groupé.',
          },
          {
            kind: 'p',
            text: 'Le premier courrier d’un dossier est toujours le Rappel amiable par courrier recommandé : tant qu’il n’est pas parti, le formulaire s’ouvre sur ce choix et aucune autre relance ne part, ni par e-mail ni par SMS. Toute relance suivante rappelle sa référence et sa date.',
          },
          {
            kind: 'p',
            text: 'Aucune relance ne part tant que le débiteur fait l’objet d’une procédure collective publiée au BODACC et que la suspension n’est pas levée : les étapes automatiques du scénario (e-mails, courriers, SMS) sont mises en attente, un avis de clôture ou de plan ne les reprend pas, et un collaborateur décide de la suite (voir [Comprendre les statuts d’un dossier](/aide/statuts-dossier#procedure-collective)), pendant un litige ou un contentieux, ni tant qu’un échéancier est respecté. Un échéancier en défaut (une échéance passée et impayée, chèques impayés exclus) ne suspend plus rien : les relances reprennent, et s’arrêtent de nouveau dès que le retard est rattrapé. Pour rendre au recouvrement amiable un dossier contesté, « Lever la contestation » dans le bandeau « Créance contestée » de sa fiche : choisissez le motif (« Contestation non fondée », « Avoir reçu du créancier » ou « Accord trouvé avec le débiteur ») et confirmez ; le dossier revient « En relance », l’historique note « Contestation levée » avec le motif, et les relances reprennent selon le scénario. Un contentieux ne se lève pas ainsi. Une promesse de paiement notée dans la fiche d’un appel ([Appels](/appels)) suspend aussi les relances du dossier jusqu’à la date promise, ce jour compris : e-mails, courriers simples ou recommandés, rappels d’échéance, relances groupées et PDF de la page Rédaction. L’envoi est refusé avec son motif (« une promesse de paiement suspend les relances jusqu’à la date promise incluse ») ; une relance demandée avant la promesse et pas encore partie ne part pas. Les relances peuvent repartir le lendemain de la date promise.',
          },
          {
            kind: 'note',
            text: 'Seule compte la dernière promesse notée, même si sa date est plus proche que celle de la précédente. « Annuler » sur la fiche de l’appel la retire : la promesse notée avant reprend effet. La proposition d’échéancier, l’attestation de solde et les liens de paiement partent toujours, sauf pendant une procédure collective : seule l’attestation de solde part encore.',
          },
        ],
      },
      {
        id: 'plafond',
        title: 'Plafond de contacts atteint',
        blocks: [
          {
            kind: 'p',
            text: 'Si l’envoi dépasse un plafond de [Paramètres › Relances](/parametres/relances), il est refusé et le formulaire l’explique. Le Responsable et le Directeur peuvent « Envoyer en dérogation », avec un motif d’au moins 10 caractères conservé avec l’envoi.',
          },
        ],
      },
      {
        id: 'suivi',
        title: 'Suivre une relance par e-mail',
        blocks: [
          {
            kind: 'p',
            text: 'L’historique de la fiche note chaque e-mail automatique parti au débiteur : relance, rappel d’échéance, échéance impayée, code de signature (jamais le code lui-même), confirmation de l’échéancier signé. Dans l’onglet « Échanges », chaque relance par e-mail porte son état : « En attente » (pas encore partie), « Envoyé » (acceptée par Resend), « Distribué », « Non distribué » (adresse rejetée, rejet temporaire, adresse écartée par Resend ou échec chez Resend, avec la date), « Signalé comme indésirable », « Incertain » (sans réponse de Resend, à trancher dans l’encart « Envois incertains » de [Relances](/relances), par le Responsable du recouvrement, le Directeur sur ses dossiers ou le Développeur) ou « Erreur » (non envoyée). Une relance notée non envoyée parce que Resend avait signalé un échec, et dont Resend prouve ensuite le départ, repasse « Envoyé » à la date de cette preuve, avec « Relance partie malgré un échec signalé » dans l’historique ; personne n’est prévenu une seconde fois, et le même niveau ne repart pas. Le filtre « Preuves d’envoi » les regroupe. Ni l’ouverture de l’e-mail ni les clics sur ses liens ne sont suivis : dans Paramètres techniques › E-mails, « Suivi des ouvertures » et « Suivi des clics » sont coupés et verrouillés (recommandation de la CNIL du 12/03/2026 sur les pixels de suivi).',
          },
          {
            kind: 'p',
            text: 'Après un rebond définitif, une adresse écartée par Resend ou un signalement comme indésirable, l’application marque l’adresse invalide : plus aucune relance ne part vers elle. Elle reste visible dans les contacts de la fiche avec la mention « Adresse invalide » et sa raison (« rebond Resend le 12/11 », « adresse écartée par Resend le… », « signalement comme indésirable le… ») tant que personne n’y a touché. Un collaborateur peut la rétablir depuis la [page Appels](/appels). Le gestionnaire du dossier est notifié, ou le Responsable pour un dossier sans gestionnaire : « La relance par e-mail de … n’a pas été distribuée : son adresse est marquée invalide », ou « … a signalé la relance par e-mail comme indésirable ». Au-delà de cinq dossiers dans l’heure, une seule notification dit que d’autres adresses ont été marquées invalides.',
          },
        ],
      },
      {
        id: 'suivi-courrier',
        title: 'Suivre un courrier ou une lettre recommandée',
        blocks: [
          {
            kind: 'p',
            text: 'Dans l’onglet « Échanges » de la fiche, chaque courrier a sa ligne, avec le badge « Courrier » ou « LRAR » et ce qui est parti (« Courrier recommandé · mise en demeure », « Courrier · relance amiable »…). Son état : « En attente » (pas encore parti), « Envoyé » (accepté par MySendingBox), « Distribué », « Non distribué » (retourné à l’expéditeur, adresse erronée, perdu par La Poste, annulé chez MySendingBox ou échec chez MySendingBox, avec la date), « Incertain » (sans réponse de MySendingBox ; pour une lettre recommandée, à trancher dans l’encart « Envois incertains » de [Relances](/relances)) ou « Erreur » (non envoyé). Le filtre « Envois automatiques » les regroupe avec les relances par e-mail (Resend) et les SMS (SMS Partner).',
          },
          {
            kind: 'p',
            text: 'Une lettre recommandée porte son numéro de suivi La Poste (« N° 1A01234567890 »), donné par MySendingBox une fois la lettre déposée. Si personne n’a pu la signer, le facteur laisse un avis de passage : la ligne indique « avisé le 14/11, en instance au bureau de poste » et l’historique du dossier note « Courrier avisé ». Elle passe ensuite à « Distribué » si elle est retirée, ou à « Non distribué » si elle revient au cabinet. La date de la mise en demeure reste celle de la distribution, à défaut celle de l’envoi.',
          },
          {
            kind: 'p',
            text: 'Quelques jours après la distribution d’une lettre recommandée réellement envoyée, MySendingBox fournit l’accusé de réception signé. L’application le range seule dans [Bibliothèque](/documents), catégorie « Justificatifs et preuves », sous le titre « AR signé · Courrier recommandé · … », et l’historique du dossier note « Accusé de réception reçu ». Après l’analyse antivirus, la ligne de la lettre passe à « Accusé de réception reçu » et le lien « Voir l’accusé de réception » l’ouvre dans une fenêtre, avec « Copier le lien » et « Télécharger ». Seuls un PDF sans contenu actif ou une image sont gardés ; tant que MySendingBox ne l’a pas fourni, l’application le redemande, jusqu’à 60 jours après l’envoi.',
          },
          {
            kind: 'p',
            text: 'Les fichiers d’un envoi sont dans l’onglet « Documents » de la fiche : la copie du courrier avec les courriers, « Preuve de dépôt » et « AR signé » dans « Justificatifs et preuves » (les deux derniers fournis par MySendingBox, pour une lettre recommandée réellement envoyée). Un clic en ouvre l’aperçu, « Télécharger » l’enregistre. Ni Resend ni SMS Partner ne fournissent de fichier : l’état et la date d’un e-mail ou d’un SMS se lisent dans l’onglet « Échanges », filtre « Envois automatiques ».',
          },
          {
            kind: 'p',
            text: 'Dans [Bibliothèque](/documents), « Suivi » dit la même chose du dernier envoi du document : « Lettre recommandée n° 1A01234567890 · avisée le 14/11/2026, en instance au bureau de poste », « … · distribuée le … » ou « … · non distribuée le … (retour à l’expéditeur) ». Le numéro se copie pour le site de La Poste : l’application n’y mène par aucun lien.',
          },
          {
            kind: 'note',
            text: 'La Poste n’est interrogée que pour les lettres recommandées réellement envoyées, avec la clé « La Poste (suivi des lettres recommandées) » saisie dans Paramètres techniques › Secrets et clés. Sans cette clé, MySendingBox seul dit le dépôt, la distribution ou le retour. Le créancier ne voit ni le numéro, ni l’avis de passage, ni l’accusé de réception signé, sauf si un collaborateur partage ce dernier depuis Documents.',
          },
          {
            kind: 'p',
            text: 'Un courrier réellement posté qui revient pour une adresse erronée, ou retourné à l’expéditeur sans avis de passage, rend l’adresse du dossier à vérifier. La fiche l’annonce au-dessus de la carte « Identité de l’entreprise » : « Courrier retourné le 05/12/2026 (adresse erronée) : adresse à vérifier » (ou « sans avis de passage »), et l’historique note « Adresse à vérifier ». Jusqu’à ce que l’adresse soit confirmée ou corrigée, aucun courrier ne part, simple ou recommandé : depuis la fiche, [Rédaction](/documents/rediger) ou [Bibliothèque](/documents), l’envoi est refusé avec le motif « adresse à vérifier : le dernier courrier est revenu », un envoi groupé écarte le dossier avec ce motif, et un courrier demandé avant le retour ne part pas. Les e-mails, les SMS et le PDF téléchargé sans envoi ne sont pas concernés. Le créancier, qui connaît souvent la bonne adresse, reçoit d’office la demande « Adresse à vérifier » dans l’onglet « Demandes » de son espace, avec l’e-mail d’avis habituel, sans l’adresse ni le motif du retour ; l’historique note « Demande au créancier ». Elle se retire d’elle-même quand l’adresse est confirmée ou corrigée. Sans compte actif dans son espace, rien ne lui est envoyé d’office : « Demander au créancier » reste possible.',
          },
          {
            kind: 'note',
            text: 'Une fois l’adresse vérifiée, « Confirmer l’adresse » (le Responsable du recouvrement, le Directeur sur ses dossiers, ou le Développeur sur les dossiers qu’il traite comme le Responsable ; pas le gestionnaire) laisse repartir les courriers et note « Adresse confirmée » dans l’historique. Corriger l’adresse avec « Modifier le débiteur » lève aussi le blocage. Une lettre recommandée revenue après un avis de passage n’a pas été retirée : son adresse est bonne, rien n’est bloqué. Le créancier n’est pas prévenu.',
          },
        ],
      },
      {
        id: 'courrier',
        title: 'Rédiger un courrier',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Rédaction](/documents/rediger) : « Rédaction » dans la rubrique Documents du menu, « Rédiger un courrier » dans [Relances](/relances), « Nouveau courrier » dans [Courriers envoyés](/documents/courriers), ou « Créer › Courrier » en haut de l’écran. Depuis la fiche d’un débiteur (« Nouveau courrier » dans l’onglet « Documents ») et depuis une relance de type courrier (« Rédiger »), son débiteur est déjà choisi.',
              '« Destinataire » : cherchez le débiteur parmi tous vos dossiers ouverts, par son nom, son créancier, son SIRET, la référence du dossier ou un numéro de facture (six sont montrés à la fois). Personne n’est choisi d’avance. Une fois choisi, « Adressé à » montre le contact et l’adresse où part le courrier, son premier courrier et la date de son dernier envoi, par e-mail ou par courrier ; « Changer » rend la liste. Les montants de cette page sont arrondis à l’euro ; le courrier et la confirmation gardent les centimes.',
              '« Envoi groupé », en haut de la même carte, vise plusieurs débiteurs, par créancier et ancienneté (le Responsable du recouvrement, ou le Développeur, sur tous les dossiers). L’aperçu en montre des exemples.',
              '« Modèle » : les courriers de Paramètres › [Modèles de documents](/parametres/modeles), avec leur nom et leur type (Courrier ou LRAR) ; un modèle masqué n’y est pas. Celui que le dossier appelle est déjà choisi : la relance amiable tant qu’aucun premier courrier n’est parti, puis la relance ferme, l’attestation de solde quand tout est payé. La mise en demeure se choisit toujours à la main. Un envoi groupé propose les relances amiable et ferme.',
              '« Envoi » : e-mail avec PDF joint, lettre recommandée avec AR, courrier simple ou téléchargement seul. Celui que le modèle prévoit porte la mention « conseillé ». Un envoi payant porte son prix, « à partir de … » : celui que MySendingBox donne pour le courrier le plus court, relu chaque jour ; un courrier de plusieurs pages coûte plus cher. « payant » seul : MySendingBox n’a pas encore donné son prix. Choisissez aussi le délai de paiement accordé, quand le modèle en demande un. Le détail des factures, les moyens de paiement et l’indemnité forfaitaire de 40 € par facture (professionnels seulement) sont toujours dans le courrier.',
              'L’aperçu, à droite, montre le modèle avec des valeurs d’exemple, puis, dès qu’un débiteur est choisi, le courrier tel qu’il partira ; « Surligner les champs remplis automatiquement » aide à relire. La signature du cabinet y figure, si elle est déposée dans Paramètres › Cabinet. Le code d’accès du débiteur n’y figure pas : il est ajouté à l’envoi seulement.',
              'La barre du bas garde sous les yeux le modèle, le destinataire, l’envoi et le montant réclamé. Si l’envoi est bloqué, la raison y est écrite au-dessus des boutons.',
              '« Générer » pour télécharger le PDF sans envoyer, ou « Générer et envoyer » (lettre recommandée comprise). « Enregistrer le brouillon » garde votre travail. Après un envoi, la page attend le débiteur suivant. Au clavier, Ctrl + Entrée (⌘ + Entrée sur un Mac) ouvre la confirmation d’envoi.',
            ],
          },
          {
            kind: 'note',
            text: 'Un échéancier ne se propose plus depuis cette page : il se prépare dans l’onglet « Échéancier » du débiteur ou dans [Échéanciers](/echeanciers). Une fois en attente de signature, « Prévenir le débiteur » lui envoie l’e-mail où le lire et le signer.',
          },
          {
            kind: 'note',
            text: 'Une relance ne part pas de cette page moins de 7 jours après le dernier envoi au débiteur pour ce dossier, par e-mail ou par courrier : la barre du bas dit quand la prochaine peut partir. Un envoi groupé laisse ces débiteurs de côté. L’attestation de solde, le PDF seul (« Générer ») et les relances envoyées depuis la fiche du débiteur ne sont pas concernés.',
          },
          {
            kind: 'note',
            text: 'Le coût d’une lettre recommandée reste à la charge du créancier. L’attestation de solde ne s’envoie qu’à un dossier soldé, jamais en groupe.',
          },
          {
            kind: 'p',
            text: 'Avant le premier courrier d’un dossier, seule la relance amiable part, en « Lettre recommandée avec AR (MySendingBox) » : ni par e-mail, ni en courrier simple, qui n’est jamais un premier courrier. La relance ferme et la mise en demeure, qui le rappellent, attendent aussi, même en PDF seul. Dans un envoi groupé, les débiteurs sans premier courrier sont exclus de ce qui l’attend, et le récapitulatif les compte.',
          },
          {
            kind: 'p',
            text: 'Le PDF d’un courrier suit la charte des modèles du cabinet. En tête : le logo et l’adresse du cabinet, puis à gauche le créancier et les références du dossier (« Votre créancier », « N/Réf. », « Affaire suivie par »), avec le téléphone et l’e-mail du recouvrement, à droite le type de courrier, le mode d’envoi et le destinataire ; ensuite le lieu, la date et l’objet. Après le texte du modèle viennent le détail de la créance facture par facture, le paiement par virement ou par chèque, puis la signature « Pour le cabinet …, Service recouvrement » (avec, entre les deux, l’image de la signature du Directeur signataire s’il en a déposé une dans Paramètres › Cabinet) et, tout en bas, le texte de l’article L. 111-8. Une « Proposition d’échéancier » montre à la place le calendrier des échéances avec le reste dû après chacune, puis comment la signer en ligne (avec un QR code). Une « Attestation de solde » montre les règlements reçus et ne demande plus rien : ni compte bancaire, ni rappel légal. L’identité légale du cabinet est au pied de chaque page. Dès la deuxième page, chaque page porte la référence du dossier et son numéro. Le courrier posté est imprimé en noir et blanc.',
          },
          {
            kind: 'p',
            text: 'Dans l’encadré du paiement, un QR code de virement reprend le titulaire, l’IBAN et le BIC du compte dédié, le montant que demande le courrier (pour une proposition d’échéancier, la première mensualité) et la référence du dossier : l’application de la banque du débiteur remplit le virement en le scannant. Il ne porte rien d’autre, ni le code d’accès ni le nom du débiteur. Il n’apparaît qu’une fois le titulaire, l’IBAN et le BIC saisis dans Paramètres › Cabinet ; sans lui, le virement reste écrit en toutes lettres.',
          },
          {
            kind: 'p',
            text: 'Sous le paiement, « Votre dossier en ligne » donne un second QR code et une adresse courte, propres au dossier : ils ouvrent paiement.legarec.fr avec le SIREN (ou le numéro de dossier d’un particulier) déjà rempli, et le débiteur n’a plus qu’à saisir son code d’accès, imprimé juste à côté. Le code n’est imprimé que sur l’original envoyé à une entreprise, à l’adresse d’un établissement connu du répertoire ; sinon, le courrier invite à le demander par téléphone. Le lien ne contient jamais le code et sert un an ; il s’arrête à la clôture du dossier.',
          },
          { kind: 'note', text: SOON },
        ],
      },
    ],
    related: ['parametrer-un-scenario', 'modeles-de-documents', 'passer-en-contentieux'],
    updated: '30/12/2026',
  },
  // Paiements
  {
    slug: 'proposer-un-echeancier',
    category: 'payments',
    title: 'Proposer et faire valider un échéancier',
    summary:
      'Quand un débiteur ne peut pas régler en une fois, un échéancier étale le paiement sur plusieurs mois. Voici comment le proposer, qui le valide et comment le suivre.',
    audience: 'Gestionnaires et Responsables',
    popular: true,
    screens: [{ label: 'Échéanciers', href: '/echeanciers' }],
    sections: [
      {
        id: 'roles',
        title: 'Qui peut faire quoi',
        blocks: [
          {
            kind: 'table',
            head: ['Action', 'Rôles'],
            rows: [
              ['Proposer un échéancier', 'Gestionnaire de créances, Responsable du recouvrement, Directeur sur ses dossiers, Développeur'],
              ['Valider un échéancier au-delà de la durée maximale', 'Responsable du recouvrement (le Directeur sur ses dossiers), puis le créancier'],
              [
                'Modifier ou annuler un échéancier',
                'Celui qui agit sur le dossier : Gestionnaire sur les siens, Responsable, Directeur sur ses dossiers (lecture seule sur les autres), Développeur',
              ],
              ['Demander un échéancier', 'Le débiteur, depuis son espace de paiement'],
              ['Suivre l’échéancier', 'Le créancier, en lecture seule, dans le détail du dossier de son espace'],
            ],
          },
          {
            kind: 'note',
            text: 'Le Développeur propose, modifie et rappelle les échéanciers de tous les dossiers, ceux d’un Directeur compris. Il agit en son nom (19/12/2026) : l’historique du dossier et le journal d’audit gardent son nom. Au-delà de la durée maximale, son plan part en validation chez le Responsable du recouvrement, seul à le valider. Le détail d’un plan s’ouvre sur son état, ce qui est payé, ce qui reste et la date de la prochaine échéance, avec une barre d’avancement ; chaque mensualité porte un badge : Payée, Impayée, En retard (date passée, paiement non reçu) ou À venir. Dans la liste, la colonne « Avancement » compte les mensualités payées.',
          },
        ],
      },
      {
        id: 'etapes',
        title: 'Proposer un échéancier, étape par étape',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez la fiche du débiteur depuis [Débiteurs](/debiteurs) ou la recherche, puis cliquez sur « Proposer un échéancier ».',
              'Une fenêtre s’ouvre au-dessus de la fiche, sans quitter le débiteur (la même depuis [Échéanciers](/echeanciers) ou un appel). Choisissez le nombre de mensualités (de 2 à 24) avec « − » et « + », ou d’un clic sur une durée courante (3, 6, 10 ou 12 mois) ; chaque durée courante affiche sa mensualité. Ou indiquez ce que « Le débiteur peut payer, par mois » : le nombre de mensualités se calcule. La durée possible sans accord du créancier est rappelée. En haut de la fenêtre, l’échéancier proposé se met à jour : mensualités (et la dernière, quand elle diffère pour tomber juste), solde, première et dernière échéance ; « Voir les échéances » les détaille une à une. Choisissez enfin le mode de paiement, Virement ou Chèque.',
              'Choisissez le mode de paiement : virement ou chèque.',
              'Envoyez. Dans la durée maximale, le plan part directement au débiteur. Au-delà, il part en validation chez le Responsable du recouvrement (sauf sur un dossier du Directeur), puis chez le créancier, puis chez le débiteur. La durée maximale est celle de « Échéancier sans accord » du mandat du créancier ; sans mandat en vigueur, celle de Paramètres (6 mois par défaut). Le simulateur l’indique.',
              'Dès que le plan est proposé au débiteur, un e-mail part à l’adresse principale du dossier ; son bouton ouvre l’espace de paiement, où il le signe (« Signer l’échéancier ») avec un code à usage unique reçu par SMS ou par e-mail. L’e-mail suit les règles d’envoi (jamais à un particulier, ni avant le premier courrier postal, ni hors des horaires ou au-delà du plafond de contacts) : s’il ne part pas, le message affiché dit pourquoi, et « Prévenir le débiteur » l’envoie plus tard. Un plan qui demandait un accord s’envoie avec « Prévenir le débiteur » une fois accepté par le créancier. Les relances automatiques sont suspendues tant qu’il est respecté.',
              'Une fois envoyé, le plan s’affiche dans l’onglet « Échéancier » de la fiche du débiteur : où il en est, ses mensualités, et « Modifier le plan », « Envoyer un rappel », « Annuler le plan » ou « Supprimer l’échéancier », comme dans [Échéanciers](/echeanciers).',
            ],
          },
          {
            kind: 'note',
            text: 'Depuis [Échéanciers](/echeanciers), « Nouvel échéancier » demande d’abord à quel débiteur le proposer : les dossiers les plus en retard s’affichent, la recherche trouve les autres. Un débiteur qui a déjà un plan en cours n’y figure pas : passez par « Modifier le plan ».',
          },
          {
            kind: 'note',
            text: 'La durée maximale sans validation se règle dans le mandat de chaque créancier (« Échéancier sans accord ») ; pour un créancier sans mandat en vigueur, dans [Paramètres › Règles et validations](/parametres/regles) : 3, 6 ou 12 mois. La même page règle, bloc « Échéanciers », la tolérance avant défaut (8 jours par défaut), l’expiration d’un échéancier non signé (5 jours par défaut) et le rappel avant échéance (3 jours par défaut).',
          },
        ],
      },
      {
        id: 'debiteur',
        title: 'Quand c’est le débiteur qui demande',
        blocks: [
          {
            kind: 'p',
            text: 'Depuis son espace de paiement, le débiteur peut demander un paiement en 2, 3 ou 6 mois. Sa demande apparaît dans [Échéanciers](/echeanciers), carte « Demandes à valider », marquée « Demande du débiteur » ; son message reste dans E-mails. « Proposer un échéancier » ouvre le simulateur sur son dossier : la demande quitte la carte dès qu’un échéancier y est proposé.',
          },
          {
            kind: 'p',
            text: 'Pour un plan au-delà de la durée maximale, « Valider » le propose au débiteur, qui le signe dans son espace de paiement (« Signer l’échéancier »). « Refuser » demande un motif : le gestionnaire est prévenu et les relances reprennent selon le scénario du créancier.',
          },
        ],
      },
      {
        id: 'suivi',
        title: 'Suivre les échéances',
        blocks: [
          {
            kind: 'table',
            head: ['État', 'Signification'],
            rows: [
              ['À jour', 'Les échéances sont payées, ou une échéance impayée est encore dans la tolérance'],
              ['En défaut', 'Une échéance reste impayée au-delà de la tolérance (8 jours par défaut) : les relances reprennent'],
              ['Validation Responsable', 'Le plan dépasse la durée maximale et attend la validation du Responsable'],
              ['Accord créancier', 'Le plan attend l’accord du créancier'],
              ['Accord débiteur', 'Le plan est proposé, pas encore signé par le débiteur'],
              ['Terminé', 'Toutes les échéances sont payées'],
              ['Annulé', 'Annulé avec un motif, ou remplacé par une nouvelle version'],
              ['Expiré', 'Proposé et pas signé dans le délai (5 jours par défaut)'],
            ],
          },
          {
            kind: 'p',
            text: 'Les onglets : « Tous », « À jour », « En défaut », « À valider » (validation du Responsable ou accord du créancier), « Signature attendue » (proposés, pas encore signés) et « Clos » (terminés, annulés ou expirés depuis un an). Les filtres « Mode de paiement », « Gestionnaire » (sauf pour un gestionnaire) et « Échéance » (« Échéance impayée », « Dans les 7 jours », « Ce mois-ci », « Le mois prochain ») s’ajoutent à la recherche ; « Exporter » télécharge la liste affichée en fichier Excel.',
          },
          {
            kind: 'p',
            text: 'Chaque heure, l’application suit les plans : un plan avec une échéance impayée au-delà de la tolérance passe « En défaut » (historique « Échéancier en défaut ») et les relances reprennent ; rattrapé, il redevient « À jour » (« Échéancier de nouveau à jour ») ; payé en entier, il passe « Terminé » (« Échéancier terminé ») ; proposé et pas signé dans le délai, il passe « Expiré » (« Échéancier expiré ») : le gestionnaire du dossier (à défaut, le Responsable) est prévenu et les relances reprennent. Le créancier voit ces lignes dans son espace.',
          },
          {
            kind: 'p',
            text: 'Rappels automatiques : pour un plan « À jour », un e-mail rappelle chaque échéance quelques jours avant sa date (3 jours par défaut), puis, si elle n’est pas payée, un e-mail « échéance impayée » part le lendemain de sa date avec la fin de la tolérance. Une seule fois par échéance, à l’adresse principale du dossier, aux heures d’envoi, jamais pendant une maintenance, sur un dossier contesté, suspendu ou au contentieux, ni avant le premier courrier postal, et dans le plafond de contacts du débiteur.',
          },
          {
            kind: 'p',
            text: 'Les « Demandes à valider » sont en haut de la page, au-dessus des filtres ; celles auxquelles vous pouvez répondre viennent en premier. Dans la liste « Plans de paiement », les plans en défaut sont en tête, puis les échéances les plus proches, et les plans clos à la fin. « Échéance attendue » montre la plus ancienne échéance non payée, le montant dû et le nombre de jours de retard ; « Reste à percevoir », ce qui n’est pas encore payé. Cliquez sur une ligne pour ouvrir le détail juste dessous : mensualités, mode de paiement, signature et actions ; un second clic le referme. En vue « Calendrier », le détail s’affiche sous le calendrier.',
          },
          {
            kind: 'p',
            text: 'En tête de la page : « À percevoir » le mois prochain (son nom s’affiche, par exemple « À percevoir en janvier »), « Échéances honorées » (part des échéances échues des plans en cours qui sont payées), « Plans en défaut » et « À valider ».',
          },
          {
            kind: 'p',
            text: 'Chaque échéance apparaît dans l’[agenda des relances](/relances). Tant que le plan attend la signature du débiteur, « Prévenir le débiteur » lui envoie, après confirmation, l’e-mail où le lire et le signer (jamais à un particulier) ; ensuite, « Envoyer un rappel » envoie un e-mail à l’adresse principale du dossier avec le lien de l’espace paiement. « Modifier le plan » ouvre « Modifier l’échéancier » : « Remplacer le plan » annule le plan en cours et le remplace par la nouvelle version, à valider et à signer de nouveau (« Remplace l’échéancier du … »). « Annuler le plan » demande un motif et une confirmation : le plan passe « Annulé », l’historique note « Échéancier annulé » et les relances reprennent. Un plan jamais signé (« À valider », en attente du créancier ou du débiteur) porte « Supprimer l’échéancier » à la place d’« Annuler le plan » : après confirmation, il est effacé avec ses échéances et le débiteur ne peut plus le signer ; l’historique note « Échéancier supprimé » et le journal d’audit garde la suppression. La corbeille, au bout de la ligne, le supprime directement depuis la liste, avec la même confirmation ; un plan annulé ou expiré sans avoir été signé se supprime aussi, dans l’onglet « Clos ». Un plan signé ne se supprime jamais, car il sert de preuve : il s’annule. Le Directeur voit les plans des dossiers qui ne lui sont pas attribués sans ces boutons.',
          },
          {
            kind: 'p',
            text: 'Quand une règle l’empêche, le rappel ne part pas et le motif s’affiche dans le détail du plan, sous « Envoyer un rappel » (« Le rappel n’est pas parti : … ») : échéancier qui n’est plus en cours ou n’a plus d’échéance à venir, prochaine échéance changée depuis la confirmation, dossier clos, contesté, suspendu ou au contentieux, aucun premier courrier postal envoyé, aucune adresse e-mail utilisable, valeurs du cabinet encore entre crochets, service d’envoi pas encore configuré, envoi hors des plages autorisées, relance du dossier encore en cours d’envoi, plafond de contacts atteint. Pour les rappels envoyés ensemble depuis les actions groupées (Directeur), le message compte les rappels non envoyés par motif, par exemple « 2 non envoyés : le dossier est clos (2) », et ces plans restent sélectionnés.',
          },
          {
            kind: 'p',
            text: 'Un plan signé par le débiteur porte, dans son détail, « Signé le … à … par … · code par SMS » (ou par e-mail). « Vérifier la signature » montre la preuve conservée (nom saisi, date et heure, coordonnée masquée où le code est parti, adresse IP, navigateur, engagement coché, empreinte du PDF lu) et la recalcule : « Signature vérifiée » si le sceau correspond toujours aux informations conservées et si le PDF est intact, « Signature à contrôler » sinon. Le PDF signé est partagé au créancier dès qu’il est prêt : il le voit dans le détail du dossier et dans Relevés et rapports, sans l’adresse IP ni le navigateur à l’écran.',
          },
        ],
      },
      {
        id: 'signature',
        title: 'La signature par le débiteur',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans son espace de paiement, le débiteur lit l’échéancier proposé et peut télécharger son PDF.',
              'Il choisit de recevoir un code par SMS (mobile du dossier) ou par e-mail (adresse du dossier) : le code a 6 chiffres, vaut 10 minutes et ne sert qu’une fois. Un nouveau code remplace le précédent ; 5 codes par heure au plus.',
              'Il saisit son nom et le code, puis confirme en cochant « J’ai lu l’échéancier et j’accepte de le respecter ». Après 10 codes faux, le code est désactivé et il doit en demander un autre.',
              'L’échéancier passe « À jour » : la date et l’heure, le nom saisi, le numéro de téléphone qui a reçu le code (en entier, pour l’équipe seulement), l’adresse IP, le navigateur et l’empreinte du PDF lu sont conservés et scellés. Le gestionnaire du dossier (à défaut, le Responsable) est prévenu, et l’historique du dossier note « Échéancier signé par le débiteur ».',
              'Le débiteur reçoit par e-mail, si le dossier a une adresse, l’échéancier signé suivi de son « Certificat de signature » ; il le retrouve aussi dans son espace (« Télécharger l’échéancier signé (PDF) »).',
            ],
          },
          {
            kind: 'note',
            text: 'Sans mobile ni adresse e-mail dans le dossier, le débiteur ne peut pas recevoir de code : ajoutez une coordonnée depuis la fiche du dossier. Il s’agit d’une signature électronique simple, que le cabinet a retenue (13/12/2026) : recevable en justice, sa fiabilité est prouvée par le code reçu, l’empreinte du PDF, la date et l’heure.',
          },
        ],
      },
      {
        id: 'calendrier',
        title: 'Le calendrier des échéances',
        blocks: [
          {
            kind: 'p',
            text: 'Au-dessus de la liste, « Calendrier » montre les échéances des plans affichés mois par mois : en bleu à venir, en vert payées, en rouge impayées. « Mois précédent », « Mois suivant » et « Aujourd’hui » changent de mois ; un clic sur une échéance ouvre son plan à droite. « Liste » revient au tableau. Les filtres et la recherche valent pour les deux vues.',
          },
        ],
      },
    ],
    related: ['enregistrer-un-paiement', 'espace-debiteur', 'roles-et-permissions'],
    updated: '22/12/2026',
  },
  {
    slug: 'enregistrer-un-paiement',
    category: 'payments',
    title: 'Enregistrer un paiement et le rapprocher',
    summary: 'Moyen utilisé, lieu d’encaissement, puis la quittance.',
    audience: 'Gestionnaires, Responsable, Directeur sur ses dossiers, Développeur',
    screens: [{ label: 'Débiteurs', href: '/debiteurs' }],
    sections: [
      {
        id: 'saisir',
        title: 'Saisir le paiement',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans la fiche du dossier, cliquez sur « Enregistrer un paiement ».',
              'Dites qui a encaissé : « Encaissé par Legarec » ou « Encaissé par le créancier », quand le débiteur l’a payé directement.',
              'Choisissez le moyen de paiement : chèque, virement, carte bancaire, prélèvement, espèces ou non spécifié. « Libellé reçu » est rempli d’avance avec le SIRET du débiteur (le numéro de dossier pour un particulier) : corrigez-le si la banque montre autre chose.',
              'Indiquez le montant : l’imputation prévue sur les factures s’affiche.',
              'Cliquez sur « Enregistrer le paiement » et confirmez.',
            ],
          },
          {
            kind: 'note',
            text: 'Une somme encaissée par le créancier réduit la dette et compte pour la commission, mais n’est jamais reversée, et aucune quittance n’est générée. Le numéro du chèque et la banque sont alors facultatifs. L’espace de paiement du débiteur ne propose toujours que le virement et le chèque, comme les échéanciers.',
          },
          {
            kind: 'p',
            text: '« Enregistrer un paiement » s’affiche à qui agit sur le dossier : son gestionnaire, le Responsable du recouvrement, le Directeur sur ses dossiers, et le Développeur sur tous les dossiers. Le Développeur enregistre, encaisse, rapproche ou déclare impayé un paiement pour le compte du Directeur : le bandeau « Pour le compte du Directeur » s’affiche, et l’historique du dossier comme le journal d’audit gardent les deux noms. Les comptes bancaires des créanciers restent hors de sa délégation.',
          },
        ],
      },
      {
        id: 'suite',
        title: 'Encaissement, rapprochement, impayé',
        blocks: [
          {
            kind: 'table',
            head: ['Action', 'Effet'],
            rows: [
              ['Carte, prélèvement, espèces, non spécifié', 'Le paiement est définitif dès l’enregistrement, avec sa quittance'],
              ['Encaissé (chèque)', 'Le paiement devient définitif et la quittance est générée'],
              ['Rapprocher (virement)', 'Le virement est rapproché du dossier : la quittance est générée immédiatement'],
              ['Impayé (chèque)', 'Avec un motif de rejet : le paiement est annulé, le montant dû est rétabli et le suivi du dossier reprend'],
              [
                'Impayé (chèque déjà encaissé)',
                'Le chèque revient de la banque : même effet, sa quittance ne vaut plus, et s’il a déjà été reversé au créancier, il est repris sur son prochain reversement',
              ],
            ],
          },
          {
            kind: 'p',
            text: 'Les statuts possibles : Reçu, Remis en banque, Encaissé, À rapprocher, Rapproché, Impayé. Seuls les paiements définitifs entrent dans les [reversements](/aide/releve-de-reversement).',
          },
          {
            kind: 'p',
            text: 'Un virement reçu sur le compte dédié peut aussi être rapproché depuis [Trésorerie › Banque](/tresorerie?onglet=banque) : quand son libellé porte la référence du dossier et qu’un virement « À rapprocher » du même montant l’attend, l’application le rapproche d’elle-même, avec le même effet que « Rapprocher (virement) ».',
          },
        ],
      },
    ],
    related: ['proposer-un-echeancier', 'releve-de-reversement', 'comptabilite'],
    updated: '30/12/2026',
  },
  {
    slug: 'lien-de-paiement',
    category: 'payments',
    title: 'Envoyer un lien de paiement au débiteur',
    summary: 'Envoyer l’adresse de l’espace de paiement par e-mail ou SMS, depuis la fiche du dossier.',
    audience: 'Gestionnaires, Responsable, Directeur sur ses dossiers',
    screens: [{ label: 'Débiteurs', href: '/debiteurs' }],
    sections: [
      {
        id: 'envoyer',
        title: 'Étape par étape',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez le dossier et cliquez sur « Envoyer un lien de paiement ».',
              'Choisissez le canal : E-mail ou SMS.',
              'Choisissez le destinataire parmi les adresses du dossier, ou ses mobiles : un SMS ne part que vers un mobile.',
              'Cliquez sur « Envoyer le lien » et confirmez le récapitulatif.',
            ],
          },
          {
            kind: 'p',
            text: 'L’e-mail part de votre boîte OVH ; le SMS part immédiatement et rejoint la conversation du numéro dans [SMS](/sms). L’envoi est ajouté à l’historique du dossier.',
          },
        ],
      },
      {
        id: 'contenu',
        title: 'Ce que reçoit le débiteur',
        blocks: [
          {
            kind: 'p',
            text: 'L’adresse de l’espace de paiement et la manière de s’identifier : son SIREN pour une entreprise, la référence du dossier pour un particulier, avec son code de paiement. Le message ne contient jamais le code, ni lien personnel, ni montant.',
          },
        ],
      },
      {
        id: 'refus',
        title: 'Quand le lien ne part pas',
        blocks: [
          {
            kind: 'p',
            text: 'Le panneau indique la raison, par exemple : dossier clos, débiteur qui fait l’objet d’une procédure collective publiée au BODACC, créance contestée ou au contentieux, dossier suspendu à la demande du créancier, aucun premier courrier postal envoyé, envoi hors des plages autorisées, plafond de contacts atteint. Pour le plafond, le panneau propose, selon votre rôle, d’envoyer en dérogation avec un motif.',
          },
        ],
      },
    ],
    related: ['espace-debiteur', 'sms-de-relance', 'enregistrer-un-paiement'],
    updated: '02/01/2027',
  },
  // Facturation
  {
    slug: 'factures-et-avoirs',
    category: 'billing',
    title: 'Créer une facture, un devis, un contrat ou un avoir',
    summary: 'Les documents du cabinet envers ses créanciers et prospects, remplis directement sur la feuille.',
    audience: 'Directeur, Responsable et Développeur',
    role: 'Directeur',
    screens: [{ label: 'Facturation', href: '/facturation' }],
    sections: [
      {
        id: 'statistiques',
        title: 'Lire les statistiques',
        blocks: [
          {
            kind: 'p',
            text: '« Statistiques », en haut de [Facturation](/facturation), affiche les quatre chiffres du cabinet, masqués à l’ouverture de la page. Dessous, choisissez « Mois », « Trimestre » ou « Année », puis la période avec les flèches ; « Aujourd’hui » revient à la période en cours.',
          },
          {
            kind: 'list',
            items: [
              '« Facturé » : hors taxes, avoirs émis dans la période déduits. « Encaissé » : toutes taxes comprises, factures réglées dans la période, déduites d’un reversement ou marquées réglées. Chaque montant est comparé à la période précédente ; une période en cours l’est aux mêmes jours de la précédente (« à la même date »).',
              '« À encaisser » et « En retard » : ce qui reste dû aujourd’hui, quelle que soit la période choisie. Une facture est en retard quand son échéance est passée ; une facture de commission, déduite du reversement, n’a pas d’échéance.',
              'Cliquez sur un de ces chiffres : la liste ne montre plus que les factures comptées. « Afficher toutes les factures » retire ce filtre.',
              '« Facturé et encaissé par mois » : les douze mois qui finissent avec la période ; « Voir les données par mois » donne les mêmes montants en tableau.',
              '« Par créancier » : les cinq créanciers les plus facturés de la période ; cliquez sur un nom pour voir ses factures, ou sur « Voir tous les créanciers » pour le tableau complet. Dessous, les avoirs émis et le délai moyen de paiement, en jours, des factures saisies à la main et réglées dans la période.',
            ],
          },
        ],
      },
      {
        id: 'creer',
        title: 'Remplir la feuille',
        blocks: [
          {
            kind: 'p',
            text: 'La feuille se remplit comme sur papier : écrivez directement là où le document l’imprimera. Elle reste claire en mode sombre. Le numéro est en rouge ; il est provisoire jusqu’à l’émission.',
          },
          {
            kind: 'steps',
            items: [
              'Ouvrez [Facturation](/facturation). Si la feuille est fermée, « Nouveau document » (touche N) la rouvre.',
              'Choisissez « Facture », « Devis », « Contrat » ou « Avoir ».',
              'Choisissez le client sur la feuille, en tapant les premières lettres de son nom, puis remplissez les lignes. Les totaux se calculent seuls.',
              'Cliquez sur « Émettre », ou sur « Enregistrer le brouillon ». « Voir le document » montre le PDF que le client recevra : laissez sa fenêtre ouverte à côté de la feuille, elle se met à jour toute seule pendant que vous écrivez.',
            ],
          },
          {
            kind: 'list',
            items: [
              'Au clavier : Entrée passe à la ligne suivante, et en ajoute une après la dernière ; Tab passe d’un champ à l’autre.',
              'Une ligne laissée vide n’est pas gardée. Ce qui manque pour émettre est écrit à côté du bouton.',
              'Devis : pour un créancier ou un prospect (« Nouveau prospect… » dans la liste des clients).',
              'Contrat : pour un créancier seulement. Un prospect qui signe est d’abord créé dans [Créanciers](/creanciers). Vos conditions se placent dans les articles, plus bas sur la feuille.',
              'La facture de commission est émise par le reversement, pas ici.',
              'Les autres textes viennent du modèle : ils se modifient dans [Paramètres › Modèles de documents](/parametres/modeles?onglet=facturation). Voir [Modifier un modèle de document](/aide/modeles-de-documents).',
            ],
          },
        ],
      },
      {
        id: 'facture',
        title: 'Brouillon, émission et règlement d’une facture',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Enregistrer le brouillon » : sans numéro, visible de vous seul. Il apparaît en tête de l’onglet Factures, « Brouillon » ; « Reprendre » le rouvre, « Supprimer » l’efface après confirmation. Un brouillon laissé 30 jours sans changement est supprimé.',
              '« Émettre la facture » demande confirmation avec le client, les totaux et l’échéance : la facture prend le numéro FA- suivant, celui des factures de commission, et l’échéance est à 30 jours. Elle ne se modifie plus : toute correction passe par un avoir. « Envoyer » l’adresse ensuite au créancier depuis votre boîte.',
              '« Marquer réglée » : quand le créancier a payé, indiquez la date et le mode (chèque ou virement), puis confirmez. Le règlement est noté une seule fois ; la facture passe « Réglée ». Une facture dont l’échéance est passée sans règlement est « En retard ».',
            ],
          },
        ],
      },
      {
        id: 'devis-contrat',
        title: 'Devis et contrats : émission et réponse du client',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Enregistrer le brouillon » : sans numéro, visible de vous seul, en tête de l’onglet Devis ou Contrats ; « Reprendre » le rouvre, « Supprimer » l’efface après confirmation. Un brouillon laissé 30 jours sans changement est supprimé.',
              '« Émettre le devis » demande confirmation avec le client, les totaux et la date de fin de validité : le devis prend le numéro DE- suivant et vaut 30 jours. « Émettre le contrat » demande confirmation avec le créancier, les signataires, le taux et la durée : il prend le numéro CT- suivant. Un document émis ne se modifie plus.',
              'Il n’y a pas de signature électronique : le client retourne le devis daté et signé, le contrat est signé sur papier par les deux signataires. Notez ensuite sa réponse depuis la liste : « Marquer accepté » ou « Marquer refusé » pour un devis (un devis expiré ne peut plus qu’être refusé), « Marquer signé » avec la date de la seconde signature pour un contrat. La réponse est confirmée et notée une seule fois.',
              'Statuts : devis « En attente », « Expiré », « Accepté », « Refusé » ; contrat « En attente de signature », « Signé », et pour un contrat non reconductible « À renouveler » pendant le préavis, puis « Terminé ». L’en-tête compte les devis en attente et les contrats actifs, à renouveler et à signer.',
              'Dans la liste, l’œil « Aperçu » ouvre le document émis (facture, devis ou contrat) dans une fenêtre ; « Télécharger » l’enregistre. Un devis ou un contrat y a ses cases « Date et signature » à remplir. « Envoyer » ouvre un message de votre boîte vers un contact du créancier, le PDF joint au départ. Un devis à un prospect n’a pas de contact : « Envoyer » reste inactif, téléchargez son PDF et adressez-le vous-même.',
            ],
          },
        ],
      },
      {
        id: 'avoir',
        title: 'Corriger une facture émise',
        blocks: [
          {
            kind: 'p',
            text: 'Le Développeur émet factures, avoirs, devis et contrats comme le Directeur : chacun prend le numéro suivant de sa série, et le document comme le journal d’audit gardent son nom.',
          },
          {
            kind: 'p',
            text: 'Une facture émise ne se modifie pas : « Avoir » crée un avoir qui l’annule, et la facture passe « Annulée par avoir ». Depuis [Trésorerie › Reversements](/tresorerie), « Préparer l’avoir » ouvre l’avoir sur la facture de commission d’un reversement, motif prérempli. « Dupliquer » repart d’un document existant ; l’œil « Aperçu » l’ouvre, et « Télécharger » l’enregistre, avec le cabinet et le client tels qu’ils étaient à son émission (une ancienne facture de commission, ou une facture validée quand une valeur du cabinet était entre crochets, imprime ceux du jour). Le créancier retrouve ses factures et avoirs en PDF dans son espace, rubrique Reversements.',
          },
          {
            kind: 'p',
            text: 'Un avoir se remplit sur une feuille bleu pâle, pour ne pas le confondre avec une facture : choisissez la facture à corriger, les montants, le motif et la suite. Le PDF rappelle la facture d’origine et sa date, écrit le motif avant le détail et la suite sous « Règlement ». Un avoir émis avant le 30/12/2026 se réimprime comme il est parti. Sans facture à corriger, la page montre quand même le modèle d’avoir, avec des valeurs d’exemple ; de même pour une facture ou un contrat tant qu’aucun créancier n’est enregistré. Si une information du cabinet manque, un message la nomme et ouvre [Paramètres › Cabinet](/parametres/cabinet).',
          },
          {
            kind: 'p',
            text: 'Factur-X : le PDF d’une facture ou d’un avoir émis à partir du 31/12/2026 contient aussi ses données au format européen, que le logiciel comptable du client peut lire. La page reste la même et rien n’est à faire de plus. Un document émis avant se télécharge tel qu’il est parti. Une facture avec une ligne sans TVA part en PDF simple. La transmission par une plateforme agréée n’est pas encore en place.',
          },
          {
            kind: 'p',
            text: 'Les PDF des factures, avoirs, devis et contrats suivent la charte des modèles du cabinet : logo en tête, numéro et dates du document, cadres de l’émetteur (adresse, téléphone, e-mail administratif, SIREN, n° de TVA) et du client, détail (désignation, quantité, prix unitaire HT, TVA, total HT) et totaux (« Net à payer TTC » sur une facture), règlement d’une facture sans numéro de compte, articles numérotés d’un contrat (« Article 1 – Objet »), puis les cases « Date et signature » du cabinet et du client. Un document émis avant l’arrivée de ces colonnes et de l’e-mail se télécharge tel qu’il était. Une quantité a trois décimales au plus. Depuis le 31/12/2026, ils reprennent les derniers modèles du cabinet : période ou échéance dans le bandeau, conditions en liste, nom, forme juridique, RCS et site du cabinet au pied de chaque page avec son numéro (l’adresse et le téléphone sont déjà dans le cadre de l’émetteur), « Convention » en tête d’un contrat de recouvrement. Un document émis avant se réimprime comme il est parti.',
          },
        ],
      },
    ],
    related: ['valider-les-reversements'],
    updated: '29/12/2026',
  },
  {
    slug: 'valider-les-reversements',
    category: 'billing',
    title: 'Valider un lot de reversements',
    summary: 'Contrôler, valider puis marquer versés les reversements aux créanciers.',
    audience: 'Directeur, Responsable par délégation administrative',
    role: 'Directeur',
    screens: [{ label: 'Trésorerie › Reversements', href: '/tresorerie' }],
    sections: [
      {
        id: 'etapes',
        title: 'Déroulement d’un lot',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Trésorerie › Reversements](/tresorerie). Le lot regroupe les chèques encaissés et virements rapprochés depuis le dernier lot.',
              'Contrôlez chaque ligne. « Retenir » reporte un créancier au lot suivant, avec un motif noté au journal d’audit.',
              '« Valider le lot » : une facture de commission est émise pour chaque créancier versé.',
              'Saisissez les virements à la banque, puis « Marquer comme versés ». Chaque créancier versé dont l’espace est ouvert reçoit alors un e-mail « Reversement et facture » à chaque compte actif de son espace ; le relevé et la facture l’y attendent.',
            ],
          },
          {
            kind: 'note',
            text: 'Un créancier sans compte de reversement confirmé par téléphone, ou un dossier sans mandat, ne peut pas être versé : ses encaissements attendent le lot suivant.',
          },
        ],
      },
      {
        id: 'detail',
        title: 'Détail des encaissements',
        blocks: [
          {
            kind: 'p',
            text: '« Détail », colonne Encaissements, liste sous le lot chaque paiement d’un créancier : date de réception, dossier, débiteur, moyen de paiement, montant et honoraires, et les frais d’ouverture d’un dossier, retenus une seule fois. Dans le lot à valider, les honoraires sont hors taxes (la TVA est celle de la facture, calculée à la validation) ; dans un lot validé, TVA comprise. « Encaissé par le créancier » : montant à 0, seule la commission est retenue. « Fermer » ou « Masquer » referme le détail.',
          },
        ],
      },
      {
        id: 'avoir',
        title: 'Préparer l’avoir d’un reversement',
        blocks: [
          {
            kind: 'p',
            text: 'Dans « Virements à faire » ou « Versés », « Préparer l’avoir » ouvre [Facturation](/facturation) sur la facture de commission de ce reversement, motif prérempli (« Correction du reversement du… »). Rien n’est écrit avant « Enregistrer le brouillon » ou « Émettre l’avoir », qui demande confirmation avec le récapitulatif.',
          },
        ],
      },
      {
        id: 'reprises',
        title: 'Reprises : chèque impayé après reversement',
        blocks: [
          {
            kind: 'p',
            text: 'Un chèque déjà encaissé peut revenir impayé de la banque : le gestionnaire le déclare « Impayé » dans le dossier. S’il a déjà été reversé, son montant est repris sur le prochain reversement du créancier : colonne « À verser » (« après … de reprise ») du lot à valider et ligne « Reprises » de la confirmation. Si rien ne le couvre encore, le créancier est « Sous le seuil » et la reprise attend le lot suivant.',
          },
          {
            kind: 'p',
            text: 'La carte « Reprises », sous le lot à valider, liste chaque chèque concerné : dossier, date de l’impayé, date du reversement, montant repris et commission facturée dessus. Cette commission se corrige par un avoir : « Préparer l’avoir » ouvre [Facturation](/facturation) sur la facture du reversement, motif et montant hors taxes de la commission préremplis, suite « Prochain reversement ». Rien n’est écrit avant l’émission confirmée.',
          },
        ],
      },
      {
        id: 'bascule',
        title: 'Après la date de bascule',
        blocks: [
          {
            kind: 'p',
            text: 'Quand le Directeur a fixé une date de bascule dans [Paramètres › Facturation](/parametres/facturation), un paiement devenu définitif à partir de ce jour est reversé en entier : le lot n’en retient plus la commission (les frais d’ouverture d’un dossier restent retenus). Sa commission est facturée à part, chaque mois, dans [Trésorerie › Commission](/tresorerie?onglet=commission). Un paiement définitif avant ce jour garde l’ancienne règle : jamais un paiement n’est à la fois retenu et facturé.',
          },
        ],
      },
    ],
    related: ['releve-de-reversement', 'factures-et-avoirs', 'comptabilite'],
    updated: '30/12/2026',
  },
  {
    slug: 'comptabilite',
    category: 'billing',
    title: 'Trésorerie : banque et commission mensuelle',
    summary: 'Facturer la commission chaque mois par créancier, et associer les crédits du compte dédié aux paiements des dossiers.',
    audience: 'Directeur, Responsable et Développeur',
    role: 'Directeur',
    screens: [
      { label: 'Trésorerie', href: '/tresorerie' },
      { label: 'Paramètres › Facturation', href: '/parametres/facturation' },
    ],
    sections: [
      {
        id: 'bascule',
        title: 'La date de bascule',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Paramètres › Facturation](/parametres/facturation), carte « Date de bascule de la commission », le Directeur, en son nom (jamais par délégation), choisit le jour à partir duquel la commission n’est plus retenue sur les reversements mais facturée chaque mois. La date ne peut pas être dans le passé ; une fois une commission facturée, elle ne peut plus être retirée ni repoussée après un paiement déjà facturé. Le changement demande confirmation, une preuve d’identité récente, et il est noté au journal d’audit.',
          },
        ],
      },
      {
        id: 'commission',
        title: 'Commission : un brouillon par créancier et par mois',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Chaque début de mois, l’application prépare un brouillon par créancier avec les paiements devenus définitifs le mois précédent : dossier, débiteur, date, montant payé, taux du mandat (amiable ou contentieux) et commission hors taxes.',
              '[Trésorerie](/tresorerie) réunit depuis le 22/12/2026 les anciennes pages Reversements et Comptabilité, en trois sections : « Reversements », « Banque », « Commission ». En haut, quatre chiffres : ce qui est à verser aux créanciers, les virements reçus à associer, la part des virements rapprochés et la commission à facturer (TTC). Un clic sur un montant ouvre sa section.',
              'Ouvrez [Trésorerie › Commission](/tresorerie?onglet=commission) et vérifiez les lignes. Un paiement qui n’est plus définitif (chèque impayé avant la facture) est marqué « Plus définitif » et laissé hors de la facture.',
              '« Émettre la facture » : la confirmation reprend le total hors taxes, la TVA à 20 % et le total TTC. La facture prend le prochain numéro de la série FA-, échoit à 30 jours et rejoint [Facturation](/facturation) : PDF, envoi, avoir et « Marquer réglée » comme toute facture.',
            ],
          },
          {
            kind: 'note',
            text: 'La facture ne nomme pas le débiteur : chaque ligne porte la référence du dossier, le taux, la date et le montant payé. Un chèque revenu impayé après la facture devient une ligne « Reprise (chèque impayé) », négative, dans le brouillon du mois suivant.',
          },
        ],
      },
      {
        id: 'banque',
        title: 'Banque : lire le compte dédié',
        blocks: [
          {
            kind: 'p',
            text: 'Section « Banque », « Connecter la banque » demande à la banque l’accord du Directeur, pour 90 jours, sur sa propre page (GoCardless Bank Account Data, en lecture seule : aucun paiement ne peut être lancé). Le compte dédié est ensuite lu quatre fois par jour ; dix jours avant la fin de l’accord, les Directeurs reçoivent une notification pour le renouveler. Sans connexion, « Importer un relevé » accepte un relevé CAMT.053 ou OFX du compte dédié ; une opération déjà connue n’est jamais ajoutée deux fois.',
          },
          {
            kind: 'p',
            text: 'De chaque opération, Legarec ne garde que la date, le montant, le nom de l’émetteur et le libellé, dix ans comme les paiements ; le compte de l’émetteur n’est gardé que sous une empreinte, pour reconnaître un débiteur qui a déjà payé.',
          },
          {
            kind: 'note',
            text: 'Tant que la lecture est en mode « Simulé » ([Paramètres techniques › Banque](/parametres/techniques/banque)) et qu’aucun relevé n’a été importé, la section montre une démonstration : des virements fictifs, signalés comme tels, à valider, rejeter ou associer pour essayer. Rien n’est enregistré, et tout revient au départ en rechargeant la page. « Importer un relevé » reste réel : le premier relevé importé remplace la démonstration par vos opérations.',
          },
        ],
      },
      {
        id: 'associer',
        title: 'Associer un crédit à un dossier',
        blocks: [
          {
            kind: 'table',
            head: ['Cas', 'Ce qui se passe'],
            rows: [
              [
                'Référence LGR- dans le libellé et virement « À rapprocher » du même montant',
                'Associé par l’application, appliqué dix minutes plus tard comme « Rapprocher (virement) » : paiement définitif, quittance générée. « Annuler » jusque-là.',
              ],
              [
                'Dossier probable',
                'Proposé avec ses raisons (référence, virement annoncé, échéance, compte déjà vu, nom proche) : « Associer » puis confirmez. Appliqué une minute plus tard, « Annuler » dans le message.',
              ],
              ['Aucune proposition', 'Reste « À associer » : « Associer à un autre dossier » cherche le dossier par son débiteur.'],
              ['Frais, débit, crédit sans débiteur', '« Hors recouvrement » ; « Remettre à associer » le reprend.'],
            ],
          },
          {
            kind: 'note',
            text: 'Associer un crédit, c’est agir sur le dossier : il faut pouvoir y enregistrer un paiement (le Directeur sur ses dossiers, le Responsable, le Développeur). Un virement annoncé est toujours rapproché, jamais enregistré une seconde fois.',
          },
        ],
      },
      {
        id: 'pointage',
        title: 'Pointer les virements sur les factures',
        blocks: [
          {
            kind: 'p',
            text: '« Pointage des virements » se règle dans [Paramètres techniques › Banque](/parametres/techniques/banque) : « Désactivé » par défaut, « Propositions » (chaque crédit est proposé, un collaborateur valide), ou « Automatique ». « Écart toléré » (5.00 € par défaut) borne les frais et arrondis acceptés dans une proposition. « Propositions » accepte aussi un relevé CSV, en secours de la lecture par la banque.',
          },
          {
            kind: 'table',
            head: ['Cas', 'Ce qui se passe'],
            rows: [
              [
                'Numéro de facture dans le libellé (casse, espaces et tirets ignorés) et montant égal au reste dû',
                'Sûr. En « Automatique », pointé par l’application si un virement « À rapprocher » l’attend dans le dossier, appliqué dix minutes plus tard ; sinon proposé, marqué sûr.',
              ],
              [
                'Montant exact, émetteur reconnu (compte déjà validé pour ce débiteur, ou nom très proche) et une seule facture possible',
                'Même chose que ci-dessus.',
              ],
              ['Plusieurs factures du même débiteur, paiement partiel, petit écart', 'Proposé, à valider ou rejeter.'],
              ['Plusieurs factures possibles', 'Jamais pointé seul : chacune est proposée, un collaborateur choisit.'],
              ['Rien de tout cela', 'Non identifié : dans « À associer », « Associer à un autre dossier ».'],
            ],
          },
          {
            kind: 'p',
            text: 'Les propositions sont dans l’onglet « Propositions » de [Trésorerie › Banque](/tresorerie?onglet=banque), avec les factures, leur reste dû, la raison et l’écart. « Valider » puis confirmez : appliqué une minute plus tard, « Annuler » dans le message. « Rejeter » ne propose plus ce dossier pour ce virement ; sans autre proposition, le virement passe dans « À associer ». Les boutons n’apparaissent que sur les dossiers où vous pouvez agir.',
          },
          {
            kind: 'p',
            text: '« Synchroniser maintenant » demande une lecture du compte sans attendre la suivante. « Exporter le rapprochement » prépare pour l’expert-comptable un fichier CSV de la période choisie (400 jours au plus) : chaque opération, son dossier, ses factures, la règle, qui l’a pointée et quand.',
          },
          {
            kind: 'note',
            text: 'Valider une proposition ou associer un crédit retient le compte de l’émetteur pour ce débiteur (sous une empreinte) ; « Annuler » l’oublie. Chaque pointage est noté : qui, quand, quelle règle. La facture n’est marquée réglée que lorsque son reste dû tombe à zéro ; le paiement s’impute toujours selon la règle légale (intérêts, puis la facture la plus ancienne). Les Directeurs sont prévenus, par notification et par e-mail, quand la lecture de la banque échoue ou que l’accord doit être redonné.',
          },
        ],
      },
    ],
    related: ['valider-les-reversements', 'enregistrer-un-paiement', 'factures-et-avoirs'],
    updated: '22/12/2026',
  },
  // Canaux
  {
    slug: 'qualifier-un-appel',
    category: 'channels',
    title: 'Passer et qualifier un appel',
    summary: 'La file d’appels, la fiche du débiteur pendant l’appel, la qualification et ce qui reste à faire ensuite.',
    audience: 'Gestionnaires et Responsable',
    popular: true,
    screens: [{ label: 'Appels', href: '/appels' }],
    sections: [
      {
        id: 'file',
        title: 'La session d’appels',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Appels](/appels), ou « Démarrer ma session d’appels » depuis le tableau de bord ou l’agenda.',
              '« Statistiques », en haut, affiche les chiffres de votre journée (objectif, débiteurs joints, promesses, durée moyenne) et les masque. Ils sont masqués à chaque ouverture, et pendant un appel.',
              'Le premier débiteur dont la fiche reste à remplir s’affiche dans « Appel en cours », avec son historique et un script : « Appeler » compose son numéro. Après « Enregistrer et appel suivant », le débiteur suivant à appeler se prépare : son numéro est composé à la fin du compte à rebours, ou tout de suite avec « Appeler maintenant » ; « Passer ce débiteur » et « Mettre en pause » l’évitent. Un débiteur déjà qualifié n’est pas proposé une deuxième fois.',
              'La file est à gauche. À droite, la barre de l’appel : le débiteur, le montant dû, le chronomètre et les boutons ; elle reste visible pendant que vous remplissez la fiche. En dessous, la fiche « Qualifier l’appel », avec les notes et la « Prochaine action » au-dessus du bouton ; à côté, le script, l’historique, puis les coordonnées du débiteur. Sur un téléphone, la file est repliée : « Afficher la file d’appels » l’ouvre, et choisir un débiteur la referme.',
              'Sur un ordinateur portable, tout tient sans faire défiler la page : la fiche garde la gauche, et des onglets « File », « Script », « Historique », « Coordonnées » et « Clavier » se partagent la droite ; « File » laisse sa place au script dès que l’appel part. Une fois le résultat choisi, son détail et « Notes et e-mail » sont deux onglets de la fiche ; une promesse en a trois, « Promesse », « Paiement » (moyen et factures concernées) et « Notes ». Dans une fenêtre plus petite, « Fiche » devient un onglet elle aussi, et les touches 1 à 8 l’ouvrent.',
              'Dans la file, les flèches ↑ et ↓ passent d’un débiteur à l’autre, Entrée le choisit. Si l’appel affiché n’est pas encore enregistré, « Changer de débiteur » le demande d’abord. Dans l’application Windows ou Mac, le clic droit sur un débiteur propose « Appeler », « Copier le numéro » et « Voir le dossier du débiteur ».',
              'La file réunit les appels manqués de la semaine, les appels prévus dans l’agenda jusqu’à aujourd’hui, les promesses non tenues (badge « Promesse non tenue », priorité haute) et les dossiers déjà appelés aujourd’hui : c’est la campagne « Appels du jour », écrite sous le titre de la page. « Changer de campagne » ouvre une fenêtre où choisir une campagne d’appels (un choix la referme, comme la croix ou Échap) : ses dossiers s’ajoutent après les appels du jour, avec le badge « Campagne » et leur retard (« Campagne « Retards 60 j + » · 97 jours de retard »), 100 au plus, du plus grand retard au plus petit. Une campagne réunit les dossiers ouverts dont la plus ancienne facture impayée a au moins le retard choisi, pour le montant dû minimal et le créancier choisis s’il y en a, dès que le premier courrier est parti, hors litige, contentieux, échéancier en cours et promesse de paiement à venir. Le Directeur, le Responsable du recouvrement, les gestionnaires et le Développeur, créent une campagne (« Nouvelle campagne » : nom, retard minimal en jours, montant dû minimal, créancier) et l’archivent (« Annuler » dans le message la rétablit) ; chacun choisit la sienne parmi les campagnes proposées. La campagne choisie reste dans l’adresse de la page ; une campagne archivée ramène aux appels du jour. Un débiteur qui a atteint son plafond d’appels de la semaine n’y figure plus, sauf pour rappeler un appel manqué ou s’il a déjà été appelé aujourd’hui. Un débiteur qui fait l’objet d’une procédure collective publiée au BODACC n’est pas proposé, ni pour un appel prévu, ni pour rappeler un appel manqué, ni pour une promesse non tenue, tant que la suspension n’est pas levée sur son dossier.',
              'Pendant l’appel : couper le micro, « Transférer » vers un poste 3CX, clavier, raccrocher. La liste du transfert donne l’état de chaque collègue dans 3CX, relu toutes les 15 secondes : « Disponible », « En pause », « En appel » ou « Absent » (« Absent » : le collègue a choisi dans 3CX un statut d’absence du bureau ou « Ne pas déranger » ; « En pause » : tout autre statut que « Disponible »). Un collègue en appel ou absent est grisé (« Indisponible dans 3CX »). « Statut inconnu » : 3CX ne donne pas son état (téléphone non connecté, ou 3CX injoignable depuis plus d’une minute) ; le transfert reste possible.',
              'Après l’appel, choisissez le résultat (touches 1 à 8) et enregistrez (Ctrl Entrée). L’annonce de l’enregistrement doit être confirmée, sauf pour « Pas de réponse » : personne n’a pu l’entendre. Le résultat et son code de qualification restent dans Legarec (appel, historique et échanges du dossier) : le code n’est pas transmis à 3CX. « Envoyer un récapitulatif de l’échange par e-mail » (pour une promesse : « Envoyer l’e-mail de confirmation de promesse avec le lien de l’espace paiement ») est décochée par défaut ; cochée, l’e-mail part de votre boîte e-mail, à l’adresse e-mail valide du dossier, après la confirmation de la fiche, et « Récapitulatif d’appel envoyé » s’ajoute à l’historique. Elle est grisée quand personne n’a répondu, sans adresse e-mail utilisable, ou quand le litige suspend les envois ; le premier courrier, les plages horaires et le plafond de contact s’appliquent comme pour le lien de paiement. Les notes de la fiche ne sont jamais reprises.',
              'Résultat « Litige » : le motif se choisit dans la liste ; avec « Suspendre les relances automatiques le temps de l’analyse » cochée, le dossier passe en « Contesté » (relances, rappels d’échéance et liens de paiement suspendus) et son historique note le motif, sauf s’il est déjà contesté ou au contentieux ; décochée, seul l’appel est noté.',
              'Avec « Litige », « Demander l’avis du créancier dans son espace » est cochée quand l’espace du créancier a au moins un compte actif : à l’enregistrement, une confirmation récapitule l’envoi (« Demande d’avis dans l’espace créancier », avec le nombre de comptes avertis par e-mail), puis la demande attend dans l’onglet « Demandes » de son espace, sous « Autre demande », avec le motif de la contestation (jamais vos notes d’appel). Elle apparaît dans la carte « Demandes au créancier » de la fiche du dossier, comme une demande faite depuis la fiche, et l’historique note « Demande au créancier » (« Avis sur la contestation »). Sans compte actif, la case est grisée ; décochée, rien ne part, et « Demander au créancier » reste possible depuis la fiche. Si le nombre de comptes a changé entre-temps, ou si le dossier a été clos, la fiche n’est pas enregistrée et le motif s’affiche ; vos saisies sont conservées. Une fois la demande partie, la fiche ne s’annule plus : « Annuler la demande » se fait depuis la fiche du dossier.',
            ],
          },
          {
            kind: 'p',
            text: 'Si « Transcription et résumé des appels » est activé dans [Paramètres › Assistant IA](/parametres/ia) et que l’enregistrement a été annoncé, l’appel peut être transcrit une fois terminé, jamais pendant, et seulement à votre demande : après « Raccrocher » (l’annonce cochée, ou confirmée après l’appel par « L’annonce a été faite »), « Résumer » demande sa transcription et son résumé à l’assistant ; rien n’est demandé au raccrochage. L’enregistrement est alors lu chez 3CX et le panneau affiche « Transcription et résumé de l’appel en préparation… ». Quelques secondes plus tard, le résultat proposé, ce que l’appel relève, un résumé et quelques phrases de l’appel (« Vous » pour vous, « Interlocuteur » pour le débiteur) s’affichent dans « Assistant IA · résumé de l’appel ». « Appliquer à la fiche » reprend le résultat, le montant, la date, les factures et le résumé, à vérifier avant d’enregistrer ; « Ignorer » laisse la fiche telle quelle ; une proposition ni appliquée ni ignorée est notée « ignorée » à l’enregistrement de la fiche. Si le résumé n’a pas pu être préparé (enregistrement introuvable, appel trop long, budget du mois atteint…), le panneau le dit : qualifiez l’appel vous-même. La transcription d’un appel résumé est gardée 6 mois, chiffrée, comme l’enregistrement, puis effacée (tout de suite si le dossier est effacé) ; les phrases citées sont effacées du journal de l’IA au bout de 6 mois. Quand la fiche est enregistrée avec l’annonce cochée, l’enregistrement de l’appel est copié de 3CX dans le bucket des enregistrements, chiffré, gardé 6 mois puis effacé ; le Directeur et le Responsable l’écoutent depuis [Rapports › Activité de l’équipe](/rapports?onglet=equipe), « Appels passés », ou depuis l’onglet « Échanges » de la fiche du dossier, comme le Développeur depuis la fiche des dossiers qu’il traite. Sans annonce, il n’est jamais copié ; tant que le bucket des enregistrements n’est pas réglé dans Paramètres techniques, aucun enregistrement n’est copié : il reste chez 3CX quelques jours.',
          },
          {
            kind: 'p',
            text: 'Quand il ne reste aucun appel, la page dit « File d’appels terminée », avec les chiffres de votre journée, et propose la suite : « Lancer une campagne » (« Appeler » fait entrer ses dossiers dans votre file), « Prochains appels » (ceux de l’agenda après aujourd’hui) et « À faire en attendant » (vos autres priorités du jour, sans appel). Avec une campagne choisie, « Revenir aux appels du jour » la quitte. « Composer un numéro » appelle n’importe quel numéro : cliquez sur les touches ou tapez-le au clavier, puis « Appeler » ou Entrée. L’appel part de votre application 3CX et n’est noté dans aucun dossier. Sans clé d’API, le même clavier est dans l’onglet « Autre numéro », même quand la file n’est pas vide. Dans la file, un filtre sans appel propose « Voir toute la file ».',
          },
          {
            kind: 'p',
            text: 'Depuis une fiche, « Appeler » compose le contact principal via 3CX. Si 3CX est injoignable, la page passe en mode manuel ; « Ouvrir 3CX » mène au standard, dont l’adresse se saisit dans Paramètres techniques › Secrets et clés.',
          },
          {
            kind: 'p',
            text: 'Avec la licence 3CX « Licence 4 postes, sans clé d’API » (Paramètres techniques › Téléphonie), « En savoir plus », dans la barre de l’appel, l’explique sur [Appels](/appels) : l’appel part de l’application 3CX de votre poste, Legarec le chronomètre et garde votre fiche, mais ne suit pas l’appel chez 3CX. Pas de fenêtre « Appel entrant » dans le navigateur (dans l’application Windows, elle se règle avec « 3CX », en bas de la fenêtre), pas d’état des postes ni de transfert, pas de raccrochage depuis Legarec (« Appel terminé » arrête seulement le chronomètre), pas d’onglet « Manqués », et aucun enregistrement n’est cherché ni écouté depuis Legarec : « Résumer » n’est donc pas proposé. Ce qui suit sur l’appel entrant, le transfert et les enregistrements vaut pour la licence 8 postes.',
          },
          {
            kind: 'p',
            text: 'Quand un débiteur appelle votre poste 3CX depuis un numéro connu, la fenêtre « Appel entrant » s’ouvre en 5 secondes au plus, sur la page de l’espace où vous êtes : son nom, son dossier et le dernier échange. « Décrocher » (D) ouvre sa fiche ; « Refuser » (X) ferme la fenêtre, qui ne revient pas pour cet appel. Elle ne s’ouvre que pour un dossier que vous pouvez lire, et seulement quand la page est affichée à l’écran ; pour le Développeur, sur tous les dossiers, l’appel décroché étant noté en son nom.',
          },
          { kind: 'note', text: SOON },
        ],
      },
      {
        id: 'suite',
        title: 'Après l’enregistrement : la prochaine action',
        blocks: [
          {
            kind: 'p',
            text: 'Les boutons « Promesse » et « Échéancier » sont les résultats « Promesse de paiement » et « Demande d’échéancier ». Au-dessus de « Enregistrer et appel suivant », « Prochaine action » dit ce que fait l’enregistrement, et seulement cela : rien d’autre n’est planifié ni envoyé d’office. Le reste est à faire vous-même, depuis l’écran que la ligne nomme.',
          },
          {
            kind: 'table',
            head: ['Résultat', 'À l’enregistrement, puis à faire vous-même'],
            rows: [
              [
                'Promesse de paiement',
                'Montant, date et moyen sont notés dans les échanges du dossier. Jusqu’à la date promise incluse, les relances et rappels d’échéance du dossier sont suspendus ; les liens de paiement partent toujours. Aucune relance n’est planifiée. Le lendemain de la date promise, si le dossier n’a pas reçu le montant promis depuis l’appel (chèques impayés exclus), il revient dans la file d’appels avec le badge « Promesse non tenue », pendant 30 jours au plus : un paiement enregistré ensuite, un appel qualifié après la date promise, un litige ou un échéancier en cours l’en retirent. Vous pouvez aussi « Envoyer une relance » depuis la fiche du dossier dès le lendemain. « Annuler » retire la promesse, et celle notée avant reprend effet.',
              ],
              [
                'Demande d’échéancier',
                'Le nombre de mensualités est noté dans les échanges du dossier ; rien n’est envoyé au débiteur. Proposez le plan avec « Proposer un échéancier » depuis la fiche du dossier : l’écran demande la validation du Responsable et l’accord du créancier quand la convention l’exige.',
              ],
              [
                'Rappel demandé',
                'Le rappel est ajouté à l’agenda et revient dans votre file d’appels le jour prévu ; « Demain 10:00 » et « Vendredi 9:00 » passent au jour d’appel suivant si le cabinet n’appelle pas ce jour-là ([Paramètres › Relances](/parametres/relances)). « Autre date… » ne planifie rien : « Planifier une relance » dans l’agenda des [Relances](/relances).',
              ],
              [
                'Litige',
                'Avec « Suspendre les relances automatiques le temps de l’analyse » cochée, le dossier passe en « Contesté » (étapes ci-dessus). Rien n’est transmis au créancier : « Demander au créancier » depuis la fiche du dossier. Pour l’en sortir, « Lever la contestation » sur la fiche du dossier.',
              ],
              [
                'Déjà payé',
                'La référence du paiement est notée avec l’appel ; aucun e-mail ne part. Vérifiez le paiement, puis « Enregistrer un paiement » depuis la fiche du dossier ; demandez le justificatif avec « Écrire un e-mail ».',
              ],
              [
                'Absent',
                'Case du SMS cochée : après confirmation, le SMS avec le lien de l’espace paiement part au mobile du débiteur. Aucun nouvel essai n’est planifié : « Planifier une relance » dans l’agenda des [Relances](/relances).',
              ],
              [
                'Pas de réponse',
                'Aucun nouvel essai n’est planifié : rappelez plus tard depuis la file d’appels, ou « Planifier une relance » dans l’agenda. Chaque appel compte dans le plafond d’appels par débiteur et par semaine ([Paramètres › Relances](/parametres/relances)).',
              ],
              [
                'Mauvais numéro',
                'Seul l’appel est noté. Marquez le numéro invalide, appelez un autre numéro du débiteur, ou ajoutez-en un avec « Saisir le bon numéro ».',
              ],
            ],
          },
        ],
      },
      {
        id: 'demonstration',
        title: 'La démonstration : 3CX sans clé API',
        blocks: [
          {
            kind: 'p',
            text: 'Tant que la téléphonie est en mode « Simulé » (Paramètres techniques › Téléphonie), [Appels](/appels) montre des débiteurs d’exemple sous le bandeau « Démonstration » : aucun numéro n’est composé, rien n’est lu sur le serveur FTP et rien n’est enregistré dans un dossier. Depuis le 14/12/2026, elle montre la page telle qu’elle fonctionnerait avec la licence du cabinet, 3CX 4 postes sans clé API (bandeau « Licence 3CX 4 postes, sans clé API », pastille grise « 3CX sans clé API · statut des postes non disponible »). Ce fonctionnement n’est pas encore celui de la production : il attend la réponse du cabinet.',
          },
          {
            kind: 'list',
            items: [
              'Pendant l’appel : l’appel part de l’application 3CX de votre poste (« Lancé dans l’application 3CX »), Legarec le chronomètre (« chronomètre Legarec ») et garde votre fiche. Muet, attente et transfert se font dans l’application 3CX ; la file n’a pas d’onglet « Manqués » ni de clavier.',
              '« Appel terminé » (touche H) arrête le chronomètre ; « Pas de réponse » l’arrête et choisit ce résultat dans la fiche.',
              'La fiche garde son code dans Legarec (« Code gardé dans Legarec ») ; la durée du récapitulatif est celle du chronomètre, remplacée par la durée de l’enregistrement à son arrivée.',
              'Après l’appel, 3CX dépose l’enregistrement et sa transcription sur le serveur FTP du cabinet (ftp.legarec.fr), quelques minutes plus tard : l’onglet « Appels enregistrés », sous le titre de la page, les rattache au dossier par poste, numéro et heure, sinon « À rattacher ».',
            ],
          },
          {
            kind: 'p',
            text: '« Appels enregistrés » donne le dernier dépôt de 3CX, les chiffres du jour (appels enregistrés, durée totale, rattachés, à rattacher, transcriptions reçues) et la liste, filtrée par « Tous », « À rattacher », « Sans fiche d’appel », par poste et par période. « Rattacher » choisit le dossier d’un enregistrement à rattacher : quand un seul débiteur a ce numéro, il est proposé, à vérifier (« Annuler » dans le message le défait) ; « Qualifier » ouvre la fiche d’un appel enregistré sans fiche dans la file d’appels. Cliquer sur une ligne l’affiche à droite, ou sous la liste sur un petit écran : son lecteur (avancer ou reculer de 10 secondes, aller à un moment de l’appel, vitesse de 1 à 2), « Transcription (3CX) » en conversation, « Résumé proposé par l’IA, à vérifier » avec « Appliquer à la fiche » ou « Ignorer », et le chemin du fichier sur le serveur. « Appel précédent » et « Appel suivant » passent d’un appel à l’autre. « Écouter », le lecteur et la transcription sont réservés au Directeur et au Responsable du recouvrement ; dans la démonstration, aucun son n’est lu et rien n’est noté au journal d’audit.',
          },
        ],
      },
    ],
    related: ['recherche-et-raccourcis', 'agenda-des-relances'],
    updated: '30/12/2026',
  },
  {
    slug: 'repondre-aux-e-mails',
    category: 'channels',
    title: 'Traiter les e-mails des débiteurs',
    summary: 'La boîte partagée, les réponses depuis votre adresse et les relances automatiques.',
    audience: 'Gestionnaires, Responsable, Directeur (lecture de tous les messages, réponse sur ses dossiers), Développeur',
    screens: [{ label: 'E-mails', href: '/e-mails' }],
    sections: [
      {
        id: 'boite',
        title: 'Comment les e-mails circulent',
        blocks: [
          {
            kind: 'list',
            items: [
              'Les e-mails des débiteurs et créanciers arrivent dans la boîte partagée recouvrement@legarec.fr, en réception seule.',
              'Vous répondez depuis votre adresse professionnelle (OVH).',
              '« Bien cordialement, » et votre signature sont ajoutés à la fin de chaque message : ils s’affichent sous votre texte pendant la rédaction, tels qu’ils partiront, et ne se modifient pas là. Pour un e-mail écrit directement dans la messagerie OVH ou dans Outlook, copiez votre signature depuis [Mon compte](/compte) (« Copier la signature »), puis collez-la dans les réglages de cette messagerie.',
              'Les boîtes sont relevées toutes les 5 minutes. « Actualiser », en haut de la page, les relève tout de suite ; « Synchronisée il y a … min » dit quand la vôtre l’a été.',
              'Les e-mails automatiques (relances, rappels d’échéance, codes de signature, avis de nouveau message…) partent de ne-pas-repondre@mail.legarec.fr (Resend) ; leur liste, avec un aperçu de chacun, est dans [Paramètres › Modèles de documents](/parametres/modeles?onglet=e-mails-transactionnels), onglet « E-mails transactionnels ». Un lien de paiement envoyé par e-mail part de votre adresse, comme vos réponses. Les e-mails de relance des 30 derniers jours sont listés dans le dossier « Relances auto. », avec leur état : « En attente », « Envoyé », « Distribué » (confirmé par Resend), « Incertain » ou « Rejeté ».',
              'Les messages que les débiteurs écrivent dans leur espace de paiement arrivent aussi ici, marqués « Espace paiement » (onglet du même nom). Un message écrit sans code d’accès est marqué « non vérifié » et n’est lu que par le Responsable du recouvrement : confirmez l’identité avant de répondre, la réponse part par e-mail à l’adresse laissée.',
              'Dossiers à gauche : « Boîte de réception », « Envoyés », « Brouillons », « Relances auto. » et « Archivés ». L’étiquette se choisit à un seul endroit, à droite des onglets. Sur une tablette ou un téléphone, les dossiers passent au-dessus de la liste. L’en-tête de la liste reprend le nom du dossier ouvert et compte ce qu’il contient ; au-delà des 200 conversations les plus récentes, il indique combien il y en a en tout. L’onglet et le dossier choisis restent dans l’adresse de la page : un lien, un rechargement ou le retour arrière les retrouvent.',
              '« Importer depuis Resend », dans « Relances auto. » (Directeur, Responsable du recouvrement, Développeur pour le compte du Directeur) : choisissez « Depuis le », puis « Importer… ». Chaque e-mail envoyé par le compte Resend du cabinet rejoint l’historique et l’onglet « Échanges » du dossier dont le destinataire est un contact, à sa date d’envoi, avec son objet et son état. Le texte du message n’est jamais repris. Un e-mail déjà dans Legarec n’est pas ajouté deux fois ; une adresse présente dans plusieurs dossiers est laissée de côté, sauf si l’objet cite la référence ou une facture d’un seul ; sans débiteur correspondant, rien n’est gardé. Ces e-mails ne comptent ni comme relances ni dans les plafonds de contacts.',
              'Dans la liste, chaque message montre l’expéditeur et l’heure, l’objet en entier (un montant ou une référence n’est jamais coupé), le début du texte sans le « Bonjour … » qui l’ouvre, puis l’étiquette et le créancier ; un message non lu est en gras, avec un point bleu devant l’heure. Le message ouvert s’affiche à droite, et la liste reste visible pendant que vous lisez un long message. Sur un écran étroit ou avec un grand texte, le message ouvert prend la place de la liste : « Retour à la liste », en haut du message, y revient sur le message lu. Le message montre son dossier lié, sa pièce jointe, son analyse IA, puis la réponse, sous « Répondre à … », qui rappelle l’adresse d’où elle part.',
              'La page E-mails n’a plus de champ de recherche (28/12/2026). Dans l’application web, les dossiers, les onglets et l’étiquette réduisent la liste ; pour retrouver les messages d’un débiteur, ouvrez sa fiche par la recherche de la barre du haut (« / » ou Ctrl K) : ses échanges y sont réunis. Dans l’application de bureau, la ligne « Dans cette page » de la recherche interroge toute la messagerie, dès deux caractères, au-delà des 200 conversations affichées : objet, texte de tous les messages, expéditeur, pièces jointes, débiteur, créancier, SIRET, SIREN ou montant. Seuls les messages que votre rôle peut lire sont trouvés.',
              '« Statistiques », en haut de la page, affiche les chiffres de la boîte (non lus, à traiter, délai de réponse moyen, envoyés automatiquement), et les masque de nouveau. Ils sont masqués à chaque ouverture de la page, pour laisser la place aux messages.',
              'Au clavier, dans la liste, les flèches haut et bas passent d’un message à l’autre, Début et Fin vont au premier et au dernier ; Entrée ouvre le message. Dans « Non lus », le message que vous lisez reste dans la liste jusqu’à ce que vous en choisissiez un autre.',
              'Si un onglet ou une étiquette ne laisse aucun message dans le dossier, la liste affiche « Aucun e-mail avec ces filtres » : « Effacer les filtres » revient à « Tous » et à toutes les étiquettes.',
              'Si la boîte ne peut pas être lue, la liste affiche « Chargement impossible » avec « Réessayer » ; aucun chiffre ni compteur n’est montré en attendant.',
            ],
          },
        ],
      },
      {
        id: 'repondre',
        title: 'Répondre',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [E-mails](/e-mails), filtrez (À traiter, Non lus, étiquette) et ouvrez le message.',
              'Écrivez « Votre réponse », avec un modèle si besoin. « Joindre le relevé de compte » n’est proposé que pour un e-mail rattaché à un dossier.',
              'Un e-mail arrivé sans dossier propose « Rattacher à un dossier » : les dossiers possibles, d’après une facture, une référence, un SIREN cité ou l’adresse de l’expéditeur, puis une recherche. Confirmez : la conversation rejoint l’onglet « Échanges » du débiteur. « Ajouter l’adresse aux contacts du débiteur » fait suivre ses prochains e-mails au même dossier ; décochez si l’expéditeur écrit pour quelqu’un d’autre. L’e-mail d’un créancier ou d’un collègue ne se rattache pas. « Voir les échanges » ouvre cet onglet depuis un e-mail rattaché.',
              'Cliquez sur « Envoyer » et confirmez. Dans l’espace paiement, la réponse s’y affiche (texte simple, 5 000 caractères au plus) et un e-mail avertit le débiteur sans reprendre le contenu. « Rédiger » écrit un nouveau message.',
              'Dans un nouveau message, « Destinataire » cherche dès deux caractères parmi les adresses connues : tapez une adresse, un nom, un débiteur, un créancier, un SIRET ou une référence de dossier. La liste propose les contacts des dossiers sur lesquels vous agissez (« Débiteur · … · SIRET … ») et ceux des créanciers (« Créancier · … »). En choisir un rattache le message à son dossier, ou à son créancier, ce que l’aide sous le champ et la confirmation rappellent ; dès que le destinataire répond, la conversation apparaît dans E-mails avec son dossier, ou avec « Créancier lié ». Vous pouvez aussi saisir une adresse libre : une adresse qu’un dossier connaît est rattachée à ce dossier, les autres à aucun.',
              'Si aucune adresse ne s’affiche, l’aide sous « Destinataire » dit pourquoi : aucune adresse connue pour cette recherche, ou des adresses trouvées dans des dossiers que vous ne suivez pas, auxquelles seul leur gestionnaire peut écrire.',
              '« Modèles proposés » : un clic remplit l’objet et le message. Les modèles suivent le destinataire, débiteur ou créancier ; un objet que vous avez écrit vous-même est gardé.',
              '« Tableau récapitulatif » ajoute à votre message, sans l’effacer, les montants du dossier : montant principal, intérêts, frais, total à payer, total payé et reste à payer, avec les factures concernées. Il apparaît dès qu’un débiteur est choisi, et dans la liste « Modèle » d’une réponse. Les montants sont ceux du moment : relisez-les si vous reprenez un brouillon.',
              'Le bouton « Tableau » de la barre d’outils ajoute un tableau, dont la première ligne donne les titres. Une seconde barre permet alors d’ajouter ou de supprimer une ligne, une colonne ou le tableau : 6 colonnes et 50 lignes au plus.',
              'Le bouton « Lien » ajoute un lien : indiquez l’adresse d’une page (https://…) ou une adresse e-mail, et le texte à afficher. Sélectionnez d’abord des mots pour en faire un lien. Le curseur dans un lien, le même bouton le modifie ou le retire. Une adresse https tapée en entier devient un lien toute seule.',
              '« Proposer un objet avec l’IA » lit votre message et propose un objet neutre, sans nom ni montant. « Appliquer » le place dans « Objet », « Annuler » remet le vôtre. Il faut un message rattaché au dossier d’un débiteur, et la fonction « Objet des e-mails » activée dans [Paramètres › Assistant IA](/parametres/ia).',
              'Votre message est gardé tout seul dans « Brouillons » pendant que vous l’écrivez (« Brouillon enregistré à … ») : « Fermer », ou l’ouverture d’une autre page, ne perd rien. « Annuler » abandonne le message et son brouillon ; « Annuler » dans le message qui suit le rétablit. Ctrl + Entrée (⌘ + Entrée sur un Mac) ouvre la confirmation d’envoi ; « À compléter » dit ce qui manque encore. Une réponse commencée reste là quand vous lisez un autre message.',
              '« Enregistrer le brouillon » garde le message, son destinataire et son dossier ou son créancier dans « Brouillons », où « Reprendre » le rouvre et « Supprimer » l’efface (« Annuler » dans le message qui suit le rétablit).',
              'Depuis [Facturation](/facturation), « Envoyer » d’une facture ou d’un avoir ouvre un nouveau message vers un contact du créancier, avec le PDF joint ; ce message ne s’enregistre pas en brouillon.',
              '« Archiver » retire une conversation de la boîte de réception (« Annuler » la remet) ; elle reste dans « Archivés », d’où « Désarchiver » la remet. Les messages de l’espace paiement ne s’archivent pas.',
              '« Transférer » fait suivre le message reçu. Dans « Destinataire », choisissez « Un collègue du cabinet » (un collègue qui peut lire le dossier) ou « Une adresse extérieure » (jamais celle du débiteur, ni une adresse en legarec.fr : un collègue se choisit dans la liste). Ajoutez une note si besoin, puis confirmez : le message part de votre boîte, sans la pièce jointe, et une ligne « E-mail transféré » s’ajoute à l’historique du dossier. Vers une adresse extérieure, la confirmation rappelle que le message sort du cabinet, et le transfert est noté au journal d’audit.',
            ],
          },
          {
            kind: 'note',
            text: 'Pour écrire, votre boîte doit exister chez OVH : elle se crée dans Paramètres techniques › Boîtes e-mail. Sans elle, l’envoi est refusé, et l’écran le dit sous le message. Chaque boîte envoie 180 e-mails par heure au plus : l’écran prévient à 20 envois restants. Un refus (adresse qui n’est pas un contact du dossier, adresse d’un débiteur dans un transfert, quota atteint…) s’affiche avec son motif ; rien n’est parti.',
          },
          {
            kind: 'note',
            text: 'Lecture seule : sur un dossier qui n’est pas le sien, le Directeur lit le message sans pouvoir répondre, transférer ni archiver. Au-delà du plafond de contacts d’un débiteur, l’envoi est bloqué ; le Responsable du recouvrement, ou le Directeur sur ses dossiers, peut l’envoyer avec un motif. Une réponse à un message reçu depuis moins de 7 jours part toujours.',
          },
        ],
      },
      {
        id: 'ia',
        title: 'Analyse IA et brouillon de réponse',
        blocks: [
          {
            kind: 'p',
            text: 'Quand « Tri et analyse des e-mails » est activé dans [Paramètres › Assistant IA](/parametres/ia), le dernier e-mail reçu d’une conversation rattachée à un dossier ouvert est analysé dans les minutes qui suivent son arrivée, s’il a moins de deux jours. L’« Analyse IA » s’affiche sous le message, encadrée en violet : un résumé, le dossier rattaché, quelques faits (promesse, demande, facture citée…) et des actions proposées, qui ouvrent l’écran concerné (« Créer un échéancier » ouvre les échéanciers du dossier, les autres sa fiche).',
          },
          {
            kind: 'p',
            text: 'Un e-mail sans dossier n’est jamais envoyé à l’IA. Avant l’envoi, le nom du débiteur et de l’expéditeur, leurs adresses, leurs téléphones et les données bancaires sont masqués.',
          },
          {
            kind: 'p',
            text: 'Tant que personne n’a choisi de catégorie, la liste montre celle que propose l’IA, marquée d’une étincelle (« Catégorie proposée par l’IA ») ; elle n’est pas enregistrée. Choisir une catégorie dans le menu de l’analyse l’enregistre (« Catégorie corrigée ») ; le journal de l’IA note la proposition comme acceptée ou modifiée.',
          },
          {
            kind: 'steps',
            items: [
              'Si « Brouillons de réponse » est activé, cliquez sur « Brouillon IA » : le bouton indique « Brouillon IA en préparation… » pendant quelques secondes.',
              'Une fois le brouillon prêt, cliquez de nouveau sur « Brouillon IA » : il s’insère dans « Votre réponse », jamais tout seul.',
              'Relisez-le et complétez-le, puis « Envoyer ». Il commence par « Bonjour, », sans signature (la vôtre est ajoutée à l’envoi), sans mention légale ni coordonnée bancaire.',
            ],
          },
          {
            kind: 'note',
            text: '« Brouillon IA indisponible » : brouillons désactivés, dossier en lecture seule, ou brouillon écarté par un garde-fou ou par le budget du mois. Le journal de l’IA note si le brouillon est parti tel quel, modifié ou laissé de côté.',
          },
        ],
      },
    ],
    related: ['sms-de-relance', 'assistant-ia'],
    updated: '30/12/2026',
  },
  {
    slug: 'sms-de-relance',
    category: 'channels',
    title: 'Envoyer un SMS de relance avec lien de paiement',
    summary: 'Conversations SMS avec les débiteurs, envoi groupé et désinscription STOP.',
    audience: 'Gestionnaires et Responsable',
    screens: [{ label: 'SMS', href: '/sms' }],
    sections: [
      {
        id: 'envoyer',
        title: 'Envoyer un SMS',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [SMS](/sms), choisissez une conversation ou cliquez sur « Nouveau » (dans l’application de bureau, écrivez sous la conversation, ou tapez R). Le texte commencé reste dans sa conversation si vous en ouvrez une autre.',
              '« Modèle » met dans votre SMS un texte du cabinet rempli avec le dossier : premier contact, rappel, sans réponse, promesse non tenue, échéance proche ou manquée, appel manqué. Une entreprise y est nommée par son SIREN, un particulier par la référence de son dossier. Relisez-le, puis « Envoyer » : rien ne part tout seul. La liste est vide quand rien n’est à réclamer (dossier réglé ou contesté). Le Directeur modifie ces textes dans [Paramètres › Modèles](/parametres/modeles).',
              'Rédigez « Votre SMS », ou partez d’une réponse rapide. « Ajouter le lien de l’espace paiement » ajoute à la fin l’adresse du portail de paiement (paiement.legarec.fr), où le débiteur s’identifie avec son code. Une valeur entre crochets, comme [DATE], doit être remplacée : le SMS part tel qu’il est écrit, et « Envoyer » reste grisé tant qu’elle y est.',
              '« Envoyer », ou « Programmer » pour plus tard (application web, bientôt). « Envoi groupé » vise plusieurs débiteurs.',
            ],
          },
          {
            kind: 'note',
            text: 'La mention STOP est ajoutée à chaque SMS. Aucun envoi le dimanche ni un jour férié.',
          },
          {
            kind: 'p',
            text: 'Les SMS non distribués apparaissent en rouge dans la conversation : l’état de distribution est relu auprès de SMS Partner chaque minute.',
          },
          {
            kind: 'p',
            text: 'Avec « Statistiques », en haut de la page, le Directeur et le Responsable lisent quatre chiffres sur les 30 derniers jours : Envoyés, Taux de réponse (part des conversations auxquelles l’équipe a écrit et qui ont répondu ensuite), Distribués et Désinscriptions (STOP).',
          },
        ],
      },
      {
        id: 'brouillon-ia',
        title: 'Brouillon IA',
        blocks: [
          {
            kind: 'p',
            text: 'Si « Brouillons de réponse » est activé dans [Paramètres › Assistant IA](/parametres/ia), l’assistant peut proposer une réponse au dernier SMS reçu d’une conversation rattachée à un dossier sur lequel vous agissez.',
          },
          {
            kind: 'steps',
            items: [
              'Dans la conversation, cliquez sur « Brouillon IA » : le bouton indique « Brouillon IA en préparation… » pendant quelques secondes.',
              'Le brouillon s’affiche dans un encadré violet marqué « Proposé par l’IA, à vérifier ». « Appliquer » le met dans « Votre SMS » ; « Annuler » remet le texte d’avant ; « Ignorer » l’écarte.',
              'Relisez et complétez le SMS, puis « Envoyer » : rien ne part sans votre confirmation. Le lien de l’espace paiement et la mention STOP sont ajoutés comme pour tout SMS, et les plafonds de contacts s’appliquent.',
            ],
          },
          {
            kind: 'note',
            text: 'Le brouillon est court (250 caractères au plus) et ne contient jamais de code d’accès : un brouillon qui en citerait un est écarté. Aucun brouillon pour un numéro qui a répondu STOP. « Brouillon IA indisponible » : brouillon écarté par un garde-fou ou par le budget du mois, aucun autre n’est proposé pour ce SMS. Le journal de l’IA note si le brouillon est parti tel quel, modifié ou laissé de côté.',
          },
        ],
      },
      {
        id: 'stop',
        title: 'Désinscription STOP',
        blocks: [
          {
            kind: 'p',
            text: 'Un débiteur qui répond STOP ne reçoit plus aucun SMS, automatique ou de l’équipe. Le nombre de désinscriptions des 30 derniers jours s’affiche en tête de la page SMS.',
          },
          {
            kind: 'steps',
            items: [
              'S’il demande à recevoir de nouveau des SMS, ouvrez sa conversation et cliquez sur « Lever le STOP » (le Responsable du recouvrement, le Directeur sur ses dossiers, ou le Développeur sur les dossiers qu’il traite ; un numéro sans dossier reste au Responsable).',
              'Cochez « Le débiteur a demandé à recevoir de nouveau des SMS » (obligatoire) et confirmez.',
              'Les SMS peuvent de nouveau partir vers ce numéro. Un nouveau STOP les arrête aussitôt. SMS Partner garde aussi sa propre liste STOP : si l’envoi reste refusé, le numéro est à retirer de cette liste dans l’espace SMS Partner.',
            ],
          },
          {
            kind: 'note',
            text: 'Les SMS partent par le compte SMS Partner du cabinet, depuis son numéro court : le débiteur peut y répondre, et ses réponses arrivent dans la conversation du numéro en moins d’une minute. Tant que la clé « SMS Partner » n’est pas saisie dans Paramètres techniques › Secrets et clés, les envois attendent et rien ne part.',
          },
        ],
      },
    ],
    related: ['repondre-aux-e-mails', 'parametrer-un-scenario', 'assistant-ia'],
    updated: '02/01/2027',
  },
  // Contentieux
  {
    slug: 'passer-en-contentieux',
    category: 'litigation',
    title: 'Passer un dossier en contentieux',
    summary: 'Transférer un dossier, recueillir l’accord écrit du créancier et suivre les étapes de la procédure.',
    audience: 'Responsable du recouvrement et Directeur',
    role: 'Responsable',
    popular: true,
    screens: [{ label: 'Contentieux', href: '/contentieux' }],
    sections: [
      {
        id: 'transferer',
        title: 'Transférer un dossier',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Contentieux](/contentieux), « Transférer un dossier » (raccourci N) ouvre une fenêtre sans quitter la page. Elle propose d’abord les dossiers les plus en retard ; cherchez par débiteur, SIRET ou référence pour en trouver un autre.',
              'Les dossiers déjà au contentieux, clos ou en échéancier ne sont pas proposés. Choisissez le dossier, écrivez le motif et cochez « Accord écrit du créancier reçu » si vous l’avez.',
              '« Transférer au contentieux » affiche le récapitulatif (débiteur, dossier, créancier, montant dû, motif, accord) ; « Passer en contentieux » le confirme et le dossier apparaît dans le suivi.',
              'Pour plusieurs dossiers à la fois : dans [Débiteurs](/debiteurs), cochez-les et choisissez « Passer en contentieux » dans les actions groupées.',
              'Si le mandat l’exige, le dossier attend l’accord écrit du créancier (« En attente d’accord créancier »).',
              'À réception, « Noter l’accord du créancier ». Le nombre d’accords attendus s’affiche à côté de Contentieux dans le menu.',
            ],
          },
        ],
      },
      {
        id: 'etapes',
        title: 'Les étapes',
        blocks: [
          {
            kind: 'table',
            head: ['Étape', 'Repère'],
            rows: [
              ['Mise en demeure', 'Accord créancier, LRAR'],
              ['Injonction de payer', 'ou procédure simplifiée'],
              ['Titre exécutoire', 'Signification, délai d’opposition'],
              ['Clos', 'Recouvré ou irrécouvrable'],
            ],
          },
          {
            kind: 'p',
            text: 'Sélectionnez un dossier pour afficher son suivi : juridiction, intervenant, étape. « Clore la procédure » solde le dossier s’il ne reste rien à payer, sinon il passe irrécouvrable. Si un paiement attend d’être encaissé ou rapproché, la procédure se clôt ensuite.',
          },
        ],
      },
    ],
    related: ['injonction-de-payer', 'envoyer-une-relance'],
    updated: UPDATED,
  },
  {
    slug: 'injonction-de-payer',
    category: 'litigation',
    title: 'Suivre les délais d’une injonction de payer',
    summary: 'Les délais judiciaires dans le suivi de la procédure et dans l’agenda.',
    audience: 'Responsable du recouvrement et Directeur',
    screens: [
      { label: 'Contentieux', href: '/contentieux' },
      { label: 'Relances', href: '/relances' },
    ],
    sections: [
      {
        id: 'suivre',
        title: 'Suivre la procédure',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Contentieux](/contentieux), la vue Liste ou Tableau classe les procédures par étape. Pour un dossier, enregistrez la juridiction et l’intervenant, puis faites avancer l’étape « Injonction de payer » puis « Titre exécutoire ».',
          },
          {
            kind: 'p',
            text: 'Les délais judiciaires apparaissent dans l’[agenda des relances](/relances), à côté des relances et des échéances.',
          },
          { kind: 'p', text: 'Le délai minimum avant mise en demeure se règle dans [Paramètres › Règles et validations](/parametres/regles).' },
        ],
      },
    ],
    related: ['passer-en-contentieux'],
    updated: UPDATED,
  },
  // Documents
  {
    slug: 'classer-les-documents',
    category: 'documents',
    title: 'Retrouver, classer et partager un document',
    summary: 'Tous les documents du cabinet : courriers, pièces, quittances, fichiers importés.',
    audience: 'Collaborateurs qui ont des dossiers',
    screens: [
      { label: 'Bibliothèque', href: '/documents' },
      { label: 'Courriers envoyés', href: '/documents/courriers' },
    ],
    sections: [
      {
        id: 'liste',
        title: 'La page Documents',
        blocks: [
          {
            kind: 'list',
            items: [
              'La page n’a plus de champ de recherche (28/12/2026). Dans l’application web, les catégories, le statut et le tri réduisent la liste ; pour retrouver les documents d’un débiteur, ouvrez sa fiche par la recherche de la barre du haut (« / » ou Ctrl K). Dans l’application de bureau, la ligne « Dans cette page » de la recherche cherche par nom de fichier, débiteur, créancier, référence du dossier ou n° de facture, dans tous vos documents.',
              'Filtrez par catégorie (chaque catégorie donne son nombre de documents selon les autres filtres) et par « Statut » : À classer, Analyse en cours, Bloqué par l’antivirus, Partagé au créancier, Reçu. « Trier par » : Plus récents ou Nom (A à Z). Le créancier actif du menu s’applique aussi ; la croix « Revenir à tous les créanciers », à côté de son nom, les remet tous. Affichez en Liste ou en Vignettes. Au clavier, les flèches passent d’un document au suivant et Entrée l’ouvre.',
              'Sur chaque ligne : le nom du débiteur ouvre son dossier, le dernier envoi s’affiche sous le statut, et l’œil « Aperçu » ouvre le document dans une fenêtre, où « Télécharger » l’enregistre (après l’analyse antivirus) ; un fichier Word, sans aperçu, se télécharge depuis la ligne. La page s’adapte à la largeur de la fenêtre : quand la place manque, les catégories passent au-dessus de la liste, et sur téléphone chaque document devient une fiche.',
              'La liste se lit page par page (25, 50 ou 100 documents). Changer un filtre ou le tri revient à la première page ; changer de page ou de filtre vide aussi les cases cochées par le Directeur.',
              'Un clic sur un document l’ouvre dans une fenêtre (02/01/2027) : son aperçu d’abord, puis « Télécharger », « Envoyer » ou « Partager au créancier », ses détails et son historique ; « Document précédent » et « Document suivant » passent à un autre sans fermer. « Historique (N) » s’ouvre sous les boutons ; au-delà de 10 événements, il se lit page par page (10, 25 ou 50 par page), et garde les 100 derniers envois et les 200 derniers téléchargements du document. « Suivi » donne le dernier envoi du document (e-mail, courrier simple ou lettre recommandée), dès qu’il y en a un ; pour une lettre recommandée, son numéro La Poste, l’avis de passage (« avisée le …, en instance au bureau de poste »), la distribution ou le retour (« non distribuée le … (retour à l’expéditeur) »).',
              'L’aperçu montre le fichier lui-même, PDF ou image : pages, « Rechercher dans le document », zoom, « Tourner » et « Plein écran ». Un PDF protégé demande son mot de passe. « Ouvrir dans une fenêtre » le garde à l’écran pendant que vous en ouvrez un second, pour comparer les deux ; les fenêtres se déplacent par leur titre ou avec « À gauche » et « À droite », et se ferment avec Échap ou en changeant de page. Un fichier Word n’a pas d’aperçu (« Aperçu indisponible ») : téléchargez-le. Pendant l’analyse antivirus : « Aperçu disponible après l’analyse ». Un document rattaché à aucun de vos dossiers (pour le Directeur, celui du dossier d’un autre ; pour tous, un fichier à classer) s’ouvre sur demande, par « Afficher l’aperçu » : son ouverture est inscrite au journal d’audit et dans l’historique du document, comme un téléchargement.',
              'Le détail dit aussi quand le document a été ajouté, le résultat de l’antivirus et avec qui il est partagé (créancier, débiteur). Il ne propose que ce qui est possible : « Partager au créancier » et « Envoyer » demandent un document analysé, rattaché à un dossier sur lequel vous agissez et sans code d’accès du débiteur (« Envoyer » : un PDF) ; sinon une phrase dit pourquoi. Sur le dossier d’un autre, le Directeur lit en « Lecture seule ». Pour le lire en grand, « Ouvrir dans une fenêtre ».',
              'Directeur : un courrier de relance parti avec le code d’accès du débiteur garde son original, chiffré. « Original avec code », dans le détail du document, l’ouvre après une confirmation, avec « Télécharger » ; chaque consultation est inscrite au journal d’audit et dans l’historique du document. La copie classée au dossier n’a jamais le code.',
              '« Importer » : choisissez vos fichiers, ou déposez-les n’importe où sur la page, puis confirmez avec « Importer ». Un fichier qui porte le numéro d’une facture de vos dossiers ouverts va au dossier, en catégorie Facture ; s’il ne nomme qu’une seule facture, le débiteur la télécharge dans son espace (« Factures concernées »), une fois analysé et jamais s’il porte le code d’accès. Un fichier non rattaché reste « À classer » jusqu’à ce que vous le rattachiez à un dossier. Pour ranger un fichier dans un dossier précis, déposez-le dans l’onglet « Documents » de ce dossier ([La fiche d’un dossier](/aide/statuts-dossier#fiche)).',
              '« Rattacher à un dossier », dans le détail d’un fichier à classer : cherchez le dossier par débiteur, SIRET, référence ou n° de facture, parmi les dossiers ouverts sur lesquels vous agissez, puis « Rattacher » et confirmez. Le document rejoint le dossier ; l’historique du dossier (« Document rattaché au dossier »), celui du document (« Rattaché au dossier ») et le journal d’audit le notent. Un fichier à classer n’est vu que par qui l’a importé, par le Responsable du recouvrement et par le Développeur (qui le rattache à tous les dossiers) ; un fichier bloqué par l’antivirus ne se rattache pas.',
              '« Supprimer », au bout de chaque ligne et dans le détail d’un document (et dans les actions groupées du Directeur), met le document à la corbeille : réservé au Directeur sur ses dossiers, au Responsable du recouvrement et au Développeur. Après confirmation, le document disparaît des listes, du dossier et des espaces créancier et débiteur ; « Annuler » le remet aussitôt. Une preuve reste toujours : courrier ou LRAR envoyé, accusé de réception, original avec code, quittance, échéancier, pièce d’un message ou d’une réponse au créancier, document comptable ; un document partagé au créancier ou visible du débiteur aussi, et un fichier en cours d’analyse attend son résultat. Le détail dit alors pourquoi.',
              '« Corbeille », sous les catégories : les documents mis à la corbeille sur les dossiers où vous agissez, avec qui les y a mis, quand, et le jour où ils seront effacés. « Restaurer » remet un document à sa place, pendant 30 jours ; ensuite il est effacé définitivement, la nuit, avec son fichier. L’historique du dossier et le journal d’audit notent chaque mise à la corbeille et chaque restauration.',
              'Un dossier préparé pour le créancier avant le 21/12/2026 (« dossier-creancier-… » ; cette préparation a été retirée de la fiche) indique dans son détail le nombre de commentaires internes inclus ; il se partage au créancier, mais ne s’envoie jamais au débiteur.',
              'Dans l’application pour ordinateur, la fenêtre se partage en trois volets fixes : les catégories, la liste et le document choisi. Dans ce dernier, « Aperçu », « Détails » et « Historique » se suivent en onglets, et l’onglet ouvert reste le même d’un document au suivant ; les boutons restent en bas. « Volet d’aperçu », dans la barre, le masque pour donner toute la place à la liste. « Importer », ou des fichiers glissés sur la fenêtre, ouvrent l’import à la place du document ; « Fermer » y revient, sans perdre les fichiers déjà choisis.',
              'Toujours dans l’application, un double-clic sur un document, Entrée, Ctrl + O ou « Ouvrir » l’ouvrent avec le programme de l’ordinateur (Word, lecteur de PDF) ; une copie est enregistrée dans Téléchargements. Un clic droit propose « Ouvrir », « Télécharger », « Voir le dossier du débiteur » et, quand ils sont possibles, « Partager au créancier », « Envoyer » et « Supprimer » ; la touche Suppr demande aussi la suppression, avec la même confirmation. Le Directeur coche plusieurs documents avec Ctrl + clic, une suite avec Maj + clic, toute la page avec Ctrl + A ; Échap décoche tout.',
              '« Nouveau » ouvre [Rédaction](/documents/rediger).',
            ],
          },
          {
            kind: 'p',
            text: '[Courriers envoyés](/documents/courriers) (menu Documents) liste les courriers simples et les LRAR envoyés par MySendingBox depuis vos dossiers : date, débiteur, courrier avec son type (Courrier, LRAR), statut (En attente, Envoyé, Distribué, Accusé de réception reçu, Non distribué, Incertain, Erreur) avec, dessous, le numéro de suivi de La Poste et ce qu’elle a dit (avis de passage, distribution, retour). Filtrez par type (Tous, Courriers simples, LRAR), statut et période ; le nom du débiteur ouvre les échanges de son dossier. Le numéro de suivi s’affiche en texte simple, à lire ou copier, jamais en lien d’appel souligné, ici comme dans les échanges et les preuves d’envoi des dossiers et dans le détail d’un document. Un courrier envoyé par MySendingBox en dehors de Legarec, puis rattaché, porte le badge « Importé » ([Reprendre les courriers envoyés en dehors de Legarec](/aide/classer-les-documents#courriers-importes)).',
          },
          {
            kind: 'list',
            items: [
              'Les chiffres en tête comptent les courriers de la période et du type choisis : « Courriers », « En cours d’acheminement » (en attente ou envoyés), « Distribués » (avec ou sans accusé de réception, et combien en ont un) et « À vérifier » (non distribués, incertains ou en erreur). Ces chiffres ne se cliquent pas : pour ne voir qu’un groupe, choisissez-le dans le filtre « Statut », qui propose les mêmes groupes, puis chaque statut.',
              'Sous le statut d’une LRAR dont l’accusé de réception signé est revenu et a passé l’antivirus, « Voir l’accusé de réception » l’ouvre dans une fenêtre, au-dessus de la liste, sous la référence du dossier : le PDF ou l’image signé, et deux boutons. « Copier le lien » copie l’adresse de cet accusé dans Courriers envoyés : elle ne contient qu’un identifiant, ni nom ni référence, n’expire pas et n’ouvre le fichier que pour un compte connecté qui a accès au dossier ; chaque ouverture est notée au journal d’audit. « Télécharger » enregistre le fichier sous un nom neutre, « accuse-de-reception.pdf ». Échap ou « Fermer » ferment la fenêtre. Le même lien, dans l’onglet Échanges d’un dossier, ouvre la même fenêtre. Sous un courrier importé que vous pouvez dissocier : « Dissocier ».',
              '« Exporter » télécharge la liste telle qu’elle est filtrée, toutes pages comprises, en fichier Excel nommé « courriers- » suivi de la date ; l’export est noté au journal d’audit.',
              'Pour le Directeur, le Responsable du recouvrement et le Développeur, la page a deux onglets : « Envoyés », la liste ci-dessus, et « À rattacher », les courriers importés de MySendingBox qui attendent leur dossier, avec leur nombre.',
            ],
          },
          {
            kind: 'p',
            text: 'Les quittances, les échéanciers, les relevés de compte joints aux messages, le dossier remis au créancier, les relevés et rapports mensuels des créanciers, les relevés de reversement, le RIB du compte dédié et le rapport d’activité suivent les modèles du cabinet : logo et nature du document en tête, bandeau des références, créancier et débiteur côte à côte, tableaux, total sur fond marine. Au pied de chaque page : le nom, la forme juridique, le RCS (ou le SIREN), l’adresse et le téléphone du cabinet, saisis dans [Paramètres › Cabinet](/parametres/cabinet), puis www.legarec.fr (l’e-mail du cabinet sur un échéancier), et « Page 1 / 2 ». Un échéancier rappelle les deux moyens de paiement, virement et chèque, celui du plan en premier. Le RIB porte aussi la banque, une fois saisie.',
          },
        ],
      },
      {
        id: 'courriers-importes',
        title: 'Reprendre les courriers envoyés par MySendingBox en dehors de Legarec',
        blocks: [
          {
            kind: 'p',
            text: 'Des courriers ont pu partir par MySendingBox sans passer par Legarec : avant sa mise en service, ou depuis le site de MySendingBox. Le Directeur, le Responsable du recouvrement et le Développeur () les reprennent depuis [Courriers envoyés](/documents/courriers).',
          },
          {
            kind: 'list',
            items: [
              '« Importer » (les courriers envoyés depuis MySendingBox hors de Legarec) : choisissez « Depuis le » (douze mois en arrière par défaut), puis « Importer… » et confirmez. Seuls les courriers simples et les LRAR envoyés en production sont lus ; jamais ceux que Legarec a envoyés, ni ceux déjà importés : un import relancé n’ajoute rien deux fois. L’import lit votre vrai compte MySendingBox avec sa clé de production (Paramètres techniques › Secrets), même si les envois de Legarec sont encore en test : lire n’envoie rien. Les courriers apparaissent au fur et à mesure ; un seul import à la fois.',
              'La page passe alors sur l’onglet « À rattacher » et dit où en est l’import : « Import en cours » avec le nombre de courriers déjà lus, puis, dans « Dernier import », combien ont été lus, combien étaient nouveaux et combien ont rejoint seuls leur dossier, et combien de courriers qui attendaient déjà l’ont rejoint à leur tour. S’il n’aboutit pas, il dit pourquoi : clé de production absente ou refusée (le Directeur ou le Développeur la corrige dans Paramètres techniques › Secrets), MySendingBox trop sollicité ou qui ne répond pas ; relancez alors l’import, les courriers déjà lus restent. Un import qui tourne depuis plus d’une heure s’est arrêté en route : relancez-le.',
              'Un courrier rejoint seul son dossier quand un seul des dossiers que vous lisez a le même code postal et un débiteur au nom du destinataire ou de sa société (MySendingBox garde les deux, « M. Jean Martin » et « Roux Frères ») ; les noms sont comparés sans accents, ponctuation, forme juridique, « Ets » ni civilité, et dans n’importe quel ordre (« DURAND Pauline » est « Pauline Durand »). Sans dossier à ce code postal, le nom suffit avec la même ville, ou dans n’importe quelle ville pour une société (elle a déménagé) ; sans débiteur à ce nom, la rue et le code postal suffisent (« Service comptabilité » à l’adresse du débiteur). Plusieurs dossiers du même débiteur : celui qui était ouvert le jour de l’envoi, sinon celui qui l’est encore, sinon le plus récent. Plusieurs débiteurs : celui qui est seul à la même rue l’emporte ; sinon, le courrier vous attend. Il faut aussi que vous agissiez sur ce dossier. Un courrier adressé à quelqu’un qui n’a encore aucun dossier attend, et chaque import le retente. L’historique du dossier note « Courrier importé de MySendingBox » (« rattaché automatiquement »). MySendingBox ne garde ni SIREN ni SIRET : ils ne servent pas ici.',
              'Chaque import compare de nouveau les courriers qui attendent (pas ceux que vous avez ignorés) : un courrier dont le dossier a été créé depuis le rejoint seul. Le Directeur n’agit que sur ses dossiers : un courrier du dossier d’un autre attend après son import, et rejoint son dossier quand le Responsable du recouvrement relance l’import.',
              'Les autres attendent dans l’onglet « À rattacher », sous « Courriers importés à rattacher (N) » : destinataire et sa société, adresse, date d’envoi, distribution, type et numéro de suivi. « Rattacher à… » propose jusqu’à trois de vos dossiers du même code postal, les noms les plus proches d’abord ; « Autre dossier » cherche par débiteur, SIRET ou référence. « Rattacher » demande une confirmation. « Ignorer » retire le courrier de la liste ; « Annuler », dans le message, l’y remet. Un courrier en attente ou ignoré est effacé six mois après sa lecture.',
              'Rattaché, le courrier s’affiche dans l’onglet « Envoyés » avec le badge « Importé », à sa date d’envoi, et dans les échanges du dossier. Legarec demande ensuite à MySendingBox sa copie PDF, sa preuve de dépôt et, pour une LRAR distribuée, l’accusé de réception signé : ils rejoignent les documents du dossier après l’analyse antivirus. Il ne vaut jamais premier courrier du dossier. Revenu à l’expéditeur, il ne bloque pas l’adresse du dossier : l’historique le dit, à vous de vérifier.',
              '« Dissocier », sur la ligne d’un courrier importé : il quitte le dossier avec sa copie et ses preuves, et attend de nouveau d’être rattaché ; « Annuler », dans le message, le rattache au même dossier. Le Directeur ne rattache et ne dissocie un courrier que sur ses propres dossiers.',
            ],
          },
        ],
      },
    ],
    related: ['envoyer-une-relance', 'modeles-de-documents'],
    updated: '02/01/2027',
  },
  {
    slug: 'modeles-de-documents',
    category: 'documents',
    title: 'Modifier un modèle de document',
    summary:
      'Courriers, e-mails, SMS, factures, devis, contrats et avoirs : ajouter, afficher, modifier, faire valider ou masquer ; supprimer un modèle ajouté par le cabinet. Les e-mails transactionnels se modifient de la même façon, sauf ceux de sécurité.',
    audience: 'Tous pour afficher ; Directeur et Responsable pour importer ; Directeur (ou délégation administrative) pour valider, masquer et supprimer',
    screens: [
      { label: 'Modèles de documents', href: '/parametres/modeles' },
      { label: 'Champs de fusion', href: '/parametres/champs-de-fusion' },
    ],
    sections: [
      {
        id: 'modifier',
        title: 'Modifier un modèle',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Paramètres › Modèles de documents](/parametres/modeles) et choisissez le modèle.',
              '« Modifier dans l’espace », dans la carte « Texte du modèle », ouvre le texte dans l’application, partie par partie : « Objet du courrier » et « Corps du courrier » pour un courrier, « Objet de l’e-mail » et « Corps de l’e-mail » pour un e-mail, « Texte du SMS » pour un SMS. « Insérer un champ de fusion » l’écrit à l’endroit du curseur, dans la partie où il se trouve, et le « Contrôle » se refait à chaque pause dans l’écriture, chaque erreur avec sa partie et sa ligne (« Ligne 3 » y conduit). « Aperçu » montre le texte en cours avec le dossier d’exemple dès qu’il est conforme ; « Changements » montre, partie par partie, les lignes retirées et ajoutées par rapport à la version en service. « Enregistrer et contrôler » l’importe, comme un fichier déposé ; « Annuler » demande confirmation si le texte a changé.',
              'Ou bien « Télécharger le fichier texte » (ou « Télécharger » dans la carte) : le modèle est un fichier texte .txt, nommé d’après le modèle et sa version, par exemple mise-en-demeure-v4.txt, où chaque partie commence par son titre « ## objet », « ## corps »… Modifiez le texte sous chaque titre, sans toucher aux titres, puis déposez le fichier dans la zone, ou « Choisir un fichier ». Un fichier sans titre « ## … » est refusé.',
              'Si l’import est refusé, chaque erreur dit sa cause et comment la corriger, avec sa partie et sa ligne ; « Corriger dans l’espace » ouvre le texte déposé à la première erreur. Un texte conforme se compare à la version en service avec « Voir les changements ».',
              'Contrôlez l’aperçu avec un dossier réel (« Dossier utilisé pour l’aperçu ») et « Repérer les champs ». Si des alertes s’affichent, vérifiez-les et cochez « J’ai vérifié ces alertes et je les accepte ».',
              '« Soumettre pour validation ». Le modèle passe « En attente de validation ».',
              'Le Directeur, ou un délégué, le relit puis « Valider et publier » ou « Refuser ».',
            ],
          },
          {
            kind: 'p',
            text: 'Depuis le 15/12/2026, le cabinet écrit seulement le texte de ses modèles : du texte simple, ses champs entre accolades, une ligne vide entre deux paragraphes ; ni HTML, ni condition, ni boucle. La mise en page, le détail des factures, les lignes d’une facture et les mentions imposées sont ajoutés par Legarec. Les versions écrites avant cette date ont été reprises en texte ; celles qui contenaient une condition ou une boucle ont été archivées, le modèle reprenant le texte livré avec Legarec, et le Directeur en a reçu la liste par une notification. Une version archivée ainsi ne peut pas être restaurée.',
          },
          {
            kind: 'p',
            text: 'Depuis le 17/12/2026, les documents suivent la charte des modèles du cabinet : marges de 18 mm, logo de 50 mm (avec l’adresse du cabinet dessous sur un courrier et un rapport), nature du document en haut à droite (« Mise en demeure », « Facture », « Devis »…), titres de partie soulignés d’un filet or. Sur un courrier, le logo et l’adresse de retour tiennent dans la fenêtre expéditeur, le mode d’envoi et l’adresse du débiteur dans la fenêtre destinataire des enveloppes, rien d’autre n’y est imprimé ; l’adresse est écrite plus petite si elle est longue, et un courrier dont l’adresse ne tiendrait pas dans la fenêtre ne part pas (motif « l’adresse postale du débiteur est incomplète, ou trop longue pour la fenêtre de l’enveloppe »). Un courrier long (nombreuses factures) est écrit un peu plus petit pour tenir sur une page jusqu’à 10 factures environ ; au-delà, il continue sur une deuxième page. Les textes livrés avec Legarec de la mise en demeure, de la proposition d’échéancier, de l’attestation de solde et de la convention de recouvrement reprennent ceux des modèles du cabinet ; une version déjà publiée par le cabinet ne change pas. Les e-mails de relance de cette page ont la même mise en page que les autres e-mails du cabinet.',
          },
          {
            kind: 'p',
            text: 'L’« Historique des versions » permet de « Restaurer » une ancienne version, qui doit être soumise de nouveau. « M’envoyer un test » envoie un essai d’un modèle d’e-mail à votre adresse, avec les données de démonstration ; s’il ne peut pas partir (valeurs encore entre crochets dans le modèle ou dans Paramètres › Cabinet, service d’envoi pas encore configuré, trop de tests dans l’heure), le motif s’affiche. Pour un modèle de SMS, l’essai part à votre mobile personnel, renseigné dans [Mon compte](/compte), précédé de « Test : » ; sans ce numéro, le motif vous invite à le renseigner.',
          },
        ],
      },
      {
        id: 'ajouter',
        title: 'Ajouter un modèle du cabinet',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Paramètres › Modèles de documents](/parametres/modeles), « Ajouter un modèle » ouvre une fenêtre. Choisissez ce qu’il écrit : Courrier, LRAR, E-mail ou SMS.',
              'Donnez-lui un nom, puis « Ajouter le modèle ».',
              'Sur sa page, « Modifier dans l’espace ». Le modèle commence par un texte entre crochets, à remplacer par le vôtre.',
              '« Enregistrer et contrôler », puis « Soumettre pour validation ». Le Directeur, ou un délégué, le relit et le publie.',
            ],
          },
          {
            kind: 'p',
            text: 'Avant sa validation, le modèle est marqué « Pas encore publié » et n’est proposé nulle part. La facturation n’a qu’un modèle par document (Facture, Devis, Avoir, Contrat) : ils se modifient, mais on n’en ajoute pas. Ceux que le cabinet avait ajoutés sont masqués, pas supprimés, et les documents déjà émis ne changent pas.',
          },
        ],
      },
      {
        id: 'actions',
        title: 'Afficher, masquer ou supprimer un modèle',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Afficher » ouvre le modèle dans une fenêtre, en lecture seule, rempli avec des valeurs d’exemple : un courrier, une LRAR, une facture, un devis ou un contrat sous la forme d’une page A4, un e-mail ou un SMS tel qu’il part. Dans l’onglet « E-mails transactionnels », « Aperçu » ouvre aussi une fenêtre. Échap ou « Fermer » la referme.',
              '« Modifier » ouvre la page du modèle : import, validation et versions.',
              '« Masquer » : le modèle reste dans la liste avec le badge « Masqué » et dans l’onglet « Masqués », mais il n’est plus proposé à l’envoi ni à la génération ([Rédaction](/documents/rediger), [Facturation](/facturation)). Les relances automatiques et les scénarios continuent de l’utiliser, et les reversements la facture de commission mensuelle. « Annuler » dans le message, ou « Réafficher » plus tard.',
              '« Supprimer », sur un modèle ajouté par le cabinet (« Ajouter un modèle ») seulement, demande une confirmation. Le modèle disparaît de la liste et ne peut plus être réaffiché ; ses versions, l’historique et les documents déjà générés restent intacts, une version en attente de validation est annulée, et son nom peut être repris par un nouveau modèle.',
            ],
          },
          {
            kind: 'p',
            text: 'Les modèles livrés avec Legarec ne se suppriment pas : ils se masquent, la facture de commission mensuelle et la mise en demeure comprises. Masquée, la mise en demeure n’est plus proposée dans la page Rédaction. Ce qui utilise encore un modèle masqué est rappelé sous son aperçu et dans le message. Masquer et supprimer sont réservés au Directeur et au titulaire de la délégation administrative.',
          },
        ],
      },
      {
        id: 'champs',
        title: 'Champs de fusion et mentions imposées',
        blocks: [
          {
            kind: 'p',
            text: 'Les champs s’écrivent entre deux accolades, par exemple {{debiteur.raison_sociale}}. La liste complète est dans [Champs de fusion](/parametres/champs-de-fusion), avec la carte « Écriture des modèles ». « Télécharger la liste (.txt) », en haut de cette page, l’enregistre en fichier texte, à garder à côté des fichiers des modèles. « Insérer un champ de fusion » ne propose que les champs acceptés par le modèle : le code d’accès dans le corps d’un courrier seulement. L’écran du modèle rappelle aussi ses mentions imposées.',
          },
          {
            kind: 'p',
            text: 'L’aperçu de la page du modèle est rendu par le serveur, tel qu’il partirait, avec la mise en page du courrier, le dossier d’exemple choisi et les valeurs du cabinet. {{creance.factures}} y écrit les numéros des factures dans une phrase ; leur détail, facture par facture, est imprimé par Legarec dans « Détail de la créance ». Si une valeur du cabinet est encore entre crochets, l’aperçu le signale : rien ne partirait avec elle. À l’envoi, un champ sans valeur pour le dossier arrête l’envoi.',
          },
          {
            kind: 'p',
            text: 'Un modèle de courrier ne porte que son texte : la page, le logo du kit média, l’en-tête, la signature « Service recouvrement » et les mentions sont ajoutés par l’application. L’en-tête écrit le cabinet, le créancier, les références du dossier, le destinataire, le lieu, la date et l’objet ; les mentions écrivent le détail de la créance, le paiement par virement ou par chèque (avec, dans un courrier, le QR code qui ouvre l’espace de paiement) et le rappel légal. Dans un e-mail, l’en-tête et les mentions restent sans logo, sans signature et sans QR code. L’aperçu d’un modèle n’a pas de QR code non plus : ses montants sont des exemples.',
          },
          {
            kind: 'p',
            text: 'Les factures, avoirs, devis et contrats sont imprimés depuis les quatre modèles de l’onglet « Facturation » : « Facture » pour les reversements et les factures saisies à la main, « Devis recouvrement amiable », « Avoir » et « Convention de recouvrement amiable ». Le cabinet en écrit les phrases : la phrase de la commission et le titre du détail d’une facture, l’objet et le titre du détail d’un devis, l’objet, le texte de chaque article et la clause du mandat d’un contrat. L’en-tête (logo, numéro et dates, émetteur et client), le tableau des lignes, les totaux, le règlement (échéance, escompte, pénalités de retard et indemnité forfaitaire de 40 € entre professionnels seulement ; motif d’un avoir ; conditions d’un devis), les titres des articles et les cadres de signature sont imprimés par Legarec. Un champ du recouvrement est refusé dans ces modèles. L’aperçu montre le document tel qu’il s’imprime, avec le dossier d’exemple choisi.',
          },
          {
            kind: 'p',
            text: 'Un document émis garde la version du modèle en service le jour de son émission : une nouvelle version publiée ne change pas une facture, un avoir, un devis ou un contrat déjà émis, dont le PDF retéléchargé reste identique. Les documents émis avant le 15/12/2026 gardent leur PDF d’origine : il a été enregistré une fois, et chaque nouveau téléchargement rend exactement le même fichier.',
          },
        ],
      },
      {
        id: 'e-mails-transactionnels',
        title: 'Voir et modifier les e-mails transactionnels',
        blocks: [
          {
            kind: 'p',
            text: 'L’onglet [E-mails transactionnels](/parametres/modeles?onglet=e-mails-transactionnels) liste, une fois chacun, les e-mails que Legarec envoie seul, groupés par destinataire : débiteurs, créanciers, collaborateurs, et ceux qui vont à plusieurs. Pour chacun : quand il part, son objet, et dans « Aperçu » son expéditeur, son destinataire, à qui vont les réponses, sa pièce jointe et l’e-mail lui-même.',
          },
          {
            kind: 'list',
            items: [
              'Ils partent de « Legarec <ne-pas-repondre@mail.legarec.fr> » et n’acceptent pas de réponse. Le message d’un collaborateur part de sa propre boîte, et les réponses lui reviennent.',
              '« Aperçu » montre l’e-mail tel qu’il part, avec un dossier, des personnes et des montants fictifs et les valeurs de Paramètres › Cabinet, jamais les données d’un vrai dossier. Une valeur du cabinet encore entre crochets y reste entre crochets.',
              'Chaque e-mail se modifie comme un courrier, sauf les e-mails de sécurité (mot de passe, invitations, vérification d’adresse, double authentification, nouvel appareil, code de signature), marqués « Sécurité : texte du kit » : ils gardent le texte du kit d’e-mails validé.',
              '« Pas encore envoyé » marque un e-mail du kit que Legarec n’envoie pas encore.',
              'Depuis le 17/12/2026, les e-mails ont la présentation et les textes des modèles React Email fournis par le cabinet. « Rappel avant échéance », marqué « Modèle du cabinet », vient de ces modèles : il se voit avec sa démonstration, mais aucune règle ne l’envoie encore et il ne se télécharge ni ne s’importe.',
              'Les relances par e-mail (niveaux 1 à 3) sont dans l’onglet « Recouvrement » (« Relance e-mail niveau 1 », « 2 » et « 3 ») : ce sont les seuls e-mails automatiques qui acceptent une réponse, reçue dans recouvrement@legarec.fr. Elles suivent les modèles du cabinet du 30/12/2026 (objets « Relance de paiement : facture 92225 en attente de règlement », avec les numéros des factures jusqu’à cinq, « Deuxième rappel : dossier en voie de contentieux », « Dernier avis avant procédure judiciaire »). Chaque facture y a son détail : montant initial, déjà réglé, pénalités de retard (niveau 3), indemnité forfaitaire (niveaux 2 et 3) et total ; le total à régler est la somme des factures. S’y ajoute le bloc « Votre espace de paiement » : le bouton « Accéder à mon dossier et régler » vers paiement.legarec.fr, le SIREN et le code de paiement. Pas de bouton « Payer » : règlement par virement ou par chèque.',
            ],
          },
          {
            kind: 'p',
            text: '« Modifier » (« Ouvrir » pour qui ne fait que lire) ouvre la page de l’e-mail, par exemple [Dossier soldé](/parametres/modeles/e-mails/case-closed). Le Directeur et le Responsable y importent une version ; le Directeur, ou le titulaire de la délégation administrative, la valide.',
          },
          {
            kind: 'list',
            items: [
              '« Télécharger le modèle » donne le fichier .hbs de la version en service : sa première ligne porte l’objet, {{!-- Objet : … --}}, sur une seule ligne ; le texte suit, entre {{#> layout}} et {{/layout}}, dans {{#*inline "content"}}.',
              'Les champs s’écrivent en anglais, comme dans le kit : {{case.reference}}, {{creditor.name}}, et les valeurs du cabinet {{config.firm_name}}. La page liste ceux de l’e-mail ; un autre est refusé à l’import. Le code d’accès n’est jamais permis.',
              'Modifiez-le dans l’espace (« Modifier dans l’espace », contrôle à mesure que vous écrivez, aperçu avec les données de démonstration, « Changements »), ou déposez le fichier modifié dans « Fichier du modèle » : l’application le contrôle (champs, gabarit commun, aucun script ni ressource extérieure, objet sur une ligne) et montre son aperçu à côté, avec « Comparer à la version en service » et « Voir les changements ». Puis « Soumettre pour validation ».',
              'Dans une liste, entre {{#each plan.installments}} et {{/each}}, un champ se lit sur l’élément en cours ({{amount}}) : un champ de l’e-mail s’y écrit avec @root, par exemple {{@root.case.deadline}}. Le fichier ne contient que le message : le gabarit commun (<html>, <head>, <meta>, en-tête et pied de page) est ajouté par Legarec, et un fichier qui le recopie est refusé avec ce motif.',
              'Après la validation, la nouvelle version part dans chaque e-mail de ce type. L’historique garde les versions ; « Revenir au modèle du kit » remet le texte du kit dans une nouvelle version, à soumettre comme les autres. Les fichiers du kit ne sont jamais modifiés.',
            ],
          },
        ],
      },
    ],
    related: ['envoyer-une-relance', 'roles-et-permissions'],
    updated: '02/01/2027',
  },
  // Rapports
  {
    slug: 'tableau-de-bord-et-rapports',
    category: 'reports',
    title: 'Lire le tableau de bord et préparer un rapport',
    summary: 'Ce que chaque rôle voit en arrivant, et les rapports à exporter ou programmer.',
    audience: 'Gestionnaires, Responsable, Directeur',
    screens: [
      { label: 'Tableau de bord', href: '/' },
      { label: 'Rapports', href: '/rapports' },
    ],
    sections: [
      {
        id: 'tableau',
        title: 'Le tableau de bord',
        blocks: [
          {
            kind: 'list',
            items: [
              'Gestionnaire : ses priorités du jour, ses dossiers, et « Démarrer ma session d’appels ».',
              'Responsable : son équipe, les dossiers sans gestionnaire et les dépôts à valider.',
              'Directeur : chiffres globaux (encours, recouvré, taux), par période (cette semaine, ce mois, l’année en cours) et par créancier ; le « Recouvré » de chaque créancier court depuis son premier mandat, comme son taux. Les montants des chiffres clés sont arrondis à l’euro, sans centimes.',
              'Développeur : administration technique, avec tous les droits du Directeur (19/12/2026) ; il lit et traite tous les dossiers, ceux d’un Directeur compris, et reçoit les notifications et alertes adressées aux Directeurs ; ses actions de support ne leur sont plus signalées.',
            ],
          },
          {
            kind: 'p',
            text: 'La page se lit de haut en bas, dans l’ordre de la journée. D’abord ce qui est à faire aujourd’hui : l’alerte des créances déposées à valider (Directeur et Responsable), « Priorités du jour » et, à côté, « En direct ». « Statistiques », en haut de la page, affiche sous le titre, comme sur les autres pages, les quatre chiffres clés, puis la période (« Cette semaine », « Ce mois », l’année en cours) et le créancier choisi ; ils sont masqués à l’ouverture : « Encours total », « Échu à plus de 30 jours », « Recouvré » (sur la période choisie) et « Factures recouvrées ». Enfin les graphiques, « Montants recouvrés » et « Balance âgée », et les listes : « Encours par créancier », « Principaux débiteurs » et « Équipe aujourd’hui » (pas pour un Gestionnaire). Sur un écran large, les cartes d’une même rangée ont la même hauteur ; sur un écran étroit ou avec un texte agrandi, elles passent l’une sous l’autre, et « Encours par créancier » donne une fiche par créancier. Dans « Encours par créancier », le plus gros encours vient en premier ; sous chaque nom, le SIREN, le secteur, le nombre de débiteurs et de factures ; sous chaque encours, une barre bleue le compare au plus gros et sa part de l’encours total est écrite (« 30 % de l’encours »).',
          },
          {
            kind: 'p',
            text: 'Le choix d’un créancier dans le menu de gauche restreint le tableau de bord à ce créancier. Les objectifs facultatifs de [Paramètres › Règles et validations](/parametres/regles) ajoutent un ratio ; vides, aucun ratio n’est affiché.',
          },
          {
            kind: 'p',
            text: 'Les graphiques ne remplacent jamais les chiffres, toujours écrits à côté. Dans « Montants recouvrés », chaque mois a sa barre, avec le mois et son montant écrits dessous ; sur un écran étroit avec un texte agrandi, chaque mois devient une ligne, le mois avant sa barre et le montant après. Le mois en cours est en marine et le trait pointillé gris marque l’objectif mensuel. Une jauge dessine la part de cet objectif atteinte le dernier mois ; au-delà de l’objectif, l’arc continue et un trait clair marque l’objectif. Dans « Balance âgée », une seule barre partage l’encours par ancienneté, du bleu clair (non échu) au marine, puis au rouge pour le plus ancien ; dessous, chaque ancienneté a sa ligne, avec son montant et sa part. Dans « Priorités du jour », le bouton de la première action encore à faire est en marine.',
          },
        ],
      },
      {
        id: 'rapports',
        title: 'Les rapports',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Rapports](/rapports) et choisissez la période et le créancier. La page a quatre onglets (pas pour un Gestionnaire, qui n’a que le premier), tous construits dans le même ordre : titre et actions, chiffres clés (« Statistiques » les affiche, ils sont masqués à l’ouverture), onglets, période ou type de compte, filtres, puis le détail : « Recouvrement », ouvert en premier, avec les chiffres du portefeuille (créances confiées et recouvrées, issue des dossiers clos), puis ce qui part : le commentaire de la période, puis les modèles de rapport à côté des rapports programmés ; « [Performances](/rapports?onglet=performances) », avec « Performance des collaborateurs » sur la même période ; « Activité de l’équipe », avec d’abord les points d’attention, puis les collaborateurs et leur détail, et les appels passés ; « [Collaborateurs](/rapports?onglet=collaborateurs) », avec les comptes de l’équipe et des créanciers. La période reste dans l’adresse de la page : un rechargement ou un lien envoyé à un collègue la garde. Sous le titre, la page dit de qui sont les chiffres : « tous créanciers », le nom du créancier choisi, ou « vos dossiers ».',
              'Cliquez sur « Statistiques » pour lire les chiffres clés : sous « Recouvré », « Nouvelles créances confiées » et « Honoraires », l’évolution face à la période précédente arrêtée à la même date (« +12,4 % vs novembre »), absente quand il n’y avait rien avant. Puis « Créances confiées et montants recouvrés » et « Issue des dossiers clos » : les semaines et les mois à venir n’y figurent pas. La page s’ouvre sur l’année ; tant que moins de trois mois de l’année ont des montants, elle s’ouvre sur le mois en cours, semaine par semaine. « Performance des collaborateurs », dans l’onglet « Performances » (« Vos résultats » pour un Gestionnaire, sous les graphiques), donne les chiffres de la période choisie : voir plus bas.',
              '« Exporter » (Excel) ou « Générer » (PDF) : les chiffres de la période et du créancier choisis, sur les dossiers que vous lisez : un classeur Excel (.xlsx), où montants et dates se calculent et se trient, ou un PDF prêt en quelques secondes, montré dans une fenêtre où « Télécharger » enregistre « rapport-AAAA-MM.pdf ». Le PDF écrit en tableaux le confié, le recouvré et le taux de recouvrement de chaque période avec leur total, la répartition des dossiers clos et le total de l’équipe, avec l’évolution de chaque chiffre clé et les promesses tenues de chacun ; une partie sans chiffres le dit. Le téléchargement est noté au journal d’audit. Dans la barre, « Modèle » choisit « Rapport standard » (toutes les parties, comme avant) ou l’un des modèles du cabinet : le PDF n’imprime alors que les parties du modèle, dans son ordre et sous son nom, et le classeur Excel a une feuille par partie choisie, avec les seules colonnes du modèle ; choisir un modèle prend aussi sa période par défaut, que les onglets changent encore. Voir plus bas « Les modèles de rapport ».',
              'Dans « Rapports programmés », donnez un nom et un envoi pour recevoir le rapport régulièrement : chaque destinataire reçoit un e-mail avec les chiffres de la période, le rapport en PDF à la charte du cabinet (« rapport-AAAA-MM-JJ.pdf ») et le détail en CSV, calculés sur les dossiers qu’il lit lui-même.',
            ],
          },
          {
            kind: 'p',
            text: 'Dans Rapports aussi, les graphiques ne remplacent jamais les chiffres, toujours écrits à côté. « Créances confiées et montants recouvrés » dessine, pour chaque semaine du mois ou chaque mois du trimestre et de l’année, la barre claire du confié et la barre marine du recouvré côte à côte, et écrit leurs montants dessous, chacun après une marque de sa couleur (« 182 k€ », ou le montant entier sous 10 000 €) ; quand une colonne manque de place pour ses montants (un téléphone, l’année entière sur un écran étroit, un texte agrandi), chaque période devient une ligne : la période, ses deux barres, ses deux montants. « Voir les données » donne les mêmes chiffres en tableau, à l’euro. « Issue des dossiers clos » est un anneau, chaque issue écrite avec sa part dans la légende.',
          },
          {
            kind: 'p',
            text: 'Le PDF suit le modèle « Rapport d’activité » du cabinet : logo LEGAREC et « Document interne au cabinet » en tête, titres en Roboto et texte en Poppins, bandeau « Rapport », « Période », « Périmètre » et « Édité le », chiffres clés, parties numérotées (« 1. Commentaire de la période »), montants au centime (« 1 250.00 € ») et dates en toutes lettres (« 6 décembre 2026 »). Les barres de l’écran y sont remplacées par leurs chiffres. Le cabinet et le numéro de page figurent au pied de chaque page.',
          },
        ],
      },
      {
        id: 'performance-des-gestionnaires',
        title: 'La performance des gestionnaires',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dossiers : les dossiers en cours de chacun, aujourd’hui. « Voir les dossiers » ouvre [Débiteurs](/debiteurs) sur ceux du gestionnaire.',
              'Appels : les fiches d’appel qu’il a enregistrées sur la période.',
              'Promesses : les promesses de paiement et les échéanciers qu’il a obtenus sur la période, avec leur montant ; en dessous, la part de celles échues depuis 30 jours qui ont été tenues.',
              'Relances : les relances envoyées sur ses dossiers sur la période ; en dessous, celles prévues à l’agenda depuis 30 jours et non faites.',
              'Recouvré : les paiements reçus sur la période, sur les dossiers qu’il suit aujourd’hui. Ceux des dossiers sans gestionnaire sont dits sous le tableau.',
              'Taux : le recouvré rapporté au confié sur ses dossiers, toutes périodes.',
            ],
          },
          {
            kind: 'p',
            text: 'Le Directeur et le Développeur voient tous les collaborateurs actifs, Directeurs compris, mais jamais les Développeurs (02/01/2027) ; le Responsable voit son équipe, sans les Directeurs, dont il ne lit pas les dossiers ; un Gestionnaire ses seuls résultats. Chaque colonne se trie d’un clic sur son titre ; sur un téléphone, chaque gestionnaire a sa carte. Pour « Mois » et tous les créanciers, l’objectif mensuel de [Paramètres › Règles et validations](/parametres/regles) s’affiche s’il est rempli, avec une jauge de la part atteinte ; au-delà de l’objectif, l’arc continue et un trait clair marque l’objectif. Dès deux collaborateurs, « Recouvré par collaborateur » dessine le recouvré de chacun sur la période, dans l’ordre des noms comme le tableau, quel que soit son tri, avec « Sans gestionnaire » pour les dossiers de personne : chaque montant est écrit au bout de sa barre. « Suivi détaillé » ouvre l’onglet [Équipe](/rapports?onglet=equipe). Ce suivi sert à organiser le travail et à former, sans classement.',
          },
        ],
      },
      {
        id: 'modeles',
        title: 'Les modèles de rapport',
        blocks: [
          {
            kind: 'p',
            text: 'Un modèle dit ce que « Générer » (PDF) et « Exporter » (Excel) reprennent : un nom, une période par défaut, les parties du PDF dans leur ordre (« Chiffres clés », « Commentaire de la période », « Créances confiées et montants recouvrés », « Issue des dossiers clos », « Performance des collaborateurs », « Balance âgée », « Dossiers en échéancier », « Comparaison avec la période précédente ») et les feuilles du classeur Excel avec leurs colonnes (« Chiffres clés », « Confié et recouvré », « Issue des dossiers clos », « Gestionnaires », « Balance âgée », « Dossiers en échéancier », « Comparaison »). La balance âgée est celle du tableau de bord : le reste dû des dossiers en cours, à ce jour, par ancienneté (0 – 30 j, 31 – 60 j, 61 – 90 j, plus de 90 j). Les dossiers en échéancier sont les échéanciers en cours à ce jour : débiteur, dossier, montant, échéances payées et restantes, prochaine échéance, et s’il est en retard (une échéance passée et impayée). La comparaison met le recouvré, les nouvelles créances confiées et les honoraires de la période face à ceux de la période précédente à la même date (le mois, le trimestre ou l’année d’avant), avec l’écart et l’évolution en pourcentage ; le taux de recouvrement et l’irrécouvrable, qui portent sur tout ce qui a été confié, n’y figurent pas. La liste complète des dossiers n’est pas une partie des rapports. Les modèles sont ceux du cabinet : tous ceux qui lisent les rapports (Gestionnaires, Responsable, Directeur) les voient et en créent ; seuls leur auteur, le Directeur et le Responsable du recouvrement les modifient ou les suppriment. Chaque création, modification et suppression est notée au journal d’audit, sans le nom du modèle. Les chiffres restent toujours ceux que vos droits vous donnent à lire, pour le créancier et la période choisis.',
          },
          {
            kind: 'steps',
            items: [
              'Dans [Rapports](/rapports), carte « Modèles de rapport », choisissez « Créer un modèle avec l’IA », puis décrivez le rapport souhaité en une phrase (par exemple « rapport mensuel par créancier avec taux de recouvrement et performance des gestionnaires ») et « Proposer un modèle ».',
              'Quelques secondes plus tard, la proposition s’affiche, marquée « Proposé par l’IA, à vérifier » : son nom, sa période, les parties du PDF et les feuilles Excel, et ce que vous avez demandé qui n’existe pas encore (« Pas encore disponible »). « Appliquer » l’ouvre dans le formulaire du modèle ; « Ignorer » l’écarte ; « Annuler » revient en arrière.',
              'Relisez et modifiez le modèle : renommez-le, cochez ou décochez les parties, les feuilles et les colonnes, changez leur ordre avec « Monter » et « Descendre ». Rien n’est créé tant que vous n’avez pas cliqué sur « Enregistrer le modèle ».',
              'Sans l’IA, « Nouveau modèle » ouvre le même formulaire, vide. « Modifier » et « Supprimer » (après confirmation) sont proposés sur les modèles que vous pouvez changer ; un modèle utilisé par un rapport programmé ne se supprime pas.',
            ],
          },
          {
            kind: 'p',
            text: 'Seule votre phrase part vers le fournisseur d’IA, avec la liste des parties possibles : jamais un chiffre, un dossier ni un nom. Les montants, adresses e-mail, téléphones et les noms des créanciers et des collaborateurs que vous y auriez écrits sont masqués avant l’envoi, et la phrase est effacée dès que l’IA l’a lue. Chaque demande est notée au journal de l’IA (« Modèle de rapport ») et comptée dans le budget du mois. La fonction s’active dans [Paramètres › Assistant IA](/parametres/ia) (« Modèles de rapport ») ; désactivée, ou le budget du mois atteint, la carte le dit et « Nouveau modèle » reste disponible. Dans « Rapports programmés », le champ « Modèle » choisit aussi le modèle du PDF et du CSV envoyés.',
          },
        ],
      },
      {
        id: 'commentaire-ia',
        title: 'Le commentaire proposé par l’IA',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans [Rapports](/rapports), choisissez la période et le créancier, puis « Proposer un commentaire » dans « Commentaire de la période ».',
              'Quelques secondes plus tard, la proposition s’affiche, marquée « Proposé par l’IA ». Relisez-la.',
              '« Appliquer au PDF » : le commentaire figure dans votre prochain PDF de cette période, le même jour, avec votre nom comme validateur. « Annuler » le retire. « Ignorer » : le PDF sort sans commentaire.',
            ],
          },
          {
            kind: 'p',
            text: 'Seuls les chiffres de la période partent vers le fournisseur d’IA (montants, nombres de factures et de dossiers, taux) : jamais le nom d’un débiteur, d’un créancier ou d’un collaborateur, ni une coordonnée. Chaque demande est notée au journal de l’IA et comptée dans le budget du mois. À l’envoi, chaque compte actif de l’espace du créancier reçoit l’e-mail « Votre rapport mensuel est disponible », sans chiffre ni nom, qui mène à « Relevés et rapports ». Le bouton n’apparaît que si le Directeur a activé « Commentaire des rapports » dans [Paramètres › Assistant IA](/parametres/ia).',
          },
        ],
      },
      {
        id: 'rapport-redige',
        title: 'Le rapport rédigé au créancier',
        blocks: [
          {
            kind: 'p',
            text: 'Réservé au Directeur, au Développeur, et au Responsable du recouvrement qui a la délégation administrative. Dans [Rapports](/rapports), choisissez un créancier : la carte « Rapport rédigé au créancier » permet d’écrire, pour un mois terminé, la « Synthèse », les « Actions menées », les « Points d’attention » et les « Recommandations et prochaines étapes ».',
          },
          {
            kind: 'steps',
            items: [
              'Choisissez le « Mois du rapport » parmi les douze derniers mois terminés.',
              'Écrivez les parties vous-même, ou « Proposer une rédaction » : la proposition s’affiche, marquée « Proposé par l’IA, à vérifier ». « Appliquer à la rédaction » la recopie dans les champs, que vous relisez et corrigez ; « Ignorer » la laisse de côté ; « Annuler » revient en arrière.',
              '« Enregistrer le brouillon » garde votre texte sans rien envoyer.',
              '« Envoyer au créancier », puis confirmez : le rapport rejoint le rapport mensuel de ce mois dans l’espace du créancier (Relevés et rapports). La synthèse est obligatoire ; une partie laissée vide n’apparaît pas.',
            ],
          },
          {
            kind: 'p',
            text: 'Une fois envoyé, le rapport ne peut plus être modifié, et l’envoi est inscrit au journal d’audit. Dans le PDF, il est signé « Rapport établi par le service recouvrement », sans nom de collaborateur ; s’il vient d’une proposition appliquée, il précise « Texte préparé avec l’assistant IA du cabinet, relu et validé par un collaborateur ». Pour proposer une rédaction, seuls partent vers le fournisseur d’IA les chiffres du mois (dossiers numérotés « Dossier 1 », « Dossier 2 »…, statuts, montants confiés et recouvrés, encaissements, reversements) et le nombre d’actions de chaque type : jamais le nom du créancier, d’un débiteur ou d’un collaborateur, ni une référence ou une coordonnée. À l’envoi, chaque compte actif de l’espace du créancier reçoit l’e-mail « Votre rapport mensuel est disponible », sans chiffre ni nom, qui mène à « Relevés et rapports ». Le bouton n’apparaît que si le Directeur a activé « Rapport rédigé au créancier » dans [Paramètres › Assistant IA](/parametres/ia).',
          },
        ],
      },
      {
        id: 'equipe',
        title: 'L’activité de l’équipe',
        blocks: [
          {
            kind: 'p',
            text: 'L’onglet [Activité de l’équipe](/rapports?onglet=equipe) de Rapports montre l’activité des gestionnaires et les appels passés de la période choisie (Aujourd’hui, 7 jours, 30 jours), montants à l’euro ; quatre chiffres derrière « Statistiques » (appels passés, taux de joignabilité, encaissé, durée moyenne), les promesses se lisant sur la ligne de chaque gestionnaire ; puis les points d’attention. « Objectifs de l’équipe » ouvre [Paramètres › Règles et validations](/parametres/regles), bloc « Objectifs ». Réservé au Responsable et au Directeur. Le Développeur, qui ne lit pas les rapports, garde l’entrée « Équipe » du menu, où il ne gère que les comptes. Tant que la téléphonie (3CX) n’est pas connectée, le tableau « Gestionnaires » montre le portefeuille suivi, les promesses relevées par Legarec et l’encaissé, sans colonne d’appels. Avec la téléphonie, le détail d’un gestionnaire dessine ses « Appels par heure », de 8 h à 18 h : chaque heure et son nombre d’appels sont écrits sous sa barre, ou sur une ligne par heure quand la place manque.',
          },
          {
            kind: 'p',
            text: 'Dans « Appels passés », et dans l’onglet « Échanges » de la fiche d’un dossier, « Écouter » lit l’enregistrement d’un appel dont l’enregistrement a été annoncé au débiteur, sur le serveur SFTP où 3CX l’archive, installé sur le serveur de Legarec (Legarec n’en garde aucune copie) ; « Pause » l’arrête. L’écoute est réservée au Directeur, au Responsable du recouvrement et au Développeur (sur les dossiers qu’il traite), et chaque écoute est notée au journal d’audit. Legarec le propose à l’écoute 6 mois ; le serveur SFTP l’efface lui-même au bout de 6 mois ; « Non enregistré (refus ou messagerie) » signale un appel sans enregistrement, « Enregistrement indisponible. » un enregistrement qui ne peut pas être lu. « Lire la transcription » ouvre, dans une fenêtre, la transcription d’un appel résumé par l’assistant IA, gardée 6 mois elle aussi ; même réservation, chaque lecture au journal d’audit.',
          },
        ],
      },
    ],
    related: ['decouvrir-legarec', 'gerer-les-comptes'],
    updated: '28/12/2026',
  },
  // Comptes, rôles et sécurité
  {
    slug: 'coffre-personnel',
    category: 'security',
    title: 'Ranger vos mots de passe, codes et notes dans le coffre',
    summary: 'Garder vos identifiants, mots de passe, codes et notes importantes, lus par vous seul.',
    audience: 'Tous',
    screens: [{ label: 'Coffre', href: '/compte?onglet=coffre' }],
    sections: [
      {
        id: 'ajouter',
        title: 'Ajouter un élément',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Mon compte › Coffre](/compte?onglet=coffre), puis cliquez sur « Ajouter au coffre ».',
              'Choisissez ce que vous rangez : « Site ou logiciel » (adresse, identifiant et mot de passe), « Code ou licence » (code d’accès, Wi-Fi, clé de licence) ou « Note importante » (un texte de 2 000 caractères au plus).',
              'Donnez un nom, puis remplissez les champs. Pour un site, seuls le nom et le mot de passe sont obligatoires.',
              '« Générer un mot de passe » en propose un de 20 caractères : enregistrez-le aussi sur le site concerné.',
              'Cliquez sur « Enregistrer ».',
            ],
          },
        ],
      },
      {
        id: 'codes-2fa',
        title: 'Garder les codes de double authentification d’un site',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Sur le site concerné, activez la double authentification et choisissez « Application d’authentification ».',
              'À côté du QR code, le site propose une clé en lettres et chiffres (« Impossible de scanner ? », « Saisir la clé »). Copiez-la.',
              'Dans le coffre, ajoutez ou modifiez l’élément « Site ou logiciel », puis collez-la dans « Clé de double authentification (2FA) ». Une adresse qui commence par otpauth:// convient aussi.',
              'Recopiez sur le site le code qui s’affiche dessous, puis cliquez sur « Enregistrer ».',
            ],
          },
          {
            kind: 'list',
            items: [
              'Ensuite, « Code 2FA » dans la liste copie le code du moment ; « Voir » l’affiche avec le temps qui lui reste. Il change le plus souvent toutes les 30 secondes.',
              'Un code refusé vient souvent d’une horloge décalée : vérifiez l’heure de l’ordinateur.',
              'N’y mettez pas la double authentification de Legarec : il faut déjà être connecté pour ouvrir le coffre. Gardez aussi les codes de secours du site hors du coffre.',
              'Dans l’application Android, ouvrez l’élément puis touchez « Voir le mot de passe et le code 2FA ». Les applications installées affichent ces codes à partir de leur prochaine version.',
            ],
          },
        ],
      },
      {
        id: 'retrouver',
        title: 'Retrouver un élément',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans la liste, « Identifiant » et « Mot de passe » (ou « Numéro » et « Code ») copient la valeur sans l’afficher. Les onglets trient par sorte, et la recherche regarde le nom, l’adresse et l’identifiant, jamais le texte des notes.',
              '« Voir » ouvre l’élément sous sa ligne : « Afficher » montre le mot de passe, masqué de nouveau après 30 secondes. Il se referme seul au bout de 5 minutes. « Modifier » et « Supprimer » s’y trouvent.',
              'Si votre dernière preuve d’identité date de plus de 10 minutes, Legarec redemande votre mot de passe ou votre double authentification avant d’ouvrir un élément ou de copier son mot de passe ou son code 2FA.',
              'Un mot de passe copié reste dans le presse-papiers de l’ordinateur : sur un poste partagé, copiez ensuite un autre texte.',
              'Dans l’application Android : Menu › Mon compte › Coffre, touchez l’élément, puis « Voir le mot de passe ». Il se masque aussi dès que vous changez d’application.',
            ],
          },
        ],
      },
      {
        id: 'qui-voit',
        title: 'Qui peut le lire',
        blocks: [
          {
            kind: 'list',
            items: [
              'Vous seul : aucun collègue, Directeur ou Développeur compris, ne voit votre coffre dans Legarec. Il ne se partage pas.',
              'Tout y est chiffré : nom, adresse, identifiant, mot de passe, clé de double authentification et note. Le journal d’audit note qu’un élément a été ajouté, ouvert, modifié ou supprimé, jamais lequel.',
              'Le coffre est effacé quand votre compte est supprimé. Personne ne pourra le récupérer : transmettez avant votre départ les accès utiles au cabinet.',
              'Il contient 300 éléments au plus. N’y rangez pas les informations d’un débiteur : leur place est dans son dossier.',
            ],
          },
        ],
      },
    ],
    related: ['double-authentification'],
    updated: '30/12/2026',
  },
  {
    slug: 'double-authentification',
    category: 'security',
    title: 'Activer la double authentification',
    summary: 'Protéger votre compte avec une application d’authentification ou une clé de sécurité.',
    audience: 'Tous ; obligatoire pour le Développeur',
    popular: true,
    screens: [{ label: 'Sécurité et connexion', href: '/compte?onglet=securite' }],
    sections: [
      {
        id: 'activer',
        title: 'Avec une application',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Mon compte › Sécurité et connexion](/compte?onglet=securite) : votre nom, dans le menu de votre compte en haut à droite, puis l’onglet « Sécurité et connexion ».',
              'Dans « Double authentification », cliquez sur « Utiliser une application ».',
              'Scannez le code QR avec votre application d’authentification, ou saisissez la clé affichée.',
              'Entrez le code à 6 chiffres dans les 6 cases de « Code à 6 chiffres » (un code collé les remplit toutes) et cliquez sur « Activer ».',
              'Conservez les codes de secours affichés, puis « J’ai conservé mes codes ». Ils vous permettent de vous connecter si vous perdez votre téléphone.',
            ],
          },
          { kind: 'p', text: 'Ou « Utiliser une clé de sécurité » pour une clé physique ou la biométrie de votre appareil.' },
        ],
      },
      {
        id: 'regles',
        title: 'Les règles',
        blocks: [
          {
            kind: 'list',
            items: [
              'Obligatoire pour le Développeur : ce compte ne peut pas se connecter sans elle, et ne peut pas la désactiver.',
              'Proposée aux autres rôles, qui peuvent la désactiver.',
              'Après 5 tentatives échouées, le compte est bloqué 15 minutes et vous êtes alerté.',
            ],
          },
        ],
      },
      {
        id: 'compte',
        title: 'Mot de passe et sessions',
        blocks: [
          {
            kind: 'p',
            text: 'Dans le même onglet : « Mettre à jour le mot de passe » : l’actuel, puis le nouveau saisi deux fois (12 caractères minimum, un chiffre et un caractère spécial ; chaque règle se coche pendant la saisie, « Afficher » montre ce que vous tapez). Vos autres sessions sont alors fermées. Et « Sessions actives » pour déconnecter un appareil ou « Déconnecter les autres sessions » si un appareil a été perdu, volé ou partagé. Mot de passe oublié : le lien de réinitialisation est valable 1 heure.',
          },
        ],
      },
      {
        id: 'verrouillage',
        title: 'Code de verrouillage',
        blocks: [
          {
            kind: 'p',
            text: 'Sans activité, un avertissement s’affiche au bout de 28 minutes. Sans code de verrouillage, la session se ferme à 30 minutes. Avec un code, l’espace se verrouille à la place : vous retrouvez votre page après avoir tapé vos 4 chiffres, sans vous reconnecter.',
          },
          {
            kind: 'steps',
            items: [
              'Ouvrez [Mon compte › Sécurité et connexion](/compte?onglet=securite).',
              'Dans « Code de verrouillage », cliquez sur « Choisir un code » (ou « Changer le code »). Votre identité vous est demandée si votre dernière confirmation date de plus de 10 minutes.',
              'Tapez 4 chiffres dans les 4 cases de « Code à 4 chiffres », puis dans celles de « Confirmer le code » (les chiffres s’affichent masqués), et « Enregistrer le code ». 0000, 1234 et les chiffres identiques ou qui se suivent sont refusés.',
            ],
          },
          {
            kind: 'list',
            items: [
              'Pour verrouiller tout de suite : cliquez sur votre avatar en haut à droite, puis sur « Verrouiller ». Tous les onglets ouverts se verrouillent ensemble. Sans code choisi, « Verrouiller » mène à Mon compte › Sécurité et connexion pour en choisir un.',
              'Écran « Espace verrouillé » : tapez vos 4 chiffres, ou « Se déconnecter » pour fermer vraiment la session (pour laisser le poste à quelqu’un d’autre, par exemple). Rien de la page n’est gardé derrière l’écran.',
              'L’écran rappelle votre prénom, l’heure du verrouillage et depuis combien de temps (« Verrouillé à 14 h 05, il y a 27 min », avec la date si c’était un autre jour) ; sur un grand écran, l’heure et la date du jour s’affichent aussi en grand, sous le logo. Le code se tape dans les 4 cases : chaque chiffre passe à la case suivante, Retour arrière efface le dernier chiffre, et un code collé remplit les cases (sur un téléphone, le clavier des chiffres s’ouvre). Sur un ordinateur, tapez aussi bien avec la rangée du haut, sans la touche Maj, qu’avec le pavé numérique, même sans Verr. Num. Il n’y a pas de bouton : le 4e chiffre envoie le code, et « Vérification du code… » s’affiche le temps de la réponse. Sous les cases, l’écran rappelle « Après 5 codes incorrects, la session se ferme. » ; après un code incorrect, il dit à la place combien d’essais il vous reste. Code oublié : « Code oublié ? Utiliser le mot de passe » vous déconnecte et ouvre la page de connexion ; vous pourrez ensuite changer le code dans Mon compte. Au clavier, Tab passe des cases au lien, puis à « Se déconnecter », puis revient aux cases. L’onglet du navigateur prend le titre « Espace verrouillé », sans rien garder de la page quittée.',
              'Après 5 codes incorrects, la session se ferme : reconnectez-vous avec votre mot de passe. 12 heures après la connexion, la session se ferme dans tous les cas.',
              'Le code n’est jamais une preuve d’identité : une action sensible vous redemande votre mot de passe ou votre double authentification.',
              '« Retirer le code » revient à la déconnexion après 30 minutes d’inactivité.',
              'Dans l’application pour ordinateur, « Verrouillage de l’application », sous le code, règle cet ordinateur : « Verrouiller sans activité après » (5, 10, 15 ou 30 minutes, avec un avertissement une à deux minutes avant) et « Verrouiller en même temps que l’ordinateur », activé au départ. Ctrl + L (⌘ + L sur un Mac) verrouille tout de suite, comme « Verrouiller » dans le menu de l’icône de Legarec.',
              'L’écran verrouillé de l’application compte ce qui vous attend : relances du jour, appels en file, e-mails et SMS non lus, contentieux, avec l’heure du relevé. Sous Windows, une notification silencieuse dit la même chose quand vous verrouillez l’ordinateur ; elle part à votre retour. Des nombres seulement, jamais un nom ni un montant. Pour ne rien afficher : « Afficher les chiffres du jour une fois verrouillé », dans « Verrouillage de l’application ».',
              '« Rester connecté » garde votre session quand vous fermez puis rouvrez l’application ou le navigateur ; les 30 minutes sans activité et les 12 heures restent les mêmes.',
            ],
          },
        ],
      },
    ],
    related: ['mon-compte', 'roles-et-permissions'],
    updated: '29/12/2026',
  },
  {
    slug: 'mon-compte',
    category: 'security',
    title: 'Mon compte : profil, notifications et absence',
    summary: 'Les onglets de Mon compte, le centre de notifications et le remplacement pendant une absence.',
    audience: 'Tous les collaborateurs',
    screens: [
      { label: 'Mon compte', href: '/compte' },
      { label: 'Centre de notifications', href: '/notifications' },
    ],
    sections: [
      {
        id: 'onglets',
        title: 'Les onglets',
        blocks: [
          {
            kind: 'list',
            items: [
              'Profil, ouvert en premier : prénom et nom (non modifiables : une correction se demande au Directeur), « Identifiant » de connexion (prénom.nom, modifiable par qui gère l’équipe), fonction, poste 3CX, « Mobile personnel » (facultatif, modifiable, puis « Enregistrer » ; lu par vous, les Directeurs et le Responsable du recouvrement ; il n’est pas affiché dans la liste de l’équipe ; jamais lu par un collègue, un créancier ou un débiteur ; aucun SMS n’y part ; effacé quand le compte est désactivé), langue et fuseau horaire.',
              'Profil › « Signature e-mail » : la signature que portent vos messages envoyés depuis Legarec, aux couleurs du cabinet, sans logo. « Copier la signature » la reprend avec ses couleurs, pour les réglages d’une autre messagerie. Un clic sur le téléphone (votre poste compris) ou l’adresse e-mail l’ouvre chez votre correspondant. Elle se remplit seule avec votre nom, votre fonction et votre poste ; le téléphone et l’adresse du cabinet viennent de Paramètres › Cabinet.',
              'Directeur, carte « Mon rôle » du Profil : « Changer mon rôle » vous fait passer Responsable du recouvrement, Gestionnaire de créances ou Développeur, après confirmation et une nouvelle preuve d’identité. Refusé si vous êtes le seul Directeur actif, ou si le rôle de Responsable est déjà tenu. Vos dossiers reviennent sans gestionnaire, toutes vos sessions se ferment et vous vous reconnectez avec le nouveau rôle ; seul un autre Directeur pourra vous nommer de nouveau Directeur. Le journal d’audit le note. Aucun autre rôle ne change le sien.',
              'Activité : un calendrier de ce que vous avez fait jour par jour depuis six mois (appels qualifiés, relances et messages envoyés, paiements enregistrés) et la part atteinte de vos objectifs (appels du mois, promesses tenues sur 30 jours, encaissements du mois sur vos dossiers). Le Développeur, qui ne voit aucun dossier, n’a pas cet onglet.',
              'Sécurité et connexion : mot de passe, double authentification, [code de verrouillage](/aide/double-authentification), sessions actives.',
              'Coffre : vos [mots de passe, codes et notes importantes](/aide/coffre-personnel), visibles par vous seul.',
              'Kit média : logos, icône des portails et couleurs du cabinet, à télécharger ou à partager. Il était dans Paramètres jusqu’au 24/12/2026.',
              'Kit modèles : les courriers, factures, contrats, relevés et rapports du cabinet en [fichiers Word](/aide/mon-compte#kit-modeles), à remplir à la main.',
              'Notifications : pour chaque événement, Dans l’app et E-mail ; résumé quotidien à 8:00 ; ne pas déranger en dehors de 8:00–19:00.',
              'Préférences : [affichage](/aide/regler-l-affichage) et densité des tableaux.',
            ],
          },
          {
            kind: 'p',
            text: 'Le rond à vos initiales, en haut à droite, ouvre le menu du compte : le bouton « Voir mon profil », en haut à droite à côté de votre nom, mène à votre profil ; la section « Affichage » choisit le thème. Sécurité et connexion, Notifications et Préférences sont des onglets de Mon compte. Paramètres s’ouvre depuis le menu de gauche.',
          },
          {
            kind: 'p',
            text: 'Dans l’application Windows ou Mac, Mon compte n’a pas d’onglets : une colonne à gauche rappelle qui est connecté, puis range les mêmes sections sous « Moi » (Profil, Activité), « Sécurité » (Sécurité et connexion, Coffre), « Réglages » (Notifications, Préférences) et « Cabinet » (Kit média, Kit modèles). Un point orange à côté de « Sécurité et connexion » signale une double authentification à activer. À droite, sous le nom de la section, des boutons mènent à chacune de ses parties (« Mot de passe », « Double authentification », « Sessions actives »…). Ctrl + , ouvre les Préférences.',
          },
        ],
      },
      {
        id: 'kit-modeles',
        title: 'Télécharger un modèle Word',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Mon compte › Kit modèles](/compte?onglet=kit-modeles), le bouton bleu « Télécharger » donne un fichier modifiable, avec le logo et l’identité du cabinet : courriers au débiteur, factures et contrats, relevés et rapports, compte rendu de réunion et contrat de travail. « Aperçu » montre ce fichier sans le télécharger, sur une page A4 blanche, en mode sombre aussi. Ce qui reste à remplir est entre crochets, sur fond jaune ; la place de la signature est laissée libre. Ces fichiers ne changent pas quand un texte est modifié dans Paramètres › Modèles de documents.',
          },
          {
            kind: 'note',
            text: 'Un document rempli dans Word n’est ni numéroté, ni enregistré, ni suivi par Legarec, et ses totaux ne se calculent pas. Pour une facture du cabinet, passez par [Facturation](/facturation) ; pour un courrier à un débiteur, par [Rédaction](/documents/rediger).',
          },
        ],
      },
      {
        id: 'se-connecter',
        title: 'Se connecter',
        blocks: [
          {
            kind: 'list',
            items: [
              'Sur la page de connexion, « Identifiant » attend votre identifiant prénom.nom, en minuscules et sans accent (par exemple jean.dupont ; pour un homonyme, un chiffre s’ajoute : jean.dupont2), puis votre mot de passe. Majuscules, accents, espaces et apostrophes tapés par erreur sont ramenés à cette forme (« Jérôme D’Arc » vaut jerome.d-arc).',
              'Votre adresse e-mail fonctionne toujours à la place de l’identifiant. Elle reste celle du compte : liens de réinitialisation, invitations et notifications y arrivent.',
              'Votre identifiant figure dans Mon compte › Profil. Il ne change pas si votre nom est corrigé ; qui gère l’équipe peut le modifier.',
              '« Mot de passe oublié ? » accepte l’identifiant ou l’adresse : le lien part toujours à l’adresse e-mail du compte, et la page répond de la même façon qu’un compte existe ou non.',
              'Un identifiant ou un mot de passe faux donne le même message ; après 5 échecs, par l’identifiant comme par l’adresse, le compte est bloqué 15 minutes. La double authentification suit le mot de passe, comme avant.',
            ],
          },
        ],
      },
      {
        id: 'centre-de-notifications',
        title: 'Le centre de notifications',
        blocks: [
          {
            kind: 'p',
            text: 'La cloche, en haut à droite, montre les dernières notifications ; « Toutes les notifications » ouvre le [centre de notifications](/notifications) (Compte › Notifications) : celles des 7 derniers jours, rangées sous Aujourd’hui, Hier et Plus tôt.',
          },
          {
            kind: 'list',
            items: [
              'Un rond de couleur annonce le type de chaque notification : € Paiement, @ Message, J Échéance, ! Contentieux, M Créancier, i Système. Sous le texte : le type, le créancier ou le contexte, puis l’heure.',
              'Une notification reçue pendant que Legarec est ouvert s’affiche aussi en bas de l’écran, dans la minute : « Ouvrir » mène à la page concernée et la marque comme lue.',
              'Une notification non lue est en gras, avec un filet à gauche. Son bouton (« Rapprocher », « Répondre »…) ouvre la page concernée et la marque comme lue ; « Marquer comme lue » ou « Marquer comme non lue » change seulement son état.',
              'Les catégories et « Non lues uniquement » filtrent la liste ; « Tout marquer comme lu » se défait avec « Annuler ».',
            ],
          },
          {
            kind: 'p',
            text: 'Directeur : le dépannage d’un compte de l’équipe fait par quelqu’un d’autre que son titulaire, et plus de 200 échecs de connexion en une heure au portail de paiement, arrivent en notification et par un e-mail « Alerte de sécurité » à l’adresse de votre compte, sans nom ni compte, au plus une fois par minute. Aucune alerte ne part par SMS.',
          },
        ],
      },
      {
        id: 'absence',
        title: 'Absence et remplacement',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Dans Profil, carte « Absence et remplacement », choisissez le remplaçant et les dates (Du, Au).',
              'Cochez « Envoyer une réponse automatique aux débiteurs » si besoin.',
              '« Enregistrer l’absence ».',
            ],
          },
          {
            kind: 'p',
            text: 'Pendant votre absence, votre remplaçant reçoit des notifications neutres, sans accès à vos dossiers ; le Responsable peut les réattribuer.',
          },
          {
            kind: 'p',
            text: 'La notification neutre dit « Absence de … : ses dossiers ont reçu une nouveauté », sans nommer de dossier : quand un dossier vous est attribué, qu’un créancier valide ou refuse un échéancier, que l’accès d’un débiteur au portail de paiement est bloqué, qu’une relance n’est pas partie ou qu’une adresse e-mail est marquée invalide. Votre remplaçant n’en reçoit qu’une à la fois, tant qu’il ne l’a pas lue ; vous gardez les vôtres.',
          },
        ],
      },
    ],
    related: ['double-authentification', 'regler-l-affichage'],
    updated: '02/01/2027',
  },
  {
    slug: 'roles-et-permissions',
    category: 'security',
    title: 'Rôles et permissions : qui peut faire quoi ?',
    summary: 'Les cinq rôles, les dossiers visibles par chacun et les délégations du Directeur.',
    audience: 'Tous les collaborateurs',
    popular: true,
    screens: [{ label: 'Rôles et permissions', href: '/parametres/roles' }],
    sections: [
      {
        id: 'roles',
        title: 'Les rôles',
        blocks: [
          {
            kind: 'table',
            head: ['Rôle', 'Dossiers'],
            rows: [
              ['Directeur', 'Lit tous les dossiers, agit sur les siens ; chiffres globaux'],
              ['Responsable du recouvrement (unique)', 'Ses dossiers, ceux des gestionnaires et les dossiers sans gestionnaire'],
              ['Gestionnaire de créances', 'Ses dossiers'],
              [
                'Développeur',
                'Tous les droits du Directeur, en son nom (19/12/2026) : tous les dossiers, lus et traités, ceux d’un Directeur compris ; Paramètres techniques ; support des comptes ; ce qui est adressé aux Directeurs lui est aussi adressé',
              ],
              ['Créancier', 'Ses propres dossiers, dans partenaires.legarec.fr'],
            ],
          },
          {
            kind: 'p',
            text: 'Plusieurs comptes peuvent avoir le rôle Directeur ou Développeur ; le Responsable du recouvrement est unique. Le tableau complet des actions est dans [Paramètres › Rôles et permissions](/parametres/roles). Le débiteur n’a pas de compte. L’accès est vérifié par le serveur : une page non autorisée affiche un refus.',
          },
        ],
      },
      {
        id: 'page',
        title: 'La page Rôles et permissions',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Les rôles » : la mission et les dossiers de chacun, s’il a un seul compte ou plusieurs ; pour le Directeur, le Responsable et le Développeur, le nombre de comptes actifs de chaque rôle et le lien « Comptes utilisateurs ». Votre rôle porte le badge « Votre rôle ».',
              '« Délégations du Directeur » : ce que chacune ouvre, et où elle en est. Un Directeur ou un Développeur voit où elle en est (« Responsable du recouvrement : active » ou « retirée ») et « Gérer les délégations » mène à [Mon compte › Profil](/compte?onglet=profil) ; le Responsable et le Développeur voient la leur.',
              '« Qui peut faire quoi » : les actions rangées par thème (Configuration, Équipe et comptes, Créanciers, Dossiers, Validations, Pilotage et exports, Facturation et RGPD), une colonne par rôle, la vôtre mise en évidence.',
              '« Le créancier, dans son espace » : ce que fait le créancier dans partenaires.legarec.fr, où il ne voit que ses propres dossiers.',
            ],
          },
          {
            kind: 'p',
            text: 'Chaque case écrit son droit en toutes lettres, après une marque qui le répète : une coche pour un droit entier (« Oui », « Tous », « Tout le cabinet ») ; un entonnoir pour un périmètre (« Ses dossiers », « Équipe et sans gestionnaire », « Lecture »…) ; une clé pour « Par délégation », droit du Directeur ouvert tant que sa délégation est active ; un tiret pour « Non ». Une précision suit parfois, comme « technique » ou « jamais un Directeur ». La légende « Comment lire le tableau » le rappelle au-dessus du tableau.',
          },
          {
            kind: 'p',
            text: 'Le tableau défile dans son cadre, l’en-tête et la colonne des actions restant visibles. Sur un écran étroit, ou dès 150 % de texte, chaque action devient une fiche qui nomme chaque rôle avant son droit.',
          },
        ],
      },
      {
        id: 'delegations',
        title: 'Les délégations du Directeur',
        blocks: [
          {
            kind: 'p',
            text: 'Chaque Directeur et chaque Développeur la gère dans [Mon compte › Profil](/compte?onglet=profil), carte « Délégations » : elle vaut pour tout le cabinet, et n’importe quel Directeur ou Développeur peut la retirer. Il garde tous ses droits ; le retrait prend effet immédiatement, avec « Annuler » pendant quelques secondes. Une délégation reste valable tant qu’un Directeur est actif, même si celui qui l’a donnée ne l’est plus ; elle tombe quand plus aucun Directeur n’est actif, et le Directeur suivant la redonne.',
          },
          {
            kind: 'p',
            text: 'Depuis le 19/12/2026, le Développeur a tous les droits du Directeur par son rôle et ne reçoit plus de délégation. La carte montre une seule ligne :',
          },
          {
            kind: 'list',
            items: [
              'Administrative (Responsable du recouvrement) : la même, comptes de l’équipe, paramètres du cabinet (hors identité et coordonnées bancaires), validation des modèles, taux d’intérêt, facturation et reversements, registre des données personnelles, attribution des dossiers ; en plus, les comptes bancaires des créanciers et le rapport mensuel au créancier.',
            ],
          },
          {
            kind: 'p',
            text: 'Pendant une action déléguée, un bandeau « Pour le compte du Directeur » s’affiche, au nom du Directeur qui a donné la délégation, et l’historique garde les deux noms.',
          },
        ],
      },
    ],
    related: ['gerer-les-comptes', 'decouvrir-legarec'],
    updated: '20/12/2026',
  },
  {
    slug: 'gerer-les-comptes',
    category: 'security',
    title: 'Inviter, modifier ou désactiver un compte',
    summary: 'Comptes des collaborateurs, accès des créanciers et postes 3CX.',
    audience: 'Directeur ; Développeur ; Responsable par délégation',
    role: 'Directeur',
    screens: [
      { label: 'Équipe', href: '/equipe' },
      { label: 'Comptes utilisateurs', href: '/parametres/users' },
    ],
    sections: [
      {
        id: 'inviter',
        title: 'Créer un compte',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez [Rapports › Collaborateurs](/rapports?onglet=collaborateurs) (Développeur : [Équipe](/equipe)) ou [Paramètres › Comptes utilisateurs](/parametres/users), carte « Collaborateurs ».',
              'Cliquez sur « Créer un compte » (en haut de la page dans Rapports, touche N ; dans la carte dans Paramètres).',
              'Saisissez prénom, nom, rôle et adresse. Pour un collaborateur : une adresse @legarec.fr (initiales ; en double, ajoutez la deuxième lettre du nom). Les adresses partagées (recouvrement@, support@, contact@, dpo@, no-reply@…) sont refusées : « Adresse partagée réservée » ; administratif@ peut être le compte d’une personne. Pour un créancier : l’adresse de l’interlocuteur et le créancier.',
              '« Envoyer l’invitation » et confirmez.',
            ],
          },
          {
            kind: 'p',
            text: 'La personne reçoit un lien valable 72 heures pour choisir son mot de passe. Pour un collaborateur, l’invitation part dès que sa boîte e-mail est créée par le Développeur.',
          },
          {
            kind: 'p',
            text: 'Chaque collaborateur reçoit à la création un identifiant de connexion prénom.nom (minuscules, sans accent, un trait d’union pour une espace ou une apostrophe ; jean.dupont2 pour un homonyme). Il s’affiche dans la liste et dans la fiche du compte ; « Corriger le nom ou l’adresse » permet de le changer (lettres sans accent, chiffres, points et traits d’union, unique dans le cabinet). Le changement est inscrit au journal d’audit ; prévenez la personne, qui peut aussi se connecter avec son adresse e-mail. Un compte créancier n’a pas d’identifiant : il se connecte avec son adresse.',
          },
          {
            kind: 'p',
            text: 'Directeur et Responsable : « Gérer » un gestionnaire ou le Responsable montre aussi son activité des six derniers mois et la part atteinte de ses objectifs, sur les dossiers que vous lisez.',
          },
        ],
      },
      {
        id: 'gerer',
        title: 'Gérer un compte',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Gérer » ouvre la fiche du compte sous la liste, en quatre blocs : « Rôle » (changer le rôle, ou la raison pour laquelle il ne change pas), « Connexion et sécurité » (double authentification, dernière connexion, sessions ouvertes ; lien de réinitialisation, « Exiger la 2FA », réinitialisation de la double authentification, déblocage, réactivation d’un compte désactivé), « Identité » (« Corriger le nom ou l’adresse », jamais pour votre propre compte, sauf celui d’un Directeur ; pour un collaborateur, le même bouton corrige aussi son « Identifiant de connexion ») et « Activité récente » (avec le journal d’audit pour le Directeur et le Développeur). « Fermer » la replie.',
              'Le poste 3CX se modifie directement dans la liste, colonne « Poste 3CX » (« Modifier », puis « Enregistrer » ; « Annuler » dans le message qui suit), ou dans Paramètres techniques › Téléphonie, carte « Postes des utilisateurs » : de 2 à 6 chiffres, ou vide pour le standard seul. Directeur, ou Développeur.',
              '« Désactiver » : le compte est désactivé ; ses dossiers sont remis au Responsable et l’historique est conservé. Il peut être réactivé.',
              '« Supprimer » (colonne Actions, depuis le 10/12/2026) : un compte qui ne s’est jamais connecté et n’a rien fait est supprimé pour de bon ; sinon il est désactivé (dossiers remis comme pour « Désactiver »), puis anonymisé en « Ancien collaborateur » (« Ancien interlocuteur » pour un créancier) : adresse, téléphone, poste, double authentification et sessions sont effacés, et il disparaît de la liste. La confirmation dit lequel des deux cas s’applique, puis votre identité est vérifiée de nouveau. Irréversible. Mêmes droits que « Désactiver » : jamais un Directeur, jamais votre propre compte.',
              'Une invitation en attente (même expirée) se supprime avec « Supprimer » : le lien envoyé ne fonctionnera plus.',
              'Si l’e-mail d’invitation n’arrive pas : onglet « Invitations », « Lien à remettre ». Après confirmation (et une nouvelle vérification de votre identité), le lien d’activation s’affiche une seule fois ; copiez-le et remettez-le en main propre. Valable 72 heures, il remplace tout lien envoyé avant ; la personne y choisit son mot de passe. Directeur, ou Responsable et Développeur ; le Directeur est prévenu quand un autre le tire. Seul le dernier lien tiré fonctionne : « Lien à remettre » remplace celui de l’e-mail, et la page d’activation le dit à qui ouvre l’ancien. Elle dit aussi quand un lien a déjà servi (le compte est activé : il suffit de se connecter).',
            ],
          },
        ],
      },
    ],
    related: ['roles-et-permissions', 'double-authentification'],
    updated: '19/12/2026',
  },
  {
    slug: 'demande-rgpd',
    category: 'security',
    title: 'Répondre à une demande RGPD d’un débiteur',
    summary: 'Enregistrer une demande d’accès, de rectification, d’opposition ou d’effacement, puis y répondre.',
    audience: 'Directeur',
    role: 'Directeur',
    screens: [{ label: 'Données personnelles', href: '/parametres/rgpd' }],
    sections: [
      {
        id: 'enregistrer',
        title: 'Enregistrer la demande',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Ouvrez le dossier du débiteur. Dans la carte « Données personnelles », cliquez sur « Enregistrer une demande RGPD ».',
              'Indiquez le type de demande et comment elle a été reçue.',
              '« Enregistrer la demande » : elle est inscrite au registre, avec un délai de réponse d’un mois.',
            ],
          },
          {
            kind: 'p',
            text: 'La carte s’affiche à qui agit sur le dossier : son gestionnaire, le Responsable du recouvrement, le Directeur sur ses dossiers, et le Développeur sur tous les dossiers. Le Développeur enregistre la demande pour le compte du Directeur : le bandeau « Pour le compte du Directeur » s’affiche, et l’historique du dossier comme le journal d’audit gardent les deux noms.',
          },
        ],
      },
      {
        id: 'traiter',
        title: 'Traiter la demande',
        blocks: [
          {
            kind: 'p',
            text: 'Le registre est dans [Paramètres › Données personnelles](/parametres/rgpd), pour le Directeur et les titulaires de la délégation administrative. Avant tout, cochez « J’ai vérifié que la demande vient bien de ce débiteur ».',
          },
          {
            kind: 'list',
            items: [
              'Exporter : le fichier contient des données personnelles ; l’export est inscrit au journal d’audit.',
              'Effacer (Directeur seulement) : définitif. Les dossiers sont anonymisés, la demande est marquée traitée. Les pièces comptables restent conservées 10 ans (obligation légale).',
              '« Effacement impossible pour l’instant » : un dossier du débiteur est encore ouvert, ou un paiement n’est pas encore encaissé ou reversé. La fenêtre dit pourquoi, rappelle la date de réponse et ouvre le dossier. L’effacement devient possible quand tous les dossiers du débiteur sont clos (soldés ou irrécouvrables).',
              'Refuser : le refus doit être motivé auprès du débiteur.',
            ],
          },
          {
            kind: 'p',
            text: 'Durées de conservation, les mêmes que sur la page Confidentialité des portails : dossiers soldés ou irrécouvrables et leur historique, 5 ans après clôture ; factures, quittances, paiements, reversements et pièces comptables, 10 ans ; enregistrements et transcriptions d’appels, SMS non rattachés et messages non vérifiés, 6 mois ; journal d’audit et journal de l’IA, 1 an ; imports jamais confirmés, 30 jours ; informations publiques des entreprises, tant qu’un débiteur ou un créancier porte le SIREN, et noms des représentants, tant qu’un débiteur le porte. L’anonymisation est automatique à leur expiration.',
          },
        ],
      },
    ],
    related: ['parametres-du-cabinet', 'roles-et-permissions'],
    updated: '26/12/2026',
  },
  // Paramètres
  {
    slug: 'parametres-du-cabinet',
    category: 'settings',
    title: 'Les Paramètres du cabinet',
    summary: 'Ce que contient chaque section, et qui peut la modifier.',
    audience: 'Directeur ; Responsable par délégation administrative',
    role: 'Directeur',
    screens: [{ label: 'Paramètres', href: '/parametres' }],
    sections: [
      {
        id: 'sections',
        title: 'Les sections',
        blocks: [
          {
            kind: 'p',
            text: 'Les numéros s’écrivent d’eux-mêmes dans leur format pendant la saisie, collés avec ou sans espaces : SIREN « 512 384 920 », SIRET « 512 384 920 00027 », code postal à 5 chiffres, n° de TVA « FR 40 512 384 920 », IBAN par groupes de 4, BIC en capitales « BNPAFRPPXXX ». Il en va de même dans les fiches des créanciers et des débiteurs.',
          },
          {
            kind: 'p',
            text: 'Les cartes sont rangées en cinq groupes : « Cabinet et équipe » (Cabinet, Comptes utilisateurs, Rôles et permissions), « Recouvrement » (Scénarios de relance, Relances, Règles et validations), « Documents et envois » (Modèles de documents, SMS), « Finances » (Reversements, Facturation) et « Conformité et IA » (Données personnelles, Assistant IA).',
          },
          {
            kind: 'table',
            head: ['Section', 'Contenu'],
            rows: [
              ['Cabinet', 'Identité, identifiants et compte dédié, mentions légales, obligations de l’activité, courriers MySendingBox, écriture des montants'],
              ['Comptes utilisateurs', 'Équipe, accès des créanciers, invitations'],
              ['Rôles et permissions', 'Qui peut faire quoi'],
              ['Scénarios de relance', 'Étapes automatiques après l’échéance'],
              ['Règles et validations', 'Frais, intérêts de retard, validations, objectifs'],
              ['Relances', 'Plafonds de contacts et plages horaires'],
              ['Modèles de documents', 'Courriers, SMS, factures, contrats'],
              ['SMS', 'Expéditeur, mention STOP, crédits'],
              ['Reversements', 'Fréquence, commission par défaut, seuil minimum'],
              ['Assistant IA', 'Fonctions, garde-fous, budget, journal'],
              ['Données personnelles', 'Durées de conservation, droits des personnes'],
            ],
          },
          {
            kind: 'p',
            text: 'La recherche de la barre du haut (Ctrl K) trouve un réglage par son nom ou sa description : la page n’a plus son propre champ (28/12/2026). Un rôle sans droit de modification voit la section en lecture seule.',
          },
          {
            kind: 'p',
            text: 'Cabinet › Mentions légales : ces valeurs, avec la raison sociale, le siège, le SIREN et le n° de TVA, s’affichent dans la page « Mentions légales » des trois applications web dès l’enregistrement ; une valeur manquante y reste entre crochets. Une fois le SIREN du cabinet saisi, « Remplir depuis le SIREN » interroge le répertoire Sirene de l’Insee, puis « Reprendre dans les mentions légales » remplit la forme juridique, le RCS et le directeur de la publication. Le capital (un montant déjà saisi est gardé), l’hébergeur et le taux des pénalités restent à saisir ; vérifiez le greffe du RCS, puis cliquez sur « Enregistrer ». L’hébergeur se saisit en trois champs : son nom (les entreprises du répertoire Sirene de ce nom sont proposées ; en choisir une remplit l’adresse de son siège), son adresse (proposée par la Base Adresse Nationale) et son téléphone, vérifié dans le navigateur d’après le plan de numérotation de son pays (« Numéro vérifié · France » ; un numéro à l’étranger s’écrit avec son indicatif, par exemple +353 1 234 5678 ; un numéro inconnu est refusé à l’enregistrement). Le capital n’est dans aucun registre ouvert sans compte : il se saisit à la main.',
          },
          {
            kind: 'p',
            text: 'Cabinet › Signature des courriers : le « Directeur signataire » signe les devis, les factures et les courriers du cabinet. Par défaut, c’est le premier Directeur en fonction ; un Directeur peut en choisir un autre parmi les Directeurs en fonction, après confirmation (noté dans le journal d’audit). Une seule signature vaut pour tous les Directeurs : n’importe quel Directeur dépose l’image de la « Signature du cabinet » (PNG ou JPEG, 2 Mo et 4 000 pixels de côté au plus), la remplace ou la retire. Elle est analysée par l’antivirus, puis posée sur les courriers sous « Pour le cabinet … », quel que soit le Directeur signataire ; une nouvelle image remplace l’ancienne dès qu’elle est jugée saine. « Retirer » l’enlève des courriers suivants et efface le fichier. Sans image, les courriers sont signés « Service recouvrement », comme avant. Les autres rôles voient qui signe.',
          },
          {
            kind: 'note',
            text: 'Cabinet › Courriers MySendingBox : « Mode des courriers » vaut « Test » au départ, et aucun courrier réel ne part. Le Directeur seul peut choisir « Production », après confirmation ; le changement est noté dans le journal d’audit. Une lettre ou une LRAR n’est réellement postée et facturée que si le serveur est aussi en production : sinon, elle passe par le compte test. Repasser en « Test » arrête aussitôt les envois réels.',
          },
          {
            kind: 'p',
            text: 'Cabinet › Écriture des montants : « Séparateur des centimes » choisit ce qui sépare les euros des centimes, « Point (13 547.25 €) » au départ, ou « Virgule (13 547,25 €) ». Le choix vaut pour tout le cabinet : les écrans des trois espaces (collaborateurs, créanciers, débiteurs), les PDF (courriers, factures, avoirs, devis, contrats, relevés, rapports, échéanciers, quittances), les e-mails, les SMS et les textes proposés par l’IA. Les pourcentages, les taux et les autres nombres gardent la virgule ; les exports Excel et CSV ne changent pas ; les documents déjà émis gardent leur écriture. Le Directeur le modifie, ou le Responsable et le Développeur ; le changement est noté dans le journal d’audit et s’applique aux pages ouvertes ensuite.',
          },
          {
            kind: 'note',
            text: 'Les valeurs entre crochets, comme [SIREN] ou [IBAN DU COMPTE DÉDIÉ], restent à saisir par le Directeur, après confirmation. Elles ne sont jamais inventées. Une fois le nom du cabinet, le titulaire, l’IBAN et le BIC saisis, le RIB en PDF de l’espace de paiement est prêt dans les dix minutes ; il est refait, dans le même délai, après chaque changement de l’une de ces valeurs, ou de l’adresse, du téléphone, de l’e-mail du recouvrement et du SIREN qu’il porte aussi. Le titulaire, l’IBAN et le BIC servent aussi au QR code de virement de l’espace de paiement, absent tant que l’un d’eux reste entre crochets. Deux adresses e-mail s’impriment sur les documents : « E-mail du recouvrement » sur les courriers, échéanciers, quittances, relevés, dossiers remis aux créanciers et sur le RIB, « E-mail administratif » sur les factures, avoirs, devis et contrats. Les changer ne change que ces documents : les e-mails automatiques et l’espace créancier gardent recouvrement@legarec.fr.',
          },
        ],
      },
      {
        id: 'regles',
        title: 'Règles et validations',
        blocks: [
          {
            kind: 'list',
            items: [
              'Indemnité forfaitaire de 40 € par facture : uniquement sur les créances entre professionnels (entrepreneur individuel compris), jamais pour un particulier.',
              'Intérêts de retard : entre professionnels, au taux du contrat du créancier, sinon au taux choisi ici, dès le lendemain de l’échéance ; pour un particulier, au taux légal et seulement à partir de sa mise en demeure.',
              'Validations : échéancier au-delà de la durée maximale, remise ou abandon de créance (toujours), passage en contentieux.',
              'Durée maximale sans validation (3, 6 ou 12 mois), pour un créancier sans mandat en vigueur (sinon « Échéancier sans accord » de son mandat), et délai minimum avant mise en demeure.',
              'Échéanciers : « Tolérance avant défaut » (8 jours par défaut), « Expiration d’un échéancier non signé » (5 jours) et « Rappel avant échéance » (3 jours), suivis chaque heure.',
            ],
          },
        ],
      },
    ],
    related: ['parametres-techniques', 'assistant-ia', 'parametrer-un-scenario'],
    updated: '02/01/2027',
  },
  {
    slug: 'parametres-techniques',
    category: 'settings',
    title: 'Les Paramètres techniques',
    summary: 'Téléphonie, e-mails, boîtes OVH, site vitrine, intégrations, sécurité et secrets.',
    audience: 'Développeur () et Directeur',
    role: 'Développeur',
    screens: [{ label: 'Paramètres techniques', href: '/parametres/techniques' }],
    sections: [
      {
        id: 'acces',
        title: 'Accès',
        blocks: [
          {
            kind: 'p',
            text: 'Ouvrez [Paramètres](/parametres) puis « Paramètres techniques ». Réservés au Développeur et au Directeur ; les autres rôles voient « Réservé au rôle Développeur ». Les cartes sont rangées en trois groupes : « Communication » (Téléphonie, E-mails, Boîtes e-mail, Courriers, SMS, Site vitrine), « Services connectés » (Intégrations et API, Banque, Score, Assistant IA, Stockage des fichiers) et « Sécurité et exploitation » (Sécurité, Secrets et clés, Journal d’audit, Maintenance).',
          },
        ],
      },
      {
        id: 'sections',
        title: 'Les sections',
        blocks: [
          {
            kind: 'table',
            head: ['Section', 'Contenu'],
            rows: [
              [
                'Téléphonie',
                '« Mode de la téléphonie » (Simulé : rien n’est demandé à 3CX, aucun appel ne sonne dans la page Appels, aucun enregistrement n’est cherché, et la page Appels montre des débiteurs d’exemple sous un bandeau « Démonstration », sans rien composer ni enregistrer dans un dossier ; Production : la page Appels passe par 3CX selon la licence), « Licence 3CX » (« Licence 8 postes, avec clé d’API », valeur de départ : l’API Call Control de 3CX, avec ses deux clés et son adresse, appels entrants, état des postes, raccrochage depuis Legarec et enregistrements écoutés dans Legarec ; « Licence 4 postes, sans clé d’API » : Legarec ne demande rien à 3CX, l’appel part de l’application 3CX, sans fenêtre d’appel entrant, sans état des postes, sans raccrochage depuis Legarec, et aucun enregistrement n’est cherché ni écouté depuis Legarec ; les deux clés et l’adresse ne sont alors pas demandées, « Non utilisées avec cette licence »), adresse du standard, postes des utilisateurs, codes de qualification (gardés dans Legarec, jamais transmis à 3CX). La page montre l’état du service, ce qu’il manque pour relier 3CX, les deux choix côte à côte avec ce que chacun permet, le parcours d’un appel, et où se règle le reste : le numéro affiché et l’enregistrement dans 3CX, les plages d’appel dans Paramètres › Relances, la transcription dans Paramètres › Assistant IA',
              ],
              [
                'E-mails',
                'Resend pour les e-mails automatiques (suivi des ouvertures et des clics coupé), OVH MX Plan pour la messagerie, répartition des envois',
              ],
              [
                'E-mails (modes)',
                '« Mode des e-mails automatiques » (Test : seules les adresses d’essai reçoivent ; Production : les relances partent vers les débiteurs) et « Mode des boîtes OVH » (Simulé ou Production)',
              ],
              [
                'Courriers',
                'MySendingBox : « Mode du serveur » (Test ou Production). Un vrai courrier demande aussi « Production » dans Paramètres du cabinet › Cabinet. La page montre l’état du service, les clés encore à saisir, ce qui part selon le mode et les règles de chaque courrier',
              ],
              [
                'SMS',
                'SMS Partner : « Mode des SMS » (Simulé ou Production). La page montre l’état du service, le parcours d’un SMS, et « Mesurer un SMS » dit combien de SMS compte un texte, sans rien envoyer',
              ],
              [
                'Banque',
                'Mode de la lecture du compte dédié, pointage des virements et écart toléré. La page montre où en sont les clés et l’accord de la banque, et ce qui se passe selon le cas',
              ],
              [
                'Score de risque',
                '« BODACC » (activé par défaut) : les annonces de chaque entreprise débitrice sont lues avec son SIREN seul, à l’ouverture de son dossier, chaque semaine tant qu’un dossier est en cours, et sur « Actualiser », pour le score BODACC ; la page détaille ce score (calcul, niveaux, barème, simulation) ; coupé, rien n’est lu ni calculé pour les débiteurs, la veille quotidienne des procédures collectives continue. Hors production, les annonces sont simulées',
              ],
              ['Boîtes e-mail', 'Boîtes OVH : création, mots de passe, redirections, départs, suppression'],
              [
                'Site vitrine',
                'www.legarec.fr : « Formulaire en service » (coupé, le site affiche le téléphone et l’adresse e-mail à la place du formulaire), « Adresse de réception » des messages (une adresse @legarec.fr, contact@legarec.fr par défaut, jamais montrée sur le site), « E-mail affiché », « Assurance professionnelle », « Médiateur de la consommation » (vide : la ligne n’est pas affichée) et « Durée de conservation des données ». La raison sociale, le téléphone, l’adresse, le RCS, la TVA, le directeur de la publication et l’hébergeur se saisissent une seule fois, dans Paramètres › Cabinet. Le site lit ces valeurs à chaque ouverture de la page',
              ],
              [
                'Assistant IA',
                'Mise en service sur le serveur, fournisseur (Compatible OpenAI, Anthropic, ou Simulé hors production), adresse du fournisseur, modèles rapide et avancé, prix des jetons, modèle et prix de la transcription des appels ; la clé reste dans Secrets et clés',
              ],
              [
                'Stockage des fichiers',
                'Bucket des documents chez OVHcloud et sa région : les fichiers restent sur le disque du serveur, où Legarec les lit, et une copie de chacun est gardée dans ce bucket ; vide, aucune copie hors du serveur. Les enregistrements des appels ne passent plus par un bucket : 3CX les archive sur ce serveur, par FTPS, et Legarec les lit directement',
              ],
              [
                'Intégrations et API',
                'Outils connectés et leur état réel (« Connecté », « Clé à saisir », « Fichiers sur le serveur »), lu à partir des clés saisies dans Secrets et clés ; pour MySendingBox, aussi d’après le mode du serveur : « Connecté · production » (vrais courriers), « Test seulement · aucun courrier réel », « Serveur en test · clé de test à saisir » ou « Production · clé à saisir », et « Cabinet en test · aucun courrier réel » tant que Paramètres du cabinet › Cabinet › Mode des courriers vaut « Test » ; pour La Poste (suivi des lettres recommandées) : « Connecté », « Clé à saisir » ou « Inactif tant que les courriers sont en test » ; webhooks reçus ; comptes de service de n8n ; domaines et sous-domaines',
              ],
              ['Sécurité', 'Mots de passe, double authentification, blocage, déconnexion automatique, journal d’audit'],
              [
                'Maintenance',
                '« Mode maintenance » : activé, seuls les Directeurs et les Développeurs gardent l’accès ; les autres collaborateurs, les créanciers et les débiteurs voient « Legarec est en maintenance », avec « Réessayer », « Appeler le 01 87 88 02 98 » et « Écrire au support ». Le désactiver rouvre Legarec et efface « Début programmé » et « Retour prévu ». « Début programmé » et « Retour prévu » se choisissent dans un calendrier (heure de Paris) : le champ s’ouvre au clic ou avec Entrée, les flèches changent de jour, Entrée choisit le jour, puis on tape l’heure et les minutes et « Valider la date et l’heure » ; la croix « Effacer » vide le champ. « Début programmé » : Legarec passe en maintenance de lui-même à ce moment, dans les 7 prochains jours ; l’enregistrer demande une confirmation « Programmer la maintenance ? » qui récapitule le début, le retour et la fin automatique, puis une preuve d’identité, et s’inscrit au journal d’audit (« Maintenance programmée », « Maintenance programmée annulée »). « Retour prévu » : à venir, après le début et dans les 7 jours qui le suivent ; la page de maintenance dit « Retour prévu aujourd’hui vers 14 h 30 » (ou « le 16/12/2026 vers 09 h 30 ») et, dessous, le « Temps restant » en jours, heures, minutes et secondes ; à l’heure dite, la page vérifie seule si le service est revenu. « Fin automatique » (activée par défaut) : Legarec rouvre de lui-même au retour prévu ; désactivée, il reste fermé jusqu’à ce que vous désactiviez « Mode maintenance », et la page dit « Le retour prévu … prend un peu plus de temps ». « Prévenir les utilisateurs » (1 h, 4 h, 24 h ou 48 h avant ; 24 h par défaut) : pendant ce délai avant le début, un bandeau « Maintenance programmée » l’annonce dans l’espace et le portail des créanciers. « Message affiché » (facultatif) : une phrase sur la page de maintenance, sous le titre « Message du cabinet », 300 caractères au plus, sans lien, adresse ni balise. La tuile de la section dit « En cours » ou « Programmée le … ». Les envois programmés continuent ; chaque changement est noté au journal d’audit',
              ],
              [
                'Secrets et clés',
                'Clés d’API, rotation et révocation. La liste montre les clés enregistrées, dans l’ordre des services, avec ce que chacune fait fonctionner. Celles que le cabinet n’a pas saisies sont repliées dessous, dans « Clés non saisies », avec « Saisir » : rien n’est enregistré pour elles. « Révoquer » supprime une clé qui ne sert plus : son service s’arrête aussitôt, et elle revient parmi les clés non saisies (le journal d’audit garde sa trace). « Enrichissement (service de la machine) » est la clé que l’API envoie au service d’enrichissement ; tant qu’elle n’est pas saisie ici, celle du fichier du serveur sert encore. Adresse de l’API Legarec (https://api.legarec.fr par défaut, à laquelle SMS Partner envoie les réponses des débiteurs) et adresse du standard 3CX, à côté de leurs clés',
              ],
              [
                'Journal d’audit',
                'Connexions et actions sensibles : qui, quoi, quand, pour le compte de qui. Les 500 dernières actions, par pages de 25 (50 ou 100 au choix) ; un tiret quand personne n’a agi pour le compte d’un autre. Filtres par utilisateur et par type (« Validations » trouve aussi ce qui a été validé) ; « Exporter (CSV) » reprend toutes les lignes du filtre, sur toutes les pages. Dates en jj/mm/aaaa et secrets sous le nom de Secrets et clés (« Resend » plutôt que RESEND_API_KEY)',
              ],
            ],
          },
          {
            kind: 'note',
            text: 'Depuis le 07/12/2026, tout ce qui règle un service se saisit ici, plus dans un fichier du serveur : les clés dans Secrets et clés, les modes, l’assistant IA et le bucket dans leur section. Le Directeur ou le Développeur les modifie ; chaque passage en production ou retour en test demande une confirmation, avec le récapitulatif, puis une confirmation d’identité pour la mise en production, et s’inscrit au journal d’audit. Tant que rien n’est saisi, tout reste en test ou simulé, l’IA coupée et les fichiers sur le disque. Le changement s’applique en moins d’une minute, sans redémarrage. Hors production (développement, essais), un mode « Production » est affiché « Sans effet hors production » et reste sans effet.',
          },
          {
            kind: 'note',
            text: 'La carte « État des services » de [Aide](/aide#etat-des-services) montre à toute l’équipe ce que donnent ces réglages : un mode autre que « Production » s’y lit « Simulé », une clé absente « Non configuré », et une clé refusée ou des envois en échec dans l’heure « Incident ». Pour le Directeur et le Développeur, le nom de chaque service y mène à sa section.',
          },
          {
            kind: 'note',
            text: 'Messages du formulaire de www.legarec.fr : ils partent par Resend, avec la même clé et le même mode que les e-mails automatiques, vers l’« Adresse de réception ». « Répondre » écrit directement au visiteur. Rien n’est vérifié : ni son identité, ni ce qu’il déclare ; aucun dossier n’est créé. Tant que l’envoi échoue (clé absente, « Mode des e-mails automatiques » sur Test, refus de Resend), le message attend, un nouvel essai part chaque heure et le Développeur est prévenu ; il est effacé dès qu’il est parti, et au plus tard après 30 jours.',
          },
          {
            kind: 'note',
            text: 'La clé La Poste se crée sur developer.laposte.fr : un compte, une application abonnée à l’API « Suivi v2 », puis la clé saisie dans Secrets et clés sous « La Poste (suivi des lettres recommandées) ». Elle peut être saisie avant le passage des courriers en production.',
          },
          {
            kind: 'note',
            text: 'La clé Société Contacts se vérifie avec « Tester », dans Secrets et clés (30/12/2026). Le service dit s’il l’accepte, sans rien décompter de l’abonnement : « Clé acceptée », « Clé refusée » (à renouveler avec celle de votre compte), « Abonnement terminé », « Quota atteint » ou « Test sans réponse » (à refaire plus tard). Renouveler la clé efface le résultat précédent.',
          },
          {
            kind: 'note',
            text: 'Les clés des services sont saisies dans Secrets et clés et chiffrées côté serveur. Elles ne s’affichent jamais en clair. Une révocation en production peut demander l’accord du Directeur ; une fois révoquée, la clé est supprimée de la liste (le journal d’audit garde la trace). Les clés internes (codes d’accès, empreintes, mots de passe des boîtes) se renouvellent sans valeur à saisir : ce qu’elles protègent est rechiffré dans la foulée, sans interruption.',
          },
          {
            kind: 'note',
            text: 'Clés d’API : pour lire Legarec depuis un autre outil du cabinet (logiciel comptable, tableur…), dans Intégrations et API, carte « Clés d’API ». « Créer une clé d’API » demande un nom et une durée (3 mois, 6 mois ou 1 an). La clé s’affiche une seule fois, à copier dans l’outil. Elle lit les dossiers, les créanciers et les chiffres du cabinet avec les droits de la personne qui l’a créée, sans rien modifier, et chaque dossier lu est noté dans le journal d’audit. « Révoquer » l’arrête aussitôt ; elle s’arrête aussi à sa date de fin, ou si le compte de cette personne est désactivé. 10 clés actives au plus. « Voir la documentation » ouvre api.legarec.fr/docs. Les applications Legarec (web, bureau et téléphone) n’ont pas besoin de clé : n’en inscrivez jamais une dans une application ou une page remise à d’autres. Directeur ou Développeur.',
          },
          {
            kind: 'note',
            text: 'Comptes de service : l’accès de n8n (automatisations du cabinet) à l’API, dans Intégrations et API, carte « Comptes de service ». « Créer un compte de service » demande un nom et ses portées, choisies dans une liste fermée (pour l’instant « Contrôle de la connexion » seulement). Le jeton d’accès s’affiche une seule fois, à copier dans les identifiants de n8n ; l’application n’en garde qu’une empreinte et ne peut plus le montrer. « Renouveler » tire un nouveau jeton et arrête l’ancien aussitôt ; « Révoquer » arrête le compte aussitôt et le retire de la liste. Chaque action demande une confirmation, puis s’inscrit au journal d’audit. Directeur, ou Développeur.',
          },
          {
            kind: 'p',
            text: 'Les messages sont relevés toutes les 5 minutes. Une boîte qui n’est plus lue est nommée en haut de Boîtes e-mail, avec la cause (aucun mot de passe, mot de passe refusé par OVH, serveur OVH qui ne répond pas), ce qu’il faut faire et la dernière lecture ; « Relire maintenant » relance la lecture sans attendre. Un message que l’application n’a pas pu reprendre est signalé : il reste dans la boîte OVH. Chaque nuit, la taille et la place occupée des boîtes sont relues chez OVH. Une boîte créée directement chez OVH apparaît dans Boîtes e-mail avec « Mot de passe à mettre à jour » ; une boîte en « Connexion impossible » qui existe déjà chez OVH aussi. Donnez-lui un mot de passe pour la relier à l’espace ; si elle porte l’adresse d’un collaborateur invité, son invitation part à ce moment. En haut de la page, « État du service » reprend l’état de « Messagerie (OVH) » de la page Aide et dit quoi faire : mode des boîtes, clés de l’API OVH, lecture des messages. Puis la synthèse compte les boîtes, celles qui sont connectées et ce qui reste à traiter; chaque boîte de la liste montre son état et son bouton « Gérer ». La barre d’espace passe à l’orange à 80 %, au rouge à 95 %. L’historique montre les 10 dernières actions, « Afficher tout l’historique » les autres.',
          },
          {
            kind: 'p',
            text: 'Depuis le 10/12/2026, « Supprimer la boîte » (dans « Gérer », bloc « Suppression ») supprime une boîte chez OVH : tous ses messages sont effacés définitivement, avec ses redirections et sa réponse automatique. Tapez l’adresse complète de la boîte pour confirmer, puis votre identité est vérifiée de nouveau. La boîte passe à « Suppression en cours », puis disparaît de la liste ; l’historique la garde. Directeur, ou Développeur ; jamais recouvrement@, ni la boîte d’un collaborateur encore actif ou invité (désactivez d’abord son compte dans Équipe).',
          },
          {
            kind: 'p',
            text: 'Depuis le 11/12/2026, « Gérer » ouvre la fiche de la boîte sous la liste : en tête, son type, son état SMTP / IMAP et « Copier l’adresse » ; puis des blocs côte à côte. « État de la boîte » : collaborateur, connexion, date du dernier changement de mot de passe, espace utilisé, et « Changer le mot de passe ». « Redirections » : chaque destination avec « Modifier » et « Supprimer », et « Annuler la modification ». « Réponse automatique » : active ou non, jusqu’à quelle date, texte à enregistrer ou à supprimer. « Départ du collaborateur » (boîte nominative seulement) : trois étapes, dont la réponse de départ et la redirection vers recouvrement@ restent « Fait » d’une visite à l’autre. « Suppression ».',
          },
          {
            kind: 'p',
            text: 'Demandes de boîte : une boîte demandée à l’invitation d’un collaborateur et qui existait déjà chez OVH est reprise au relevé de la nuit, rattachée au collaborateur, et sa demande disparaît d’elle-même. Une demande dont l’adresse est prise par une autre boîte porte « Adresse déjà prise » et ne peut plus qu’être refusée.',
          },
          {
            kind: 'p',
            text: 'Un collaborateur qui a déjà une boîte (créée, en cours de création ou demandée) n’est plus proposé dans « Collaborateur ». Chaque refus est dit en clair au-dessus de la carte : adresse déjà prise, collaborateur qui a déjà une boîte, demande déjà ouverte, rôle insuffisant, identité non confirmée, serveur injoignable. Une boîte refusée par OVH dit pourquoi (clé sans droits ou offre pleine, adresse déjà chez OVH, OVH injoignable, trop de demandes) et quoi faire.',
          },
        ],
      },
    ],
    related: ['parametres-du-cabinet', 'roles-et-permissions'],
    updated: '26/12/2026',
  },
  {
    slug: 'assistant-ia',
    category: 'settings',
    title: 'L’assistant IA : fonctions et garde-fous',
    summary: 'Ce que l’IA propose, ce qu’elle ne fait jamais, et comment la régler.',
    audience: 'Directeur ; tous les collaborateurs pour les suggestions',
    screens: [{ label: 'Assistant IA', href: '/parametres/ia' }],
    sections: [
      {
        id: 'etat',
        title: 'L’état de l’assistant',
        blocks: [
          {
            kind: 'p',
            text: 'Dans [Paramètres › Assistant IA](/parametres/ia), le bouton « Statistiques » en haut de la page dit où en est l’assistant. Le Directeur et le Développeur y lisent « Service » (« En service », ou « Coupé » : aucune donnée n’est envoyée), comme la tuile de Paramètres techniques ; « Fournisseur » (« Réglé », ou « À régler » avec ce qui manque : adresse, modèles ou prix) ; « Fonctions activées » ; et « Budget du mois », la part du budget consommée ce mois avec sa jauge. Le fournisseur se règle dans [Paramètres techniques › Assistant IA](/parametres/techniques/assistant). Les autres collaborateurs y lisent « Fonctions activées » et « Budget mensuel ».',
          },
        ],
      },
      {
        id: 'application-de-bureau',
        title: 'Dans l’application Windows ou Mac',
        blocks: [
          {
            kind: 'list',
            items: [
              'Dans [Débiteurs](/debiteurs), choisissez un débiteur : sa « Synthèse du dossier » rédigée par l’IA s’affiche dans le volet de droite, sous « Dernier échange », quand le dossier en a une. Elle se lit avant un appel, sans ouvrir le dossier. « Régénérer » et « Signaler une erreur » restent sur le dossier, par « Ouvrir le dossier ».',
              'Après « Résumer » sur un appel terminé, vous pouvez passer à autre chose : quand le résumé est prêt et que la fenêtre de Legarec n’est pas au premier plan, une notification de l’ordinateur « Assistant IA » vous le dit. Elle ne nomme aucun débiteur, suit « Ne pas déranger », et rien n’est appliqué : la proposition attend votre validation dans [Appels](/appels).',
            ],
          },
        ],
      },
      {
        id: 'fonctions',
        title: 'Les fonctions',
        blocks: [
          {
            kind: 'p',
            text: 'Désactivé en production jusqu’au contrat de sous-traitance et à l’hébergement dans l’UE. Chaque fonction s’active séparément sous « Fonctions », dans son groupe : « Appels, e-mails et SMS », « Dossiers », « Imports et recherche » et « Rapports », chacun avec le nombre de fonctions activées (par exemple « 1 activée sur 2 ») :',
          },
          {
            kind: 'list',
            items: [
              'Transcription et résumé des appels, seulement si l’enregistrement a été annoncé : après l’appel, jamais pendant, une fiche d’appel proposée dans [Appels](/appels) (voir [Passer et qualifier un appel](/aide/qualifier-un-appel)).',
              'Tri et analyse des e-mails reçus sur un dossier, jamais d’un e-mail sans dossier (voir [Traiter les e-mails des débiteurs](/aide/repondre-aux-e-mails)).',
              'Brouillons de réponse (e-mails, SMS), à relire avant envoi : dans [E-mails](/e-mails) et dans [SMS](/sms), demandés par « Brouillon IA » (voir [Envoyer un SMS de relance](/aide/sms-de-relance)). Jamais de code d’accès dans un brouillon de SMS.',
              'Synthèse des dossiers en tête de la fiche débiteur ; avec « Synthèse refaite automatiquement », chaque nouvel événement envoie le dossier au fournisseur sans qu’un collaborateur l’ait ouvert.',
              'Colonnes des fichiers importés : une correspondance proposée quand un fichier de factures n’a pas les colonnes du modèle ; seuls les noms des colonnes et la forme des valeurs sont envoyés.',
              'Lecture des factures importées, et recherche en langage courant.',
              'Commentaire des rapports, rapport rédigé au créancier et modèles de rapport, proposés dans [Rapports](/rapports) et relus avant d’entrer dans le PDF, avant l’envoi ou avant d’être enregistrés (voir [Tableau de bord et rapports](/aide/tableau-de-bord-et-rapports)).',
            ],
          },
        ],
      },
      {
        id: 'garde-fous',
        title: 'Les garde-fous',
        blocks: [
          {
            kind: 'p',
            text: 'Listés sous « Garde-fous » et marqués « Toujours actifs », ils ne se désactivent pas :',
          },
          {
            kind: 'list',
            items: [
              'Une suggestion est toujours marquée « Proposé par l’IA, à vérifier », avec « Appliquer », « Ignorer » ou « Annuler ». Elle s’affiche dans un encadré violet, sous une étincelle ; la mention ferme l’encadré, sous un trait. Les boutons qui font appel à l’IA sont violets eux aussi, partout dans l’espace, et aucun autre bouton ne prend cette couleur.',
              'Aucun envoi, échéancier, procédure ou enregistrement ne part sans le clic d’un collaborateur.',
              'Pas de décision automatique sur les débiteurs.',
              'IBAN, données bancaires, pièces d’identité et codes d’accès sont masqués avant envoi à l’IA.',
              'Les mentions légales viennent toujours des modèles validés.',
            ],
          },
          {
            kind: 'p',
            text: 'Un budget mensuel met les fonctions en pause une fois atteint, avec une alerte à 80 % ; sous « Fournisseur et budget », une jauge montre la part consommée ce mois. Le « Journal de l’IA » garde chaque suggestion avec la décision prise, pendant un an ; en tête, « 30 derniers jours » donne la part des suggestions acceptées telles quelles, modifiées et ignorées, et le nombre de signalements. Réservé au Directeur et au Développeur, il s’exporte en classeur Excel (.xlsx) par « Exporter le journal », dans [Paramètres › Assistant IA](/parametres/ia) : toutes les lignes gardées, avec les colonnes de l’écran, jamais la suggestion ni le texte envoyé ; la référence d’un dossier seulement pour qui peut le lire. Chaque export est inscrit au journal d’audit.',
          },
        ],
      },
    ],
    related: ['parametres-du-cabinet', 'repondre-aux-e-mails', 'sms-de-relance'],
    updated: '02/01/2027',
  },
  // Espaces externes
  {
    slug: 'espace-creancier',
    category: 'portals',
    title: 'Guide de l’espace créancier',
    summary: 'Ce que vos créanciers voient sur partenaires.legarec.fr, pour les accompagner.',
    audience: 'Collaborateurs ; à transmettre aux créanciers',
    screens: [],
    sections: [
      {
        id: 'acces',
        title: 'Accès',
        blocks: [
          {
            kind: 'p',
            text: 'Le créancier reçoit une invitation (voir [Inviter, modifier ou désactiver un compte](/aide/gerer-les-comptes)) et se connecte sur partenaires.legarec.fr. Il ne voit que ses propres dossiers. Sous la connexion, un lien mène à paiement.legarec.fr la personne qui a reçu un courrier du cabinet.',
          },
        ],
      },
      {
        id: 'rubriques',
        title: 'Les rubriques',
        blocks: [
          {
            kind: 'table',
            head: ['Rubrique', 'Usage'],
            rows: [
              [
                'Tableau de bord',
                'Indicateurs (le taux de recouvrement avec sa jauge), vos dossiers par statut en anneau, chaque nombre menant à la liste de ces dossiers, et demandes d’accord à accepter ou refuser (échéancier au-delà du mandat)',
              ],
              [
                'Mes dossiers',
                'Statut de chaque dossier (Nouveau, En relance, Échéancier, Suspendu, Contentieux, Soldé, Irrécouvrable) en onglets avec leur nombre, comme dans vos listes ; recherche par débiteur ou par référence ; export CSV, message au cabinet',
              ],
              [
                'Demandes',
                'Demandes du cabinet sur ses dossiers (pièce manquante, accord sur un échéancier, autre demande), auxquelles il répond, pièces jointes comprises ; chaque nouvelle demande lui est signalée par un e-mail sans son contenu, et l’onglet montre le nombre de demandes en attente dans une pastille dorée pâle, celle de ce qui attend une action dans votre menu',
              ],
              ['Déposer des créances', 'Une créance avec sa facture PDF, ou un lot en CSV ou Excel ; l’onglet y mène, sans second bouton dans l’en-tête'],
              ['Reversements', 'Prochain reversement et historique, relevés PDF et CSV, factures et avoirs du cabinet en PDF'],
              [
                'Relevés et rapports',
                'Rapports mensuels, documents partagés sur ses dossiers (dont le dossier que le cabinet lui a préparé) et convention de mandat signée, à télécharger',
              ],
            ],
          },
          {
            kind: 'p',
            text: 'Les créances déposées arrivent dans l’espace des collaborateurs, onglet [Dépôts à valider](/aide/valider-un-depot).',
          },
          {
            kind: 'p',
            text: 'Quand le débiteur signe un échéancier en ligne, le détail du dossier, dans Mes dossiers, affiche « Échéancier signé » : « Signé en ligne le … à … par … », et « Télécharger l’échéancier signé ». Le PDF signé, avec sa page « Certificat de signature », est partagé au créancier dès qu’il est prêt et figure aussi dans Relevés et rapports, sous « Documents partagés ».',
          },
          {
            kind: 'p',
            text: 'Le jour de reporting de son mandat (par exemple le 5), à partir de 8 h, chaque compte actif du créancier reçoit l’e-mail « Votre rapport mensuel est disponible » : le mois et ses dates, et un bouton « Ouvrir les rapports » vers Relevés et rapports. Ni pièce jointe, ni chiffre, ni nom de débiteur : le rapport se lit dans l’espace. Un compte invité ou désactivé, ou un espace fermé, ne reçoit rien.',
          },
          {
            kind: 'p',
            text: 'Les notes que le cabinet a rendues visibles du créancier s’affichent dans le détail du dossier, sous « Note du cabinet », et dans le PDF « Rapport mensuel » du mois où elles ont été écrites, partie « Notes du cabinet » (date, dossier, débiteur, texte).',
          },
          {
            kind: 'p',
            text: 'Quand le cabinet a envoyé le rapport rédigé du mois (Rapports › « Rapport rédigé au créancier »), le PDF « Rapport mensuel » de ce mois s’ouvre sur sa « Synthèse », ses « Actions menées », ses « Points d’attention » et ses « Recommandations et prochaines étapes », avant les dossiers, les encaissements et les reversements. À l’envoi, chaque compte actif du créancier reçoit l’e-mail « Votre rapport mensuel est disponible », qui mène à « Relevés et rapports ».',
          },
        ],
      },
      {
        id: 'pages-d-erreur',
        title: 'Page introuvable, service indisponible',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Page introuvable » (Erreur 404) : lien ancien ou adresse mal recopiée. « Retour au tableau de bord » (« Se connecter » sans connexion) et « Écrire au cabinet » (recouvrement@legarec.fr), avec le 01 87 88 02 98.',
              '« Un incident technique est en cours » (Erreur 500) : une page n’a pas pu s’afficher ; les dossiers ne sont pas touchés. « Réessayer » ou « Recharger la page ».',
              '« Le service ne répond pas » : la session n’a pas pu être vérifiée ; la page revient d’elle-même dès que le service répond, ou avec « Réessayer ».',
              'Quand une référence s’affiche (« Référence à communiquer au cabinet »), le créancier la donne au collaborateur qui l’aide : elle permet de retrouver l’incident.',
            ],
          },
        ],
      },
    ],
    related: ['valider-un-depot', 'releve-de-reversement', 'espace-debiteur'],
    updated: '02/01/2027',
  },
  {
    slug: 'espace-debiteur',
    category: 'portals',
    title: 'Questions fréquentes des débiteurs',
    summary: 'Accès par code, paiement, échéancier, contestation : les réponses à donner au téléphone.',
    audience: 'Collaborateurs en contact avec les débiteurs',
    screens: [],
    sections: [
      {
        id: 'acces',
        title: 'Accéder au dossier',
        blocks: [
          {
            kind: 'steps',
            items: [
              'Le débiteur ouvre paiement.legarec.fr, ou le lien reçu par e-mail ou SMS. La page d’accès a la même présentation que les connexions de l’espace et des créanciers ; un lien y renvoie les créanciers vers partenaires.legarec.fr.',
              'Il choisit « Une entreprise » (avec son SIREN) ou « Un particulier » (avec la référence LGR-AAAA-NNNNN, indiquée en haut du courrier, de l’e-mail ou du SMS ; « LGR-20 » est déjà rempli, il reste sept chiffres), puis saisit son code d’accès et clique sur « Accéder à mon dossier ». Le SIREN, la référence du dossier et le code d’accès se saisissent dans des cases centrées, une par caractère ; les 9 cases du SIREN sont groupées par trois, comme il s’écrit (« 512 384 920 »), et un SIREN collé, avec ou sans espaces, les remplit toutes.',
              'Sans code, le bouton « Recevoir mon code par SMS » l’envoie au numéro de mobile confirmé le plus récent de ses dossiers ouverts, retrouvé par le SIREN ou la référence saisis. Un numéro qu’aucun collaborateur n’a confirmé, ou qui a répondu STOP, ne reçoit rien ; la page répond la même chose dans tous les cas et ne montre jamais le numéro. Pour qu’il le reçoive, confirmez son mobile dans les contacts du dossier.',
            ],
          },
          {
            kind: 'p',
            text: 'Juste en dessous, « Je n’ai pas mon code : payer ou écrire au cabinet » ouvre un accès limité : les coordonnées de paiement, sans montant ni QR code, et un formulaire pour écrire au cabinet. Pour renvoyer l’adresse de l’espace à un débiteur, voir [Envoyer un lien de paiement au débiteur](/aide/lien-de-paiement).',
          },
          {
            kind: 'note',
            text: 'Après 10 échecs, l’accès est bloqué : le gestionnaire est prévenu et un collaborateur doit donner un nouveau code. Le débiteur peut cocher « Mémoriser cet appareil pendant 30 jours ». Pour demander son code par téléphone, le numéro du cabinet est en haut et en bas de la page.',
          },
        ],
      },
      {
        id: 'rubriques',
        title: 'Ce qu’il peut faire',
        blocks: [
          {
            kind: 'list',
            items: [
              'Accueil : montant dû et part déjà réglée, prochaine échéance et avancement de l’échéancier (« Voir l’échéancier »), trois derniers paiements reçus avec leur quittance, téléphone et horaires du service tirés de Paramètres du cabinet ; « Télécharger » donne la copie de chaque facture concernée importée par le cabinet (nommée facture-<numéro>), et sinon invite à la demander dans les messages.',
              'Payer : virement ou chèque uniquement, avec les coordonnées du cabinet. Dans l’onglet « Virement », un QR code à scanner avec l’application de sa banque remplit le bénéficiaire, l’IBAN, le solde restant dû et la référence du dossier. « Copier l’IBAN » et « Télécharger le RIB (PDF) » restent grisés tant que l’IBAN du compte dédié n’est pas saisi dans Paramètres du cabinet. Ni carte, ni prélèvement.',
              'Mon échéancier : lire le plan, le signer avec un code reçu par SMS ou par e-mail (« Signer l’échéancier »), télécharger le PDF, l’échéancier signé et les quittances.',
              'Mes demandes : échéancier en 2, 3 ou 6 mois, contestation, signaler un paiement déjà fait, demander à être rappelé (le matin ou l’après-midi).',
              'Messages : écrire au cabinet et joindre une pièce ; l’onglet et l’accueil comptent les messages non lus dans une pastille bleue, la même que dans votre menu.',
              'Plusieurs dossiers : un onglet par dossier, sous le titre de la page, pour passer de l’un à l’autre.',
              'Chaque page porte le nom de son onglet (« Messages », « Payer »…) ; « Bonjour » et le nom du débiteur ne s’affichent que sur l’accueil. « Factures concernées » écrit le numéro et le montant de chaque facture, puis son échéance et sa référence.',
            ],
          },
          {
            kind: 'p',
            text: 'Une demande d’échéancier ou une contestation suspend les relances pendant l’examen. Un paiement signalé est vérifié avant la mise à jour du dossier ; la quittance est remise quand il est définitif.',
          },
        ],
      },
      {
        id: 'pages-d-erreur',
        title: 'Si une page ne s’affiche pas',
        blocks: [
          {
            kind: 'list',
            items: [
              '« Page introuvable » : l’adresse ne mène à aucune page. Sans être connecté, « Accéder à mon dossier » ramène à la page d’accès et « Écrire au cabinet » ouvre l’accès limité ; connecté, « Retour à mon espace » et « Écrire au cabinet » (Messages). Le lien reçu par courrier, e-mail ou SMS ouvre toujours la page d’accès.',
              '« Un problème est survenu » : une page n’a pas pu s’afficher ; le dossier n’est pas touché. « Réessayer » ou « Recharger la page ».',
              '« Le service ne répond pas » : l’espace ne peut pas s’ouvrir pour le moment ; la page revient d’elle-même, ou avec « Réessayer ».',
              '« Legarec est en maintenance » : l’espace revient à l’heure indiquée sous « Retour prévu » ; le cabinet reste joignable au 01 87 88 02 98.',
              'Chaque page rappelle le 01 87 88 02 98. Quand le débiteur appelle avec une « Référence à donner si vous nous appelez », la transmettre au support (support@legarec.fr).',
            ],
          },
        ],
      },
    ],
    related: ['proposer-un-echeancier', 'enregistrer-un-paiement', 'espace-creancier'],
    updated: '30/12/2026',
  },
];

export const categoryLabel = (id: string) => CATEGORIES.find((item) => item.id === id)?.label ?? '';

/** Every text of an article, for the search and the reading time. */
export function articleText(article: Article): string {
  const parts = [article.title, article.summary];
  for (const section of article.sections) {
    parts.push(section.title);
    for (const block of section.blocks) {
      if (block.kind === 'p' || block.kind === 'note') parts.push(block.text);
      else if (block.kind === 'steps' || block.kind === 'list') parts.push(...block.items);
      else if (block.kind === 'table') parts.push(...block.head, ...block.rows.flat());
      else parts.push(...block.items.flat());
    }
  }
  return parts.join(' ').replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1');
}

/** About 180 words a minute, never less than one. */
export const readingTime = (article: Article) => `${Math.max(1, Math.round(articleText(article).split(/\s+/u).length / 180))} min`;

/** The links written in the texts, `[words](/route)`. */
export function articleLinks(article: Article): string[] {
  return article.sections.flatMap((section) =>
    section.blocks.flatMap((block) => {
      const texts =
        block.kind === 'p' || block.kind === 'note'
          ? [block.text]
          : block.kind === 'steps' || block.kind === 'list'
            ? block.items
            : block.kind === 'table'
              ? block.rows.flat()
              : block.items.flat();
      return texts.flatMap((text) => [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/gu)].map((match) => match[1] ?? ''));
    }),
  );
}
