import {
  canAccessBilling,
  smsIdentifier,
  fill,
  handlesAsManager,
  outgoingMessage,
  emailSubjectAsk,
  recipientSearch,
  mailboxSearch,
  ROLE_LABELS,
  smsBody,
  type EmailDraft,
  type EmailThread,
  type MessageTemplate,
  type SmsThread,
  directs,
} from '@legarec/contracts';
import { TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { http, HttpResponse } from 'msw';
import { ACCOUNTS } from '../accounts';
import { done, forbidden, guarded, notFound, readsCases } from '../http';
import { actsOn, caseOfEmail, contactsOf, readable, siretOfCase } from './cases';
import { BILLING_CONTACTS, isBillingDocument, PROSPECT_QUOTES } from './creditNotes';
import { creditorContactList } from './creditors';

/** Lower case, without accents: as `unaccent` and ILIKE in the API. */
const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
/** Each word somewhere in the texts, digits alone as one number, as `wordsOf` of the API. */
const holdsAll = (query: string, texts: (string | null | undefined)[]) => {
  const all = fold(texts.filter(Boolean).join(' '));
  const typed = fold(query);
  return /^[\d\s]+$/.test(typed) ? all.replace(/\s/g, '').includes(typed.replace(/\s/g, '')) : typed.split(/\s+/).every((word) => all.includes(word));
};
import type { Session } from '@legarec/contracts';

type Info = { request: Request; params: Record<string, unknown> };
const mail = (
  item: Partial<EmailThread> &
    Pick<
      EmailThread,
      'id' | 'category' | 'from' | 'subject' | 'body' | 'caseId' | 'debtor' | 'creditor' | 'creditorId' | 'reference' | 'due' | 'time' | 'date'
    >,
): EmailThread => ({
  source: 'EMAIL',
  verified: true,
  recategorized: false,
  unread: false,
  email: 'contact@exemple.example',
  attachment: null,
  archived: false,
  replies: [],
  ai: null,
  ...item,
});
const seedMails = (): EmailThread[] => [
  mail({
    id: 'm1',
    category: 'PAYMENT_PLAN',
    unread: true,
    from: 'Julien Ferrand',
    email: 'j.ferrand@batiplus.example',
    caseId: 'demo',
    debtor: 'Bâtiplus SAS',
    creditor: 'Matériaux Delta',
    creditorId: 'md',
    reference: 'LGR-2026-00142',
    due: 4820000,
    time: '09:42',
    date: 'sam. 21 nov. 2026, 09:42',
    subject: 'Re: Relance – factures F-2026-0712, 0745, 0790',
    body: 'Bonjour Madame Laurent,\n\nSuite à notre échange téléphonique de ce matin, je vous confirme le virement de 18 600 € correspondant à la facture F-2026-0712, au plus tard le 28 novembre.\n\nPour le solde de 29 600 €, nous traversons une période de trésorerie tendue. Serait-il possible de l’étaler sur quatre mensualités à partir de décembre ?\n\nBien cordialement,\nJulien Ferrand\nDirecteur administratif et financier',
    ai: {
      summary:
        'Julien Ferrand confirme le virement de 18 600 € (F-2026-0712) au plus tard le 28/11 et demande d’étaler le solde de 29 600 € sur quatre mensualités dès décembre.',
      facts: [
        { k: 'Dossier rattaché', v: 'Bâtiplus SAS · LGR-2026-00142' },
        { k: 'Promesse', v: '18 600 € le 28/11/2026' },
        { k: 'Demande', v: 'Échéancier 4 × 7 400 € pour 29 600 €' },
      ],
      actions: ['Créer un échéancier', 'Enregistrer la promesse'],
      categoryProposed: true,
      draft:
        'Bonjour Monsieur Ferrand,\n\nMerci pour votre message. Je note votre virement de 18 600 € pour la facture F-2026-0712, attendu au plus tard le 28 novembre.\n\nPour le solde de 29 600 €, je soumets votre demande de quatre mensualités de 7 400 € à Matériaux Delta et reviens vers vous dès sa réponse.\n\nBien cordialement,\nCamille Laurent',
    },
  }),
  mail({
    id: 'm2',
    category: 'DISPUTE',
    unread: true,
    from: 'Sophie Arnaud',
    email: 'compta@ateliermistral.example',
    caseId: 'mistral',
    debtor: 'Atelier Mistral',
    creditor: 'Matériaux Delta',
    creditorId: 'md',
    reference: 'LGR-2026-00170',
    due: 1832000,
    time: '08:15',
    date: 'sam. 21 nov. 2026, 08:15',
    subject: 'Contestation facture F-2026-0874',
    body: 'Bonjour,\n\nNous contestons la facture F-2026-0874 : la livraison du 2 octobre était incomplète (2 palettes manquantes sur 6, voir bon de livraison joint).\n\nNous réglerons la partie livrée dès réception d’un avoir pour le reste.\n\nCordialement,\nSophie Arnaud',
    attachment: 'BL-2026-10-02.pdf',
    ai: {
      summary:
        'Atelier Mistral conteste la facture F-2026-0874 : livraison incomplète (2 palettes sur 6), bon de livraison joint. Paiement de la partie livrée après avoir.',
      facts: [
        { k: 'Dossier rattaché', v: 'Atelier Mistral · LGR-2026-00170' },
        { k: 'Facture contestée', v: 'F-2026-0874 · 18 320 €' },
        { k: 'Pièce', v: 'Bon de livraison (PDF)' },
        { k: 'Point à vérifier', v: 'Quantités livrées auprès de Matériaux Delta' },
      ],
      actions: ['Ouvrir un litige', 'Demander un avoir'],
      categoryProposed: true,
      draft:
        'Bonjour Madame Arnaud,\n\nNous avons bien reçu votre contestation de la facture F-2026-0874 et le bon de livraison. Nous transmettons ces éléments à Matériaux Delta pour vérification des quantités livrées.\n\nLes relances sur cette facture sont suspendues pendant l’examen. Nous revenons vers vous dès la réponse du créancier.\n\nCordialement,\nCamille Laurent',
    },
  }),
  mail({
    id: 'p1',
    source: 'DEBTOR_PORTAL',
    verified: false,
    category: 'PAYMENT',
    unread: true,
    from: 'Bâtiplus SAS',
    caseId: 'demo',
    debtor: 'Bâtiplus SAS',
    creditor: 'Matériaux Delta',
    creditorId: 'md',
    reference: 'LGR-2026-00142',
    due: 4820000,
    time: 'Hier',
    date: 'ven. 20 nov. 2026, 17:20',
    subject: 'Message de l’espace paiement',
    body: 'Vous trouverez ci-joint notre justificatif de virement.',
    attachment: 'justificatif.pdf',
  }),
  mail({
    id: 'm3',
    category: 'PAYMENT',
    from: 'Nordis Logistique',
    email: 'paiements@nordis.example',
    caseId: 'nordis',
    debtor: 'Nordis Logistique',
    creditor: 'Énergies Rhône',
    creditorId: 'er',
    reference: 'LGR-2026-00163',
    due: 2140000,
    time: 'Hier',
    date: 'ven. 20 nov. 2026, 17:03',
    subject: 'Avis de virement – 12 500 €',
    body: 'Bonjour,\n\nVeuillez trouver ci-joint l’avis de virement de 12 500 € émis ce jour, en règlement partiel du dossier LGR-2026-00163.\n\nLe solde de 8 900 € sera réglé le 15 décembre comme convenu.\n\nService comptabilité fournisseurs',
    attachment: 'Avis-virement-20112026.pdf',
    ai: {
      summary: 'Nordis Logistique annonce un virement de 12 500 € (paiement partiel) et le solde de 8 900 € le 15/12.',
      facts: [
        { k: 'Dossier rattaché', v: 'Nordis Logistique · LGR-2026-00163' },
        { k: 'Paiement annoncé', v: '12 500 € le 20/11/2026' },
        { k: 'Promesse', v: '8 900 € le 15/12/2026' },
      ],
      actions: ['Rapprocher le paiement', 'Accuser réception'],
      categoryProposed: true,
      draft:
        'Bonjour,\n\nMerci pour l’avis de virement de 12 500 €. Nous vous confirmerons sa bonne réception dès son rapprochement.\n\nNous notons le règlement du solde de 8 900 € le 15 décembre.\n\nCordialement,\nCamille Laurent',
    },
  }),
  mail({
    id: 'm4',
    category: 'PROMISE',
    unread: true,
    from: 'Nadia Roussel',
    email: 'n.roussel@groupehelio.example',
    caseId: 'helio',
    debtor: 'Groupe Hélio',
    creditor: 'Médiatel',
    creditorId: 'mt',
    reference: 'LGR-2026-00151',
    due: 3675000,
    time: 'Hier',
    date: 'ven. 20 nov. 2026, 11:20',
    subject: 'Re: Relance n°2',
    body: 'Bonjour,\n\nLe règlement de vos deux factures est en cours de validation par notre direction financière. Il devrait partir dans le prochain cycle de paiement, le 30 novembre.\n\nJe reviens vers vous dès confirmation.\n\nNadia Roussel',
    ai: {
      summary: 'Groupe Hélio indique que le règlement est en validation et devrait partir le 30/11.',
      facts: [
        { k: 'Dossier rattaché', v: 'Groupe Hélio · LGR-2026-00151' },
        { k: 'Promesse', v: '36 750 € autour du 30/11/2026' },
        { k: 'Prochaine action', v: 'Rappel le 01/12 si rien n’est reçu' },
      ],
      actions: ['Enregistrer la promesse', 'Programmer un rappel'],
      categoryProposed: true,
      draft:
        'Bonjour Madame Roussel,\n\nMerci pour votre retour. Je note un règlement de 36 750 € prévu pour le 30 novembre.\n\nBien cordialement,\nCamille Laurent',
    },
  }),
  mail({
    id: 'm5',
    category: 'BOUNCE',
    from: 'Mail Delivery System',
    email: 'mailer-daemon@legarec.fr',
    caseId: 'valmont',
    debtor: 'Garage Valmont',
    creditor: 'TransAlp Leasing',
    creditorId: 'tl',
    reference: 'LGR-2026-00098',
    due: 2390000,
    time: '19 nov.',
    date: 'jeu. 19 nov. 2026, 14:51',
    subject: 'Échec de remise : compta@garagevalmont.example',
    body: 'Votre message « Relance n°3 – LGR-2026-00098 » n’a pas pu être remis à compta@garagevalmont.example.\n\nMotif : boîte aux lettres inexistante (550 5.1.1).',
    ai: {
      summary: 'L’adresse compta@garagevalmont.example n’existe plus : la relance n°3 n’a pas été remise.',
      facts: [
        { k: 'Dossier rattaché', v: 'Garage Valmont · LGR-2026-00098' },
        { k: 'Adresse en échec', v: 'compta@garagevalmont.example' },
        { k: 'Proposition', v: 'Chercher une autre adresse ou passer au courrier' },
      ],
      actions: ['Mettre à jour le contact', 'Envoyer par courrier'],
      categoryProposed: false,
      draft: null,
    },
  }),
  mail({
    id: 'm6',
    category: 'PAYMENT',
    from: 'Marc Durand',
    email: 'contact@fromagerie-durand.example',
    caseId: 'durand',
    debtor: 'Fromagerie Durand',
    creditor: 'Énergies Rhône',
    creditorId: 'er',
    reference: 'LGR-2026-00181',
    due: 624000,
    time: '18 nov.',
    date: 'mer. 18 nov. 2026, 10:07',
    subject: 'Question sur la facture F-2026-0902',
    body: 'Bonjour,\n\nPouvez-vous me renvoyer votre RIB ? Je souhaite régler la facture F-2026-0902 cette semaine.\n\nMerci,\nMarc Durand',
    ai: {
      summary: 'Marc Durand demande le RIB pour régler la facture F-2026-0902 cette semaine.',
      facts: [
        { k: 'Dossier rattaché', v: 'Fromagerie Durand · LGR-2026-00181' },
        { k: 'Intention', v: 'Paiement de F-2026-0902 cette semaine' },
        { k: 'Réponse attendue', v: 'Lien vers l’espace paiement (RIB, consignes chèque)' },
      ],
      actions: ['Envoyer le RIB'],
      categoryProposed: true,
      draft:
        'Bonjour Monsieur Durand,\n\nVous trouverez le RIB et les consignes pour les chèques dans votre espace sur paiement.legarec.fr. Indiquez la référence LGR-2026-00181 dans le libellé de votre virement.\n\nMerci et bonne journée,\nCamille Laurent',
    },
  }),
];
const out = (id: string, text: string, meta: string, automatic: string | null = null, failed = false): SmsThread['messages'][number] => ({
  id,
  direction: 'OUT',
  text,
  meta,
  automatic,
  failed,
});
const inc = (id: string, text: string, meta: string): SmsThread['messages'][number] => ({ id, direction: 'IN', text, meta, automatic: null, failed: false });
const seedSms = (): SmsThread[] => [
  {
    id: 's1',
    linked: true,
    stopped: false,
    caseId: 'durand',
    name: 'Fromagerie Durand',
    contact: 'M. Marc Durand',
    phone: '06 12 •• •• 48',
    creditor: 'Énergies Rhône',
    creditorId: 'er',
    due: 624000,
    late: '21 j',
    status: 'REMINDER',
    time: '10:42',
    unread: 2,
    next: 'Aucun : scénario suspendu (réponse reçue)',
    messages: [
      out(
        '1',
        'LEGAREC pour Energies Rhone : 2 factures restent impayees (6 240 EUR). Votre espace : [LIEN ESPACE DEBITEUR]. STOP : répondez STOP',
        'Envoyé le 21/11 à 10:00 · distribué',
        'Relance SMS automatique J+21',
      ),
      inc('2', 'Bonjour, j’ai demandé le RIB par mail mercredi, toujours rien reçu.', '10:38'),
      inc('3', 'Je peux payer cette semaine.', '10:42'),
    ],
    // Question 376: the draft of the assistant may be asked.
    ai: { draft: null, draftable: true },
  },
  {
    id: 's2',
    linked: true,
    stopped: false,
    caseId: 'mercier',
    name: 'Julie Mercier',
    contact: 'Mme Julie Mercier',
    phone: '06 74 •• •• 02',
    creditor: 'Crédit Horizon',
    creditorId: 'ch',
    due: 120000,
    late: '—',
    status: 'PROMISE',
    time: '09:15',
    unread: 1,
    next: 'Rappel d’échéance le 28/11 à 10:00',
    messages: [
      out(
        '1',
        'LEGAREC pour Credit Horizon : votre échéance de 240 EUR est attendue le 01/12. STOP : répondez STOP',
        'Envoyé le 20/11 · distribué',
        'Rappel avant échéance',
      ),
      inc('2', 'Est-ce possible de décaler au 05/12 ? Mon salaire arrive le 4.', '09:15'),
    ],
    // Question 376: a draft of the assistant already written, to apply or ignore.
    ai: {
      draft: 'Bonjour, merci pour votre message. Nous étudions votre demande de report au 05/12 et revenons vers vous rapidement.',
      draftable: false,
    },
  },
  {
    id: 's3',
    linked: true,
    stopped: false,
    caseId: 'helio',
    name: 'Groupe Hélio',
    contact: 'Mme Nadia Roussel',
    phone: '06 33 •• •• 91',
    creditor: 'Médiatel',
    creditorId: 'mt',
    due: 3675000,
    late: '38 j',
    status: 'REMINDER',
    time: 'Hier',
    unread: 0,
    next: 'Relance n°3 le 25/11 à 09:00',
    messages: [
      out(
        '1',
        'LEGAREC pour Mediatel : sauf erreur, 36 750 EUR restent dus. Merci de nous contacter au 01 87 88 02 98. STOP : répondez STOP',
        'Envoyé le 12/11 · distribué',
        'Relance SMS automatique J+30',
      ),
      inc('2', 'Le paiement est en validation, départ prévu le 30/11.', 'Hier 16:20'),
      out('3', 'Merci Madame Roussel, nous notons un règlement le 30/11. Bonne journée.', 'Hier 16:41 · distribué · Camille Laurent'),
    ],
  },
  {
    id: 's4',
    linked: true,
    stopped: true,
    caseId: 'nordis',
    name: 'Nordis Logistique',
    contact: 'Service comptable',
    phone: '06 51 •• •• 77',
    creditor: 'Énergies Rhône',
    creditorId: 'er',
    due: 890000,
    late: '45 j',
    status: 'PROMISE',
    time: '20 nov.',
    unread: 0,
    next: 'Aucun : réponse STOP',
    messages: [
      out(
        '1',
        'LEGAREC : nous confirmons la réception de votre virement de 12 500 EUR. Solde restant : 8 900 EUR au 15/12. Merci.',
        '20/11 · distribué · Camille Laurent',
      ),
      inc('2', 'STOP', '20/11 18:02'),
    ],
  },
  {
    id: 's5',
    linked: true,
    stopped: false,
    caseId: 'valmont',
    name: 'Garage Valmont',
    contact: 'M. Paul Valmont',
    phone: '06 09 •• •• 15',
    creditor: 'TransAlp Leasing',
    creditorId: 'tl',
    due: 2390000,
    late: '97 j',
    status: 'OVERDUE',
    time: '19 nov.',
    unread: 0,
    next: 'Aucun : passage en contentieux en attente',
    messages: [
      out(
        '1',
        'LEGAREC pour TransAlp Leasing : 23 900 EUR restent dus malgre nos rappels. Contact : 01 87 88 02 98. STOP : répondez STOP',
        '19/11 · non distribué : numéro injoignable',
        'Relance SMS automatique J+90',
        true,
      ),
    ],
  },
  {
    id: 'u1',
    linked: false,
    stopped: false,
    caseId: null,
    name: 'Numéro inconnu',
    contact: 'Numéro inconnu',
    phone: '07 58 •• •• 31',
    creditor: 'À rattacher',
    creditorId: null,
    due: null,
    late: '—',
    status: null,
    time: '08:50',
    unread: 1,
    next: '—',
    messages: [inc('1', 'Bonjour, vous avez appelé hier, c’est à quel sujet ?', '08:50')],
  },
];
let mails = seedMails();
let sms = seedSms();
/**
 * « Lever le STOP », as the API: the manager, the Director on a case of their own, and the Developer for the Director on a
 * case he acts on (question 410); a number of no case stays the manager's (whoever acts on its thread).
 */
const liftsStop = (session: Session) => directs(session.role) || handlesAsManager(session);
/** A reason to go beyond the cap of contacts is for the manager or the Director (question 214); the API counts the cap. */
const mayGiveCapReason = (session: Session, reason: string | undefined) => reason === undefined || ['COLLECTION_MANAGER', 'DIRECTOR'].includes(session.role);
/**
 * `failNext`: the next answer is refused by OVH once queued (shown « non envoyée » on the thread, as the API says it later).
 * `refuseNext`: the next message, answer or forward is refused by the API with this code (`NO_MAILBOX`, `NOT_A_CONTACT`…).
 */
export const mailState: { failNext: boolean; sentThisHour: number; refuseNext: string | null; syncedAt: string } = {
  failNext: false,
  sentThisHour: 12,
  refuseNext: null,
  syncedAt: new Date(Date.now() - 60_000).toISOString(),
};
/** For the tests: an e-mail of an unknown address, that quotes an invoice of Bâtiplus; seen by all, as the holder of its mailbox. */
export const unlinkedMail = (more: Partial<EmailThread> = {}) =>
  mails.unshift(
    mail({
      id: 'sans-dossier',
      category: 'OTHER',
      unread: false,
      from: 'Service comptable',
      email: 'compta.externe@exemple.example',
      caseId: '',
      debtor: '',
      creditor: '',
      creditorId: '',
      reference: '',
      due: 0,
      time: '10:12',
      date: 'sam. 21 nov. 2026, 10:12',
      subject: 'Facture F-2026-0712',
      body: 'Bonjour,\n\nPouvez-vous nous renvoyer la facture F-2026-0712 ?',
      ...more,
    }),
  );
/** The status of each code the API refuses a message with. */
const REFUSAL_STATUS: Record<string, number> = { NO_MAILBOX: 409, QUOTA: 429, CONTACT_CAP: 409 };
/** The refusal asked by a test, once. */
const refused = () => {
  const code = mailState.refuseNext;
  if (!code) return null;
  mailState.refuseNext = null;
  return HttpResponse.json({ code }, { status: REFUSAL_STATUS[code] ?? 422 });
};
/** The draft the worker writes for a message whose draft is asked (demonstration and tests). */
/** The draft of an SMS the simulated assistant writes: short, in the basic alphabet of the phones. */
const SMS_DRAFT = 'Bonjour, merci pour votre message. Nous notons votre paiement prévu cette semaine. Bonne journée.';
const LATER_DRAFT = 'Bonjour,\n\nMerci pour votre message, bien reçu. Nous l’étudions et revenons vers vous rapidement au sujet de votre dossier.';
/** For the tests: a message sorted by the assistant, without a draft yet, for which one may be asked. */
export const draftLater = (id: string) => {
  const item = mails.find((entry) => entry.id === id);
  if (item?.ai) item.ai = { ...item.ai, draft: null, draftable: true };
};
export const resetMessages = () => {
  drafts.clear();
  mails = seedMails();
  sms = seedSms();
  mailState.failNext = false;
  mailState.sentThisHour = 12;
  mailState.refuseNext = null;
};
const ids = (session: Session) => new Set([...readable(session).map((item) => item.id), ...(session.role === 'CLAIMS_OFFICER' ? [] : ['mercier'])]);
/** The Director reads every message but only answers on their own cases. */
const mayAnswer = (session: Session, caseId: string | null) => ids(session).has(caseId ?? '') && (session.role !== 'DIRECTOR' || caseId === 'lagarde');

const onMail = (resolve: (item: EmailThread, info: Info, session: Session) => Response | Promise<Response>, answer = false) =>
  guarded<Info>(readsCases, (info, session) => {
    const item = mails.find((entry) => entry.id === info.params.id);
    if (!item) return notFound();
    return !item.caseId || (answer ? mayAnswer(session, item.caseId) : ids(session).has(item.caseId)) ? resolve(item, info, session) : forbidden();
  });
/** As `app.forward_recipients`: the colleagues who read the case of the message, never the Developer nor oneself. */
const forwardTargets = (item: EmailThread, session: Session) =>
  ACCOUNTS.filter((account) => account.userId !== session.userId && account.role !== 'DEVELOPER' && (!item.caseId || ids(account).has(item.caseId))).map(
    (account) => ({ id: account.userId, name: `${account.firstName} ${account.lastName}`, address: account.email }),
  );
const onSms = (resolve: (item: SmsThread, info: Info, session: Session) => Response | Promise<Response>, answer = false) =>
  guarded<Info>(readsCases, (info, session) => {
    const item = sms.find((entry) => entry.id === info.params.id);
    if (!item) return notFound();
    const ok = item.linked ? (answer ? mayAnswer(session, item.caseId) : ids(session).has(item.caseId ?? '')) : session.role === 'COLLECTION_MANAGER';
    return ok ? resolve(item, info, session) : forbidden();
  });

const TEMPLATES: MessageTemplate[] = [
  {
    id: 'echeancier',
    use: 'BOTH',
    audience: 'DEBTOR',
    name: 'Proposition d’échéancier',
    subject: 'Proposition d’échéancier',
    text: 'Bonjour,\n\nComme convenu, nous vous proposons un règlement en plusieurs mensualités. Vous pouvez consulter et signer la proposition dans votre espace paiement.',
  },
  {
    id: 'paiement',
    use: 'REPLY',
    audience: 'DEBTOR',
    name: 'Accusé de réception paiement',
    subject: 'Votre paiement',
    text: 'Bonjour,\n\nNous accusons réception de votre message. Votre paiement est en cours de vérification ; une quittance vous sera remise dès qu’il sera définitif.',
  },
  {
    id: 'contestation',
    use: 'REPLY',
    audience: 'DEBTOR',
    name: 'Réponse à contestation',
    subject: 'Votre contestation',
    text: 'Bonjour,\n\nNous avons bien reçu votre contestation. Elle est examinée avec notre client ; les relances sont suspendues pendant cet examen.',
  },
  {
    id: 'ferme',
    use: 'REPLY',
    audience: 'DEBTOR',
    name: 'Relance ferme',
    subject: 'Votre dossier',
    text: 'Bonjour,\n\nMalgré nos précédents échanges, votre dossier présente toujours un solde impayé. Nous vous remercions de procéder au règlement, par virement ou par chèque, ou de nous proposer un échéancier.',
  },
  {
    id: 'contact',
    use: 'NEW',
    audience: 'DEBTOR',
    name: 'Prise de contact',
    subject: 'Votre dossier',
    text: 'Bonjour,\n\nNous cherchons à vous joindre au sujet de votre dossier. Pouvez-vous nous indiquer un numéro de téléphone et un moment où vous appeler ?',
  },
  {
    id: 'justificatif',
    use: 'NEW',
    audience: 'DEBTOR',
    name: 'Demande de justificatif',
    subject: 'Justificatif de votre paiement',
    text: 'Bonjour,\n\nVous nous avez indiqué avoir réglé. Pouvez-vous nous transmettre le justificatif du paiement (avis de virement ou copie du chèque), avec sa date et son montant ?',
  },
  {
    id: 'point',
    use: 'NEW',
    audience: 'CREDITOR',
    name: 'Point sur les dossiers',
    subject: 'Point sur vos dossiers',
    text: 'Bonjour,\n\nNous vous proposons de faire le point sur les dossiers que vous nous avez confiés. Quel moment vous conviendrait pour en parler ?',
  },
  {
    id: 'piece',
    use: 'NEW',
    audience: 'CREDITOR',
    name: 'Demande de pièce',
    subject: 'Pièce à nous transmettre',
    text: 'Bonjour,\n\nPour poursuivre le recouvrement, nous avons besoin d’une pièce : facture, bon de commande ou bon de livraison signé. Pouvez-vous nous la transmettre ?',
  },
];
const AUTOMATIC = [
  ['au1', 'demo', 'Relance n°2 — relance ferme', 'Aujourd’hui 08:00', 'SENT'],
  ['au2', 'helio', 'Relance n°1 — rappel amiable', 'Aujourd’hui 08:00', 'DELIVERED'],
  ['au3', 'valmont', 'Relance n°1 — rappel amiable', 'Hier 08:00', 'FAILED'],
  ['au4', 'nordis', 'Rappel avant échéance', 'Hier 08:00', 'DELIVERED'],
  ['au5', 'lagarde', 'Rappel avant échéance', '19 nov. 08:00', 'PENDING'],
] as const;
const threadOf = (session: Session, item: EmailThread) => ({
  ...item,
  siret: siretOfCase(readable(session).find((entry) => entry.id === item.caseId)),
  canAct: !item.caseId || mayAnswer(session, item.caseId),
});
const automaticOf = (session: Session) =>
  AUTOMATIC.flatMap(([id, caseId, subject, when, status]) => {
    const item = readable(session).find((entry) => entry.id === caseId);
    return item ? [{ id, caseId, debtor: item.name, creditorId: item.creditorId, creditor: item.creditor, subject, when, status }] : [];
  });
/** « Proposer un objet » in the demonstration: a test switches it off. */
export const subjectAssistant = { on: true };
/** Drafts belong to their author only. */
const drafts = new Map<string, EmailDraft[]>();
const draftsOf = (session: Session) => drafts.get(session.userId) ?? [];

export const messageHandlers = [
  http.post(
    '/api/emails/drafts',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const raw = (await request.json()) as Omit<EmailDraft, 'id' | 'updated' | 'creditor'> & { id?: string; creditorId?: string | null };
      const body = { ...raw, caseId: raw.caseId || null };
      if (body.caseId && !actsOn(session, body.caseId)) return forbidden();
      // Outside a case, the creditor whose contact was picked (07/12/2026); a case is filed with its own.
      if (body.caseId && body.creditorId) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const named = body.creditorId ? creditorContactList().find((item) => item.creditorId === body.creditorId) : undefined;
      if (body.creditorId && !named) return notFound();
      const id = body.id && draftsOf(session).some((item) => item.id === body.id) ? body.id : crypto.randomUUID();
      drafts.set(session.userId, [
        {
          id,
          to: body.to,
          subject: body.subject,
          text: body.text,
          caseId: body.caseId,
          creditor: named ? { id: named.creditorId, name: named.creditor } : null,
          updated: 'à l’instant',
        },
        ...draftsOf(session).filter((item) => item.id !== id),
      ]);
      return HttpResponse.json({ id });
    }),
  ),
  http.delete(
    '/api/emails/drafts/:id',
    guarded<Info>(readsCases, ({ params }, session) => {
      drafts.set(
        session.userId,
        draftsOf(session).filter((item) => item.id !== params.id),
      );
      return done();
    }),
  ),
  http.get(
    '/api/emails',
    guarded(readsCases, (_info, session) => {
      const visible = mails.filter((item) => !item.caseId || ids(session).has(item.caseId));
      return HttpResponse.json({
        sender: {
          name: `${session.firstName} ${session.lastName.toUpperCase()}`,
          address: session.email,
          roleLabel: ROLE_LABELS[session.role],
          phone: '01 87 88 02 98',
          extension: session.extension,
          firmAddress: '[ADRESSE DU CABINET]',
          website: 'www.legarec.fr',
          sentThisHour: mailState.sentThisHour,
          hourlyQuota: 180,
        },
        syncedMinutesAgo: Math.floor((Date.now() - Date.parse(mailState.syncedAt)) / 60_000),
        syncedAt: mailState.syncedAt,
        threads: visible.map((item) => threadOf(session, item)),
        total: session.role === 'CLAIMS_OFFICER' ? visible.length : 128,
        drafts: draftsOf(session).map((item) => {
          const target = item.caseId && actsOn(session, item.caseId) ? readable(session).find((entry) => entry.id === item.caseId) : undefined;
          return { ...item, recipient: target ? { name: target.name, reference: target.reference, siret: siretOfCase(target) } : null };
        }),
        templates: TEMPLATES,
        subjectAi: subjectAssistant.on,
        automatic: automaticOf(session),
        folders: { inbox: 12, drafts: draftsOf(session).length, automatic: session.role === 'CLAIMS_OFFICER' ? 2 : 48 },
        stats: { unread: 12, todo: 4, delay: '3 h 20', automatic: 34 },
      });
    }),
  ),
  // The search of the page (26/12/2026): the whole mailbox, received or sent.
  http.post(
    '/api/emails/search',
    guarded(readsCases, async ({ request }, session) => {
      const parsed = mailboxSearch.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { query } = parsed.data;
      return HttpResponse.json({
        threads: mails
          .filter((item) => ids(session).has(item.caseId))
          .map((item) => threadOf(session, item))
          .filter((item) =>
            holdsAll(query, [
              item.from,
              item.email,
              item.subject,
              item.body,
              item.attachment,
              item.debtor,
              item.creditor,
              item.reference,
              item.siren,
              item.siret,
              ...item.replies.map((reply) => reply.text),
            ]),
          ),
        automatic: automaticOf(session).filter((item) => holdsAll(query, [item.debtor, item.creditor])),
        more: false,
      });
    }),
  ),
  // « Actualiser »: read at once in the demonstration.
  http.post(
    '/api/emails/refresh',
    guarded(readsCases, () => {
      mailState.syncedAt = new Date().toISOString();
      return HttpResponse.json({ queued: true }, { status: 202 });
    }),
  ),
  http.post(
    '/api/emails/messages',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const parsed = outgoingMessage.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { caseId, to, statement, capOverride, documentId, creditorId } = parsed.data;
      if (!mayGiveCapReason(session, capOverride)) return forbidden();
      // A creditor's contact, outside any case (07/12/2026).
      if (creditorId && (caseId || !creditorContactList().some((item) => item.creditorId === creditorId && item.email === to.trim().toLowerCase())))
        return HttpResponse.json({ code: caseId ? 'INVALID' : 'NOT_A_CONTACT' }, { status: 422 });
      // A document of the billing (a quote to a prospect aside: no creditor): outside any case, by those who read the billing, to a contact of its creditor (V3).
      if (documentId) {
        if (caseId || statement) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
        if (!canAccessBilling(session)) return forbidden();
        if (!isBillingDocument(documentId) || PROSPECT_QUOTES.has(documentId)) return notFound();
        if (!BILLING_CONTACTS.some((item) => item.email === to.toLowerCase())) return HttpResponse.json({ code: 'NOT_A_CONTACT' }, { status: 422 });
      }
      if (caseId && !actsOn(session, caseId)) return forbidden();
      // From a case, only to the contacts recorded on it: neither the message nor the statement may reach a third party.
      if (caseId && !contactsOf(caseId).includes(to.toLowerCase())) return HttpResponse.json({ code: 'NOT_A_CONTACT' }, { status: 422 });
      if (statement && !caseId) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      // Outside a case, the API still recognises a debtor's address.
      const target = caseId ?? caseOfEmail(to);
      if (target && !actsOn(session, target)) return forbidden();
      if (mailState.sentThisHour >= 180) return HttpResponse.json({ code: 'QUOTA' }, { status: 429 });
      // As the API: queued at once, never refused by OVH in the request (a refusal of OVH is read later on the thread).
      const refusal = refused();
      if (refusal) return refusal;
      mailState.sentThisHour += 1;
      return done();
    }),
  ),
  http.post(
    '/api/emails/ai-subject',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const parsed = emailSubjectAsk.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (!actsOn(session, parsed.data.caseId)) return forbidden();
      if (!subjectAssistant.on) return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      return HttpResponse.json({ id: crypto.randomUUID() });
    }),
  ),
  http.get(
    '/api/emails/ai-subject/:askId',
    guarded<Info>(readsCases, () => HttpResponse.json({ waiting: false, last: { outcome: 'SUGGESTED', text: 'Suite à notre échange sur votre dossier' } })),
  ),
  http.post(
    '/api/emails/recipients',
    guarded(readsCases, async ({ request }, session) => {
      const parsed = recipientSearch.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const q = parsed.data.query;
      const debtors = readable(session)
        .filter((item) => actsOn(session, item.id))
        .flatMap((item) =>
          contactsOf(item.id)
            .filter((email) => holdsAll(q, [email, item.name, item.reference, item.identifier]))
            .map((email) => ({
              kind: 'DEBTOR' as const,
              email,
              name: null,
              label: item.name,
              caseId: item.id,
              reference: item.reference,
              siret: siretOfCase(item),
              creditorId: item.creditorId,
            })),
        )
        .slice(0, 8);
      const creditors = creditorContactList()
        .filter((item) => holdsAll(q, [item.email, item.name, item.creditor]))
        .slice(0, 8)
        .map((item) => ({
          kind: 'CREDITOR' as const,
          email: item.email,
          name: item.name,
          label: item.creditor,
          caseId: null,
          reference: null,
          creditorId: item.creditorId,
        }));
      const withheld = new Set(
        readable(session)
          .filter((item) => !actsOn(session, item.id))
          .flatMap((item) => contactsOf(item.id).filter((email) => holdsAll(q, [email, item.name, item.reference, item.identifier]))),
      ).size;
      return HttpResponse.json({ items: [...debtors, ...creditors], withheld });
    }),
  ),
  http.post(
    '/api/emails/:id/read',
    onMail((item) => {
      item.unread = false;
      return done();
    }, true),
  ),
  http.put(
    '/api/emails/:id/archive',
    onMail(async (item, { request }) => {
      // As the API: a thread of the space of the debtor is not a conversation, it is neither archived nor sorted.
      if (item.source === 'DEBTOR_PORTAL') return notFound();
      item.archived = ((await request.json()) as { archived: boolean }).archived;
      return done();
    }, true),
  ),
  http.put(
    '/api/emails/:id/category',
    onMail(async (item, { request }) => {
      if (item.source === 'DEBTOR_PORTAL') return notFound();
      item.category = ((await request.json()) as { category: EmailThread['category'] }).category;
      item.recategorized = true;
      return done();
    }, true),
  ),
  http.post(
    '/api/emails/:id/replies',
    onMail(async (item, { request }, session) => {
      const { text, capOverride, statement } = (await request.json()) as { text: string; capOverride?: string; statement?: boolean };
      if (!mayGiveCapReason(session, capOverride)) return forbidden();
      // In the space of the debtor: no e-mail, so neither a statement joined nor a cap of contacts.
      if (item.source === 'DEBTOR_PORTAL' && statement) return HttpResponse.json({ code: 'STATEMENT_UNAVAILABLE' }, { status: 422 });
      if (item.source === 'DEBTOR_PORTAL' && (capOverride || text.length > 5000)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      // Without the access code, without a case: no statement (as the API).
      if (statement && !item.caseId) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const refusal = refused();
      if (refusal) return refusal;
      const failed = mailState.failNext && item.source === 'EMAIL';
      mailState.failNext = false;
      item.replies = [
        ...item.replies.filter((entry) => entry.status === 'SENT'),
        { id: `r${item.replies.length}`, text, status: failed ? 'FAILED' : 'SENT', when: 'à l’instant' },
      ];
      return done();
    }, true),
  ),
  // As the API: asked for a conversation with a case acted on, written by the worker a moment later (here at once).
  http.post(
    '/api/emails/:id/ai-draft',
    onMail((item) => {
      if (item.source !== 'EMAIL') return notFound();
      if (!item.caseId) return HttpResponse.json({ code: 'NO_CASE' }, { status: 422 });
      if (!item.ai?.draftable) return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      item.ai = { ...item.ai, draft: LATER_DRAFT, draftable: false };
      return done();
    }, true),
  ),
  // As the API: what the message quotes, by plain comparison; here the invoices of « demo » alone.
  http.get(
    '/api/emails/:id/cases',
    onMail((item, _info, session) => {
      const found = readable(session).find((entry) => entry.id === 'demo');
      const invoices = ['F-2026-0712', 'F-2026-0745', 'F-2026-0790'].filter((number) => `${item.subject} ${item.body}`.includes(number));
      return HttpResponse.json({
        linkable: !item.caseId && !item.creditorId,
        items:
          found && invoices.length && !item.caseId
            ? [
                {
                  caseId: found.id,
                  debtor: found.name,
                  creditor: found.creditor,
                  reference: found.reference,
                  siret: siretOfCase(found) ?? null,
                  invoices,
                  byReference: false,
                  bySiren: false,
                  byAddress: false,
                },
              ]
            : [],
      });
    }),
  ),
  http.post(
    '/api/emails/:id/link',
    onMail(async (item, { request }, session) => {
      const { caseId } = (await request.json()) as { caseId: string };
      if (item.caseId) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const found = readable(session).find((entry) => entry.id === caseId);
      if (!found || !actsOn(session, caseId)) return notFound();
      Object.assign(item, {
        caseId,
        debtor: found.name,
        creditor: found.creditor,
        creditorId: found.creditorId,
        reference: found.reference,
        siret: siretOfCase(found) ?? null,
        due: found.amount,
      });
      return done();
    }),
  ),
  http.get(
    '/api/emails/:id/forward-recipients',
    onMail((item, _info, session) => (item.source === 'EMAIL' ? HttpResponse.json({ items: forwardTargets(item, session) }) : notFound()), true),
  ),
  http.post(
    '/api/emails/:id/forward',
    onMail(async (item, { request }, session) => {
      if (item.source !== 'EMAIL') return notFound();
      const { to, address } = (await request.json()) as { to?: string; address?: string };
      if ((to === undefined) === (address === undefined)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      if (address !== undefined) {
        // Outside the firm (question 291): never an address of legarec.fr typed by hand, never the debtor's.
        const outside = address.toLowerCase();
        if (outside.endsWith('@legarec.fr')) return HttpResponse.json({ code: 'NOT_OUTSIDE' }, { status: 422 });
        if (mails.some((entry) => entry.caseId && entry.email.toLowerCase() === outside)) return HttpResponse.json({ code: 'DEBTOR_ADDRESS' }, { status: 422 });
      } else if (!forwardTargets(item, session).some((target) => target.id === to)) return HttpResponse.json({ code: 'NOT_A_COLLEAGUE' }, { status: 422 });
      if (mailState.sentThisHour >= 180) return HttpResponse.json({ code: 'QUOTA' }, { status: 429 });
      const refusal = refused();
      if (refusal) return refusal;
      mailState.sentThisHour += 1;
      return done();
    }, true),
  ),
  http.get(
    '/api/sms',
    guarded(readsCases, (_info, session) => {
      const visible = sms.filter((item) => (item.linked ? ids(session).has(item.caseId ?? '') : session.role === 'COLLECTION_MANAGER'));
      return HttpResponse.json({
        threads: visible.map((item) => {
          const canAct = item.linked ? mayAnswer(session, item.caseId) : session.role === 'COLLECTION_MANAGER';
          // As the API: a draft may be asked only by whoever acts on the case, never for a number that answered STOP.
          const ai =
            item.ai && (item.ai.draft !== null || (canAct && !item.stopped)) ? { ...item.ai, draftable: item.ai.draftable && canAct && !item.stopped } : null;
          return { ...item, canAct, ai, canLift: item.stopped && canAct && liftsStop(session) };
        }),
        total: session.role === 'CLAIMS_OFFICER' ? visible.length : 64,
        portalLink: 'paiement.legarec.fr',
        stopNotice: 'STOP : répondez STOP',
        stats: session.role === 'CLAIMS_OFFICER' ? null : { sent: 1284, delivered: 97.2, answerRate: 18, stops: 8, stopRate: 0.6 },
      });
    }),
  ),
  // As the API (30/12/2026): the templates of SMS filled with the case, none when nothing is claimed on it.
  http.get(
    '/api/sms/:id/templates',
    onSms((item, _info, session) => {
      const found = readable(session).find((entry) => entry.id === item.caseId);
      const siren = siretOfCase(found)?.slice(0, 9);
      const values = {
        'debiteur.identifiant': smsIdentifier(siren, found?.reference ?? ''),
        'dossier.gestionnaire': 'Camille Laurent',
        'paiement.lien': 'paiement.legarec.fr',
      };
      const items = TEMPLATE_CATALOGUE.filter((entry) => entry.kind === 'SMS' && entry.id !== 'sms');
      return HttpResponse.json({
        items: item.due ? items.map((entry) => ({ id: entry.id, name: entry.name, text: fill(entry.zones[0]!.text, values).text })) : [],
      });
    }, true),
  ),
  http.post(
    '/api/sms/:id/read',
    onSms((item) => {
      item.unread = 0;
      return done();
    }, true),
  ),
  http.post(
    '/api/sms/:id/messages',
    onSms(async (item, { request }, session) => {
      // As the API: a value left between brackets never leaves.
      const parsed = smsBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['text'] }, { status: 422 });
      const { text, capOverride } = parsed.data;
      if (!mayGiveCapReason(session, capOverride)) return forbidden();
      item.messages = [...item.messages, out(`o${item.messages.length}`, text, `À l’instant · envoi en cours · ${session.firstName} ${session.lastName}`)];
      // Answered: the draft of the assistant is no longer offered.
      item.ai = null;
      return done();
    }, true),
  ),
  // As the API (question 376): asked for a conversation with a case acted on, written by the worker a moment later (here at once).
  http.post(
    '/api/sms/:id/ai-draft',
    onSms((item) => {
      if (!item.caseId) return HttpResponse.json({ code: 'NO_CASE' }, { status: 422 });
      if (item.stopped) return HttpResponse.json({ code: 'STOPPED' }, { status: 409 });
      if (!item.ai?.draftable) return HttpResponse.json({ code: 'AI_OFF' }, { status: 409 });
      item.ai = { draft: SMS_DRAFT, draftable: false };
      return done();
    }, true),
  ),
  http.post(
    '/api/sms/:id/stop-lift',
    onSms((item, _info, session) => {
      if (!liftsStop(session)) return forbidden();
      if (!item.stopped) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      Object.assign(item, { stopped: false, next: item.linked ? 'Selon le scénario' : '—' });
      return done();
    }, true),
  ),
  http.post(
    '/api/sms/:id/link',
    onSms(async (item, { request }, session) => {
      const { caseId } = (await request.json()) as { caseId: string };
      const found = readable(session).find((entry) => entry.id === caseId);
      if (!found) return notFound();
      Object.assign(item, {
        linked: true,
        caseId,
        name: found.name,
        creditor: found.creditor,
        creditorId: found.creditorId,
        due: found.amount,
        late: `${found.daysLate ?? 0} j`,
        status: 'REMINDER',
        next: 'Selon le scénario',
      });
      return done();
    }),
  ),
];
