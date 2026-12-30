import {
  companyName,
  formatExact,
  formatDate,
  REMITTANCE_STATE_LABELS,
  remittanceBatch,
  statementPeriod,
  remittanceBatches,
  remittanceClawbacks,
  remittanceDraft,
  REMITTANCE_METHOD_LABELS,
  remittanceLines,
  type RemittanceClawback,
  type RemittanceLine,
  type RemittanceRow,
  type RemittanceState,
} from '@legarec/contracts';
import { AffichageCompact, Alerte, Avis, Badge, Bouton, Carte, EtatListe, Onglets, Tableau, useConfirm, usePages, useToast, type Tone } from '@legarec/ui';
import { use, useState, type Dispatch, type SetStateAction } from 'react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import { useStatementPdf } from './billingPdf';
import type { CreditNotePrefill } from './CreditNotes';
import layout from '@legarec/ui/layout.module.css';
import css from './Remittances.module.css';

const TONES: Record<RemittanceState, Tone> = {
  READY: 'success',
  BELOW_MINIMUM: 'neutral',
  NO_ACCOUNT: 'danger',
  NO_MANDATE: 'danger',
  RETAINED: 'warning',
  PAID: 'marine',
};
const STEPS = [
  ['Préparation', 'Calculée par l’application sur les paiements définitifs'],
  ['Validation', 'Directeur, ou Responsable par délégation'],
  ['Virements', 'Saisis à la banque, puis marqués versés'],
  ['Relevés', 'Envoyés aux créanciers avec la facture'],
] as const;
const TABS = [
  ['draft', 'À valider'],
  ['todo', 'Virements à faire'],
  ['paid', 'Versés'],
] as const;
type Tab = (typeof TABS)[number][0];
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

const isMade = (row: RemittanceRow) => row.state === 'READY' || row.state === 'PAID';

interface Detail {
  onPress: (row: RemittanceRow) => void;
  open: (row: RemittanceRow) => boolean;
  when: (row: RemittanceRow) => boolean;
}
/** Opens the payments behind a row, under the batch. */
function DetailButton({ row, detail }: { row: RemittanceRow; detail: Detail }) {
  if (!detail.when(row) || row.payments === 0) return null;
  const label = detail.open(row) ? 'Masquer' : 'Détail';
  return (
    <Bouton
      label={label}
      variant="secondary"
      size="sm"
      ariaLabel={`${label} : encaissements de ${companyName(row.creditor)}`}
      expanded={detail.open(row)}
      onPress={() => detail.onPress(row)}
    />
  );
}

