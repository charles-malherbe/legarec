import { companyName, emailText, fullName, type CaseDetail } from '@legarec/contracts';
import { startCall, type CallCase } from '@legarec/platform';
import {
  AffichageCompact,
  Carte,
  Faits,
  LigneChiffres,
  Badge,
  Bouton,
  Icone,
  LienTelephone,
  MenuActions,
  Statut,
  Identifiant,
  TexteIdentifiants,
  lignesEgales,
} from '@legarec/ui';
import { use, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ready } from '../../app/features';
import { EmailLink } from '../../app/EmailLink';
import layout from '@legarec/ui/layout.module.css';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { BodaccScore } from './BodaccCard';
import { AddContact } from './ContactsTab';
import { UseAnyway } from './UseAnyway';
import { canHold } from './CaseHold';
import css from './CaseHeader.module.css';

/** The panels opened from the header. */
export type HeaderPanel = 'reminder' | 'payment' | 'debtor' | 'link' | 'hold' | 'plan';
/** The colour of the score of risk: « Élevé » as the mockup shows it, « Moyen » in that of a warning, « Faible » plain. */
const RISK_TONE: Record<NonNullable<CaseDetail['risk']>['level'], string | undefined> = { HIGH: layout.danger, MEDIUM: layout.warning, LOW: undefined };

/** « Bâtiplus SAS » → « BS ». */
/** The case a call is placed from: the desktop application follows the call and notes its result on it. */
export const callCase = (data: CaseDetail): CallCase => ({
  caseId: data.id,
  name: data.mainContact.name || data.name,
  company: data.name,
  reference: data.reference,
  siret: data.identifier,
  creditor: data.creditor,
});
export const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** « SIRET 512 334 871 00088 », or « Particulier ». */
const identifierText = (identifier: string): string => (identifier === 'Particulier' || identifier.startsWith('SIRET ') ? identifier : `SIRET ${identifier}`);

interface CaseHeaderProps {
  data: CaseDetail;
  panel: string | null;
  open: (panel: HeaderPanel) => void;
  /** The tabs of the page, under the figures. */
  children: ReactNode;
}

/**
 * The header of the case page (17/12/2026, « Améliorer entête page débiteur »): the name and its status, the actions
 * (« Appeler » first, « Enregistrer un paiement » beside it, the others in « Plus d'actions » under 1680 px), the facts
 * of the case in labelled pairs, then its figures. Since the redesign (20/12/2026) it lies on the page itself, with no card
 * around it: the amounts are in the tab « Factures » since the card « Montants du dossier » was removed (20/12/2026), the contacts are in « Contacts »
 * (`DebtorContacts`).
 */
/** « Scénario : 2 étapes sur 4 · prochaine : Relance n°3 », or why there is none. */
const scenarioText = (steps: CaseDetail['scenario']) => {
  if (steps.length === 0) return 'Aucun scénario de relance';
  const done = steps.filter((step) => step.state === 'DONE').length;
  const next = steps.find((step) => step.state === 'NEXT');
  if (!next) return `Scénario terminé : ${done} étape${done > 1 ? 's' : ''} sur ${steps.length}`;
  return `Scénario : ${done} étape${done > 1 ? 's' : ''} sur ${steps.length} · prochaine : ${next.label}`;
};

