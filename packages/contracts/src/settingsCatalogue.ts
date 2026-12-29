import { z } from 'zod';
import { FIRM_IDENTITY_FIELDS, firmIdentity, openingParts } from './firm';
import { EMAIL_MAX } from './limits';
import { PLAN_DAYS } from './collection';
import type { SettingField, SettingsSection, SettingTable } from './settings';
import { TCX_CODES } from './calls';
import { CALL_OUTCOMES, checkedPhone } from './communication';
import { CONTACT_DAYS, DEFAULT_CONTACT_HOURS, hoursProblem } from './contactHours';
import { SERVICE_MODE_OPTIONS, serviceFieldProblem, TCX_LICENCES } from './serviceSettings';
import { CENTS_SEPARATOR_OPTIONS } from './money';
import { SITE_CONTACT_EMAIL } from './site';
import { CREDITOR_NOTE, permissionsTable } from './permissions';
import {
  MAINTENANCE_FIELDS,
  MAINTENANCE_MESSAGE_MAX,
  MAINTENANCE_NOTICE_DEFAULT,
  MAINTENANCE_NOTICE_OPTIONS,
  maintenanceInstant,
  maintenanceProblems,
  maintenanceSettingsOf,
} from './maintenance';

/** Every setting, with its label, its possible values and its value until the firm changes it. Nothing here comes from a service. */

type Tone = SettingField['statusTone'];
type Block = SettingsSection['blocks'][number];

const base = { description: '', value: '', checked: false, options: [] as string[], locked: false, status: null, statusTone: 'neutral' as Tone };
const text = (id: string, label: string, description: string, value: string): SettingField => ({ ...base, id, kind: 'text', label, description, value });
const select = (id: string, label: string, description: string, options: string[]): SettingField => ({
  ...base,
  id,
  kind: 'select',
  label,
  description,
  options,
  value: options[0]!,
});
const sw = (id: string, label: string, description: string, checked = true, locked = false): SettingField => ({
  ...base,
  id,
  kind: 'switch',
  label,
  description,
  checked,
  locked,
});
const value = (id: string, label: string, description: string, shown: string, status: string | null = null, statusTone: Tone = 'neutral'): SettingField => ({
  ...base,
  id,
  kind: 'value',
  label,
  description,
  value: shown,
  status,
  statusTone,
});
const block = (id: string, title: string, description: string, fields: SettingField[]): Block => ({ id, title, description, fields });
const table = (id: string, title: string, description: string, columns: string[], rows: SettingTable['rows']): SettingTable => ({
  id,
  title,
  description,
  columns,
  rows,
});
const ok = (label: string) => ({ text: label, tone: 'success' as Tone });
const off = { text: 'Non connecté', tone: 'neutral' as Tone };

export type SettingDefinition = {
  id: string;
  title: string;
  description: string;
  icon: string;
  status: string;
  tone: Tone;
  blocks: Block[];
  tables?: SettingTable[];
  notes?: string[];
};
export type SettingGroup = { label: string; items: SettingDefinition[] };
const section = (
  id: string,
  title: string,
  description: string,
  icon: string,
  status: string,
  tone: Tone,
  blocks: Block[] = [],
  tables: SettingTable[] = [],
  notes: string[] = [],
): SettingDefinition => ({ id, title, description, icon, status, tone, blocks, tables, notes });

/** The two e-mail addresses of Paramètres › Cabinet, kept without the spaces around them. */
export const FIRM_EMAIL_FIELDS: readonly string[] = ['email', 'billingEmail'];