/** The columns of a batch, the same whether it waits or was validated: nothing is typed by hand. */
function columns(
  onRetain?: (row: RemittanceRow) => void,
  statement?: { onPress: (row: RemittanceRow) => void; pending: (row: RemittanceRow) => boolean },
  detail?: Detail,
  onCreditNote?: (row: RemittanceRow) => void,
) {
  return [
    {
      key: 'creditor',
      label: 'Créancier',
      value: (row: RemittanceRow) => ({ text: companyName(row.creditor), sub: `${row.payments} encaissement${row.payments > 1 ? 's' : ''}`, strong: true }),
    },
    { key: 'collected', label: 'Encaissé', align: 'right' as const, value: (row: RemittanceRow) => formatExact(row.collected) },
    {
      key: 'fees',
      label: 'Honoraires TTC',
      align: 'right' as const,
      value: (row: RemittanceRow) => (row.feesGross ? { text: `−\u00a0${formatExact(row.feesGross)}`, sub: `${formatExact(row.feesNet)} HT` } : '—'),
    },
    {
      key: 'toPay',
      label: 'À verser',
      align: 'right' as const,
      value: (row: RemittanceRow) => ({
        text: row.state === 'BELOW_MINIMUM' ? 'reporté' : formatExact(row.toPay),
        // A credit note given back with this remittance (question 69, V2), a cheque unpaid taken back (question 297).
        sub:
          [row.credits ? `dont ${formatExact(row.credits)} d’avoir` : '', row.clawbacks ? `après ${formatExact(row.clawbacks)} de reprise` : '']
            .filter(Boolean)
            .join(' · ') || undefined,
        strong: true,
      }),
    },
    { key: 'account', label: 'Compte', value: (row: RemittanceRow) => ({ text: row.account ?? '—', mono: true }) },
    {
      key: 'state',
      label: 'Contrôle',
      render: (row: RemittanceRow) => <Badge label={REMITTANCE_STATE_LABELS[row.state]} tone={TONES[row.state]} />,
    },
    ...(detail && !onRetain ? [{ key: 'detail', label: 'Encaissements', render: (row: RemittanceRow) => <DetailButton row={row} detail={detail} /> }] : []),
    ...(onRetain
      ? [
          {
            key: 'action',
            label: 'Actions',
            // One column for both (27/12/2026): a creditor with nothing to keep back no longer leaves a hole.
            render: (row: RemittanceRow) => (
              <span className={css.actions}>
                {detail && <DetailButton row={row} detail={detail} />}
                {row.state === 'READY' && (
                  <Bouton
                    label="Retenir"
                    variant="secondary"
                    size="sm"
                    ariaLabel={`Retenir ${companyName(row.creditor)} de ce lot`}
                    onPress={() => onRetain(row)}
                  />
                )}
              </span>
            ),
          },
        ]
      : [
          { key: 'invoice', label: 'Facture', value: (row: RemittanceRow) => ({ text: row.invoice ?? '—', mono: true, identifier: !!row.invoice }) },
          { key: 'reason', label: 'Motif', value: (row: RemittanceRow) => row.reason ?? '' },
          ...(statement
            ? [
                {
                  key: 'statement',
                  label: 'Relevé',
                  render: (row: RemittanceRow) =>
                    isMade(row) ? (
                      <Bouton
                        label="PDF"
                        variant="secondary"
                        size="sm"
                        ariaLabel={`PDF : relevé de reversement de ${companyName(row.creditor)}`}
                        loading={statement.pending(row)}
                        onPress={() => statement.onPress(row)}
                      />
                    ) : null,
                },
              ]
            : []),
          ...(onCreditNote
            ? [
                {
                  key: 'creditNote',
                  label: 'Avoir',
                  render: (row: RemittanceRow) =>
                    isMade(row) && row.invoice ? (
                      <Bouton
                        label="Préparer l’avoir"
                        variant="secondary"
                        size="sm"
                        ariaLabel={`Préparer l’avoir sur ${row.invoice} (${companyName(row.creditor)})`}
                        onPress={() => onCreditNote(row)}
                      />
                    ) : null,
                },
              ]
            : []),
        ]),
  ];
}

/**
 * « Détail des encaissements » of a row: each payment behind it, and the opening fee of a case taken once (question 156).
 * In the batch to validate, the tax is that of the invoice, computed at the validation: before tax only.
 */
function PaymentsDetail({ path, creditor, onClose }: { path: string; creditor: string; onClose: () => void }) {
  const { data, isPending, error, refetch } = useApi(remittanceLines, path);
  const lines = data?.lines ?? [];
  const withVat = lines.some((line) => line.feeVat !== null);
  return (
    <Carte
      title={`Encaissements de ${creditor}`}
      description={
        data
          ? `${lines.filter((line) => line.kind === 'PAYMENT').length} encaissements · ${formatExact(lines.reduce((sum, line) => sum + line.amount, 0))}`
          : ' '
      }
      actionLabel="Fermer"
      onAction={onClose}
      padding="none"
    >
      <Tableau
        caption={`Encaissements de ${creditor}`}
        hideCaption
        bordered={false}
        dense
        tight
        narrowCards="wide"
        rows={lines.map((line, index) => ({ ...line, key: `${index}` }))}
        rowId={(line) => line.key}
        state={
          error
            ? { kind: 'error', onAction: () => void refetch() }
            : isPending
              ? { kind: 'loading' }
              : lines.length
                ? undefined
                : { kind: 'empty', title: 'Aucun encaissement', text: 'Rien n’est plus à reverser à ce créancier pour ce lot.' }
        }
        columns={[
          { key: 'on', label: 'Reçu le', value: (line: RemittanceLine) => (line.on ? formatDate(line.on) : '—') },
          { key: 'case', label: 'Dossier', value: (line: RemittanceLine) => ({ text: line.reference, sub: line.externalReference ?? undefined, mono: true }) },
          { key: 'debtor', label: 'Débiteur', value: (line: RemittanceLine) => (line.debtor ? companyName(line.debtor) : 'Débiteur anonymisé') },
          {
            key: 'nature',
            label: 'Nature',
            value: (line: RemittanceLine) =>
              line.kind === 'OPENING_FEE' ? 'Frais d’ouverture' : `Encaissement${line.method ? ` · ${REMITTANCE_METHOD_LABELS[line.method]}` : ''}`,
          },
          {
            key: 'amount',
            label: 'Montant',
            align: 'right' as const,
            value: (line: RemittanceLine) => (line.kind === 'OPENING_FEE' ? '—' : formatExact(line.amount)),
          },
          {
            key: 'fee',
            label: withVat ? 'Honoraires TTC' : 'Honoraires HT',
            align: 'right' as const,
            value: (line: RemittanceLine) =>
              line.feeVat === null ? formatExact(line.feeNet) : { text: formatExact(line.feeNet + line.feeVat), sub: `${formatExact(line.feeNet)} HT` },
          },
        ]}
      />
    </Carte>
  );
}

