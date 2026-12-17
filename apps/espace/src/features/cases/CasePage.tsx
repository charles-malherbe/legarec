import { addressParts, caseDetail, companyName, emailText, formatCents, formatDate, fullName, softCapitals, type CaseDetail } from '@legarec/contracts';
import { startCall } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Chiffre,
  EtatListe,
  LienTelephone,
  Onglets,
  Pagination,
  Statut,
  SuggestionIA,
  Tableau,
  TexteIdentifiants,
  useToast,
} from '@legarec/ui';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useApi, useChange } from '../../app/data';
import { ready, soon } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { ApiError } from '../../app/api';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import { AccessDenied } from '../error/ErrorPage';
import { AccessCodeCard } from './AccessCodeCard';
import { BodaccCard, BodaccScore } from './BodaccCard';
import { ALL_COMMENTS, CaseComments, commentCount, commentsByInvoice, useCaseComments } from './CaseComments';
import { CaseDocumentsTab } from './CaseDocumentsTab';
import { CaseMessage } from './CaseMessage';
import { CaseNote } from './CaseNote';
import { CreditorRequest, CreditorRequests } from './CreditorRequest';
import { DebtorCorrection } from './DebtorCorrection';
import { DisputeLift } from './DisputeLift';
import { addressStates, Checking, EmailCheckButton, mayCheck, UseAnyway, useEmailCheck } from './EmailCheck';
import { ExchangesCard } from './ExchangesCard';
import { GdprCard } from './GdprCard';
import { InsolvencyAlert } from './InsolvencyAlert';
import { PaymentLinkForm } from './PaymentLinkForm';
import { PaymentForm, PaymentsCard } from './Payments';
import { AddressCheck, RegisterCard } from './RegisterCard';
import { ReminderForm } from './ReminderForm';
import { EmailLink } from '../../app/EmailLink';

type Tab = 'overview' | 'invoices' | 'history' | 'exchanges' | 'documents' | 'comments';
/** The name the API gives when no contact person is known. */
const NO_CONTACT = 'Aucun interlocuteur';
/** The sections in the address: `/debiteurs/<id>?onglet=factures`. */
/** Actions shown on the overview; the tab « Historique » lists them all, page by page. */
const OVERVIEW_HISTORY = 5;
const SLUGS: Record<Tab, string> = {
  overview: 'vue-d-ensemble',
  invoices: 'factures',
  history: 'historique',
  exchanges: 'echanges',
  documents: 'documents',
  comments: 'commentaires',
};
/** The colour of the score of risk: « Élevé » as the mockup shows it, « Moyen » in that of a warning, « Faible » plain. */
const RISK_TONE: Record<NonNullable<CaseDetail['risk']>['level'], string | undefined> = { HIGH: layout.danger, MEDIUM: layout.warning, LOW: undefined };

/** « Bâtiplus SAS » → « BS ». */
const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
/** A label of the history: a person's name (« Camille Laurent » → « Camille LAURENT »), else as written (« automatique »). */
const actorText = (label: string) => (/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(label.trim()) ? fullName(label) : label);

export function CasePage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const { data, isPending, error, refetch } = useApi(caseDetail, `/cases/${id}`);
  if (isPending)
    return (
      <div className={layout.card}>
        <EtatListe kind="loading" />
      </div>
    );
  // A case of someone else is refused, an unknown one is not found (question 141). The Developer reads no case at all.
  if (error instanceof ApiError && error.status === 403)
    return user.role === 'DEVELOPER' ? (
      <AccessDenied />
    ) : (
      <AccessDenied text="Ce dossier est suivi par un autre collaborateur. Si vous devez y accéder, demandez-le au responsable du recouvrement." />
    );
  if (error instanceof ApiError && error.status === 404) return <AccessDenied code={404} />;
  if (error || !data)
    return (
      <div className={layout.card}>
        <EtatListe kind="error" onAction={() => void refetch()} />
      </div>
    );
  // A fresh view for each case: no revealed code nor draft may follow from one debtor to another.
  return <CaseView key={data.id} data={data} />;
}