const firmCatalogue = (): SettingGroup[] => [
  {
    label: 'Organisation',
    items: [
      section('cabinet', 'Cabinet', 'Identité et obligations légales', 'building', '', 'neutral', [
        block('identity', 'Identité du cabinet', 'Apparaît sur les courriers, e-mails, SMS et dans les espaces débiteur et créancier.', [
          text('name', 'Raison sociale', 'Nom légal de la société', 'LEGAREC'),
          text('display', 'Nom affiché', 'Utilisé dans les e-mails et l’espace de paiement', 'Legarec – Cabinet de recouvrement'),
          text('address', 'Adresse du siège', '', '[ADRESSE DU CABINET]'),
          text('phone', 'Téléphone du service', 'Affiché aux débiteurs', '01 87 88 02 98'),
          // The two addresses of the cabinet's models (26/12/2026): the recovery on what leaves for a case, the office on Facturation.
          text(
            'email',
            'E-mail du recouvrement',
            'Imprimé sur les courriers, échéanciers, quittances, relevés, dossiers remis aux créanciers et sur le RIB. Les e-mails automatiques et l’espace créancier gardent recouvrement@legarec.fr',
            'recouvrement@legarec.fr',
          ),
          text('billingEmail', 'E-mail administratif', 'Imprimé sur les factures, avoirs, devis et contrats', 'administratif@legarec.fr'),
          text('hours', 'Horaires d’ouverture', 'Utilisés pour les appels et la réponse automatique', 'Lundi au vendredi, 9 h – 19 h'),
        ]),
        block('bank', 'Identifiants et compte dédié', 'Saisis par le Directeur seulement, après confirmation. Affichés aux débiteurs et sur les factures.', [
          text('siren', 'SIREN', '9 chiffres', '[SIREN]'),
          text('vat', 'N° de TVA intracommunautaire', '', '[N° TVA]'),
          text('iban', 'IBAN du compte dédié', 'Compte dédié aux fonds encaissés', '[IBAN DU COMPTE DÉDIÉ]'),
          text('bic', 'BIC', '', '[BIC]'),
          text('holder', 'Titulaire du compte', '', '[TITULAIRE DU COMPTE]'),
          text('bankName', 'Banque', '', '[BANQUE]'),
          text('chequePayee', 'Ordre des chèques', '', '[ORDRE DES CHÈQUES]'),
          text('chequeAddress', 'Adresse d’envoi des chèques', '', '[ADRESSE D’ENVOI DES CHÈQUES]'),
        ]),
        block('legal', 'Mentions légales', 'Reprises sur les factures, les contrats et les pages légales.', [
          text('legalForm', 'Forme juridique et capital', '', '[FORME JURIDIQUE ET CAPITAL]'),
          text('rcs', 'Capital et RCS', '', '[CAPITAL ET RCS]'),
          text('publisher', 'Directeur de la publication', '', '[DIRECTEUR DE LA PUBLICATION]'),
          // Name, address and phone apart (05/12/2026); `host` keeps the value typed before, now the name.
          text('host', 'Hébergeur', 'Nom ou raison sociale', '[NOM DE L’HÉBERGEUR]'),
          text('hostAddress', 'Adresse de l’hébergeur', 'Siège social', '[ADRESSE DE L’HÉBERGEUR]'),
          text('hostPhone', 'Téléphone de l’hébergeur', '', '[TÉLÉPHONE DE L’HÉBERGEUR]'),
          text('lateRate', 'Taux des pénalités de retard', 'Factures du cabinet', '[TAUX DES PÉNALITÉS]'),
        ]),
        block('duties', 'Obligations de l’activité', 'Pièces exigées pour exercer le recouvrement amiable pour le compte d’autrui.', [
          value('insurance', 'Assurance RC professionnelle', 'Attestation à déposer', ''),
          value('funds', 'Compte dédié aux fonds encaissés', 'Voir Identifiants et compte dédié', ''),
          value('prosecutor', 'Déclaration au procureur', 'Justificatif à déposer', ''),
        ]),
        // Both are required for a real letter: the server (Paramètres techniques › Courriers) and this choice (05/12/2026).
        block('letters', 'Courriers MySendingBox', 'Choisi par le Directeur seulement, après confirmation. Le serveur doit aussi être en production.', [
          select('letters', 'Mode des courriers', 'Test : aucun courrier réel ne part. Production : les lettres et LRAR sont postées et facturées.', [
            'Test',
            'Production',
          ]),
        ]),
        // Request of the user (14/12/2026): the point of the decision of 13/12/2026 by default, or the comma of fr-FR.
        block('amounts', 'Écriture des montants', 'Sur les écrans des trois espaces, les PDF, les e-mails, les SMS et les courriers.', [
          select(
            'cents',
            'Séparateur des centimes',
            'Les montants en euros seulement : les taux et les autres nombres gardent la virgule, les exports Excel ne changent pas.',
            [...CENTS_SEPARATOR_OPTIONS],
          ),
        ]),
      ]),
      section('users', 'Comptes utilisateurs', 'Équipe, accès des créanciers, invitations', 'users', '', 'neutral'),
      // The matrix itself is in permissions.ts (13/12/2026): grouped by theme for the page, flat here.
      section('roles', 'Rôles et permissions', 'Qui peut faire quoi', 'shield', '5 rôles', 'neutral', [], [permissionsTable()], [CREDITOR_NOTE]),
    ],
  },
  {
    label: 'Recouvrement',
    items: [
      section('scenarios', 'Scénarios de relance', 'Étapes automatiques après l’échéance', 'route', '', 'neutral', [
        block('guards', 'Suspensions', '', [
          sw('suspend', 'Suspendre le scénario si une promesse ou un litige est enregistré', ''),
          sw('weekend', 'Ne rien envoyer le week-end et les jours fériés', ''),
        ]),
      ]),
      section('regles', 'Règles et validations', 'Frais, pénalités, seuils de validation', 'scale', '3 validations obligatoires', 'neutral', [
        // The 40 € between professionals only, never for an individual, who owes only interest at the legal rate after the formal
        // notice (13/12/2026, questions 62 and 98; `indemnities` and `interest` of apps/api/src/modules/payments/money.ts).
        block(
          'fees',
          'Frais et pénalités',
          'Calculés automatiquement sur chaque créance. Un particulier ne doit jamais l’indemnité forfaitaire, et des intérêts seulement après sa mise en demeure.',
          [
            value(
              'indemnity',
              'Indemnité forfaitaire',
              'Uniquement sur les créances entre professionnels (entrepreneur individuel compris), jamais pour un particulier : 40 € par facture impayée (article L441-10 du Code de commerce)',
              '40 € par facture, entre professionnels',
              'Active',
              'success',
            ),
            select(
              'interest',
              'Intérêts de retard',
              'Entre professionnels, taux appliqué si le contrat du créancier n’en prévoit pas. Un particulier : taux légal, à partir de sa mise en demeure',
              ['Taux BCE majoré de 10 points', 'Taux prévu au contrat du créancier', 'Aucun'],
            ),
          ],
        ),
        block('approvals', 'Validations', 'Actions qui nécessitent l’accord d’un Responsable du recouvrement ou du Directeur.', [
          sw(
            'r1',
            'Échéancier au-delà de la durée maximale',
            'Validation par le Responsable du recouvrement (par le Directeur sur ses dossiers), puis accord du créancier',
            true,
            true,
          ),
          sw('r2', 'Remise ou abandon de créance', 'Toujours soumis à validation, quel que soit le montant', true, true),
          sw('r3', 'Passage en contentieux', 'Nécessite aussi l’accord écrit du créancier'),
          // 17/12/2026: the months of the mandate of the creditor (« Échéancier sans accord ») decide for its cases.
          select(
            'duration',
            'Durée maximale sans validation',
            'Pour un dossier dont le créancier n’a pas de mandat en vigueur : au-delà, l’échéancier part en validation. Sinon, la durée « Échéancier sans accord » du mandat s’applique',
            ['6 mois', '3 mois', '12 mois'],
          ),
          select('notice', 'Délai minimum avant mise en demeure', 'Après la première échéance impayée', ['60 jours', '45 jours', '90 jours']),
        ]),
        // Follow-up of the plans (choices of the user of 17/12/2026), bounded by PLAN_DAYS and app.plan_days.
        block('plans', 'Échéanciers', 'Suivi automatique des plans de paiement, chaque heure.', [
          select(
            PLAN_DAYS.tolerance.field,
            'Tolérance avant défaut',
            'Jours après une échéance impayée avant que l’échéancier passe « En défaut » ; les relances reprennent alors',
            [...PLAN_DAYS.tolerance.options],
          ),
          select(
            PLAN_DAYS.expiry.field,
            'Expiration d’un échéancier non signé',
            'Jours laissés au débiteur pour signer l’échéancier proposé ; ensuite il est « Expiré » et le gestionnaire est prévenu',
            [...PLAN_DAYS.expiry.options],
          ),
          select(
            PLAN_DAYS.reminder.field,
            'Rappel avant échéance',
            'Jours avant chaque échéance où le débiteur reçoit un rappel par e-mail ; une échéance impayée est signalée le lendemain',
            [...PLAN_DAYS.reminder.options],
          ),
        ]),
        block('goals', 'Objectifs', 'Facultatifs : vides, aucun ratio n’est affiché.', [
          text('monthly-goal', 'Encaissements par mois', 'En euros', ''),
          text('call-goal', 'Appels par jour', 'Par gestionnaire', ''),
        ]),
      ]),
      section('relances', 'Relances', 'Plafonds de contacts et plages horaires', 'bell', 'Plafonds par débiteur et par canal', 'neutral', [
        block('limits', 'Plafonds de contacts par débiteur', 'Au-delà, l’agenda des relances prévient et l’envoi automatique attend.', [
          select('calls', 'Appels', 'Par débiteur et par semaine', ['2', '1', '3']),
          select('emails', 'E-mails', 'Par débiteur et par semaine', ['2', '1', '3']),
          select('sms', 'SMS', 'Par débiteur et par semaine', ['1', '2', '3']),
          select('letters', 'Courriers', 'Par débiteur et par mois', ['2', '1', '3']),
        ]),
        // Set day by day (question 160): read by the API and the simulations through contactHours.
        block(
          'call-hours',
          'Plages des appels',
          'Heure de début et de fin, par exemple 09:00–19:00 ; vide : aucun appel ce jour-là. Jamais le dimanche ni un jour férié.',
          CONTACT_DAYS.map(([key, label]) => text(`call-${key}`, label, '', DEFAULT_CONTACT_HOURS.call[key])),
        ),
        block(
          'send-hours',
          'Plages des e-mails et SMS',
          'Heure de début et de fin, par exemple 09:00–19:00 ; vide : aucun envoi ce jour-là. Jamais le dimanche ni un jour férié.',
          CONTACT_DAYS.map(([key, label]) => text(`send-${key}`, label, '', DEFAULT_CONTACT_HOURS.send[key])),
        ),
      ]),
      section('modeles', 'Modèles de documents', 'Courriers, SMS, factures et contrats', 'file', '', 'neutral'),
    ],
  },
  {
    label: 'Communication',
    items: [
      section('sms', 'SMS', 'Expéditeur, plages et crédits', 'sms', '', 'neutral', [
        block('sending', 'Envoi des SMS · SMS Partner', 'Les SMS de relance partent par l’API de SMS Partner. Paramètres communs à tous les envois.', [
          value('provider', 'Fournisseur', 'Compte SMS Partner, clé d’API dans Secrets et clés', 'SMS Partner'),
          value('sender', 'Expéditeur', 'Numéro qui reçoit les réponses des débiteurs', 'Numéro court de SMS Partner'),
          value('stop', 'Désinscription', 'Mention « STOP : répondez STOP » ajoutée à chaque SMS', 'Réponse STOP'),
          value('sms-hours', 'Plages d’envoi', 'Aucun envoi les dimanches et jours fériés', 'Celles des e-mails et SMS (Paramètres › Relances)'),
          value('credits', 'Crédits disponibles', 'Rechargement automatique sous 2 000 crédits', '—'),
          sw('m1', 'Mention « STOP » obligatoire', 'Ajoutée automatiquement à la fin de chaque SMS', true, true),
          sw('m2', 'Lien de paiement raccourci', 'Inséré dans les SMS de relance'),
          sw('m3', 'Accusés de distribution', 'Les SMS non distribués apparaissent en rouge dans la conversation'),
        ]),
      ]),
    ],
  },
  {
    label: 'Paiements',
    items: [
      section('reversements', 'Reversements', 'Fréquence et commissions', 'euro', '', 'neutral', [
        block('remittances', 'Reversements aux créanciers', 'Calcul des sommes encaissées, des commissions et des virements.', [
          select('frequency', 'Fréquence', '', ['Mensuelle, le 15', 'Bimensuelle, le 1er et le 15', 'Hebdomadaire, le lundi']),
          text('commission', 'Commission par défaut', 'Peut être modifiée dans la fiche de chaque créancier', '8 % HT des sommes recouvrées'),
          text('minimum', 'Seuil minimum', 'En dessous, le montant est reporté au reversement suivant', '100 €'),
          sw('v1', 'Validation du Directeur avant virement', 'Le lot de reversements attend son accord, ou celui du Responsable par délégation'),
          sw('v2', 'Relevé envoyé au créancier', 'PDF et CSV, disponibles aussi dans son espace'),
        ]),
      ]),
      // « Date de bascule » of the commission (17/12/2026): chosen by the Director in its own card (CommissionSwitchCard).
      section('facturation', 'Facturation', 'Date de bascule de la commission', 'invoice', '', 'neutral'),
    ],
  },
  {
    label: 'Intelligence artificielle',
    items: [
      section(
        'ia',
        'Assistant IA',
        'Fonctions activées, garde-fous, budget et journal',
        'sparkle',
        '',
        'neutral',
        [
          block(
            'features',
            'Fonctions',
            'Désactivé en production jusqu’au contrat de sous-traitance et à l’hébergement dans l’UE. Chaque fonction s’active séparément. Les suggestions sont toujours marquées « Proposé par l’IA » et ne sont appliquées qu’après validation d’un collaborateur.',
            [
              sw(
                'ia1',
                'Transcription et résumé des appels',
                'Résumé et qualification proposés après l’appel (Appels). Uniquement si l’enregistrement a été annoncé.',
              ),
              sw('ia2', 'Tri et analyse des e-mails', 'Catégorie, dossier rattaché, montants et dates extraits (E-mails)'),
              sw('ia3', 'Brouillons de réponse', 'Proposés dans le ton du cabinet, à relire avant envoi (E-mails, SMS)'),
              // 22/12/2026: off until the firm chooses it; the text of the message, masked, leaves.
              sw('ia12', 'Objet des e-mails', 'Objet proposé d’après votre message à un débiteur, sans nom ni montant, à relire avant l’envoi', false),
              sw('ia4', 'Synthèse des dossiers', 'Résumé en 5 lignes en tête de la fiche débiteur'),
              // Not in the mockup (question 179): off until the firm chooses it.
              sw(
                'ia4-auto',
                'Synthèse refaite automatiquement',
                'À chaque nouvel événement, le dossier est envoyé au fournisseur sans qu’un collaborateur l’ait ouvert.',
                false,
              ),
              // 22/12/2026: off until the firm chooses it; the note of the colleague, masked, and the debt leave.
              sw(
                'ia11',
                'Demandes au créancier',
                'Message proposé dans « Demander au créancier » à partir de votre note et du dossier (montants, numéros de facture), sans nom ni coordonnée, à relire avant l’envoi',
                false,
              ),
              // 29/12/2026: off until the firm chooses it; the last messages and notes of calls, masked, leave.
              sw(
                'ia13',
                'Notes de suivi',
                'Résumé des derniers échanges avec le débiteur (e-mails, SMS, espace paiement, notes d’appel) proposé dans « Ajouter une note », sans nom ni coordonnée, à relire avant d’enregistrer',
                false,
              ),
              // Not in the mockup (06/12/2026): only the names of the columns and the shape of their values leave.
              sw(
                'ia7',
                'Colonnes des fichiers importés',
                'Correspondance proposée quand un fichier de factures n’a pas les colonnes du modèle (Importer des factures). Seuls les noms des colonnes et la forme des valeurs sont envoyés.',
              ),
              sw('ia5', 'Lecture des factures importées', 'Pré-remplissage des créances déposées en PDF par les créanciers', false),
              sw('ia6', 'Recherche en langage courant', 'Dans la recherche rapide (touche /)', false),
              // Not in the mockup (06/12/2026): off until the firm chooses it; only figures of the period leave.
              sw(
                'ia8',
                'Commentaire des rapports',
                'Quelques phrases sur les chiffres de la période, proposées dans Rapports à partir des seuls montants, nombres et taux, à valider avant d’entrer dans le PDF',
                false,
              ),
              // Question 313 (07/12/2026): off until the firm chooses it; neither a name nor a reference leaves.
              sw(
                'ia9',
                'Rapport rédigé au créancier',
                'Synthèse, actions menées, points d’attention et recommandations du mois proposés dans Rapports à partir des chiffres et des actions du mois, sans nom ni référence, relus par le Directeur avant l’envoi',
                false,
              ),
              // 17/12/2026: off until the firm chooses it; only the sentence typed and the catalogue of the blocks leave.
              sw(
                'ia10',
                'Modèles de rapport',
                'Modèle du PDF et de l’export Excel proposé dans Rapports à partir d’une phrase, avec les seules parties que les rapports calculent ; aucun chiffre ni nom n’est envoyé, le modèle est relu avant d’être enregistré',
                false,
              ),
            ],
          ),
          block('guards', 'Garde-fous', 'Règles fixes, non désactivables. Textes et périmètre à valider avec votre juriste et votre DPO.', [
            sw(
              'g-ia1',
              'Validation humaine obligatoire',
              'Aucun envoi, échéancier, procédure ou enregistrement ne part sans le clic d’un collaborateur',
              true,
              true,
            ),
            sw('g-ia2', 'Pas de décision automatique sur les débiteurs', 'L’IA suggère et explique, elle ne décide jamais (RGPD, article 22)', true, true),
            sw(
              'g-ia3',
              'Transcription liée au consentement',
              'Rien n’est enregistré ni analysé tant que l’annonce de l’enregistrement n’est pas cochée',
              true,
              true,
            ),
            sw('g-ia4', 'Données minimisées', 'IBAN, données bancaires et pièces d’identité masqués avant envoi à l’IA', true, true),
            sw('g-ia5', 'Mentions obligatoires hors IA', 'Les mentions légales des courriers et e-mails viennent toujours des modèles validés', true, true),
          ]),
          block('budget', 'Fournisseur et budget', 'Contrat de sous-traitance (DPA) à signer avant la mise en service.', [
            value(
              'models',
              'Modèles',
              'Un modèle rapide et économique pour le tri et l’extraction, un modèle avancé pour les synthèses et les brouillons.',
              'Choisis dans Paramètres techniques › Assistant IA',
            ),
            select('hosting', 'Hébergement des traitements', 'Où les données envoyées à l’IA sont traitées.', ['À choisir', 'Europe']),
            text('budget', 'Budget mensuel', 'Au-delà, les fonctions passent en pause jusqu’au mois suivant ; alerte à 80 %.', '40 €'),
          ]),
        ],
        [table('ai-log', 'Journal de l’IA', 'Chaque suggestion est conservée avec la décision prise.', ['Date', 'Fonction', 'Collaborateur', 'Décision'], [])],
      ),
    ],
  },
  {
    label: 'Plateforme',
    items: [
      section('rgpd', 'Données personnelles', 'Conservation et droits RGPD', 'database', 'Durées de conservation validées', 'success', [
        block('retention', 'Durées de conservation', 'Validées par le cabinet le 24/11/2026.', [
          value('settled', 'Dossiers soldés', 'Données du débiteur et historique, en archive à accès restreint', '5 ans après clôture'),
          value('lost', 'Dossiers irrécouvrables', 'En archive à accès restreint', '5 ans après clôture'),
          value('invoices', 'Factures et pièces comptables', '', '10 ans'),
          value('recordings', 'Enregistrements d’appels', '', '6 mois'),
          value('audit', 'Journal d’audit', '', '1 an'),
        ]),
        block('rights', 'Droits des personnes', 'Demandes d’accès, de rectification, d’opposition ou d’effacement reçues des débiteurs.', [
          sw('g1', 'Mention d’information dans chaque relance', 'Désactivée : l’information est en ligne, sur la page Confidentialité', false, true),
          sw('g2', 'Anonymisation automatique', 'À l’expiration de la durée de conservation', true, true),
        ]),
      ]),
    ],
  },
];

