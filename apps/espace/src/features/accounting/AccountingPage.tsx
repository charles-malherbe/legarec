import {
  BANK_CONNECTION_LABELS,
  BANK_INSTITUTIONS,
  BANK_STATUS_LABELS,
  bankData,
  bankImported,
  bankMatched,
  bankProposals,
  bankSynced,
  COMMISSION_LINE_LABELS,
  commissionData,
  commissionIssued,
  companyName,
  formatCents,
  formatExact,
  formatDate,
  MATCH_REASON_LABELS,
  searchHit,
  todayInParis,
  type BankProposal,
  type BankStatus,
  type BankTransaction,
  type CommissionDraft,
  type CommissionLine,
} from '@legarec/contracts';
import { api, ApiError, upload } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  ChampChoix,
  DepotFichiers,
  EtatListe,
  Onglets,
  PageHeader,
  type PageHeaderProps,
  Tableau,
  useConfirm,
  useToast,
  type Tone,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useTabParam } from '../../app/tabs';
import { BankDemoChange, useBankChange, useBankDemo } from './bankDemo';
import { EXAMPLE_CASES } from './bankExamples';
import { InvoiceProposals, type ProposalsView } from './InvoiceProposals';

/**
 * Comptabilité (request of the user, 17/12/2026), in « Finances » after « Facturation », with its rights: « Commission »,
 * the commission of each creditor invoiced each month from the switch-over (Paramètres › Facturation), issued through the
 * series of Facturation; « Banque », the dedicated account read (GoCardless) or imported (CAMT.053, OFX), its credits
 * associated with the payments of the cases, or pointed on the invoices (« Propositions », 18/12/2026). Read-only at the
 * bank: nothing here starts a payment.
 */
const TABS = { commission: 'commission', bank: 'banque' } as const;
const STATES = { PROPOSED: 'propositions', TO_MATCH: 'a-associer', PENDING: 'en-cours', MATCHED: 'rapproches', OUT_OF_SCOPE: 'hors-recouvrement' } as const;
const STATUS_TONES: Record<BankStatus, Tone> = { TO_MATCH: 'warning', PENDING: 'info', MATCHED: 'success', OUT_OF_SCOPE: 'neutral' };
const codeOf = (failure: ApiError) => (failure.body as { code?: string } | undefined)?.code;
const percent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;
const FAILURES: Record<string, string> = {
  CHANGED: 'Le dossier ou son virement a changé entre-temps : associez de nouveau.',
  NOT_ALLOWED: 'Le droit d’agir sur ce dossier a été perdu : associez de nouveau.',
};

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