/**
 * « Reprises » (question 297): each cheque declared unpaid after a remittance gave it, taken back from the next remittance
 * of its creditor; its commission, already invoiced, is corrected by a credit note (R6), prepared here and issued in
 * Facturation. Shown only when there is one.
 */
function Clawbacks() {
  const navigate = useNavigate();
  const { data, error, refetch } = useApi(remittanceClawbacks, '/remittances/clawbacks');
  if (error)
    return (
      <Alerte
        tone="danger"
        title="Reprises indisponibles"
        text="La liste des chèques impayés après reversement n’a pas pu être lue."
        actionLabel="Réessayer"
        onAction={() => void refetch()}
      />
    );
  const items = data?.items ?? [];
  if (!items.length) return null;
  const waiting = items.filter((item) => item.takenOn === null);
  return (
    <Carte
      title="Reprises"
      badge={waiting.length ? `${waiting.length} à reprendre` : undefined}
      badgeTone="warning"
      info="Chèques impayés après reversement : repris sur le prochain reversement du créancier. Leur commission se corrige par un avoir."
      padding="none"
    >
      <Tableau
        caption="Reprises sur les reversements"
        hideCaption
        bordered={false}
        dense
        tight
        narrowCards="wide"
        rows={items}
        rowId={(item) => item.id}
        columns={[
          { key: 'creditor', label: 'Créancier', value: (item: RemittanceClawback) => ({ text: item.creditor, strong: true }) },
          {
            key: 'case',
            label: 'Dossier',
            value: (item: RemittanceClawback) => ({ text: item.reference, sub: item.cheque ? `Chèque ${item.cheque}` : undefined, mono: true }),
          },
          { key: 'bounced', label: 'Impayé le', value: (item: RemittanceClawback) => formatDate(item.bouncedOn) },
          { key: 'remitted', label: 'Reversé le', value: (item: RemittanceClawback) => formatDate(item.remittedOn) },
          {
            key: 'amount',
            label: 'Repris',
            align: 'right' as const,
            value: (item: RemittanceClawback) => ({ text: `−\u00a0${formatExact(item.amount)}`, strong: true }),
          },
          {
            key: 'fee',
            label: 'Commission facturée',
            align: 'right' as const,
            value: (item: RemittanceClawback) => ({
              text: formatExact(item.feeNet + item.feeVat),
              sub: `${formatExact(item.feeNet)} HT · ${item.invoice ?? '—'}`,
            }),
          },
          {
            key: 'state',
            label: 'Suite',
            render: (item: RemittanceClawback) =>
              item.takenOn ? <Badge label={`Repris le ${formatDate(item.takenOn)}`} tone="neutral" /> : <Badge label="À reprendre" tone="warning" />,
          },
          {
            key: 'creditNote',
            label: 'Avoir',
            render: (item: RemittanceClawback) =>
              item.invoice && item.feeNet > 0 ? (
                <Bouton
                  label="Préparer l’avoir"
                  variant="secondary"
                  size="sm"
                  ariaLabel={`Préparer l’avoir sur ${item.invoice} : chèque impayé du dossier ${item.reference}`}
                  // The credit note of the commission on this cheque, opened in Facturation; nothing written yet (R6).
                  onPress={() =>
                    void navigate('/facturation', {
                      state: {
                        creditNote: {
                          invoice: item.invoice!,
                          reason: `Chèque impayé${item.cheque ? ` n° ${item.cheque}` : ''} du dossier ${item.reference}, reversé le ${formatDate(item.remittedOn)}`,
                          commission: item.feeNet,
                        } satisfies CreditNotePrefill,
                      },
                    })
                  }
                />
              ) : null,
          },
        ]}
      />
    </Carte>
  );
}