const technicalCatalogue = (): SettingGroup[] => [
  {
    label: 'Communication',
    items: [
      section(
        'telephonie',
        // No provider in the list (19/12/2026): the provider is named inside the page.
        'Téléphonie',
        'Postes, files et options d’appel',
        'phone',
        '',
        'neutral',
        [
          block('pbx', 'Standard téléphonique · 3CX', 'Appels sortants et entrants, enregistrements et statuts des gestionnaires passent par 3CX.', [
            // A mode like the SMS (11/12/2026): « Simulé » until it is changed, real only in production with the keys.
            select(
              'mode',
              'Mode de la téléphonie',
              'Simulé : rien n’est demandé à 3CX, aucun appel ne sonne dans la page Appels et aucun enregistrement n’est cherché ; la page Appels montre des données d’exemple. Production : la page Appels passe par 3CX selon la licence choisie, avec les clés et l’adresse de Secrets et clés pour la licence 8 postes.',
              SERVICE_MODE_OPTIONS.simulated,
            ),
            // The licence of the firm (request of the user, 19/12/2026): with the API by default, as before.
            select(
              'licence',
              'Licence 3CX',
              'Licence 8 postes, avec clé d’API : l’API Call Control de 3CX, avec ses deux clés et l’adresse du standard ; appels entrants, état des postes, raccrochage et enregistrements dans Legarec. Licence 4 postes, sans clé d’API : Legarec ne demande rien à 3CX ; l’appel part de l’application 3CX, sans fenêtre d’appel entrant, sans état des postes ni raccrochage depuis Legarec, et aucun enregistrement n’est cherché ni écouté depuis Legarec.',
              [...TCX_LICENCES],
            ),
            // Typed in Secrets et clés with the two keys of 3CX (05/12/2026).
            value('instance-link', 'Adresse du standard 3CX', '', 'Se saisit dans Secrets et clés, avec les clés de 3CX'),
            value('number', 'Numéro principal', '', '01 87 88 02 98'),
            value('queue', 'File entrante', '', '800 « Recouvrement » · distribution au plus disponible'),
            value('wrap', 'Post-appel', '', '60 s de pause pour qualifier'),
            // 13/12/2026: on this server, dropped by 3CX over FTPS and read in a folder; the block « Archives des enregistrements » went.
            value('records', 'Enregistrements', '', 'Archivés par 3CX sur ce serveur (FTPS, ftp.legarec.fr) · écoutés depuis Legarec · 6 mois'),
          ]),
          block('calls', 'Téléphonie', 'Numéros, plages d’appel et options du dialer.', [
            select('shown', 'Numéro affiché', 'Vu par le débiteur lors des appels sortants', [
              '01 87 88 02 98 (numéro principal 3CX)',
              'Ligne directe du gestionnaire (poste 3CX)',
            ]),
            // Set day by day in Paramètres › Relances (question 160): said here, where the description names them.
            value('call-hours', 'Plages d’appel', 'Aucun appel les dimanches et jours fériés', 'Celles des appels (Paramètres › Relances)'),
            sw('t1', 'Enregistrer les appels', 'Message d’information diffusé au début de chaque appel'),
            sw('t2', 'Composition automatique', 'Le numéro suivant de la file est appelé à la fin de la qualification'),
            sw('t4', 'Fiche débiteur à l’appel entrant', '3CX reconnaît le numéro et ouvre le dossier du débiteur'),
            sw('t3', 'Transcription des appels', 'Résumé ajouté à l’historique du dossier', false),
          ]),
        ],
        [
          table(
            'extensions',
            'Postes des utilisateurs',
            'Le poste 3CX de chaque collaborateur, celui que la page Appels utilise.',
            ['Utilisateur', 'Poste 3CX', 'Files', 'Statut 3CX'],
            [],
          ),
          table(
            'codes',
            // Said as it is since 19/12/2026: no route of 3CX ever received them.
            'Codes de qualification',
            'Chaque fiche enregistrée dans Appels garde son code dans le dossier. Il n’est pas transmis à 3CX.',
            ['Qualification dans Appels', 'Code'],
            CALL_OUTCOMES.map((outcome) => [outcome.label, TCX_CODES[outcome.code]]),
          ),
        ],
        [],
      ),
      section(
        'emails',
        'E-mails',
        'Envois automatiques et messagerie',
        'mail',
        '',
        'neutral',
        [
          block('resend', 'E-mails transactionnels · Resend', 'Envoi par API et suivi de la distribution, rattaché automatiquement au dossier.', [
            // Was RESEND_ENV in the files of the server (07/12/2026): typed here, Test until the firm says otherwise.
            select(
              'mode',
              'Mode des e-mails automatiques',
              'Test : seules les adresses d’essai reçoivent les e-mails automatiques. Production : les relances partent vers les débiteurs.',
              SERVICE_MODE_OPTIONS.test,
            ),
            value('state', 'Statut', 'Clé API de production dans Secrets et clés', '—'),
            value('domain', 'Domaine d’envoi', 'Enregistrements SPF et DKIM vérifiés chez Resend', 'mail.legarec.fr'),
            value('from', 'Expéditeur', 'Adresse sans réponse', 'Legarec <ne-pas-repondre@mail.legarec.fr>'),
            value('reply', 'Adresse de réponse', 'Relances 1 à 3 seulement : les réponses arrivent dans « E-mails » (OVH)', 'recouvrement@legarec.fr'),
            value('events', 'Événements suivis', 'Reçus par webhook et affichés dans l’historique du dossier', 'Distribué, rebond, plainte'),
            // Off and locked (question 225, 07/12/2026): a tracking pixel needs the consent of whoever receives the e-mail (CNIL,
            // 12/03/2026), and Resend tracks a whole domain, the e-mails of the accounts included.
            sw(
              'e1',
              'Suivi des ouvertures',
              'Coupé : un pixel de suivi demande le consentement du destinataire (recommandation de la CNIL du 12/03/2026)',
              false,
              true,
            ),
            sw('e2', 'Suivi des clics', 'Coupé : chaque lien passerait par une adresse de suivi, liens des e-mails de compte compris', false, true),
          ]),
          block('ovh', 'Messagerie de l’équipe · OVH MX Plan', 'Boîtes e-mail du service, en SMTP pour l’envoi et en IMAP pour la réception.', [
            // Was OVH_ENV (07/12/2026): OVH has no test mode, so « Simulé » until the mailboxes are put in service.
            select(
              'ovh-mode',
              'Mode des boîtes OVH',
              'Simulé : aucune boîte de legarec.fr n’est lue ni modifiée chez OVH. Production : les vraies boîtes, avec les clés de Secrets et clés.',
              SERVICE_MODE_OPTIONS.simulated,
            ),
            value('shared', 'Boîte partagée', 'Réception seule : personne n’écrit depuis cette boîte', 'recouvrement@legarec.fr'),
            value('smtp', 'Serveur d’envoi (SMTP)', 'Envoi depuis l’adresse de chaque collaborateur', 'ssl0.ovh.net · port 465 · SSL/TLS'),
            value('imap', 'Serveur de réception (IMAP)', 'Synchronisation toutes les 1 à 2 minutes', 'ssl0.ovh.net · port 993 · SSL/TLS'),
          ]),
        ],
        [
          table(
            'routes',
            'Répartition des envois',
            'Les e-mails automatiques partent par Resend. Les e-mails des débiteurs et créanciers arrivent dans la boîte partagée recouvrement@legarec.fr ; chacun répond depuis son adresse professionnelle (initiales@legarec.fr).',
            ['Type d’e-mail', 'Envoyé par', 'Adresse d’expédition'],
            [
              ...[
                'Relances automatiques des scénarios',
                'Liens vers l’espace de paiement',
                'Quittances',
                'Réinitialisation du mot de passe et codes',
                'Relevés de reversement',
                'Notifications de l’équipe',
              ].map((label) => [label, { text: 'Resend', tone: 'info' as Tone }, 'ne-pas-repondre@mail.legarec.fr']),
              ...['E-mails écrits par un gestionnaire', 'Réponses aux débiteurs et créanciers'].map((label) => [
                label,
                { text: 'OVH MX Plan', tone: 'marine' as Tone },
                'adresse du collaborateur',
              ]),
            ],
          ),
        ],
        [
          'DNS : Resend envoie depuis le sous-domaine mail.legarec.fr, qui porte ses propres enregistrements SPF, DKIM et MX de retour. Le SPF et le DKIM d’OVH restent sur legarec.fr. Les deux configurations sont indépendantes : ne pas ajouter Resend au SPF de legarec.fr.',
        ],
      ),
      // Was MYSENDINGBOX_ENV (07/12/2026). Both are still required for a real letter: this mode, and « Production » chosen by
      // the Director in Paramètres › Cabinet.
      section('courriers', 'Courriers', 'Envoi des lettres et des recommandés', 'file', '', 'neutral', [
        block('mysendingbox', 'Courriers · MySendingBox', 'Lettres simples et recommandées, postées par MySendingBox.', [
          select(
            'mode',
            'Mode du serveur',
            'Test : le compte test de MySendingBox, aucun courrier réel. Production : les courriers partent pour de bon si le Directeur choisit aussi « Production » dans Paramètres › Cabinet.',
            SERVICE_MODE_OPTIONS.test,
          ),
        ]),
      ]),
      // Was SMSPARTNER_ENV (07/12/2026); the address SMS Partner calls back is « Adresse de l’API », in Secrets et clés.
      section('smspartner', 'SMS', 'Mode des envois', 'sms', '', 'neutral', [
        block('smspartner', 'SMS · SMS Partner', 'SMS des collaborateurs, codes d’accès et alertes du Directeur.', [
          select(
            'mode',
            'Mode des SMS',
            'Simulé : aucun SMS ne part. Production : les SMS partent par SMS Partner, avec la clé de Secrets et clés ; les réponses arrivent à l’adresse de l’API.',
            SERVICE_MODE_OPTIONS.simulated,
          ),
        ]),
      ]),
      // The public site of the firm, www.legarec.fr (request of the user, 26/12/2026): what was written in its page. The
      // identity of the firm stays in Paramètres › Cabinet, typed once for the portals, the documents and the site.
      section('site', 'Site vitrine', 'Formulaire de contact et mentions de www.legarec.fr', 'external', '', 'neutral', [
        block('site-form', 'Formulaire de contact', 'Les messages partent par Resend, comme les e-mails automatiques, avec la même clé et le même mode.', [
          sw('form', 'Formulaire en service', 'Coupé : le site affiche le téléphone et l’adresse e-mail à la place du formulaire'),
          text(
            'recipient',
            'Adresse de réception',
            'Une adresse @legarec.fr. « Répondre » écrit directement au visiteur. Cette adresse n’est pas montrée sur le site.',
            SITE_CONTACT_EMAIL,
          ),
          value('site-sender', 'Expéditeur', 'Mode des envois : Paramètres techniques › E-mails', 'Legarec <ne-pas-repondre@mail.legarec.fr>'),
        ]),
        block(
          'site-content',
          'Contenu du site',
          'Repris dans la rubrique Contact, les mentions légales et la politique de confidentialité, dès l’ouverture suivante de la page.',
          [
            text('email', 'E-mail affiché', 'Rubrique Contact, pied de page et politique de confidentialité', SITE_CONTACT_EMAIL),
            text('insurance', 'Assurance professionnelle', 'Assureur et numéro de contrat. Vide : « À compléter » dans les mentions légales', ''),
            text(
              'mediator',
              'Médiateur de la consommation',
              'Nom et site du médiateur. Vide : la ligne n’est pas affichée (créanciers tous professionnels)',
              '',
            ),
            text('retention', 'Durée de conservation des messages reçus', 'Messages du formulaire, une fois dans la messagerie. Vide : « À compléter »', ''),
            value(
              'site-identity',
              'Identité du cabinet',
              'Raison sociale, téléphone, adresse, forme et capital, RCS, TVA, directeur de la publication et hébergeur',
              'Se saisit dans Paramètres › Cabinet',
            ),
          ],
        ),
      ]),
      // The dedicated account read through GoCardless Bank Account Data (17/12/2026), « Simulé » until it is changed; its two
      // keys in Secrets et clés (GOCARDLESS_SECRET_ID, GOCARDLESS_SECRET_KEY). Read-only: never a payment.
      section('banque', 'Banque', 'Lecture du compte dédié', 'euro', '', 'neutral', [
        block(
          'gocardless',
          'Lecture du compte dédié · GoCardless Bank Account Data',
          'Lecture seule du compte dédié, avec l’accord donné à la banque pour 90 jours : date, montant, nom de l’émetteur et libellé de chaque opération. Aucun paiement ne peut être lancé.',
          [
            select(
              'mode',
              'Mode de la lecture',
              'Simulé : aucune banque n’est appelée ; le relevé s’importe à la main (CAMT.053 ou OFX). Production : GoCardless lit le compte dédié quatre fois par jour, avec les deux clés « GoCardless Bank Account Data » de Secrets et clés.',
              SERVICE_MODE_OPTIONS.simulated,
            ),
          ],
        ),
        // Pointage des virements sur les factures (request of the user, 18/12/2026).
        block(
          'pointage',
          'Pointage des virements sur les factures',
          'Chaque crédit du compte dédié est comparé aux factures impayées : numéro de facture dans le libellé, payeur reconnu, montant. Jamais de pointage automatique s’il reste plusieurs factures possibles.',
          [
            select(
              'pointage',
              'Pointage des virements',
              'Désactivé : rien de nouveau, Trésorerie › Banque reste comme avant. Propositions : les virements sont comparés aux factures et proposés, à valider ou rejeter ; import CSV et export du rapprochement. Automatique : en plus, un virement sûr (une seule facture possible) est pointé par l’application quand un virement « À rapprocher » du même montant attend sur le dossier.',
              ['Désactivé', 'Propositions', 'Automatique'],
            ),
            text(
              'ecart',
              'Écart toléré',
              'Un virement qui s’écarte d’au plus ce montant de ce qui reste dû (frais bancaires, arrondi) est proposé, jamais pointé seul. En euros, 100 € au plus.',
              '5,00',
            ),
          ],
        ),
      ]),
      // The BODACC asked for each company debtor, by its SIREN alone (request of the user, 17/12/2026): on by default, since
      // it holds the reminders of a debtor in collective procedure; the daily watch of the procedures runs whatever it says.
      section('bodacc', 'Score de risque', 'D’après les annonces légales des entreprises', 'search', '', 'neutral', [
        block(
          'bodacc',
          'BODACC · annonces des débiteurs',
          'L’API ouverte du BODACC (DILA) reçoit le SIREN seul, jamais le nom du débiteur ni sa dette. Les particuliers et les entrepreneurs individuels ne sont jamais interrogés.',
          [
            sw(
              'enabled',
              'BODACC',
              'Activé : les annonces de chaque entreprise débitrice sont lues à l’ouverture de son dossier, puis chaque semaine tant qu’un dossier est en cours, et sur « Actualiser » ; le score BODACC en est tiré. Hors production, les annonces sont simulées. Coupé : rien n’est lu ni calculé pour les débiteurs ; la veille quotidienne des procédures collectives continue.',
            ),
          ],
        ),
      ]),
      section('boites', 'Boîtes e-mail', 'Création, mots de passe et redirections', 'send', '', 'neutral'),
    ],
  },
  {
    label: 'Plateforme',
    items: [
      section(
        'integrations',
        'Intégrations et API',
        'Outils connectés',
        'plug',
        '',
        'neutral',
        [
          block('api', 'Accès API', 'Pour connecter le logiciel comptable d’un créancier ou un outil interne.', [
            value('hooks', 'Webhooks', 'Événements reçus des services connectés', '—'),
          ]),
        ],
        [
          table(
            'tools',
            'Intégrations',
            'Outils qui alimentent les factures et les échanges.',
            ['Outil', 'Usage', 'État'],
            [
              ['Logiciel comptable des créanciers', 'Import automatique des factures échues', off],
              ['Resend', 'E-mails transactionnels : quittances, liens de paiement, relances automatiques, codes', off],
              ['OVH MX Plan', 'Messagerie de l’équipe en SMTP / IMAP', off],
              ['MySendingBox', 'Lettres recommandées et courriers postaux · comptes test et production', off],
              // Added to the mockup (06/12/2026): La Poste tells what became of a registered letter posted for real.
              ['La Poste', 'Suivi des lettres recommandées (API Suivi v2)', off],
              ['OVHcloud Object Storage', 'Stockage S3 des documents, pièces et courriers', off],
              ['Signature électronique', 'Signature des échéanciers par le débiteur, par code à usage unique', off],
              ['Données entreprises', 'Vérification SIREN, procédures collectives', off],
              // 13/12/2026: the e-mail addresses of the debtors checked before they are written to.
            ],
          ),
          table(
            'domains',
            'Domaines et sous-domaines',
            'Sous-domaines confirmés et leur destination.',
            ['Adresse', 'Usage', 'Dirige vers', 'État'],
            [
              ['legarec.fr', 'Domaine principal : site du cabinet, adresses e-mail OVH', 'Site public (hors application)', ok('Confirmé')],
              ['espace.legarec.fr', 'Portail interne de l’équipe', 'Application, accès équipe', ok('Confirmé')],
              [
                'partenaires.legarec.fr',
                'Portail créanciers : suivi de l’avancement, transmission des pièces',
                'Application, espace créancier',
                ok('Confirmé'),
              ],
              ['paiement.legarec.fr', 'Portail débiteurs : RIB, chèque, échéancier', 'Application, espace de paiement', ok('Confirmé')],
              ['api.legarec.fr', 'API back-end : données, webhooks, API créanciers', 'Serveur back-end', ok('Confirmé')],
              ['media.legarec.fr', 'Logos du kit média', 'Stockage de fichiers statiques', ok('Confirmé')],
              ['mail.legarec.fr', 'Envoi des e-mails automatiques (ne-pas-repondre@mail.legarec.fr)', 'Resend', ok('Confirmé')],
            ],
          ),
        ],
      ),
      // Were AI_ENABLED, AI_PROVIDER, AI_BASE_URL, IA_MODELE_RAPIDE, IA_MODELE_AVANCE, AI_PRICE_INPUT, AI_PRICE_OUTPUT,
      // AI_TRANSCRIPTION_MODEL and AI_PRICE_TRANSCRIPTION (07/12/2026). The key stays in Secrets et clés (IA_API_KEY).
      section(
        'assistant',
        'Assistant IA',
        'Fournisseur, modèles et prix de l’IA',
        'sparkle',
        '',
        'neutral',
        [
          block(
            'provider',
            'Fournisseur',
            'Sans fournisseur, modèles et prix complets, l’IA reste coupée, quels que soient les choix de Paramètres › Assistant IA.',
            [
              sw('enabled', 'Assistant IA en service', 'Coupé : aucune donnée n’est envoyée à un fournisseur d’IA.', false),
              select('provider', 'Fournisseur', 'Compatible OpenAI : OVHcloud AI Endpoints ou le serveur du cabinet.', [
                'Compatible OpenAI',
                'Anthropic',
                'Simulé (hors production)',
              ]),
              text('base-url', 'Adresse du fournisseur', 'Compatible OpenAI seulement, en https.', ''),
            ],
          ),
          block('models', 'Modèles et prix', 'Noms exacts des modèles chez le fournisseur ; prix en euros, d’après son tarif.', [
            text('fast', 'Modèle rapide', 'Tri des e-mails et colonnes des imports', ''),
            text('advanced', 'Modèle avancé', 'Synthèses, brouillons et résumés d’appels', ''),
            text('price-input', 'Prix d’un million de jetons envoyés', 'En euros : sans lui, aucun budget ne peut être tenu', ''),
            text('price-output', 'Prix d’un million de jetons reçus', 'En euros', ''),
          ]),
          block('transcription', 'Transcription des appels', 'Les deux ensemble, sinon aucun appel n’est transcrit.', [
            text('transcription-model', 'Modèle de transcription', 'Whisper large-v3 chez OVHcloud, par exemple', ''),
            text('price-transcription', 'Prix d’une minute de son', 'En euros', ''),
          ]),
        ],
        [],
        ['La clé du fournisseur se saisit dans Paramètres techniques › Secrets et clés (IA_API_KEY).'],
      ),
      // Were S3_DOCUMENTS_BUCKET and S3_REGION (07/12/2026): production only, with the two keys of Secrets et clés.
      section(
        'stockage',
        'Stockage des fichiers',
        'Où sont rangés les documents',
        'box',
        '',
        'neutral',
        [
          block(
            'bucket',
            'Bucket des documents',
            'En production seulement, avec les clés S3_ACCESS_KEY et S3_SECRET_KEY de Secrets et clés. Les fichiers restent sur le disque du serveur ; le worker en garde une copie dans ce bucket.',
            [text('bucket', 'Nom du bucket', 'Vide : aucune copie hors du serveur', ''), text('region', 'Région', 'Paris : eu-west-par', 'eu-west-par')],
          ),
        ],
        [],
        [
          'Les documents se lisent sur le disque du serveur ; chaque heure, la copie envoie dans le bucket ce qui lui manque, et remet sur le disque un fichier que le bucket est seul à avoir.',
        ],
      ),
      section('securite', 'Sécurité', 'Connexion et accès', 'lock', 'Double authentification obligatoire pour le Développeur', 'success', [
        block('facts', 'Connexion', '', [
          value('passwords', 'Mots de passe', 'Stockés uniquement hachés (Argon2)', '12 caractères minimum'),
          value('reset', 'Réinitialisation', 'Envoyé par e-mail, usage unique', 'Lien valable 1 heure'),
          value('tfa', 'Double authentification', 'Proposée aux autres rôles dans Mon compte', '—'),
        ]),
        block('rules', 'Règles d’accès', 'Appliquées à tous les comptes, créanciers compris.', [
          sw('x1', 'Double authentification obligatoire pour le Développeur', 'Ce compte ne peut pas se connecter sans 2FA', true, true),
          sw('x5', 'Recommander la 2FA aux autres rôles', 'Rappel affiché à chaque connexion tant qu’elle n’est pas activée'),
          sw('x6', 'Bloquer le compte après 5 tentatives échouées', 'Blocage de 15 minutes, alerte envoyée à l’utilisateur', true, true),
          // Changed on 12/12/2026 at the request of the user (DECISIONS.md): locked rather than signed out, with a code of four digits.
          sw(
            'x7',
            'Verrouillage automatique après 30 minutes d’inactivité (déconnexion sans code de verrouillage)',
            'Collaborateurs de l’espace, avec un code à 4 chiffres choisi dans Mon compte ; les créanciers sont déconnectés',
            true,
            true,
          ),
          sw('x8', 'Journal d’audit', 'Chaque connexion et chaque action sensible est enregistrée (utilisateur, action, date, adresse IP)', true, true),
          sw('x2', 'Cloisonnement par créancier', 'Un gestionnaire ne voit que ses dossiers, un créancier que les siens', true, true),
          sw('x3', 'Masquer les IBAN des débiteurs', 'Visibles seulement par le Directeur', true, true),
        ]),
      ]),
      // Mode maintenance (request of the user, 12/12/2026): read by the API at each request, outside production too.
      // Scheduled (17/12/2026): the dates are picked in a calendar and stored as instants; the API computes the state from
      // them at each request (`maintenanceState`), so that no task starts or ends it.
      section('maintenance', 'Maintenance', 'Fermer l’application pendant une intervention', 'alert', '', 'neutral', [
        block('maintenance', 'Mode maintenance', 'Les Directeurs et les Développeurs gardent l’accès pour intervenir.', [
          sw(
            'enabled',
            'Mode maintenance',
            'Activé : les autres collaborateurs, les créanciers et les débiteurs voient une page de maintenance. Les envois programmés continuent.',
            false,
          ),
          text(
            'startsAt',
            'Début programmé',
            'Legarec passe en maintenance de lui-même à cette date et à cette heure (heure de Paris), dans les 7 prochains jours. Vide : rien n’est programmé.',
            '',
          ),
          // 13/12/2026: the page counts down to it; empty, no countdown. Picked in a calendar since 17/12/2026.
          text(
            'endsAt',
            'Retour prévu',
            'Date et heure de retour (heure de Paris) : la page de maintenance affiche un compte à rebours. Vide : pas de compte à rebours.',
            '',
          ),
          sw(
            'autoEnd',
            'Fin automatique',
            'Activé : Legarec rouvre de lui-même au retour prévu. Désactivé : il reste fermé jusqu’à ce que vous le rouvriez.',
            true,
          ),
        ]),
        block('notice', 'Information des utilisateurs', 'Ce que voient les collaborateurs et les créanciers avant et pendant la maintenance.', [
          {
            ...select(
              'notice',
              'Prévenir les utilisateurs',
              'Un bandeau annonce la maintenance programmée dans l’espace et le portail des créanciers, ce délai avant le début.',
              MAINTENANCE_NOTICE_OPTIONS,
            ),
            value: MAINTENANCE_NOTICE_DEFAULT,
          },
          text(
            'message',
            'Message affiché',
            `Facultatif : une phrase sur la page de maintenance, ${MAINTENANCE_MESSAGE_MAX} caractères au plus, sans lien ni adresse.`,
            '',
          ),
        ]),
      ]),
      section('secrets', 'Secrets et clés', 'Clés d’API et mots de passe techniques', 'key', '', 'neutral', [
        // Not a secret (06/12/2026): the address the keys of the API go with, moved here from Intégrations et API; shown.
        // Typed since 07/12/2026 (was API_PUBLIC_URL): SMS Partner posts the answers of the debtors there.
        block('api', 'API Legarec', 'L’adresse de l’API va avec les clés d’accès des créanciers et des intégrations ; elle reste affichée.', [
          text(
            'url',
            'Adresse de l’API',
            'Back-end utilisé par l’application, l’espace créancier et les intégrations ; SMS Partner y envoie les réponses des débiteurs',
            'https://api.legarec.fr',
          ),
        ]),
        // Not a secret: shown, next to the two keys of 3CX that it goes with (05/12/2026).
        block('pbx', 'Standard 3CX', 'L’adresse va avec les clés TCX_API_CLIENT_ID et TCX_API_CLIENT_SECRET ; elle reste affichée.', [
          text('instance', 'Adresse du standard 3CX', 'L’adresse web de votre instance 3CX, en https : le bouton « Ouvrir 3CX » de la page Appels y mène.', ''),
        ]),
        block('rules', 'Règles de gestion', '', [
          sw('k1', 'Rotation automatique', 'Les clés compatibles sont renouvelées tous les 90 jours, sans interruption de service'),
          sw('k2', 'Alerte avant expiration', 'Le Développeur est prévenu 15 jours avant l’expiration d’un secret'),
          sw('k3', 'Double validation pour révoquer', 'Une révocation en production demande l’accord du Directeur'),
        ]),
      ]),
      section(
        'audit',
        'Journal d’audit',
        'Connexions et actions sensibles',
        'list',
        '',
        'neutral',
        [],
        [
          table(
            'audit',
            'Journal d’audit',
            'Chaque connexion et chaque action sensible est enregistrée : utilisateur, pour le compte de qui, action, date, adresse IP.',
            ['Date', 'Utilisateur', 'Pour le compte de', 'Action', 'Adresse IP'],
            [],
          ),
        ],
      ),
    ],
  },
];