export function AccountingPage() {
  const [tab, setTab] = useTabParam(TABS, 'commission');
  const commissions = useApi(commissionData, '/accounting/commissions');
  const bank = useApi(bankData, '/accounting/bank');
  const drafts = commissions.data?.drafts ?? [];
  const issued = commissions.data?.issued ?? [];
  const switchOn = commissions.data?.switchOn;
  const waiting = (bank.data?.transactions ?? []).filter((item) => item.status === 'TO_MATCH');
  // What recovery received on the account: neither a debit nor a credit put aside.
  const received = (bank.data?.transactions ?? []).filter((item) => item.amount > 0 && item.status !== 'OUT_OF_SCOPE');
  const credits = received.filter((item) => item.status === 'TO_MATCH');
  const matched = received.filter((item) => item.status === 'MATCHED').length;
  const rate = received.length ? Math.round((matched / received.length) * 100) : 0;
  const examples = bank.data?.demo ? ' (exemples)' : '';
  const euros = (amounts: number[]) =>
    formatCents(
      amounts.reduce((sum, amount) => sum + amount, 0),
      { decimals: 'never' },
    );
  // Amounts first, each with how many it holds; what is left to do leads to its section (22/12/2026).
  const figures: PageHeaderProps['stats'] = [
    {
      label: 'Commission à facturer',
      value: commissions.data ? euros(drafts.map((draft) => draft.gross)) : '',
      sub: drafts.length ? `TTC · ${plural(drafts.length, 'brouillon')} à vérifier` : 'Aucun brouillon à vérifier',
      onPress: () => setTab('commission'),
    },
    {
      label: 'Commission facturée',
      value: commissions.data ? euros(issued.map((item) => item.gross)) : '',
      sub: `TTC · ${plural(issued.length, 'facture')} · ${switchOn ? `bascule le ${formatDate(switchOn)}` : 'bascule non fixée'}`,
    },
    {
      label: 'Virements à associer',
      value: bank.data ? euros(credits.map((item) => item.amount)) : '',
      sub: credits.length ? `${plural(credits.length, 'virement')} sur le compte dédié${examples}` : 'Tout est associé',
      tone: credits.length ? 'warning' : undefined,
      onPress: () => setTab('bank'),
    },
    {
      label: 'Virements rapprochés',
      value: !bank.data ? '' : received.length ? `${rate} %` : '—',
      sub: received.length ? `${matched} sur ${plural(received.length, 'reçu')}${examples}` : 'Aucun virement reçu',
      bar: received.length ? rate : undefined,
      barTone: 'success',
    },
  ];
  return (
    <>
      <PageHeader
        title="Comptabilité"
        description="Commission facturée chaque mois par créancier, et compte dédié rapproché des paiements des dossiers."
        loading={commissions.isPending || bank.isPending}
        stats={figures}
        actions={[{ label: 'Facturation', href: '/facturation' }]}
      />
      <Onglets
        label="Sections de la comptabilité"
        variant="underline"
        items={[
          { label: 'Commission', count: drafts.length, selected: tab === 'commission', pick: () => setTab('commission') },
          { label: 'Banque', count: waiting.length, selected: tab === 'bank', pick: () => setTab('bank') },
        ]}
      />
      {tab === 'commission' ? <Commission query={commissions} /> : <Bank query={bank} />}
    </>
  );
}

type CommissionQuery = ReturnType<typeof useApi<typeof commissionData>>;
function Commission({ query }: { query: CommissionQuery }) {
  const { data, error, isPending, refetch } = query;
  if (error || isPending || !data) return <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />;
  return (
    <div className={layout.stack}>
      {!data.switchOn ? (
        <Alerte
          tone="info"
          title="Aucune date de bascule"
          text="La commission est retenue sur chaque reversement, comme aujourd’hui. Le Directeur fixe la date à partir de laquelle elle est facturée chaque mois."
          actionLabel="Paramètres › Facturation"
          actionHref="/parametres/facturation"
        />
      ) : (
        <Alerte
          tone="neutral"
          compact
          text={`Depuis le ${formatDate(data.switchOn)}, les reversements versent tout le montant payé (hors frais d’ouverture) ; chaque début de mois, un brouillon de facture est préparé par créancier avec les paiements définitifs du mois précédent.`}
        />
      )}
      {data.drafts.length === 0 && (
        <Carte title="Brouillons à vérifier">
          <EtatListe kind="empty" title="Aucun brouillon" text="Le prochain est préparé au début du mois, avec les paiements définitifs du mois précédent." />
        </Carte>
      )}
      {data.drafts.map((draft) => (
        <Draft key={draft.id} draft={draft} />
      ))}
      <Carte title="Factures de commission émises" description="Dans Facturation comme toute facture : PDF, envoi, avoir, « Marquer réglée »." padding="none">
        <Tableau
          caption="Factures de commission émises"
          hideCaption
          dense
          tight
          rows={data.issued}
          rowId={(item) => item.id}
          state={data.issued.length ? undefined : { kind: 'empty', title: 'Aucune facture de commission', text: 'Les brouillons émis apparaissent ici.' }}
          columns={[
            { key: 'number', label: 'Facture', value: (item: CommissionData['issued'][number]) => ({ text: item.number, mono: true, identifier: true }) },
            { key: 'creditor', label: 'Créancier', value: (item: CommissionData['issued'][number]) => ({ text: companyName(item.creditor), strong: true }) },
            { key: 'issued', label: 'Émise le', value: (item: CommissionData['issued'][number]) => formatDate(item.issuedOn) },
            { key: 'lines', label: 'Lignes', align: 'right' as const, value: (item: CommissionData['issued'][number]) => String(item.lines) },
            { key: 'gross', label: 'Montant TTC', align: 'right' as const, value: (item: CommissionData['issued'][number]) => formatExact(item.gross) },
          ]}
        />
      </Carte>
    </div>
  );
}
type CommissionData = z.infer<typeof commissionData>;

