import { caseDetail, companyName, formatDate, fullName, HISTORY_TOPICS, type CaseDetail, type HistoryTopic, type PaymentPlan } from '@legarec/contracts';
import { startCall } from '@legarec/platform';
import {
  AffichageCompact,
  Alerte,
  Bouton,
  Carte,
  Champ,
  EtatListe,
  Onglets,
  Pagination,
  SuggestionIA,
  Identifiant,
  TexteIdentifiants,
  useToast,
  Chronologie,
  Faits,
} from '@legarec/ui';
import { Fragment, use, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useKnownAddress } from '../../app/address';
import { useApi, useChange } from '../../app/data';
import { soon } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { ApiError } from '../../app/api';
import { useTabParam } from '../../app/tabs';
import { AccessDenied } from '../error/ErrorPage';
import { AccessCodeCard } from './AccessCodeCard';
import { BodaccCard } from './BodaccCard';
import { euros } from './amounts';
import { ContactAddress, ContactPerson } from './MainContact';
import { ContactsTab } from './ContactsTab';
import { CaseDocumentsTab } from './CaseDocumentsTab';
import { callCase, CaseHeader, CaseSituation, DebtorContacts, initialsOf } from './CaseHeader';
import { CaseInvoices } from './CaseInvoices';
import { CaseMessage } from './CaseMessage';
import { CaseNote } from './CaseNote';
import { CreditorRequest, CreditorRequests } from './CreditorRequest';
import { DebtorCorrection } from './DebtorCorrection';
import { canHold, CaseHold, HoldAlert } from './CaseHold';
import { DisputeLift } from './DisputeLift';
import { ExchangesCard } from './ExchangesCard';
import { GdprCard } from './GdprCard';
import { InsolvencyAlert } from './InsolvencyAlert';
import { PaymentLinkForm } from './PaymentLinkForm';
import { PaymentForm, PaymentsCard } from './Payments';
import { AddressCheck, RegisterCard } from './RegisterCard';
import { ReminderForm } from './ReminderForm';
import css from './CasePage.module.css';
import { CasePlans } from '../plans/CasePlans';
import { PlanDialog } from '../plans/PlanDialog';

// No tab « Commentaires » since 20/12/2026 (« Supprimer sous page commentaires »): an old address opens the overview.
type Tab = 'overview' | 'invoices' | 'plan' | 'history' | 'exchanges' | 'documents' | 'contacts' | 'bodacc';
/** The name the API gives when no contact person is known. */
/** The sections in the address: `/debiteurs/<SIRET>?onglet=factures`. */
/** Actions shown on the overview; the tab « Historique » lists them all, page by page. */
const OVERVIEW_HISTORY = 5;
const SLUGS: Record<Tab, string> = {
  overview: 'vue-d-ensemble',
  invoices: 'factures',
  history: 'historique',
  exchanges: 'echanges',
  documents: 'documents',
  contacts: 'contacts',
  bodacc: 'bodacc',
  plan: 'echeancier',
};

/** A label of the history: a person's name (« Camille Laurent » → « Camille LAURENT »), else as written (« automatique »). */
const actorText = (label: string) => (/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(label.trim()) ? fullName(label) : label);