type Cell = SettingTable['rows'][number][number];
/**
 * The order of the cards on the two hubs (20/12/2026, « Réorganiser ordres et sections cards »): groups of a few cards each,
 * from what is set first to what is checked last. A section the layout forgets still shows, at the end of the last group.
 */
const arranged = (groups: SettingGroup[], layout: [string, string[]][]): SettingGroup[] => {
  const items = new Map(groups.flatMap((group) => group.items).map((item) => [item.id, item]));
  const placed = new Set(layout.flatMap(([, ids]) => ids));
  const rest = [...items.values()].filter((item) => !placed.has(item.id));
  return layout.map(([label, ids], index) => ({
    label,
    items: [...ids.flatMap((id) => items.get(id) ?? []), ...(index === layout.length - 1 ? rest : [])],
  }));
};
export const firmGroups = (): SettingGroup[] =>
  arranged(firmCatalogue(), [
    ['Cabinet et équipe', ['cabinet', 'users', 'roles']],
    ['Recouvrement', ['scenarios', 'relances', 'regles']],
    ['Documents et envois', ['modeles', 'sms']],
    ['Finances', ['reversements', 'facturation']],
    ['Conformité et IA', ['rgpd', 'ia']],
  ]);
export const technicalGroups = (): SettingGroup[] =>
  arranged(technicalCatalogue(), [
    ['Communication', ['telephonie', 'emails', 'boites', 'courriers', 'smspartner', 'site']],
    ['Services connectés', ['integrations', 'banque', 'bodacc', 'assistant', 'stockage']],
    ['Sécurité et exploitation', ['securite', 'secrets', 'audit', 'maintenance']],
  ]);