export function CaseHeader({ data, panel, open, children }: CaseHeaderProps) {
  const debtorName = data.isIndividual ? fullName(data.name) : companyName(data.name);
  const officerName = data.officer && fullName(data.officer);
  const identifier = identifierText(data.identifier);
  const isCompanyNumber = /\d{14}|\d{9}/u.test(identifier.replace(/\s/gu, ''));
  // The labels of the validated header, in their order; « Modifier le débiteur » goes with them under 1680 px.
  const secondary = [
    // In a window over the debtor (21/12/2026), no longer the page Échéanciers.
    { label: 'Proposer un échéancier', onPress: () => open('plan') },
    { label: 'Envoyer une relance', onPress: () => open('reminder') },
    { label: 'Envoyer un lien de paiement', onPress: () => open('link') },
  ];
  // « Rédiger un courrier » left the head (30/12/2026), beside « Envoyer une relance »: « Nouveau courrier » of the tab
  // « Documents » opens the same page.
  const hold = canHold(data) ? [{ label: 'Suspendre à la demande du créancier', onPress: () => open('hold') }] : [];
  // In the application, `CaseSituation` says them beside the section read.
  const compact = use(AffichageCompact);
  return (
    <section aria-label="Débiteur" className={layout.record}>
      <div className={layout.recordHead}>
        <span aria-hidden className={layout.initials} data-size="lg">
          {initialsOf(data.name)}
        </span>
        <h1>{debtorName}</h1>
        <p className={layout.recordSub}>
          <Badge label={data.daysLate === null ? data.statusLabel : `${data.statusLabel} · ${data.daysLate} j`} tone={STATUS_TONE[data.status]} />
          {/* The SIRET alone; the number of the case for a person, or while the SIRET is missing (30/12/2026). */}
          <span className={layout.piece}>
            <TexteIdentifiants text={identifier} />
          </span>
          {!isCompanyNumber && <span className={layout.piece}>Dossier {data.reference}</span>}
        </p>
        {data.canAct && (
          <div className={layout.recordActions}>
            {/* Every action from 1680 px, in the validated order; under it, « Enregistrer un paiement » and « Appeler » stay, the
                others go into « Plus d'actions » (each button once in the page, so that the keyboard meets it once). */}
            {data.correctable && (
              <span className={css.wide}>
                <Bouton variant="ghost" size="sm" icon="edit" label="Modifier le débiteur" onPress={() => open('debtor')} expanded={panel === 'debtor'} />
              </span>
            )}
            <span className={css.wide}>
              <Bouton variant="secondary" label="Proposer un échéancier" onPress={() => open('plan')} expanded={panel === 'plan'} />
            </span>
            <Bouton variant="secondary" label="Enregistrer un paiement" onPress={() => open('payment')} expanded={panel === 'payment'} />
            <span className={css.wide}>
              <Bouton variant="secondary" label="Envoyer une relance" onPress={() => open('reminder')} expanded={panel === 'reminder'} />
            </span>
            <span className={css.wide}>
              <Bouton variant="secondary" label="Envoyer un lien de paiement" onPress={() => open('link')} expanded={panel === 'link'} />
            </span>
            <Bouton
              label="Appeler"
              icon="phone"
              title="Appeler le contact principal via 3CX"
              onPress={() => startCall(data.mainContact.phone, callCase(data))}
            />
            {hold.length > 0 && (
              <span className={css.wide}>
                <MenuActions label="Autres actions" items={hold} />
              </span>
            )}
            <span className={css.narrow}>
              <MenuActions
                label="Plus d’actions"
                items={[...secondary, ...(data.correctable ? [{ label: 'Modifier le débiteur', onPress: () => open('debtor') }] : []), ...hold]}
              />
            </span>
          </div>
        )}
        {!compact && (
          /* Each fact under its label (17/12/2026); the number of the case and the SIRET are the subtitle (24/12/2026). */
          <dl className={layout.recordFacts}>
            <div>
              <dt>Créancier</dt>
              <dd>
                <Link to={`/creanciers/${data.creditorId}`} className={layout.strong}>
                  {companyName(data.creditor)}
                </Link>
              </dd>
            </div>
            {data.creditorRef && data.creditorRef !== '—' && (
              <div>
                <dt>Réf. créancier</dt>
                <dd>
                  <Identifiant value={data.creditorRef} />
                </dd>
              </div>
            )}
            <div>
              <dt>Gestionnaire</dt>
              <dd>{officerName ?? 'à attribuer'}</dd>
            </div>
          </dl>
        )}
      </div>
      {!compact && (
        <LigneChiffres label="Chiffres du dossier" cards>
          <dl className={layout.figures}>
            <div>
              <dt>Relances envoyées</dt>
              {/* What left, then where the scenario stands (20/12/2026): never « 2 sur 0 » when the case follows no scenario. */}
              <dd>
                <span>{data.remindersSent}</span>
                <span className={layout.hint}>{scenarioText(data.scenario)}</span>
              </dd>
            </div>
            {data.risk && (
              <div>
                <dt>Score de risque</dt>
                <dd>
                  <span className={RISK_TONE[data.risk.level]}>{data.risk.label}</span>
                  <span className={layout.hint}>{data.risk.reason}. Indicatif, aucune décision automatique</span>
                </dd>
              </div>
            )}
            {/* The score of the debtor drawn from the BODACC (17/12/2026), or why there is none. */}
            <div>
              <dt>Score BODACC</dt>
              <dd>
                <BodaccScore bodacc={data.bodacc} />
              </dd>
            </div>
            <div>
              <dt>Prochaine action</dt>
              <dd>
                {data.nextAction}
                {data.nextDate !== '—' && <span className={layout.hint}>{data.nextDate}</span>}
              </dd>
            </div>
          </dl>
        </LigneChiffres>
      )}
      {children}
    </section>
  );
}

/** What the head of the web page says under the name, in one card beside the sections of the application (27/12/2026). */
export function CaseSituation({ data }: { data: CaseDetail }) {
  const lines: [string, ReactNode, string?][] = [
    ['Prochaine action', data.nextAction, data.nextDate === '—' ? undefined : data.nextDate],
    ['Relances envoyées', data.remindersSent, scenarioText(data.scenario)],
    ...(data.risk
      ? [
          [
            'Score de risque',
            <span key="risk" className={RISK_TONE[data.risk.level]}>
              {data.risk.label}
            </span>,
            `${data.risk.reason}. Indicatif, aucune décision automatique`,
          ] as [string, ReactNode, string],
        ]
      : []),
    ['Score BODACC', <BodaccScore key="bodacc" bodacc={data.bodacc} />],
  ];
  return (
    <Carte title="Où en est le dossier">
      <div className={layout.stack}>
        <dl className={css.situation}>
          {lines.map(([label, value, hint]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              {hint && <dd className={layout.hint}>{hint}</dd>}
            </div>
          ))}
        </dl>
        <Faits
          items={[
            [
              'Créancier',
              <Link key="creditor" to={`/creanciers/${data.creditorId}`} className={layout.link}>
                {companyName(data.creditor)}
              </Link>,
            ],
            !!data.creditorRef && data.creditorRef !== '—' && ['Réf. créancier', <Identifiant key="reference" value={data.creditorRef} />],
            ['Gestionnaire', data.officer ? fullName(data.officer) : 'à attribuer'],
          ]}
        />
      </div>
    </Carte>
  );
}