/** One draft: its lines as they would be invoiced, then « Émettre la facture », confirmed with its totals. */
function Draft({ draft }: { draft: CommissionDraft }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [problem, setProblem] = useState<string>();
  const left = draft.lines.length - draft.count;
  const issue = () =>
    confirm({
      title: `Émettre la facture de commission de ${companyName(draft.creditor)} ?`,
      body: 'La facture prend le prochain numéro de la série des factures et rejoint Facturation : elle ne se modifie plus, seul un avoir la corrige.',
      confirmLabel: 'Émettre la facture',
      details: [
        { k: 'Créancier', v: companyName(draft.creditor) },
        { k: 'Paiements jusqu’au', v: formatDate(draft.coversUntil) },
        { k: 'Lignes', v: String(draft.count) },
        { k: 'Commission HT', v: formatExact(draft.net) },
        { k: 'TVA 20 %', v: formatExact(draft.vat) },
        { k: 'Total TTC', v: formatExact(draft.gross) },
        { k: 'Échéance', v: '30 jours' },
      ],
      onConfirm: async () => {
        setProblem(undefined);
        try {
          const made = await change(`/accounting/commissions/${draft.id}/issue`, {
            schema: commissionIssued,
            body: { expectedGross: draft.gross, expectedLines: draft.count },
          });
          toast({ message: `Facture ${made.number} émise : elle est dans Facturation.` });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          setProblem(
            codeOf(failure) === 'FIRM_INCOMPLETE'
              ? 'L’identité du cabinet est incomplète (Paramètres › Cabinet) : aucune facture n’est émise.'
              : 'Le brouillon a changé depuis son affichage (un chèque impayé, un nouveau paiement) : vérifiez-le de nouveau.',
          );
        }
      },
    });
  return (
    <Carte
      title={companyName(draft.creditor)}
      description={`Paiements définitifs jusqu’au ${formatDate(draft.coversUntil)} · ${draft.count} ligne${draft.count > 1 ? 's' : ''} · ${formatExact(draft.net)} HT, ${formatExact(draft.gross)} TTC`}
      badge="Brouillon"
      badgeTone="warning"
      padding="none"
      footer={
        <div className={layout.stack}>
          {problem && <Alerte tone="danger" compact text={problem} />}
          {left > 0 && (
            <Alerte
              tone="warning"
              compact
              text={`${left} paiement${left > 1 ? 's ne sont' : ' n’est'} plus définitif${left > 1 ? 's' : ''} : laissé${left > 1 ? 's' : ''} hors de la facture.`}
            />
          )}
          <div className={layout.end}>
            <Bouton label="Émettre la facture" disabled={draft.count === 0 || draft.gross <= 0} onPress={issue} />
          </div>
        </div>
      }
    >
      <Tableau
        caption={`Brouillon de commission de ${companyName(draft.creditor)}`}
        hideCaption
        dense
        tight
        rows={draft.lines}
        rowId={(line) => line.id}
        columns={[
          { key: 'case', label: 'Dossier', value: (line: CommissionLine) => ({ text: line.reference, mono: true, identifier: true }) },
          { key: 'debtor', label: 'Débiteur', value: (line: CommissionLine) => (line.debtor ? companyName(line.debtor) : 'Débiteur anonymisé') },
          { key: 'paid', label: 'Définitif le', value: (line: CommissionLine) => formatDate(line.paidOn) },
          { key: 'amount', label: 'Payé', align: 'right' as const, value: (line: CommissionLine) => formatExact(line.amount) },
          { key: 'rate', label: 'Taux', align: 'right' as const, value: (line: CommissionLine) => percent(line.rateBp) },
          {
            key: 'commission',
            label: 'Commission HT',
            align: 'right' as const,
            value: (line: CommissionLine) => ({
              text: formatExact(line.commission),
              sub: line.kind === 'CLAWBACK' ? COMMISSION_LINE_LABELS.CLAWBACK : undefined,
              strong: true,
            }),
          },
          {
            key: 'state',
            label: 'État',
            render: (line: CommissionLine) => (line.live ? <Badge label="À facturer" tone="success" /> : <Badge label="Plus définitif" tone="danger" />),
          },
        ]}
      />
    </Carte>
  );
}