const KEY_MISSING = { text: 'Clé à saisir', tone: 'warning' as Tone };
const CONNECTED = { text: 'Connecté', tone: 'success' as Tone };
/**
 * Paramètres techniques › Intégrations et API (05/12/2026): the state of each tool from the keys recorded in Secrets, never
 * from the mockup. `keys` holds the names of the service secrets that are not revoked; no value is read. `letters` is the
 * mode of the server (Paramètres techniques › Courriers): real letters need it in production and the production key; in test, the test
 * key alone is used, whatever else is typed. `chosen` is « Production » chosen in Paramètres › Cabinet: both are required.
 */
export function integrationStates(
  keys: ReadonlySet<string>,
  letters: 'test' | 'production' = 'test',
  chosen = true,
): { states: Record<string, Cell>; active: number; hooks: string } {
  const all = (...names: string[]) => names.every((name) => keys.has(name));
  const mySendingBox: Cell =
    letters === 'production' && !chosen
      ? all('MYSENDINGBOX_TEST_API_KEY')
        ? { text: 'Cabinet en test · aucun courrier réel', tone: 'warning' }
        : { text: 'Cabinet en test · clé de test à saisir', tone: 'warning' }
      : letters === 'production'
        ? all('MYSENDINGBOX_API_KEY')
          ? { text: 'Connecté · production', tone: 'success' }
          : { text: 'Production · clé à saisir', tone: 'warning' }
        : all('MYSENDINGBOX_TEST_API_KEY')
          ? { text: 'Test seulement · aucun courrier réel', tone: 'warning' }
          : { text: 'Serveur en test · clé de test à saisir', tone: 'warning' };
  // La Poste follows only the registered letters posted for real (06/12/2026); its key may be typed beforehand.
  const laPoste: Cell = !all('LAPOSTE_API_KEY')
    ? KEY_MISSING
    : letters === 'production' && chosen
      ? CONNECTED
      : { text: 'Inactif tant que les courriers sont en test', tone: 'neutral' };
  const states: Record<string, Cell> = {
    'Logiciel comptable des créanciers': { text: 'Non connecté', tone: 'neutral' },
    Resend: all('RESEND_API_KEY') ? CONNECTED : KEY_MISSING,
    'OVH MX Plan': all('OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY') ? CONNECTED : KEY_MISSING,
    MySendingBox: mySendingBox,
    'La Poste': laPoste,
    // Without both keys, the files stay on the disk of the server (storage-keys.ts).
    'OVHcloud Object Storage': all('S3_ACCESS_KEY', 'S3_SECRET_KEY') ? CONNECTED : { text: 'Fichiers sur le serveur', tone: 'warning' },
    // Made by Legarec itself since 12/12/2026: code sent by SMS or e-mail, time-stamped and sealed (DECISIONS.md).
    'Signature électronique': { text: 'Intégrée · code à usage unique', tone: 'success' },
    // Read from the browser, from the public registers of the State: no key (DECISIONS.md, 28/11/2026).
    'Données entreprises': { text: 'Registres publics · sans clé', tone: 'success' },
  };
  const active = Object.values(states).filter((cell) => typeof cell === 'object' && cell?.tone === 'success').length;
  return {
    states,
    active,
    hooks: all('RESEND_WEBHOOK_SECRET') ? 'Événements de Resend reçus (envois, rebonds)' : 'Aucun point de terminaison actif',
  };
}
/** The table « Intégrations » with the state of each tool. */
export const withIntegrationStates = (table: SettingTable, keys: ReadonlySet<string>, letters: 'test' | 'production' = 'test', chosen = true): SettingTable => {
  const { states } = integrationStates(keys, letters, chosen);
  return { ...table, rows: table.rows.map((row) => [...row.slice(0, -1), states[String(row[0])] ?? row.at(-1) ?? '']) };
};