/** How many phones, and how many e-mails, the card « Contacts » shows (02/01/2027); the others are in the tab of that name. */
const SHOWN_CONTACTS = 2;
/** The default contact first, then the verified ones, each in the order of the case. */
const best = (kind: 'PHONE' | 'EMAIL', contacts: CaseDetail['contacts']) =>
  contacts
    .filter((contact) => contact.kind === kind)
    .sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.verified) - Number(a.verified))
    .slice(0, SHOWN_CONTACTS);

/**
 * The phones and addresses of the debtor to use first, with their check, in the card « Contacts »: two phones, then two
 * e-mails, each behind its icon (20/12/2026); an address set aside only takes a place left free. « Voir tous les
 * contacts » opens the tab that lists the others.
 */
export function DebtorContacts({ data, writeEmail, onAll }: { data: CaseDetail; writeEmail: (address: string | null) => void; onAll: () => void }) {
  const phones = best('PHONE', data.contacts);
  const emails = best('EMAIL', data.contacts);
  const invalid = data.invalidEmails.slice(0, SHOWN_CONTACTS - emails.length);
  const total = data.contacts.length + data.invalidEmails.length;
  const [adding, setAdding] = useState(false);
  const line = (contact: CaseDetail['contacts'][number]) => (
    <li key={contact.id}>
      <span aria-hidden className={css.contactIcon}>
        <Icone icon={contact.kind === 'PHONE' ? 'phone' : 'mail'} size={14} />
      </span>
      <span className={css.contactValue}>
        {contact.kind === 'PHONE' ? (
          <LienTelephone number={contact.value} className={layout.link} />
        ) : data.canAct && ready('emails') ? (
          <Bouton
            variant="link"
            size="sm"
            label={emailText(contact.value)}
            ariaLabel={`Écrire à ${emailText(contact.value)}`}
            onPress={() => writeEmail(contact.value)}
          />
        ) : (
          <EmailLink address={contact.value} className={layout.link} />
        )}
        <Statut label={contact.verified ? 'Vérifié' : 'Non vérifié'} tone={contact.verified ? 'success' : 'warning'} />
      </span>
    </li>
  );
  return (
    <div aria-label="Contacts du débiteur" role="group" className={css.contacts}>
      {phones.length > 0 && (
        <div className={css.contactGroup}>
          <span className={css.contactKind}>Téléphones</span>
          <ul ref={lignesEgales} className={css.contactList}>
            {phones.map(line)}
          </ul>
        </div>
      )}
      {(emails.length > 0 || invalid.length > 0) && (
        <div className={css.contactGroup}>
          <span className={css.contactKind}>E-mails</span>
          <ul ref={lignesEgales} className={css.contactList}>
            {emails.map(line)}
            {/* Marked as wrong after Resend (question 224), or by Hunter.io before it was removed (19/12/2026): no reminder leaves for it, shown aside. */}
            {invalid.map((contact) => (
              <li key={contact.id} className={css.invalid}>
                <span aria-hidden className={css.contactIcon}>
                  <Icone icon="mail" size={14} />
                </span>
                <span className={css.contactValue}>
                  <span className={css.struck}>{emailText(contact.value)}</span>
                  <Statut label="Adresse invalide" tone="danger" />
                  <span>{contact.note.replace(/^./u, (first) => first.toUpperCase())}</span>
                  {contact.cause === 'CHECK' && data.canAct && <UseAnyway caseId={data.id} address={contact} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Without an address, no reminder leaves by e-mail: the card asks for one (request of the user, 02/01/2027). */}
      {emails.length === 0 && data.canAct && (
        <div className={css.contactGroup}>
          <span className={css.note}>
            {invalid.length > 0 ? 'Aucune adresse e-mail valide' : 'Aucune adresse e-mail'} : les relances par e-mail ne peuvent pas partir.
          </span>
          <div>
            <Bouton variant="secondary" size="sm" icon="mail" label="Ajouter une adresse e-mail" haspopup="dialog" onPress={() => setAdding(true)} />
          </div>
        </div>
      )}
      {adding && <AddContact data={data} onClose={() => setAdding(false)} />}
      {total > phones.length + emails.length + invalid.length && (
        <div>
          <Bouton variant="link" size="sm" label={`Voir tous les contacts (${total})`} onPress={onAll} />
        </div>
      )}
      <span className={css.note}>Coordonnées synchronisées avec 3CX</span>
    </div>
  );
}