export type Retained = { creditorId: string; reason: string }[];
/**
 * « Reversements », a section of Trésorerie since 22/12/2026 (docs/propositions, écran 3): the Director validates, or the
 * manager acting for them. `retained`: held by the page, so that another section opened meanwhile does not lose it.
 */
export function Remittances({ retained, setRetained }: { retained: Retained; setRetained: Dispatch<SetStateAction<Retained>> }) {
  const compact = use(AffichageCompact);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('draft');
  const [detailOf, setDetailOf] = useState<string | null>(null);
  const draft = useApi(remittanceDraft, '/remittances/draft');
  const batches = useApi(remittanceBatches, '/remittances');
  const data = draft.data;
  const kept = (row: RemittanceRow) => retained.some((item) => item.creditorId === row.creditorId);
  const rows = (data?.rows ?? []).map((row) =>
    kept(row) ? { ...row, state: 'RETAINED' as const, reason: retained.find((item) => item.creditorId === row.creditorId)!.reason } : row,
  );
  const ready = rows.filter((row) => row.state === 'READY');
  const total = ready.reduce((sum, row) => sum + row.toPay, 0);
  const sum = (pick: (row: RemittanceRow) => number) => ready.reduce((all, row) => all + pick(row), 0);
  const deferred = rows.filter((row) => row.state === 'BELOW_MINIMUM');
  const blocked = rows.filter((row) => row.state === 'NO_ACCOUNT' || row.state === 'NO_MANDATE');
  const todo = (batches.data?.items ?? []).filter((item) => item.status === 'VALIDATED');
  const paid = (batches.data?.items ?? []).filter((item) => item.status === 'PAID');

  const retain = (row: RemittanceRow) =>
    confirm({
      tone: 'danger',
      title: `Retenir ${companyName(row.creditor)} de ce lot ?`,
      body: 'Ses encaissements passent dans le lot suivant. Le motif est noté au journal d’audit.',
      confirmLabel: 'Retenir le créancier',
      reasonLabel: 'Motif de la retenue',
      reasonPlaceholder: 'Ex. : litige sur le mandat, compte à vérifier…',
      details: [
        { k: 'Créancier', v: companyName(row.creditor) },
        { k: 'Montant', v: formatExact(row.toPay) },
        { k: 'Lot suivant', v: 'ses encaissements y passent' },
      ],
      onConfirm: (reason) => {
        setRetained((list) => [...list, { creditorId: row.creditorId, reason }]);
        toast({
          message: `${companyName(row.creditor)} retenu de ce lot.`,
          undo: () => setRetained((list) => list.filter((item) => item.creditorId !== row.creditorId)),
        });
      },
    });

  const validate = () =>
    data &&
    confirm({
      title: 'Valider le lot de reversements ?',
      body: 'Une facture de commission est émise pour chaque créancier versé. Les virements restent à saisir à la banque.',
      confirmLabel: 'Valider le lot',
      details: [
        { k: 'Période', v: `paiements définitifs jusqu’au ${formatDate(data.until)}` },
        { k: 'Créanciers versés', v: String(ready.length) },
        { k: 'Encaissé', v: formatExact(sum((row) => row.collected)) },
        { k: 'Honoraires TTC', v: formatExact(sum((row) => row.feesGross)) },
        ...(sum((row) => row.clawbacks) ? [{ k: 'Reprises', v: formatExact(sum((row) => row.clawbacks)) }] : []),
        { k: 'À verser', v: formatExact(total) },
        ...(retained.length ? [{ k: 'Retenus', v: String(retained.length) }] : []),
      ],
      onConfirm: async () => {
        await change('/remittances', {
          schema: z.object({ id: z.string() }),
          body: {
            until: data.until,
            expected: ready.map((row) => ({ creditorId: row.creditorId, toPay: row.toPay, accountId: row.accountId })),
            retained,
          },
        });
        setRetained([]);
        setTab('todo');
        toast({ message: `Lot validé : ${ready.length} virement${ready.length > 1 ? 's' : ''} à faire, ${formatExact(total)}.` });
      },
    });

  const markPaid = (batch: z.infer<typeof remittanceBatches>['items'][number]) =>
    confirm({
      title: 'Marquer ces reversements comme versés ?',
      body: 'À faire une fois les virements saisis à la banque. Les relevés et les factures partent ensuite aux créanciers.',
      confirmLabel: 'Marquer comme versés',
      details: [
        { k: 'Lot', v: `paiements jusqu’au ${formatDate(batch.until)}` },
        { k: 'Total', v: formatExact(batch.total) },
        { k: 'Virements', v: String(batch.transfers) },
        { k: 'Date des virements', v: formatDate(today()) },
      ],
      onConfirm: async () => {
        await change(`/remittances/${batch.id}/paid`, { body: { paidOn: today(), expectedTotal: batch.total } });
        toast({ message: `Reversements du lot marqués comme versés le ${formatDate(today())}.` });
      },
    });

  const Notice = compact ? Avis : Alerte;
  return (
    <>
      <Onglets
        label="Étapes des reversements"
        items={TABS.map(([id, label]) => ({
          label,
          count: id === 'draft' ? ready.length : id === 'todo' ? todo.length : paid.length,
          selected: tab === id,
          pick: () => setTab(id),
        }))}
      />
      <ol className={css.steps} aria-label="Déroulement d’un lot">
        {STEPS.map(([title, text], index) => (
          <li
            key={title}
            className={css.step}
            title={compact ? text : undefined}
            aria-current={(tab === 'draft' ? 1 : tab === 'todo' ? 2 : 3) === index ? 'step' : undefined}
          >
            <span className={css.number} aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <strong>{title}</strong>
              <span>{text}</span>
            </div>
          </li>
        ))}
      </ol>
      {tab === 'draft' && (
        <>
          {blocked.map((row) => (
            <Notice
              key={row.creditorId}
              tone="warning"
              title={`${companyName(row.creditor)} : ${REMITTANCE_STATE_LABELS[row.state].toLowerCase()}`}
              text={
                row.state === 'NO_ACCOUNT'
                  ? 'Aucun compte de reversement confirmé par téléphone : ses encaissements attendent le lot suivant.'
                  : 'Un dossier encaissé n’a pas de mandat : sa commission ne peut pas être calculée.'
              }
              actionLabel="Voir le créancier"
              actionHref={`/creanciers/${row.creditorId}`}
            />
          ))}
          <Carte
            title="Lot à valider"
            description={
              data
                ? `Paiements définitifs jusqu’au ${formatDate(data.until)}, calculé par l’application, non modifiable à la main.`
                : 'Calculé par l’application, non modifiable à la main.'
            }
            padding="none"
            // What the button commits to stands beside it (27/12/2026).
            footer={
              <div className={css.foot}>
                <p className={css.note}>
                  <strong>
                    {ready.length} virement{ready.length > 1 ? 's' : ''} · {formatExact(total)} à verser.
                  </strong>{' '}
                  {ready.length > 0 && `Encaissé ${formatExact(sum((row) => row.collected))}, honoraires ${formatExact(sum((row) => row.feesGross))} TTC. `}
                  {deferred.length > 0 &&
                    `${formatExact(deferred.reduce((all, row) => all + row.collected, 0))} reportés : ${deferred.length} créancier${deferred.length > 1 ? 's' : ''} sous le seuil. `}
                  Seuls comptent les chèques encaissés et les virements rapprochés. Honoraires retenus TVA comprise ; frais refacturés jamais déduits.
                </p>
                {ready.length > 0 && <Bouton label="Valider le lot" kbd="N" onPress={validate} />}
              </div>
            }
          >
            <Tableau
              caption="Reversements du lot à valider"
              hideCaption
              bordered={false}
              columns={columns(retain, undefined, {
                onPress: (row) => setDetailOf(detailOf === row.creditorId ? null : row.creditorId),
                open: (row) => detailOf === row.creditorId,
                when: () => true,
              })}
              rows={rows}
              rowId={(row) => row.creditorId}
              dense
              tight
              narrowCards="wide"
              state={
                draft.error
                  ? { kind: 'error', onAction: () => void draft.refetch() }
                  : draft.isPending
                    ? { kind: 'loading' }
                    : rows.length
                      ? undefined
                      : { kind: 'empty', title: 'Rien à reverser', text: 'Aucun chèque encaissé ni virement rapproché depuis le dernier lot.' }
              }
            />
          </Carte>
          {detailOf && rows.some((row) => row.creditorId === detailOf) && (
            <PaymentsDetail
              path={`/remittances/draft/${detailOf}/lines`}
              creditor={companyName(rows.find((row) => row.creditorId === detailOf)!.creditor)}
              onClose={() => setDetailOf(null)}
            />
          )}
          <Clawbacks />
        </>
      )}
      {tab !== 'draft' && (
        <Batches
          items={tab === 'todo' ? todo : paid}
          all={batches.data?.items ?? []}
          onPaid={tab === 'todo' ? markPaid : undefined}
          loading={batches.isPending}
        />
      )}
    </>
  );
}