export function CasePage() {
  const { id = '' } = useParams();
  const { data, isPending, error, refetch } = useApi(caseDetail, `/cases/${id}`);
  useKnownAddress(id, data?.path, { path: (key) => `/cases/${key}`, data });
  if (isPending)
    return (
      <div className={layout.card}>
        <EtatListe kind="loading" />
      </div>
    );
  // A case of someone else is refused, an unknown one is not found (question 141). The Developer reads no case at all.
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied text="Ce dossier est suivi par un autre collaborateur. Si vous devez y accéder, demandez-le au responsable du recouvrement." />;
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
  const compact = use(AffichageCompact);
  const change = useChange();
  const toast = useToast();
  const [tab, setTab] = useTabParam(SLUGS, 'overview');
  // A long history (13/12/2026): the last few on the overview, the rest page by page in its tab.
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(25);
  const [topic, setTopic] = useState<HistoryTopic | 'ALL'>('ALL');
  // « Relancer » beside the list of the desktop application (24/12/2026): the case opens with the window of the reminder.
  const from = useLocation().state as { panel?: unknown; channel?: unknown } | null;
  const asked = from?.panel === 'reminder' || from?.panel === 'plan' ? from.panel : null;
  const [panel, setPanel] = useState<'reminder' | 'payment' | 'message' | 'debtor' | 'creditor' | 'link' | 'dispute' | 'hold' | 'plan' | null>(
    data.canAct ? asked : null,
  );
  /** « Modifier le plan » from the tab « Échéancier »: the plan the window replaces. */
  const [revising, setRevising] = useState<PaymentPlan | null>(null);
  const [reported, setReported] = useState(false);
  const [noting, setNoting] = useState(false);
  const creditorName = companyName(data.creditor);
  // Digits alone (« 4821097 ») are an invoice only because the case knows them: never a phone number for 3CX (24/12/2026).
  // The filter names only what the history holds, each with its count; a topic emptied since shows everything again.
  const topics = (Object.keys(HISTORY_TOPICS) as HistoryTopic[])
    .map((value) => ({ value, count: data.history.filter((item) => item.topic === value).length }))
    .filter((item) => item.count > 0);
  const chosen = topics.some((item) => item.value === topic) ? topic : 'ALL';
  const actions = chosen === 'ALL' ? data.history : data.history.filter((item) => item.topic === chosen);
  const numbers = data.invoices.flatMap((invoice) => [invoice.number, invoice.reference]);
  const officerName = data.officer && fullName(data.officer);
  const tabs: [Tab, string, number?][] = [
    ['overview', 'Vue d’ensemble'],
    ['invoices', 'Factures', data.invoices.length],
    // The plans of the case in a tab of their own (21/12/2026): where a plan proposed from the header is shown.
    ['plan', 'Échéancier'],
    ['history', 'Historique', data.history.length],
    ['exchanges', 'Échanges', data.exchanges.length],
    ['documents', 'Documents', data.documentCount],
    // Every e-mail and phone, with who it seems to belong to (22/12/2026).
    ['contacts', 'Contacts', data.contacts.length],
    // The BODACC in a tab of its own (20/12/2026), for a company or a sole trader: never for a person.
    ...(data.bodacc.status !== 'INDIVIDUAL' ? [['bodacc', 'Score'] as [Tab, string]] : []),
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
      {data.status === 'DISPUTE' && !data.disputeHeld && (
        <Alerte
          tone="info"
          title="Facture contestée"
          text="Une facture contestée n’est plus réclamée ; les autres le restent. Son statut se change dans l’onglet Factures."
        />
      )}
      {data.status === 'DISPUTE' && data.disputeHeld && (
        <Alerte
          tone="warning"
          title="Créance contestée"
          text="Les relances, les rappels d’échéance et les liens de paiement sont suspendus jusqu’à la levée de la contestation."
          actionLabel={data.canAct && panel !== 'dispute' ? 'Lever la contestation' : undefined}
          onAction={() => setPanel('dispute')}
        />
      )}
      {panel === 'dispute' && data.canAct && data.disputeHeld && <DisputeLift data={data} onClose={() => setPanel(null)} />}
      <HoldAlert data={data} />
      {panel === 'hold' && canHold(data) && <CaseHold data={data} onClose={() => setPanel(null)} />}
      <CaseHeader data={data} panel={panel} open={setPanel}>
        <Onglets
          variant="underline"
          label="Sections du dossier"
          items={tabs.map(([key, label, count]) => ({ label, count, selected: key === tab, pick: () => setTab(key) }))}
        />
      </CaseHeader>
      {data.contactLimit && data.canAct && <Alerte tone="warning" text={data.contactLimit} />}
      {panel === 'reminder' && <ReminderForm data={data} sms={from?.channel === 'SMS'} onClose={() => setPanel(null)} />}
      {panel === 'payment' && <PaymentForm data={data} onClose={() => setPanel(null)} />}
      {panel === 'link' && <PaymentLinkForm data={data} onClose={() => setPanel(null)} />}
      {panel === 'plan' && data.canAct && (
        <PlanDialog
          caseId={data.id}
          revising={revising}
          onClose={() => {
            setPanel(null);
            setRevising(null);
          }}
          onDone={() => {
            setPanel(null);
            setRevising(null);
            setTab('plan');
          }}
        />
      )}
      {panel === 'debtor' && data.correctable && <DebtorCorrection data={data} onClose={() => setPanel(null)} />}
      <div className={compact ? layout.file : css.frame} data-panes={compact ? 'any' : undefined}>
        <div className={compact ? layout.filePanes : css.columns}>
          <div className={`${layout.wide} ${css.sections}`}>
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
                      <Bouton variant="ai" size="sm" icon="refresh" label="Régénérer" onPress={() => void regenerate()} />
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
            {(tab === 'overview' || tab === 'invoices') && <CaseInvoices data={data} />}
            {tab === 'invoices' && <PaymentsCard data={data} />}
            {(tab === 'overview' || tab === 'history') && (
              <Carte title="Historique des actions" actionLabel={data.canAct && !noting ? 'Ajouter une note' : undefined} onAction={() => setNoting(true)}>
                {noting && <CaseNote caseId={data.id} creditor={creditorName} ai={data.noteAi} onClose={() => setNoting(false)} />}
                {tab === 'history' && topics.length > 1 && (
                  <div className={css.filter}>
                    <Champ
                      label="Afficher"
                      type="select"
                      value={chosen}
                      options={[
                        { value: 'ALL', label: `Toutes les actions (${data.history.length})` },
                        ...topics.map((item) => ({ value: item.value, label: `${HISTORY_TOPICS[item.value]} (${item.count})` })),
                      ]}
                      onChange={(next) => {
                        setTopic(topics.find((item) => item.value === next)?.value ?? 'ALL');
                        setHistoryPage(1);
                      }}
                    />
                  </div>
                )}
                <Chronologie
                  items={(tab === 'overview'
                    ? data.history.slice(0, OVERVIEW_HISTORY)
                    : actions.slice((historyPage - 1) * historySize, historyPage * historySize)
                  ).map((item) => ({
                    id: item.id,
                    tone: item.tone,
                    title: <TexteIdentifiants text={item.title} values={numbers} />,
                    lines: [
                      item.detail && <TexteIdentifiants text={item.detail} values={numbers} />,
                      <Fragment key="when">
                        {item.date}
                        {item.actor && ` · ${actorText(item.actor)}`}
                        {item.onBehalfOf && ` · pour le compte de ${actorText(item.onBehalfOf)}`}
                      </Fragment>,
                    ],
                  }))}
                />
                {tab === 'overview' && data.history.length > OVERVIEW_HISTORY && (
                  <Bouton variant="link" label={`Voir tout l’historique (${data.history.length})`} onPress={() => setTab('history')} />
                )}
                {tab === 'history' && actions.length > historySize && (
                  <Pagination
                    total={actions.length}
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
            {tab === 'contacts' && <ContactsTab data={data} writeEmail={writeEmail} call={(phone) => startCall(phone, callCase(data))} />}
            {tab === 'plan' && (
              <CasePlans
                data={data}
                onPropose={() => setPanel('plan')}
                onRevise={(plan) => {
                  setRevising(plan);
                  setPanel('plan');
                }}
              />
            )}
            {tab === 'bodacc' && data.bodacc.status !== 'INDIVIDUAL' && <BodaccCard data={data} />}
          </div>
          <aside className={`${layout.aside} ${css.about}`} aria-label="Informations du dossier">
            {compact && <CaseSituation data={data} />}
            {/* One module (23/12/2026): the tab « Contacts » shows it whole, with the person and the address, so not beside it too. */}
            {tab !== 'contacts' && (
              <Carte title="Contacts">
                <div className={layout.stack}>
                  <ContactPerson data={data} />
                  <DebtorContacts data={data} writeEmail={writeEmail} onAll={() => setTab('contacts')} />
                  <ContactAddress data={data} />
                </div>
              </Carte>
            )}
            {/* Its page opens from the header, which names the creditor on every tab: no second link here (22/12/2026). */}
            <Carte title="Mandat">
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
                <Faits items={data.mandate.terms.map((term) => [term.label, term.value])} />
                {data.canAct && (
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="mail"
                    label="Demander au créancier"
                    full
                    onPress={() => setPanel('creditor')}
                    expanded={panel === 'creditor'}
                  />
                )}
              </div>
            </Carte>
            {panel === 'creditor' && data.canAct && <CreditorRequest data={data} onClose={() => setPanel(null)} />}
            <CreditorRequests data={data} />
            <AddressCheck data={data} />
            <RegisterCard data={data} onCorrect={data.correctable ? () => setPanel('debtor') : undefined} />
            {data.otherClaims.map((claim) => (
              <section key={claim.creditor} className={layout.notice}>
                <h2>Ce débiteur doit aussi à un autre créancier</h2>
                <span className={layout.between}>
                  <span>
                    {companyName(claim.creditor)} · {claim.invoices} facture{claim.invoices > 1 ? 's' : ''}
                  </span>
                  <strong className={layout.num}>{euros(claim.amount)}</strong>
                </span>
                <span className={layout.hint}>Les relances et les paiements restent séparés pour chaque créancier.</span>
              </section>
            ))}
            <Carte title="Scénario de relance" description={data.scenarioName}>
              <Chronologie
                items={data.scenario.map((step, index) => ({ id: step.label, number: index + 1, state: step.state, title: step.label, lines: [step.when] }))}
              />
              {data.scenario.length === 0 && <p className={layout.hint}>Aucune étape de relance pour ce dossier.</p>}
              {data.firstLetter ? (
                <p className={layout.hint}>
                  Premier courrier : <Identifiant value={data.firstLetter.reference} /> du {formatDate(data.firstLetter.date)}, rappelé dans chaque relance.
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
      </div>
    </>
  );
}