/** Identity, account and cheques of the firm: the Director alone, never under a delegation (question 116). */
export const isFirmIdentity = (section: string, field: string) => section === 'cabinet' && (FIRM_IDENTITY_FIELDS as string[]).includes(field);
/** Whether the letters are posted for real (with the server in production): the Director alone, never under a delegation. */
export const isLetterMode = (section: string, field: string) => section === 'cabinet' && field === 'letters';
/** The Director's own fields of « Cabinet ». */
export const isDirectorField = (section: string, field: string) => isFirmIdentity(section, field) || isLetterMode(section, field);
const PHONE = /^(?:\+33|0)\s?[1-9](?:[\s.]?\d{2}){4}$/u;
const GOAL = /^\d{0,9}$/u;
const MAY_BE_EMPTY = ['monthly-goal', 'call-goal'];
/** The address of a 3CX instance: https, a host, nothing after it. */
export const PBX_URL = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{2,5})?\/?$/iu;
/** The hours of Paramètres › Relances, day by day: empty is no contact that day (question 160). */
const HOURS_FIELDS = CONTACT_DAYS.flatMap(([key]) => [`call-${key}`, `send-${key}`]);

/**
 * The monthly budget of the assistant (Paramètres › Assistant IA), « 40 € », « 12.50 € » or « 12,50 € », in millionths of a
 * euro; null when it is not an amount. The same reading for the screen, the simulations and the API.
 */