function CaseView({ data }: { data: CaseDetail }) {
  const change = useChange();
  const toast = useToast();
  const checks = useEmailCheck(data.id);
  const [tab, setTab] = useTabParam(SLUGS, 'overview');
  // A long history (13/12/2026): the last few on the overview, the rest page by page in its tab.
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(25);
  const [panel, setPanel] = useState<'reminder' | 'payment' | 'message' | 'debtor' | 'creditor' | 'link' | 'dispute' | null>(null);
  const [reported, setReported] = useState(false);
  const [noting, setNoting] = useState(false);
  // « Commentaires » (17/12/2026): their count in the tab and on each invoice; the filter that an invoice opens.
  const comments = useCaseComments(data.id);
  const [commentFilter, setCommentFilter] = useState(ALL_COMMENTS);
  const perInvoice = commentsByInvoice(comments.data);
  const debtorName = data.isIndividual ? fullName(data.name) : companyName(data.name);
  const creditorName = companyName(data.creditor);
  const officerName = data.officer && fullName(data.officer);
  // No contact person known: the card says nothing rather than « Aucun INTERLOCUTEUR » (11/12/2026).
  const contactName = data.mainContact.name === NO_CONTACT ? '' : fullName(data.mainContact.name);
  const address = addressParts(data.mainContact.address);
  const initials = initialsOf(data.name);
  const tabs: [Tab, string, number?][] = [
    ['overview', 'Vue d’ensemble'],
    ['invoices', 'Factures', data.invoices.length],
    ['history', 'Historique', data.history.length],
    ['exchanges', 'Échanges', data.exchanges.length],
    ['documents', 'Documents', data.documentCount],
    ['comments', 'Commentaires', comments.data?.items.length],
  ];
  const regenerate = async () => {
    await change(`/cases/${data.id}/ai-summary`);
    toast({ message: 'Synthèse demandée : elle s’affiche dans quelques instants, si le dossier a changé.' });
  };
  const [to, setTo] = useState<string | null>(null);
  const writeEmail = (address: string | null) => {
    setTo(address);
    setTab('exchanges');
    setPanel('message');
  };
  const report = async () => {
    await change(`/cases/${data.id}/ai-summary/report`);
    setReported(true);
  };

  return (
    <>
      {!data.canAct && (
        <Alerte
          tone="info"
          title="Lecture seule"
          text={`Ce dossier est suivi par ${officerName ?? 'un autre collaborateur'}. Vous pouvez le consulter ; votre consultation est notée dans l’historique.`}
        />
      )}
      {/* Watch of the BODACC: above everything, as nothing more may be asked of the debtor. */}
      {data.insolvency && <InsolvencyAlert caseId={data.id} insolvency={data.insolvency} />}
      {data.status === 'DISPUTE' && (
        <Alerte
          tone="warning"
          title="Dossier en litige"
          text="Les relances, les rappels d’échéance et les liens de paiement sont suspendus jusqu’à la levée du litige."
          actionLabel={data.canAct && panel !== 'dispute' ? 'Lever le litige' : undefined}
          onAction={() => setPanel('dispute')}
        />
      )}
      {panel === 'dispute' && data.canAct && data.status === 'DISPUTE' && <DisputeLift data={data} onClose={() => setPanel(null)} />}
      <section aria-label="Débiteur" className={layout.card}>
        <div className={layout.fiche}>
          {/* As in the mockup: the initials stay beside the name, the actions go under them when they lack room. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-4)', minWidth: 0 }}>
            <span aria-hidden className={layout.initials} data-size="lg">
              {initials}
            </span>
            <div className={layout.text}>
              <span className={layout.inline}>
                <h1 className={layout.ficheTitle}>{debtorName}</h1>
                <Badge label={data.daysLate === null ? data.statusLabel : `${data.statusLabel} · ${data.daysLate} j`} tone={STATUS_TONE[data.status]} />
                {data.correctable && (
                  <Bouton
                    variant="secondary"
                    size="xs"
                    icon="edit"
                    label="Modifier le débiteur"
                    onPress={() => setPanel('debtor')}
                    expanded={panel === 'debtor'}
                  />
                )}
              </span>
              {/* Each fact stays whole on its line (13/12/2026): a SIRET or a name is never cut in two when the line breaks. */}
              <p className={layout.body}>
                <span className={layout.piece}>
                  Créancier :{' '}
                  <Link to={`/creanciers/${data.creditorId}`} className={layout.strong}>
                    {creditorName}
                  </Link>{' '}
                  ·
                </span>{' '}
                <span className={layout.piece}>
                  <TexteIdentifiants text={data.identifier} /> ·
                </span>{' '}
                <span className={layout.piece}>{data.reference} ·</span>{' '}
                {data.creditorRef && (
                  <>
                    <span className={layout.piece}>Réf. créancier {data.creditorRef} ·</span>{' '}
                  </>
                )}
                <span className={layout.piece}>Gestionnaire : {officerName ?? 'à attribuer'}</span>
              </p>
            </div>
          </div>
          {data.canAct && (
            <div className={layout.inline}>
              <Bouton variant="secondary" label="Proposer un échéancier" href={`/echeanciers?dossier=${data.id}`} />
              <Bouton variant="secondary" label="Enregistrer un paiement" onPress={() => setPanel('payment')} expanded={panel === 'payment'} />
              <Bouton variant="secondary" label="Envoyer une relance" onPress={() => setPanel('reminder')} expanded={panel === 'reminder'} />
              <Bouton variant="secondary" label="Envoyer un lien de paiement" onPress={() => setPanel('link')} expanded={panel === 'link'} />
              <Bouton label="Appeler" icon="phone" title="Appeler le contact principal via 3CX" onPress={() => startCall(data.mainContact.phone)} />
            </div>
          )}
        </div>
        <div
          aria-label="Contacts du débiteur"
          role="group"
          className={layout.fiche}
          data-contacts
          style={{ paddingBlock: 'var(--sp-3)', borderTop: '1px solid var(--surface-3)', background: 'var(--surface-2)' }}
        >
          <span>
            {contactName && <strong>{contactName}</strong>}{' '}
            <span className={layout.muted}>
              {contactName ? '· ' : ''}
              {[data.mainContact.title, contactName ? 'contact principal' : 'Contact principal non renseigné'].filter(Boolean).join(', ')}
            </span>
          </span>
          {data.contacts.map((contact) => (
            <span key={contact.id} className={layout.inline}>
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
            </span>
          ))}
          {/* Marked as wrong by the application after Resend (question 224) or Hunter.io (13/12/2026): no reminder leaves for it any more. */}
          {data.invalidEmails.map((contact) => (
            <span key={contact.id} className={layout.inline}>
              <span className={layout.muted}>{emailText(contact.value)}</span>
              <Statut label="Adresse invalide" tone="danger" />
              <span className={layout.muted}>· {contact.note}</span>
              {contact.cause === 'CHECK' && data.canAct && <UseAnyway caseId={data.id} address={contact} />}
            </span>
          ))}
          <span role="status" className={layout.hidden}>
            {checks.setAside(data)}
          </span>
          <span className={layout.muted}>Coordonnées synchronisées avec 3CX</span>
        </div>
        <dl className={layout.figures}>
          <div>
            <dt>Montant dû</dt>
            <dd>
              <Chiffre value={formatCents(data.amount)} />
            </dd>
          </div>
          <div>
            <dt>Principal · intérêts · frais</dt>
            {/* The principal in large, the interest and the fees under it (13/12/2026): three amounts no longer wrap. */}
            <dd>
              <Chiffre value={formatCents(data.principal)} />
              <span className={layout.hint}>
                intérêts {formatCents(data.interest)} · frais {formatCents(data.fees)}
              </span>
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
        <div className={layout.tabs}>
          <Onglets
            variant="underline"
            label="Sections du dossier"
            items={tabs.map(([key, label, count]) => ({ label, count, selected: key === tab, pick: () => setTab(key) }))}
          />
        </div>
      </section>
      {data.contactLimit && data.canAct && <Alerte tone="warning" text={data.contactLimit} />}
      {panel === 'reminder' && <ReminderForm data={data} onClose={() => setPanel(null)} />}
      {panel === 'payment' && <PaymentForm data={data} onClose={() => setPanel(null)} />}
      {panel === 'link' && <PaymentLinkForm data={data} onClose={() => setPanel(null)} />}
      {panel === 'debtor' && data.correctable && <DebtorCorrection data={data} onClose={() => setPanel(null)} />}
      <div className={layout.columns}>
        <div className={layout.wide}>
          {tab === 'overview' && data.aiSummary && (
            <SuggestionIA
              title="Synthèse du dossier"
              note="Rédigé par l’IA à partir de l’historique, des appels et des e-mails du dossier. À vérifier avant de s’y fier."
              facts={data.aiSummary.lines}
              factWeight="regular"
              subtitle={`Mise à jour ${data.aiSummary.updated} · d’après ${data.aiSummary.events} événements (appels, e-mails, relances)`}
              headerExtra={
                data.canAct && (
                  <span className={layout.inline}>
                    <Bouton variant="ghost" size="sm" icon="refresh" label="Régénérer" onPress={() => void regenerate()} />
                    <Bouton variant="ghost" size="sm" label="Signaler une erreur" onPress={() => void report()} />
                  </span>
                )
              }
            >
              {reported && (
                <span role="status" className={layout.muted}>
                  Merci : le signalement est enregistré dans le journal de l’IA et sera revu par le Responsable du recouvrement.
                </span>
              )}
            </SuggestionIA>
          )}
          {(tab === 'overview' || tab === 'invoices') && (
            <Carte title="Factures impayées" padding="none">
              <Tableau
                caption="Factures impayées"
                hideCaption
                bordered={false}
                narrowCards
                rows={data.invoices}
                rowId={(row) => row.number}
                columns={[
                  { key: 'number', label: 'N° facture', value: (row) => ({ text: row.number, strong: true, identifier: true }) },
                  { key: 'issued', label: 'Émise le', value: (row) => formatDate(row.issued) },
                  { key: 'due', label: 'Échéance', value: (row) => formatDate(row.due) },
                  { key: 'amount', label: 'Montant TTC', align: 'right', value: (row) => ({ text: formatCents(row.amount), strong: true }) },
                  { key: 'late', label: 'Retard', align: 'right', render: (row) => <span className={layout.danger}>{row.daysLate} j</span> },
                  ...(perInvoice.size > 0
                    ? [
                        {
                          key: 'comments',
                          label: 'Commentaires',
                          render: (row: CaseDetail['invoices'][number]) => {
                            const count = perInvoice.get(row.number) ?? 0;
                            const invoice = comments.data?.invoices.find((item) => item.number === row.number);
                            return count > 0 && invoice ? (
                              <Bouton
                                variant="link"
                                size="sm"
                                label={commentCount(count)}
                                ariaLabel={`${commentCount(count)} sur la facture ${row.number}`}
                                onPress={() => {
                                  setCommentFilter(invoice.id);
                                  setTab('comments');
                                }}
                              />
                            ) : null;
                          },
                        },
                      ]
                    : []),
                ]}
              />
            </Carte>
          )}
          {tab === 'invoices' && <PaymentsCard data={data} />}
          {(tab === 'overview' || tab === 'history') && (
            <Carte title="Historique des actions" actionLabel={data.canAct && !noting ? '+ Ajouter une note' : undefined} onAction={() => setNoting(true)}>
              {noting && <CaseNote caseId={data.id} onClose={() => setNoting(false)} />}
              <ol className={layout.timeline}>
                {(tab === 'overview'
                  ? data.history.slice(0, OVERVIEW_HISTORY)
                  : data.history.slice((historyPage - 1) * historySize, historyPage * historySize)
                ).map((item) => (
                  <li key={item.id}>
                    <span aria-hidden className={layout.dot} data-tone={item.tone} />
                    <span className={layout.text}>
                      <strong className={layout.strong}>
                        <TexteIdentifiants text={item.title} />
                      </strong>
                      <span className={layout.muted}>
                        <TexteIdentifiants text={item.detail} />
                      </span>
                      <span className={layout.hint}>
                        {item.date}
                        {item.actor && ` · ${actorText(item.actor)}`}
                        {item.onBehalfOf && ` · pour le compte de ${actorText(item.onBehalfOf)}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
              {tab === 'overview' && data.history.length > OVERVIEW_HISTORY && (
                <Bouton variant="link" label={`Voir tout l’historique (${data.history.length})`} onPress={() => setTab('history')} />
              )}
              {tab === 'history' && data.history.length > historySize && (
                <Pagination
                  total={data.history.length}
                  page={historyPage}
                  size={historySize}
                  unit="actions"
                  label="Pagination de l’historique"
                  onPage={setHistoryPage}
                  onSize={(size) => {
                    setHistorySize(size);
                    setHistoryPage(1);
                  }}
                />
              )}
            </Carte>
          )}
          {tab === 'exchanges' && data.canAct && panel !== 'message' && (
            <div>
              <Bouton variant="secondary" icon="mail" label="Écrire un e-mail" onPress={() => writeEmail(null)} soon={soon('emails')} />
            </div>
          )}
          {tab === 'exchanges' && panel === 'message' && <CaseMessage key={to ?? 'main'} data={data} to={to} onClose={() => setPanel(null)} />}
          {tab === 'exchanges' && <ExchangesCard data={data} />}
          {tab === 'documents' && <CaseDocumentsTab data={data} />}
          {tab === 'comments' && <CaseComments caseId={data.id} filter={commentFilter} onFilter={setCommentFilter} />}
        </div>
        <aside className={layout.aside} aria-label="Informations du dossier">
          <Carte title="Mandat" actionLabel="Voir le créancier →" actionVariant="link" actionHref={`/creanciers/${data.creditorId}`}>
            <div className={layout.stack}>
              <div className={layout.inline}>
                <span aria-hidden className={layout.initials}>
                  {initialsOf(data.creditor)}
                </span>
                <div className={layout.text}>
                  <strong>{creditorName}</strong>
                  <span className={layout.muted}>{data.mandate.sector}</span>
                </div>
              </div>
              <dl className={layout.facts}>
                {data.mandate.terms.map((term) => (
                  <div key={term.label}>
                    <dt>{term.label}</dt>
                    <dd>{term.value}</dd>
                  </div>
                ))}
              </dl>
              {data.canAct && (
                <div>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="mail"
                    label="Demander au créancier"
                    onPress={() => setPanel('creditor')}
                    expanded={panel === 'creditor'}
                  />
                </div>
              )}
            </div>
          </Carte>
          {panel === 'creditor' && data.canAct && <CreditorRequest data={data} onClose={() => setPanel(null)} />}
          <CreditorRequests data={data} />
          <AddressCheck data={data} />
          <RegisterCard data={data} onCorrect={data.correctable ? () => setPanel('debtor') : undefined} />
          {data.bodacc.status !== 'INDIVIDUAL' && <BodaccCard data={data} />}
          {data.otherClaims.map((claim) => (
            <section key={claim.creditor} className={layout.notice}>
              <h2>Ce débiteur doit aussi à un autre créancier</h2>
              <span className={layout.between}>
                <span>
                  {companyName(claim.creditor)} · {claim.invoices} facture{claim.invoices > 1 ? 's' : ''}
                </span>
                <strong className={layout.num}>{formatCents(claim.amount)}</strong>
              </span>
              <span className={layout.hint}>Les relances et les paiements restent séparés pour chaque créancier.</span>
            </section>
          ))}
          <Carte title="Contact principal">
            <div className={layout.stack}>
              {(contactName || data.mainContact.title) && (
                <div className={layout.text}>
                  {contactName && <strong>{contactName}</strong>}
                  {data.mainContact.title && <span className={layout.muted}>{data.mainContact.title}</span>}
                </div>
              )}
              <dl className={layout.stacked}>
                <div>
                  <dt>Téléphone</dt>
                  <dd>
                    <LienTelephone number={data.mainContact.phone} />
                  </dd>
                </div>
                <div>
                  <dt>E-mail</dt>
                  <dd>
                    <EmailLink address={data.mainContact.email} />
                  </dd>
                </div>
                <div>
                  <dt>Adresse</dt>
                  {/* The street, then the postal code and the town, never all in capitals (11/12/2026). */}
                  <dd className={layout.text}>
                    {address.address ? <span>{softCapitals(address.address)}</span> : null}
                    {address.postalCode || address.city ? <span>{[address.postalCode, softCapitals(address.city)].filter(Boolean).join(' ')}</span> : null}
                    {!address.address && !address.city ? '—' : null}
                  </dd>
                </div>
              </dl>
              {data.canAct && (
                <div className={layout.inline}>
                  <Bouton
                    variant="secondary"
                    label="Appeler"
                    ariaLabel={`Appeler ${contactName || companyName(data.name)}`}
                    onPress={() => startCall(data.mainContact.phone)}
                  />
                  <Bouton
                    variant="secondary"
                    label="E-mail"
                    ariaLabel={`E-mail : ${contactName || companyName(data.name)}`}
                    onPress={() => writeEmail(null)}
                    soon={soon('emails')}
                  />
                </div>
              )}
            </div>
          </Carte>
          <Carte title="Scénario de relance" description={data.scenarioName}>
            <ol className={`${layout.list} ${layout.stack}`}>
              {data.scenario.map((step, index) => (
                <li key={step.label} style={{ padding: 0, border: 0 }}>
                  <span aria-hidden className={layout.step} data-state={step.state}>
                    {index + 1}
                  </span>
                  <span className={layout.text}>
                    <span>{step.label}</span>
                    <span className={layout.hint}>{step.when}</span>
                  </span>
                </li>
              ))}
            </ol>
            {data.scenario.length === 0 && <p className={layout.hint}>Aucune étape de relance pour ce dossier.</p>}
            {data.firstLetter ? (
              <p className={layout.hint}>
                Premier courrier : {data.firstLetter.reference} du {formatDate(data.firstLetter.date)}, rappelé dans chaque relance.
              </p>
            ) : (
              data.scenario.length > 0 && (
                <p className={layout.hint}>Aucune relance ne part avant le premier courrier du dossier, toujours une lettre recommandée.</p>
              )
            )}
          </Carte>
          {data.canAct && <AccessCodeCard caseId={data.id} />}
          {data.canAct && <GdprCard data={data} />}
        </aside>
      </div>
    </>
  );
}