type BatchItem = z.infer<typeof remittanceBatches>['items'][number];
/** The day of a batch, as the portal of the creditor says it: paid, or else validated. */
const dayOfBatch = (batch: BatchItem) => batch.paidOn ?? batch.validatedAt.slice(0, 10);

function Batches({
  items,
  all,
  onPaid,
  loading,
}: {
  items: z.infer<typeof remittanceBatches>['items'];
  /** Every batch, the latest first: the statement of a batch starts the day after the one before it. */
  all: BatchItem[];
  onPaid?: (batch: z.infer<typeof remittanceBatches>['items'][number]) => void;
  loading: boolean;
}) {
  // A long history by pages, as Débiteurs (11/12/2026).
  const pages = usePages(items, 'lots', 'Pagination des lots de reversement', onPaid ? 'todo' : 'paid');
  if (loading) return <EtatListe kind="loading" />;
  if (!items.length) return <EtatListe kind="empty" title={onPaid ? 'Aucun virement à faire' : 'Aucun reversement versé'} />;
  return (
    <>
      {pages.shown.map((batch) => (
        <BatchCard
          key={batch.id}
          id={batch.id}
          period={statementPeriod(
            all.map((item) => ({ on: dayOfBatch(item) })),
            all.findIndex((item) => item.id === batch.id),
          )}
          onPaid={onPaid ? () => onPaid(batch) : undefined}
        />
      ))}
      {pages.bar}
    </>
  );
}