type BankQuery = ReturnType<typeof useApi<typeof bankData>>;
function Bank({ query }: { query: BankQuery }) {
  const { data, error, isPending, refetch } = query;
  const on = data !== undefined && !data.demo && data.matching !== 'OFF';
  const proposals = useApi(bankProposals, '/accounting/bank/proposals', { enabled: on });
  if (error || isPending || !data) return <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />;
  return data.demo ? <BankDemonstration real={data} /> : <BankView data={data} proposals={proposals} />;
}

/**
 * « Simulé » in production with nothing imported yet (19/12/2026): the same screen on fictitious operations, which can be
 * pointed, rejected, read again… on the screen only. « Importer un relevé » stays real, and ends the demonstration.
 */
function BankDemonstration({ real }: { real: z.infer<typeof bankData> }) {
  const { state, change, proposals } = useBankDemo();
  return (
    <BankDemoChange.Provider value={change}>
      <BankView
        data={{ ...real, matching: 'PROPOSALS', connection: state.connection, transactions: state.transactions }}
        proposals={proposals}
        csv={real.matching !== 'OFF'}
      />
    </BankDemoChange.Provider>
  );
}

function BankView({ data, proposals, csv }: { data: z.infer<typeof bankData>; proposals: ProposalsView; csv?: boolean }) {
  const on = data.matching !== 'OFF';
  const [asked, setState] = useTabParam(STATES, on ? 'PROPOSED' : 'TO_MATCH', 'etat');
  // An address kept from when the pointing was on.
  const state = asked === 'PROPOSED' && !on ? 'TO_MATCH' : asked;
  // A credit with a proposal is dealt with in « Propositions », never shown twice.
  const proposed = new Set(on ? (proposals.data?.credits ?? []).filter((credit) => credit.proposals.length > 0).map((credit) => credit.id) : []);
  const of = (status: BankStatus) => data.transactions.filter((item) => item.status === status && !(status === 'TO_MATCH' && proposed.has(item.id)));
  return (
    <div className={layout.stack}>
      {data.demo && (
        <Alerte
          tone="info"
          title="Démonstration"
          text="La lecture de la banque est en mode « Simulé » (Paramètres techniques › Banque) : les virements ci-dessous sont des exemples. Vous pouvez les pointer pour essayer : rien n’est enregistré dans un dossier. La démonstration s’arrête dès que vous importez un vrai relevé."
        />
      )}
      <Connection data={data} />
      <StatementImport csv={csv ?? on} />
      <Onglets
        label="État des opérations"
        items={[
          ...(on ? [{ label: 'Propositions', count: proposed.size, selected: state === 'PROPOSED', pick: () => setState('PROPOSED') }] : []),
          ...(['TO_MATCH', 'PENDING', 'MATCHED', 'OUT_OF_SCOPE'] as const).map((status) => ({
            label: BANK_STATUS_LABELS[status],
            count: of(status).length,
            selected: state === status,
            pick: () => setState(status),
          })),
        ]}
      />
      {state === 'PROPOSED' ? <InvoiceProposals query={proposals} /> : <Operations status={state} shown={of(state)} />}
      {on && !data.demo && <ReconciliationExport />}
    </div>
  );
}

