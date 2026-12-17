import { companyName, emailText, fullName, type CaseDetail } from '@legarec/contracts';
import { startCall } from '@legarec/platform';
import { Badge, Bouton, Chiffre, LienTelephone, MenuActions, Statut, TexteIdentifiants } from '@legarec/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ready } from '../../app/features';
import { EmailLink } from '../../app/EmailLink';
import layout from '@legarec/ui/layout.module.css';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { euros } from './amounts';
import { BodaccScore } from './BodaccCard';
import { addressStates, Checking, EmailCheckButton, mayCheck, UseAnyway, type useEmailCheck } from './EmailCheck';
import css from './CaseHeader.module.css';

/** The panels opened from the header. */
export type HeaderPanel = 'reminder' | 'payment' | 'debtor' | 'link';
/** The name the API gives when no contact person is known. */
const NO_CONTACT = 'Aucun interlocuteur';
/** The colour of the score of risk: « Élevé » as the mockup shows it, « Moyen » in that of a warning, « Faible » plain. */
const RISK_TONE: Record<NonNullable<CaseDetail['risk']>['level'], string | undefined> = { HIGH: layout.danger, MEDIUM: layout.warning, LOW: undefined };

/** « Bâtiplus SAS » → « BS ». */
export const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** « SIRET 512 334 871 00088 » → SIRET, « 512 334 871 00088 »; « Particulier » → Type, « Particulier ». */
const identifierFact = (identifier: string): [string, string] =>
  identifier.startsWith('SIRET ') ? ['SIRET', identifier.slice(6)] : identifier === 'Particulier' ? ['Type', 'Particulier'] : ['SIRET', identifier];

interface CaseHeaderProps {
  data: CaseDetail;
  panel: string | null;
  open: (panel: HeaderPanel) => void;
  writeEmail: (address: string | null) => void;
  checks: ReturnType<typeof useEmailCheck>;
  /** The tabs of the page, at the foot of the card. */
  children: ReactNode;
}

/**
 * The header of the case page (17/12/2026, « Améliorer entête page débiteur »): the name and its status, the actions
 * (« Appeler » first, « Enregistrer un paiement » beside it, the others in « Plus d'actions » under 1024 px), the facts
 * of the case in labelled pairs, the contacts one per line on a phone, and the amounts: Principal + Intérêts + Frais =
 * Total à payer, then Total payé and Reste à payer, always with their cents.
 */