export function aiBudgetMicro(text: string): number | null {
  const found = /^(\d{1,5})(?:[,.](\d{1,2}))?$/u.exec(text.replace(/[\s\u00a0\u202f€]/gu, ''));
  return found ? Number(found[1]) * 1_000_000 + Number((found[2] ?? '').padEnd(2, '0')) * 10_000 : null;
}

/** « Retour prévu » of the maintenance (13/12/2026): see `maintenanceInstant`, which also reads an instant in ISO 8601. */
export const maintenanceEnd = maintenanceInstant;

/** What cannot be recorded, by field, with the sentence shown beside it. The same rules for the screen, the simulations and the API. */
export function settingProblems(section: Pick<SettingDefinition, 'id' | 'blocks'>, changes: Record<string, string | boolean>): Record<string, string> {
  const problems: Record<string, string> = {};
  const fields = new Map(section.blocks.flatMap((item) => item.fields).map((field) => [field.id, field]));
  for (const [id, next] of Object.entries(changes)) {
    const field = fields.get(id);
    if (!field || field.locked || field.kind === 'value') continue;
    if ((field.kind === 'switch') !== (typeof next === 'boolean')) problems[id] = 'Cette valeur ne convient pas.';
    else if (typeof next === 'boolean') continue;
    else if (field.kind === 'select' && !field.options.includes(next)) problems[id] = 'Choisissez une valeur de la liste.';
    else if (isFirmIdentity(section.id, id)) {
      const parsed = firmIdentity.partial().safeParse({ [id]: next });
      if (!parsed.success) problems[id] = parsed.error.issues[0]?.message ?? 'Cette valeur ne convient pas.';
    } else if (section.id === 'relances' && HOURS_FIELDS.includes(id)) {
      const problem = hoursProblem(next);
      if (problem) problems[id] = problem;
    } else if (section.id === 'ia' && id === 'budget') {
      if (aiBudgetMicro(next) === null) problems[id] = 'Saisissez un montant en euros, par exemple 40.';
    } else if (serviceFieldProblem(section.id, id, next) !== undefined) {
      const problem = serviceFieldProblem(section.id, id, next);
      if (problem) problems[id] = problem;
    } else if (section.id === 'maintenance' && (MAINTENANCE_FIELDS as readonly string[]).includes(id)) {
      // Dates, message (17/12/2026): checked together below, against what is shown.
    } else if (section.id === 'secrets' && id === 'instance') {
      if (next.trim() && !PBX_URL.test(next.trim())) problems[id] = 'Saisissez une adresse en https, par exemple https://votre-cabinet.3cx.fr.';
    } else if (field.kind === 'text' && !next.trim() && !MAY_BE_EMPTY.includes(id)) problems[id] = 'Ce champ ne peut pas être vide.';
    else if (section.id === 'cabinet' && id === 'phone' && !PHONE.test(next)) problems[id] = 'Ce numéro de téléphone n’est pas valide.';
    else if (section.id === 'cabinet' && FIRM_EMAIL_FIELDS.includes(id) && !z.email().max(EMAIL_MAX).safeParse(next.trim()).success)
      problems[id] = 'Cette adresse e-mail n’est pas valide.';
    // The host may be abroad: a number its country's numbering plan knows, or still between brackets.
    else if (section.id === 'cabinet' && id === 'hostPhone' && !/^\[.*\]$/u.test(next.trim()) && !checkedPhone(next.trim()))
      problems[id] = 'Numéro inconnu du plan de numérotation : vérifiez-le, avec l’indicatif pour un numéro à l’étranger (+353 1 234 5678).';
    else if (section.id === 'cabinet' && id === 'hours' && (openingParts(next)?.opens ?? '') >= (openingParts(next)?.closes ?? '~'))
      problems[id] = 'L’heure de fermeture doit suivre l’heure d’ouverture.';
    else if (MAY_BE_EMPTY.includes(id) && !GOAL.test(next)) problems[id] = 'Saisissez un nombre entier.';
  }
  // Mode maintenance (17/12/2026): the dates are read together, the return after the start.
  if (section.id === 'maintenance') {
    const found = maintenanceProblems(maintenanceSettingsOf([...fields.values()]), changes);
    for (const [id, problem] of Object.entries(found)) problems[id] ??= problem;
  }
  // A bucket goes with its region: one without the other leaves the files on the disk, which nobody would notice.
  if (section.id === 'stockage' && !problems.bucket && !problems.region) {
    const now = (id: string) => String(changes[id] ?? fields.get(id)?.value ?? '').trim();
    if (now('bucket') && !now('region')) problems.region = 'Saisissez la région du bucket, par exemple eu-west-par.';
  }
  return problems;
}