/** The operations of one state, and what each is associated with. */
function Operations({ status: state, shown }: { status: BankStatus; shown: BankTransaction[] }) {
  return (
    <Carte title={BANK_STATUS_LABELS[state]} padding="none">
      <Tableau
        caption={`Opérations du compte dédié : ${BANK_STATUS_LABELS[state].toLowerCase()}`}
        hideCaption
        dense
        tight
        rows={shown}
        rowId={(item) => item.id}
        state={shown.length ? undefined : { kind: 'empty', title: 'Aucune opération', text: 'Rien dans cet état pour le moment.' }}
        columns={[
          { key: 'day', label: 'Date', value: (item: BankTransaction) => formatDate(item.bookedOn) },
          {
            key: 'amount',
            label: 'Montant',
            align: 'right' as const,
            value: (item: BankTransaction) => ({ text: formatExact(item.amount), strong: true, sub: item.amount < 0 ? 'Débit' : 'Crédit' }),
          },
          {
            key: 'party',
            label: 'Émetteur et libellé',
            value: (item: BankTransaction) => ({ text: item.counterparty || '—', sub: item.text || undefined }),
          },
          { key: 'match', label: 'Dossier', render: (item: BankTransaction) => <MatchCell item={item} /> },
        ]}
      />
    </Carte>
  );
}