export function CaseHeader({ data, panel, open, writeEmail, checks, children }: CaseHeaderProps) {
  const debtorName = data.isIndividual ? fullName(data.name) : companyName(data.name);
  const officerName = data.officer && fullName(data.officer);
  // No contact person known: the card says nothing rather than « Aucun INTERLOCUTEUR » (11/12/2026).
  const contactName = data.mainContact.name === NO_CONTACT ? '' : fullName(data.mainContact.name);
  const [identifierLabel, identifierValue] = identifierFact(data.identifier);
  const totals = data.totals;
  // The labels of the validated header, in their order; « Modifier le débiteur » goes with them under 1024 px.
  const secondary = [
    { label: 'Proposer un échéancier', href: `/echeanciers?dossier=${data.id}` },
    { label: 'Envoyer une relance', onPress: () => open('reminder') },
    { label: 'Envoyer un lien de paiement', onPress: () => open('link') },
  ];
  return (
    <section aria-label="Débiteur" className={layout.card}>
      <div className={css.head}>
        <div className={css.identity}>
          <span aria-hidden className={layout.initials} data-size="lg">
            {initialsOf(data.name)}
          </span>
          <div className={css.title}>
            <h1 className={layout.ficheTitle}>{debtorName}</h1>
            <Badge label={data.daysLate === null ? data.statusLabel : `${data.statusLabel} · ${data.daysLate} j`} tone={STATUS_TONE[data.status]} />
          </div>
        </div>
        {data.canAct && (
          <div className={css.actions}>
            {/* Every action from 1024 px, in the validated order; under it, « Enregistrer un paiement » and « Appeler » stay, the
                others go into « Plus d'actions » (each button once in the page, so that the keyboard meets it once). */}
            {data.correctable && (
              <span className={css.wide}>
                <Bouton variant="ghost" size="sm" icon="edit" label="Modifier le débiteur" onPress={() => open('debtor')} expanded={panel === 'debtor'} />
              </span>
            )}
            <span className={css.wide}>
              <Bouton variant="secondary" label="Proposer un échéancier" href={`/echeanciers?dossier=${data.id}`} />
            </span>
            <Bouton variant="secondary" label="Enregistrer un paiement" onPress={() => open('payment')} expanded={panel === 'payment'} />
            <span className={css.wide}>
              <Bouton variant="secondary" label="Envoyer une relance" onPress={() => open('reminder')} expanded={panel === 'reminder'} />
            </span>
            <span className={css.wide}>
              <Bouton variant="secondary" label="Envoyer un lien de paiement" onPress={() => open('link')} expanded={panel === 'link'} />
            </span>
            <Bouton label="Appeler" icon="phone" title="Appeler le contact principal via 3CX" onPress={() => startCall(data.mainContact.phone)} />
            <span className={css.narrow}>
              <MenuActions
                label="Plus d’actions"
                items={[...secondary, ...(data.correctable ? [{ label: 'Modifier le débiteur', onPress: () => open('debtor') }] : [])]}
              />
            </span>
          </div>
        )}
        {/* Each fact under its label (17/12/2026): a SIRET or a name is never cut in two. */}
        <dl className={css.facts}>
          <div>
            <dt>Créancier</dt>
            <dd>
              <Link to={`/creanciers/${data.creditorId}`} className={layout.strong}>
                {companyName(data.creditor)}
              </Link>
            </dd>
          </div>
          <div>
            <dt>{identifierLabel}</dt>
            <dd>
              <TexteIdentifiants text={identifierValue} />
            </dd>
          </div>
          <div>
            <dt>Dossier</dt>
            <dd>{data.reference}</dd>
          </div>
          {data.creditorRef && data.creditorRef !== '—' && (
            <div>
              <dt>Réf. créancier</dt>
              <dd>{data.creditorRef}</dd>
            </div>
          )}
          <div>
            <dt>Gestionnaire</dt>
            <dd>{officerName ?? 'à attribuer'}</dd>
          </div>
        </dl>
      </div>
      <div aria-label="Contacts du débiteur" role="group" className={css.contacts} data-contacts>
        <span>
          {contactName && <strong>{contactName}</strong>}{' '}
          <span className={layout.muted}>
            {contactName ? '· ' : ''}
            {[data.mainContact.title, contactName ? 'contact principal' : 'Contact principal non renseigné'].filter(Boolean).join(', ')}
          </span>
        </span>
        <ul className={css.contactList}>
          {data.contacts.map((contact) => (
            <li key={contact.id}>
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
              {/* What Hunter.io said of an address (13/12/2026), said aloud when it arrives. */}
              <span role={contact.kind === 'EMAIL' ? 'status' : undefined} className={layout.inline}>
                {checks.waiting(contact) ? (
                  <Checking />
                ) : (
                  addressStates(contact).map((state) => <Statut key={state.label} label={state.label} tone={state.tone} />)
                )}
              </span>
              {contact.kind === 'EMAIL' && contact.check?.verdict === 'INVALID' && !contact.verified && (
                <span className={layout.muted}>· utilisée quand même</span>
              )}
              {data.canCheckEmails && mayCheck(contact) && !checks.waiting(contact) && (
                <EmailCheckButton caseId={data.id} contact={contact} onAsked={() => checks.asked(contact)} />
              )}
            </li>
          ))}
          {/* Marked as wrong after Resend (question 224) or Hunter.io (13/12/2026): no reminder leaves for it, shown aside. */}
          {data.invalidEmails.map((contact) => (
            <li key={contact.id} className={css.invalid}>
              <span>{emailText(contact.value)}</span>
              <Statut label="Adresse invalide" tone="danger" />
              <span>· {contact.note}</span>
              {contact.cause === 'CHECK' && data.canAct && <UseAnyway caseId={data.id} address={contact} />}
            </li>
          ))}
        </ul>
        <span role="status" className={layout.hidden}>
          {checks.setAside(data)}
        </span>
        <span className={css.note}>Coordonnées synchronisées avec 3CX</span>
      </div>
      <dl className={layout.figures}>
        <div>
          <dt>Total à payer</dt>
          <dd>
            <span className={css.amount}>
              <Chiffre value={euros(totals.total)} />
            </span>
            {/* Principal + Intérêts + Frais = Total à payer (17/12/2026). */}
            <span className={layout.hint}>
              Principal <span className={css.amount}>{euros(totals.principal)}</span> + Intérêts <span className={css.amount}>{euros(totals.interest)}</span> +
              Frais <span className={css.amount}>{euros(totals.fees)}</span>
            </span>
          </dd>
        </div>
        <div>
          <dt>Total payé</dt>
          <dd>
            <span className={css.amount}>
              <Chiffre value={euros(totals.paid)} />
            </span>
          </dd>
        </div>
        <div>
          <dt>Reste à payer</dt>
          <dd>
            <span className={`${css.amount} ${totals.left > 0 ? layout.danger : ''}`}>
              <Chiffre value={euros(totals.left)} />
            </span>
            <span className={layout.hint}>Total à payer − Total payé</span>
          </dd>
        </div>
        <div>
          <dt>Relances envoyées</dt>
          <dd>
            {data.remindersSent} sur {data.remindersTotal}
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
      {children}
    </section>
  );
}