function BatchCard({ id, period, onPaid }: { id: string; period: { from: string; to: string }; onPaid?: () => void }) {
  const { data, isPending, error, refetch } = useApi(remittanceBatch, `/remittances/${id}`);
  const { fetchStatement, pending } = useStatementPdf();
  const navigate = useNavigate();
  const [detailOf, setDetailOf] = useState<string | null>(null);
  if (!data) return <EtatListe kind={error ? 'error' : isPending ? 'loading' : 'empty'} onAction={() => void refetch()} />;
  return (
    <>
      <Carte
        title={`Lot du ${formatDate(data.validatedAt.slice(0, 10))}`}
        badge={data.status === 'PAID' ? `Versé le ${formatDate(data.paidOn ?? '')}` : 'Virements à faire'}
        badgeTone={data.status === 'PAID' ? 'success' : 'warning'}
        description={`Paiements jusqu’au ${formatDate(data.until)} · validé par ${data.validatedBy} · ${formatExact(data.total)} en ${data.transfers} virement${data.transfers > 1 ? 's' : ''}`}
        padding="none"
        footer={
          onPaid && (
            <div className={layout.end}>
              <Bouton label="Marquer comme versés" variant="primary" onPress={onPaid} />
            </div>
          )
        }
      >
        <Tableau
          caption={`Reversements du lot du ${formatDate(data.validatedAt.slice(0, 10))}`}
          hideCaption
          bordered={false}
          columns={columns(
            undefined,
            {
              // « Relevé de reversement »: the lines of this creditor's remittance in the batch, then its period (lot P).
              onPress: (row) => void fetchStatement(row.creditorId, row.creditorId, { ...period, batchId: id }),
              pending: (row) => pending === row.creditorId,
            },
            {
              onPress: (row) => setDetailOf(detailOf === row.creditorId ? null : row.creditorId),
              open: (row) => detailOf === row.creditorId,
              when: isMade,
            },
            // « Préparer l'avoir »: the credit note on the invoice of this remittance, opened in Facturation, nothing written yet.
            (row) =>
              void navigate('/facturation', {
                state: {
                  creditNote: {
                    invoice: row.invoice!,
                    reason: `Correction du reversement du ${formatDate(dayOfBatch(data))} (paiements jusqu’au ${formatDate(data.until)})`,
                  } satisfies CreditNotePrefill,
                },
              }),
          )}
          rows={data.rows}
          rowId={(row) => row.creditorId}
          dense
          tight
          narrowCards="wide"
        />
      </Carte>
      {detailOf && data.rows.some((row) => row.creditorId === detailOf) && (
        <PaymentsDetail
          path={`/remittances/${id}/lines/${detailOf}`}
          creditor={data.rows.find((row) => row.creditorId === detailOf)!.creditor}
          onClose={() => setDetailOf(null)}
        />
      )}
    </>
  );
}