/** The connection with the bank: connect, give the consent at the bank, disconnect. */
function Connection({ data }: { data: z.infer<typeof bankData> }) {
  const change = useBankChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [institution, setInstitution] = useState('');
  const [syncing, setSyncing] = useState(false);
  const current = data.connection;
  const live = current && (current.status === 'PENDING' || current.status === 'ACTIVE');
  const simulated = data.provider === 'SIMULATED';
  const connect = () =>
    confirm({
      title: 'Connecter le compte dédié ?',
      body: 'La banque demande au Directeur son accord, pour 90 jours, sur sa propre page. Legarec lit alors le compte dédié quatre fois par jour : date, montant, émetteur et libellé. Aucun paiement ne peut être lancé.',
      confirmLabel: 'Connecter la banque',
      details: [
        { k: 'Banque', v: BANK_INSTITUTIONS.find((item) => item.id === institution)?.label ?? institution },
        { k: 'Lecture', v: simulated ? 'Simulée (Paramètres techniques › Banque)' : 'GoCardless Bank Account Data' },
        { k: 'Accord', v: '90 jours, à renouveler' },
      ],
      onConfirm: async () => {
        await change('/accounting/bank/connection', { body: { institution } });
        toast({
          message: data.demo
            ? 'Compte dédié connecté, dans la démonstration.'
            : 'Connexion demandée : le lien vers la page de la banque arrive dans un instant.',
        });
      },
    });
  const sync = async () => {
    setSyncing(true);
    try {
      const { queued } = await change('/accounting/bank/sync', { schema: bankSynced, body: {} });
      toast({
        message: data.demo
          ? 'Compte relu, dans la démonstration.'
          : queued
            ? 'Lecture du compte demandée : les nouveaux virements arrivent dans quelques minutes.'
            : 'Une lecture vient déjà d’être demandée.',
      });
    } catch {
      toast({ message: 'La lecture du compte n’a pas pu être demandée. Réessayez dans un instant.' });
    } finally {
      setSyncing(false);
    }
  };
  const disconnect = () =>
    current &&
    confirm({
      tone: 'danger',
      title: 'Déconnecter le compte dédié ?',
      body: 'Legarec ne lit plus le compte et retire l’accord donné à la banque. Les opérations déjà lues restent.',
      confirmLabel: 'Déconnecter',
      details: [{ k: 'Banque', v: BANK_INSTITUTIONS.find((item) => item.id === current.institution)?.label ?? current.institution }],
      onConfirm: async () => {
        await change('/accounting/bank/disconnection', { body: { connectionId: current.id } });
        toast({ message: 'Compte dédié déconnecté.' });
      },
    });
  return (
    <Carte
      title="Connexion à la banque"
      description={
        data.demo
          ? 'Connexion fictive : aucune banque n’est appelée. Pour lire le vrai compte, passez la lecture en production dans Paramètres techniques › Banque.'
          : simulated
            ? 'Lecture simulée : aucune banque n’est appelée. Importez un relevé, ou passez la lecture en production dans Paramètres techniques › Banque.'
            : 'GoCardless Bank Account Data, en lecture seule.'
      }
      badge={current ? BANK_CONNECTION_LABELS[current.status] : 'Non connectée'}
      badgeTone={
        current?.status === 'ACTIVE' ? 'success' : current?.status === 'PENDING' ? 'info' : current && current.status !== 'REVOKED' ? 'danger' : 'neutral'
      }
    >
      <div className={layout.stack}>
        {current?.status === 'PENDING' && current.link && (
          <Alerte
            tone="info"
            title="Accord de la banque attendu"
            text="Le Directeur donne son accord sur la page de la banque, puis revient ici."
            actionLabel="Ouvrir la page de la banque"
            actionHref={current.link}
          />
        )}
        {current?.status === 'ACTIVE' && (
          <p>
            {`Accord valable jusqu’au ${current.consentUntil ? formatDate(current.consentUntil) : '—'}`}
            {current.lastSyncedAt ? ` · dernière lecture le ${formatDate(current.lastSyncedAt.slice(0, 10))}` : ' · première lecture à venir'}
          </p>
        )}
        {current && (current.status === 'EXPIRED' || current.status === 'FAILED') && (
          <Alerte tone="warning" compact text="La banque ne donne plus accès au compte : connectez-la de nouveau." />
        )}
        {live ? (
          <div className={layout.end}>
            {data.matching !== 'OFF' && current.status === 'ACTIVE' && (
              <Bouton label="Synchroniser maintenant" variant="secondary" loading={syncing} onPress={() => void sync()} />
            )}
            <Bouton label="Déconnecter" variant="secondary" onPress={() => void disconnect()} />
          </div>
        ) : (
          <div className={layout.inline}>
            <ChampChoix
              label="Banque du compte dédié"
              value={institution}
              options={BANK_INSTITUTIONS.map((item) => ({ value: item.id, label: item.label }))}
              onChange={setInstitution}
              placeholder="Choisir la banque"
            />
            <Bouton label="Connecter la banque" disabled={!institution} onPress={connect} />
          </div>
        )}
      </div>
    </Carte>
  );
}

/** « Importer un relevé »: CAMT.053 or OFX (CSV too with the pointing on) of the dedicated account; each operation once. */
function StatementImport({ csv }: { csv: boolean }) {
  const formats = csv ? 'CAMT.053, OFX ou CSV' : 'CAMT.053 ou OFX';
  const client = useQueryClient();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const file = files[0];
    if (!file) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const done = await upload(bankImported, '/accounting/bank/imports', file);
      setFiles([]);
      toast({
        message: `Relevé importé : ${done.added} opération${done.added > 1 ? 's' : ''} nouvelle${done.added > 1 ? 's' : ''}, ${done.duplicates} déjà connue${done.duplicates > 1 ? 's' : ''}.`,
      });
      // The list follows what was imported.
      await Promise.all(['/accounting/bank', '/accounting/bank/proposals'].map((path) => client.invalidateQueries({ queryKey: [path] })));
    } catch (failure) {
      setProblem(
        failure instanceof ApiError && codeOf(failure) === 'STATEMENT_OTHER_ACCOUNT'
          ? 'Ce relevé n’est pas celui du compte dédié (Paramètres › Cabinet) : rien n’est importé.'
          : `Ce fichier n’est pas un relevé ${formats} lisible : rien n’est importé.`,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Carte
      title="Importer un relevé"
      description={`Sans connexion, ou pour compléter : relevé du compte dédié au format ${csv ? 'CAMT.053 (XML), OFX ou CSV' : 'CAMT.053 (XML) ou OFX'}. Une opération déjà connue n’est jamais ajoutée deux fois.`}
    >
      <div className={layout.stack}>
        <DepotFichiers
          label="Relevé bancaire"
          hint={`${formats}, 5 Mo au plus`}
          accept={csv ? '.xml,.ofx,.qfx,.csv' : '.xml,.ofx,.qfx'}
          maxMb={5}
          files={files}
          onChange={setFiles}
          busy={busy}
        />
        {problem && <Alerte tone="danger" compact text={problem} />}
        <div className={layout.end}>
          <Bouton label="Importer le relevé" disabled={!files.length} loading={busy} onPress={() => void send()} />
        </div>
      </div>
    </Carte>
  );
}

