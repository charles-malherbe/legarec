import { caseLabel, ROLE_LABELS, type NotificationItem, type Role } from '@legarec/contracts';
import { TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../platform/database/database';
import { ago, capitalized, daysAgo, timeOf } from '../../platform/format';
import type { SupportAction } from '../members/members.service';

type Person = { id: string; firstName: string; lastName: string; role: Role } | null;
const name = (person: Person) => (person ? `${person.firstName} ${person.lastName}` : 'Un collaborateur');
/** The SIRET of a company, the number of the case for a person or while the SIRET is missing (30/12/2026). */
const caseMeta = (about: { reference: string; debtorSiret: string | null; debtor: { siren: string | null } }) =>
  caseLabel(about.debtorSiret ?? about.debtor.siren, `Dossier ${about.reference}`);

/** With the role: a name may be changed by its holder. */
const signed = (person: Person) => (person ? `${name(person)} (${ROLE_LABELS[person.role]})` : name(person));

/** Sentences written when they are read: nothing but facts is stored. */
const SUPPORT: Record<SupportAction, (of: string) => string> = {
  RESET_LINK: (of) => `a envoyé un lien de réinitialisation ${of === '' ? 'à votre adresse' : `à ${of}`}`,
  SECOND_FACTOR_REQUIRED: (of) => `a exigé la double authentification ${of === '' ? 'pour votre compte' : `pour ${of}`}`,
  SECOND_FACTOR_RESET: (of) => `a réinitialisé la double authentification ${of === '' ? 'de votre compte' : `de ${of}`}`,
  ACCOUNT_UNLOCKED: (of) => `a débloqué ${of === '' ? 'votre compte' : `le compte de ${of}`}`,
  INVITATION_LINK: (of) => `a tiré un lien d’activation à remettre ${of === '' ? 'pour votre compte' : `à ${of}`}`,
};

type StoredKind = Awaited<ReturnType<Database['tx']['notification']['findMany']>>[number]['kind'];
/** The subject under which a notification is filed and coloured; whatever has none of its own stays with the system (26/12/2026). */
const SUBJECTS: Partial<Record<StoredKind, NotificationItem['kind']>> = {
  PLAN_DECIDED: 'REMINDER',
  PLAN_SIGNED: 'REMINDER',
  PLAN_EXPIRED: 'REMINDER',
  SUPPORT_TICKET: 'MESSAGE',
  SENDING_FAILED: 'MESSAGE',
  EMAIL_BOUNCED: 'MESSAGE',
  EMAIL_COMPLAINED: 'MESSAGE',
  EMAIL_CHECK_INVALID: 'MESSAGE',
  DEBTOR_INSOLVENT: 'LITIGATION',
  CREDITOR_ANSWERED: 'CREDITOR',
};
const SHOWN = 500;
const JOURNAL = { href: '/parametres/techniques/audit', cta: 'Voir le journal' };
const HERE = { href: '/notifications', cta: 'Voir les notifications' };
const TEAM = { href: '/equipe', cta: 'Ouvrir l’équipe' };

@Injectable()
export class NotificationsService {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** The names of the templates the conversion of 15/12/2026 archived, read by whoever reads the templates. */
  private async archivedTemplates(): Promise<string[]> {
    const { tx } = this.database;
    const codes = (await tx.$queryRaw<{ code: string }[]>`SELECT code FROM app.archived_template_codes() AS code`).map((row) => row.code);
    const custom = await tx.customTemplate.findMany({ where: { code: { in: codes } }, select: { code: true, name: true } });
    return codes.map((code) => `« ${TEMPLATE_CATALOGUE.find((item) => item.id === code)?.name ?? custom.find((row) => row.code === code)?.name ?? code} »`);
  }

  async list(shown = SHOWN): Promise<NotificationItem[]> {
    const person = { select: { id: true, firstName: true, lastName: true, role: true } } as const;
    const some = (readAt: null | { not: null }, take: number) =>
      this.database.tx.notification.findMany({
        where: { readAt },
        select: {
          id: true,
          userId: true,
          kind: true,
          action: true,
          createdAt: true,
          readAt: true,
          actor: person,
          target: person,
          ticket: { select: { number: true, subject: true } },
          caseCount: true,
          planDecision: true,
          sendingId: true,
          // Null when this person no longer reads it.
          case: { select: { id: true, reference: true, debtorSiret: true, debtor: { select: { name: true, siren: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take,
      });
    // Those that were read give way: nothing unread is pushed out by them.
    const unread = await some(null, shown);
    const found = [...unread, ...(await some({ not: null }, shown - unread.length))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const now = new Date();
    const archived = found.some((item) => item.kind === 'TEMPLATES_ARCHIVED') ? await this.archivedTemplates() : [];
    return found.map(({ id, userId, kind, action, createdAt, readAt, actor, target, ticket, caseCount, case: about, planDecision, sendingId }) => {
      const day = daysAgo(createdAt, now);
      const self = target?.id === userId;
      const said = (): { text: string; meta: string; href: string; cta: string } => {
        switch (kind) {
          case 'SUPPORT_TICKET':
            return { text: `${signed(actor)} a écrit au support : ${ticket?.subject ?? ''}`, meta: `Demande ${ticket?.number ?? ''}`, ...TEAM };
          case 'PASSWORD_RESET':
            return {
              text: `Le mot de passe ${self ? 'de votre compte' : `de ${signed(target)}`} a été réinitialisé par le lien envoyé à ${self ? 'votre' : 'son'} adresse`,
              meta: 'Sécurité des comptes',
              ...JOURNAL,
            };
          case 'DELEGATION_ENDED':
            return {
              text: `${signed(actor)} a changé le titulaire du rôle Développeur : la délégation technique a pris fin`,
              meta: 'Délégations',
              // The card of the delegations, in the profile of the Director.
              href: '/compte?onglet=profil',
              cta: 'Ouvrir mon compte',
            };
          case 'DEVELOPER_CHANGED':
            return { text: `${signed(actor)} a changé le titulaire du rôle Développeur`, meta: 'Équipe', ...TEAM };
          case 'CASE_ASSIGNED':
            return about
              ? {
                  text: `${signed(actor)} vous a attribué le dossier de ${about.debtor.name}`,
                  meta: caseMeta(about),
                  href: `/debiteurs/${about.id}`,
                  cta: 'Ouvrir le dossier',
                }
              : {
                  text: `${signed(actor)} vous a attribué ${caseCount === 1 ? 'un dossier' : `${caseCount} dossiers`}`,
                  meta: 'Attribution',
                  href: '/debiteurs',
                  cta: 'Voir les dossiers',
                };
          case 'PLAN_DECIDED': {
            const refused = planDecision === 'REFUSED';
            return {
              text: `${signed(actor)} a ${refused ? 'refusé' : 'validé'} l’échéancier ${about ? `de ${about.debtor.name}` : 'que vous avez proposé'}`,
              meta: about ? caseMeta(about) : 'Échéanciers',
              href: '/echeanciers',
              cta: 'Voir les échéanciers',
            };
          }
          case 'AI_BUDGET':
            return {
              text: 'Assistant IA : 80 % du budget du mois est dépensé. Au-delà du budget, les fonctions passent en pause jusqu’au mois suivant.',
              meta: 'Assistant IA',
              href: '/parametres/ia',
              cta: 'Voir le budget',
            };
          case 'DEBTOR_BLOCKED':
            return about
              ? {
                  text: `Accès de ${about.debtor.name} au portail de paiement bloqué après dix codes faux : régénérez le code pour le débloquer`,
                  meta: caseMeta(about),
                  href: `/debiteurs/${about.id}`,
                  cta: 'Ouvrir le dossier',
                }
              : { text: 'Accès d’un débiteur au portail de paiement bloqué après dix codes faux', meta: 'Accès débiteur', ...HERE };
          case 'DEBTOR_INSOLVENT':
            return about
              ? {
                  text: `${about.debtor.name} fait l’objet d’une procédure collective publiée au BODACC : les envois du dossier sont suspendus. Déclarer la créance au mandataire judiciaire dans les 2 mois de la publication au BODACC`,
                  meta: caseMeta(about),
                  href: `/debiteurs/${about.id}`,
                  cta: 'Ouvrir le dossier',
                }
              : { text: 'Un débiteur fait l’objet d’une procédure collective publiée au BODACC', meta: 'Veille BODACC', ...HERE };
          case 'SENDING_FAILED':
            return about
              ? {
                  text: `La relance par e-mail de ${about.debtor.name} n’est pas partie`,
                  meta: caseMeta(about),
                  href: `/debiteurs/${about.id}`,
                  cta: 'Ouvrir le dossier',
                }
              : sendingId
                ? { text: 'Une relance par e-mail n’est pas partie', meta: 'Relances', ...HERE }
                : // Beyond five in an hour, the cases are no longer named one by one.
                  {
                    text: 'D’autres relances par e-mail ne sont pas parties : l’historique de chaque dossier le dit',
                    meta: 'Relances',
                    href: '/debiteurs',
                    cta: 'Voir les dossiers',
                  };
          case 'EMAIL_BOUNCED':
          case 'EMAIL_COMPLAINED': {
            const complaint = kind === 'EMAIL_COMPLAINED';
            if (about)
              return {
                text: complaint
                  ? `${about.debtor.name} a signalé la relance par e-mail comme indésirable : son adresse est marquée invalide`
                  : `La relance par e-mail de ${about.debtor.name} n’a pas été distribuée : son adresse est marquée invalide`,
                meta: caseMeta(about),
                href: `/debiteurs/${about.id}`,
                cta: 'Ouvrir le dossier',
              };
            return caseCount
              ? {
                  text: complaint ? 'Une relance par e-mail a été signalée comme indésirable' : 'Une relance par e-mail n’a pas été distribuée',
                  meta: 'Relances',
                  ...HERE,
                }
              : // Beyond five in an hour, the cases are no longer named one by one.
                {
                  text: 'D’autres adresses e-mail ont été marquées invalides après un rebond ou un signalement : l’historique de chaque dossier le dit',
                  meta: 'Relances',
                  href: '/debiteurs',
                  cta: 'Voir les dossiers',
                };
          }
          // Hunter.io, removed on 19/12/2026: what had been told before stays readable until it is purged.
          case 'EMAIL_CHECK_INVALID':
            if (about)
              return {
                text: `L’adresse e-mail de ${about.debtor.name} n’existe pas selon Hunter.io : elle est écartée des envois automatiques`,
                meta: caseMeta(about),
                href: `/debiteurs/${about.id}`,
                cta: 'Ouvrir le dossier',
              };
            return caseCount
              ? { text: 'Une adresse e-mail a été écartée des envois automatiques après sa vérification', meta: 'Vérification des e-mails', ...HERE }
              : // Beyond five in an hour, the cases are no longer named one by one.
                {
                  text: 'D’autres adresses e-mail ont été écartées après leur vérification par Hunter.io : l’historique de chaque dossier le dit',
                  meta: 'Vérification des e-mails',
                  href: '/debiteurs',
                  cta: 'Voir les dossiers',
                };
          // The end of Handlebars (15/12/2026): the versions with a condition or a loop, archived; the catalogue in service again.
          case 'TEMPLATES_ARCHIVED':
            return {
              text: `Modèles : ${archived.length > 1 ? 'ces versions contenaient' : 'cette version contenait'} des conditions ou des boucles et ${archived.length > 1 ? 'ont été archivées' : 'a été archivée'} lors du passage au texte à champs (${archived.join(', ') || `${caseCount ?? 0} modèle${(caseCount ?? 0) > 1 ? 's' : ''}`}). La version du catalogue est de nouveau en service : réécrivez vos modifications dans Paramètres › Modèles.`,
              meta: 'Modèles',
              href: '/parametres/modeles',
              cta: 'Ouvrir les modèles',
            };
          case 'BANK_CONSENT_ENDING':
            return {
              text: 'Trésorerie : l’accord donné à la banque pour lire le compte dédié prend fin dans moins de dix jours. Déconnectez puis reconnectez la banque pour le renouveler.',
              meta: 'Trésorerie',
              href: '/comptabilite?onglet=banque',
              cta: 'Ouvrir la banque',
            };
          case 'BANK_FEED_FAILED':
            return {
              text: 'Trésorerie : la lecture du compte dédié a échoué, ou la banque demande de redonner l’accord. Les virements ne sont plus lus tant que ce n’est pas réglé : ouvrez la banque, reconnectez-la si besoin, ou importez le relevé.',
              meta: 'Trésorerie',
              href: '/comptabilite?onglet=banque',
              cta: 'Ouvrir la banque',
            };
          case 'EMAIL_CHECKS_EXHAUSTED':
            return {
              text: 'Vérification des e-mails : Hunter.io dit que les crédits du mois sont épuisés.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'FILES_SWEEP':
            return {
              text: 'Stockage des documents : le balayage de la nuit a trouvé des fichiers sans ligne en base, ou s’est arrêté. Le journal du worker (« orphan-files ») donne les nombres.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'ANTIVIRUS_DOWN':
            return {
              text: 'Antivirus : ClamAV ne répond plus. Les fichiers reçus attendent leur analyse et restent illisibles jusqu’à son retour.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'ACCOUNT_EMAIL_FAILED':
            return {
              text: 'E-mails de compte : au moins un e-mail (invitation, lien de réinitialisation, alerte de sécurité…) n’est pas parti par Resend. La personne doit le redemander ; la file des tâches garde le code de l’échec.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'CONTACT_EMAIL_FAILED':
            return {
              text: 'Site vitrine : un message du formulaire de contact n’est pas parti par Resend. Il est gardé 30 jours et repart de lui-même chaque heure : vérifiez la clé de Resend, le mode des e-mails automatiques et l’adresse de réception (Paramètres techniques).',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'RESEND_HOOK_REFUSED':
            return {
              text: 'Webhooks Resend : plus de 10 événements refusés en une heure, signature invalide. Vérifiez que le secret RESEND_WEBHOOK_SECRET du coffre est celui du webhook chez Resend.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'RESEND_HOOK_BUSY':
            return {
              text: 'Webhooks Resend : plus de 10 envois refusés en une heure pour excès de débit (plus de 600 par minute depuis un même réseau). Resend les renvoie plus tard.',
              meta: 'Exploitation',
              ...HERE,
            };
          case 'DEBTOR_ACCESS_ALERT':
            return {
              text: 'Accès débiteur : plus de 200 codes faux en une heure. Les adresses en cause sont suspendues 15 minutes.',
              meta: 'Sécurité de l’accès débiteur',
              ...JOURNAL,
            };
          // Signed by its debtor in its space (question 449).
          case 'PLAN_SIGNED':
            return {
              text: about ? `${about.debtor.name} a signé l’échéancier proposé` : 'Un débiteur a signé l’échéancier proposé',
              meta: about ? caseMeta(about) : 'Échéanciers',
              href: '/echeanciers',
              cta: 'Voir les échéanciers',
            };
          // Proposed and not signed within the days of Paramètres › Règles et validations (17/12/2026).
          case 'PLAN_EXPIRED':
            return {
              text: about
                ? `L’échéancier proposé à ${about.debtor.name} a expiré sans signature ; les relances reprennent`
                : 'Un échéancier proposé a expiré sans signature',
              meta: about ? caseMeta(about) : 'Échéanciers',
              href: '/echeanciers?onglet=clos',
              cta: 'Voir les échéanciers',
            };
          // The answer of a creditor to a request of the firm (« Demandes », 07/12/2026); what it says is read on the case.
          case 'CREDITOR_ANSWERED':
            return about
              ? {
                  text: `${signed(actor)} a répondu à la demande du cabinet sur le dossier de ${about.debtor.name}`,
                  meta: caseMeta(about),
                  href: `/debiteurs/${about.id}`,
                  cta: 'Ouvrir le dossier',
                }
              : { text: 'Un créancier a répondu à une demande du cabinet', meta: 'Demandes au créancier', ...HERE };
          case 'SUBSTITUTE_NOTICE':
            return { text: `Absence de ${signed(target)} : ses dossiers ont reçu une nouveauté`, meta: 'Remplacement', ...HERE };
          default:
            return { text: `${signed(actor)} ${SUPPORT[action!](self ? '' : name(target))}`, meta: 'Support des comptes', ...JOURNAL };
        }
      };
      return {
        id,
        kind: SUBJECTS[kind] ?? 'SYSTEM',
        unread: readAt === null,
        day,
        time: day === 'EARLIER' ? capitalized(ago(createdAt, now)) : timeOf(createdAt),
        ...said(),
      };
    });
  }
}