/** « Exporter le rapprochement » for the accountant: the operations of a period and their pointing, in CSV. */
const EXPORT_MAX_DAYS = 400;
function ReconciliationExport() {
  const { exporting, exportFile } = useExport();
  const today = todayInParis();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const problem = !from || !to ? undefined : days < 0 ? 'La fin précède le début.' : days > EXPORT_MAX_DAYS ? `${EXPORT_MAX_DAYS} jours au plus.` : undefined;
  return (
    <Carte
      title="Exporter le rapprochement"
      description="Pour l’expert-comptable : chaque opération de la période, son dossier, ses factures, la règle suivie, qui l’a pointée et quand. Fichier CSV, sans numéro de compte."
    >
      <div className={layout.inline}>
        <Champ label="Du" type="date" value={from} onChange={setFrom} />
        <Champ label="Au" type="date" value={to} error={problem} onChange={setTo} />
        <Bouton
          label="Exporter le rapprochement"
          icon="download"
          variant="secondary"
          disabled={!from || !to || problem !== undefined}
          loading={exporting}
          onPress={() => void exportFile(`/accounting/bank/export?${new URLSearchParams({ from, to }).toString()}`)}
        />
      </div>
    </Carte>
  );
}

/** What a line is associated with, or what to do with it. */
function MatchCell({ item }: { item: BankTransaction }) {
  const change = useBankChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [other, setOther] = useState('');
  const [search, setSearch] = useState('');
  const demo = useContext(BankDemoChange) !== null;
  const found = useQuery({
    queryKey: ['bank-case-search', search],
    queryFn: () => api(z.array(searchHit), '/search', { method: 'POST', body: { query: search } }),
    enabled: !demo && search.trim().length >= 2,
  });
  const undo = (version: number) => change(`/accounting/bank/transactions/${item.id}/undo`, { body: { version } });
  const scope = (out: boolean) =>
    change(`/accounting/bank/transactions/${item.id}/${out ? 'out-of-scope' : 'restore'}`, { body: { version: item.version } }).then(() =>
      toast({
        message: out ? 'Opération marquée hors recouvrement.' : 'Opération remise à associer.',
        undo: () => void change(`/accounting/bank/transactions/${item.id}/${out ? 'restore' : 'out-of-scope'}`, { body: { version: item.version + 1 } }),
      }),
    );
  const associate = (target: Pick<BankProposal, 'caseId' | 'reference' | 'debtor' | 'mode'>) =>
    confirm({
      title: `Associer ce crédit à ${target.reference} ?`,
      body:
        target.mode === 'RECONCILE'
          ? 'Le virement annoncé du dossier devient définitif et sa quittance est générée, comme « Rapprocher (virement) ».'
          : 'Un virement de ce montant est enregistré sur le dossier, déjà rapproché : il devient définitif et sa quittance est générée.',
      confirmLabel: 'Associer',
      details: [
        { k: 'Dossier', v: target.reference },
        { k: 'Débiteur', v: target.debtor ? companyName(target.debtor) : '—' },
        { k: 'Montant', v: formatCents(item.amount) },
        { k: 'Reçu le', v: formatDate(item.bookedOn) },
        { k: 'Délai', v: 'appliqué dans une minute, « Annuler » jusque-là' },
      ],
      onConfirm: async () => {
        await change(`/accounting/bank/transactions/${item.id}/match`, {
          schema: bankMatched,
          body: { caseId: target.caseId, mode: target.mode, expectedAmount: item.amount, version: item.version },
        });
        toast({ message: `Crédit associé à ${target.reference}.`, undo: () => void undo(item.version + 1) });
      },
    });
  if (item.match)
    return (
      <div className={layout.stack}>
        <span>
          <strong>{item.match.reference}</strong>
          {item.match.debtor ? ` · ${companyName(item.match.debtor)}` : ''}
        </span>
        <span className={layout.muted}>
          {item.status === 'PENDING'
            ? `${item.match.kind === 'AUTO' ? 'Associé par l’application' : `Associé par ${item.match.decidedBy ?? '—'}`}, appliqué ${item.match.applyAfter ? `vers ${new Date(item.match.applyAfter).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })}` : 'bientôt'}`
            : item.match.kind === 'AUTO'
              ? 'Rapproché automatiquement'
              : `Rapproché par ${item.match.decidedBy ?? '—'}`}
        </span>
        {item.status === 'PENDING' && item.match.canAct && <Bouton label="Annuler" variant="secondary" size="sm" onPress={() => void undo(item.version)} />}
      </div>
    );
  if (item.status === 'OUT_OF_SCOPE') return <Bouton label="Remettre à associer" variant="secondary" size="sm" onPress={() => void scope(false)} />;
  if (item.status !== 'TO_MATCH') return <Badge label={BANK_STATUS_LABELS[item.status]} tone={STATUS_TONES[item.status]} />;
  const hits: { id: string; title: string; sub?: string; caseId: string; reference: string }[] = demo
    ? EXAMPLE_CASES.map((item) => ({ id: item.id, title: item.debtor, sub: item.reference, caseId: item.id, reference: item.reference }))
    : (found.data ?? [])
        .filter((hit) => hit.kind === 'DEBTOR')
        .map((hit) => ({ id: hit.id, title: hit.title, sub: hit.sub, caseId: hit.href.split('/').at(-1) ?? '', reference: hit.title }));
  return (
    <div className={layout.stack}>
      {item.failure && <Alerte tone="warning" compact text={FAILURES[item.failure] ?? 'L’association n’a pas pu être appliquée : associez de nouveau.'} />}
      {item.amount > 0 &&
        item.proposals.map((proposal) => (
          <div key={proposal.caseId} className={layout.between}>
            <span>
              <strong>{proposal.reference}</strong> · {companyName(proposal.debtor)}
              <span className={layout.muted}>{` · ${proposal.score} % · ${proposal.reasons.map((reason) => MATCH_REASON_LABELS[reason]).join(', ')}`}</span>
            </span>
            {proposal.canAct && (
              <Bouton label="Associer" size="sm" ariaLabel={`Associer au dossier ${proposal.reference}`} onPress={() => associate(proposal)} />
            )}
          </div>
        ))}
      {item.amount > 0 && (
        <div className={layout.inline}>
          <ChampChoix
            label="Autre dossier"
            hideLabel
            placeholder="Associer à un autre dossier…"
            value={other}
            options={hits.map((hit) => ({ value: hit.id, label: hit.title, hint: hit.sub }))}
            onSearch={setSearch}
            loading={found.isFetching}
            onChange={(value) => {
              setOther(value);
              const hit = hits.find((candidate) => candidate.id === value);
              // A transfer announced on that case is reconciled, never recorded twice: the API refuses otherwise.
              if (hit) associate({ caseId: hit.caseId, reference: hit.reference, debtor: hit.title, mode: 'RECORD' });
            }}
            emptyText="Aucun dossier"
          />
        </div>
      )}
      <Bouton label="Hors recouvrement" variant="secondary" size="sm" onPress={() => void scope(true)} />
    </div>
  );
}
