import {
  centsMark,
  companyName,
  CREDIT_NOTE_FOLLOW_UP_LABELS,
  creditedVat,
  creditNotesData,
  formatCents,
  formatDate,
  formatSiren,
  fullName,
  parseCents,
  softCapitals,
  type CreditNoteDraft,
  type CreditNoteFollowUp,
  type CreditNoteRow,
  type CreditNoteScope,
  type CreditNotesData,
  directs,
} from '@legarec/contracts';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  ChampNombre,
  EtatListe,
  Feuille,
  Identifiant,
  Tableau,
  TexteIdentifiants,
  useConfirm,
  usePages,
  useToast,
  type Tone,
  BoutonRadio,
  GroupeRadio,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { listState, matches } from '../../shared/listState';
import { useBillingPdf, useSendDocument } from './billingPdf';
import { ModelSheet } from './ModelSheet';
import css from './Sheet.module.css';
import { DocumentAlerts, DocumentButton, FIRM_LABELS, Parties, PartyLines, SheetHead, SheetSide, Totals, useDocument, useSheetKeys, Words } from './SheetParts';
import type { Template } from './templates';

const PLACEHOLDER = /\[[A-ZÀ-ÖØ-Þ][^[\]]{2,}\]/gu;
const money = (value: number) => formatCents(value, { decimals: 'always' });
/** Typed amount, as the field shows it: « 208.80 », or « 208,80 » under the comma of the firm (14/12/2026); the other one typed is read too. */
const typed = (cents: number) => (cents / 100).toFixed(2).replace('.', centsMark());
type Failure = { kind: 'firm'; missing: string[] } | { kind: 'changed' } | { kind: 'debtor' } | { kind: 'error' };
/** Badge of a credit note in the list « Avoirs »: what became of its amount. */
export function creditNoteStatus(item: CreditNoteRow): { label: string; tone: Tone } {
  if (item.followUp === 'DEDUCTED') return { label: 'Déduit de la facture', tone: 'success' };
  if (item.followUp === 'TRANSFER') return { label: 'Remboursement par virement', tone: 'neutral' };
  return item.remittedOn
    ? { label: `Au reversement du ${formatDate(item.remittedOn).slice(0, 5)}`, tone: 'marine' }
    : { label: 'Au prochain reversement', tone: 'warning' };
}

/**
 * « Préparer l'avoir » from a row of Facturation › Reversements: the invoice of that remittance and a reason naming it,
 * carried by the navigation (never the address). Nothing is written before « Enregistrer le brouillon » or the issuance.
 */
export interface CreditNotePrefill {
  invoice: string;
  reason: string;
  /** A reprise (question 297): the commission billed on the cheque, before tax, typed on the line of the commission. */
  commission?: number;
}
export const creditNotePrefill = (state: unknown): CreditNotePrefill | null => {
  const wanted = (state as { creditNote?: Partial<CreditNotePrefill> } | null)?.creditNote;
  if (typeof wanted?.invoice !== 'string' || typeof wanted.reason !== 'string') return null;
  const commission = typeof wanted.commission === 'number' && Number.isInteger(wanted.commission) && wanted.commission > 0 ? wanted.commission : undefined;
  return { invoice: wanted.invoice, reason: wanted.reason, ...(commission ? { commission } : {}) };
};
/** The line of an invoice that bills the commission: « Honoraires de recouvrement » for a remittance, the first otherwise. */
const commissionLine = <T extends { label: string }>(lines: readonly T[]) =>
  lines.find((line) => line.label.startsWith('Honoraires de recouvrement')) ?? lines.find((line) => line.label.startsWith('Commission')) ?? lines[0];

/** The sheet of a credit note, on blue paper (docs/propositions, écran 4): corrects an invoice already issued. */
export function CreditNoteCreator({
  invoiceNumber,
  reason,
  commission,
  draft,
  templates,
  onIssued,
}: {
  invoiceNumber?: string;
  /** The reason a credit note prepared from a remittance opens with. */
  reason?: string;
  /** Prepared from a reprise: the commission to credit, before tax. */
  commission?: number;
  draft?: CreditNoteDraft;
  /** The templates of credit note the firm added (24/12/2026): without any, it prints as the invoice it corrects. */
  templates: Template[];
  onIssued: () => void;
}) {
  const { data, isPending, error, refetch } = useApi(creditNotesData, '/credit-notes');
  const [picked, setPicked] = useState<string | null>(null);
  const shell = (body: ReactNode) => (
    <div className={css.workspace}>
      <Feuille ton="bleue" label="Avoir à remplir">
        <div className={css.content}>{body}</div>
      </Feuille>
    </div>
  );
  if (!data) return shell(<EtatListe kind={error ? 'error' : isPending ? 'loading' : 'empty'} onAction={() => void refetch()} />);
  if (!data.invoices.length)
    return (
      <ModelSheet
        templateId="avoir"
        name="Avoir"
        title="Aucune facture à corriger"
        text="Voici le modèle d’avoir, avec des valeurs d’exemple. Il se remplit dès qu’une facture émise, pas encore annulée, peut recevoir un avoir."
      />
    );
  // The invoice asked for (by its button, or by a draft): never another one in its place.
  const asked = draft
    ? data.invoices.find((item) => item.id === draft.invoiceId)
    : invoiceNumber
      ? data.invoices.find((item) => item.number === invoiceNumber)
      : data.invoices[0];
  const initial = picked ?? asked?.id;
  if (!initial)
    return shell(
      <>
        <Alerte
          tone="warning"
          title="Facture déjà annulée ou introuvable"
          text={`${draft?.invoice ?? invoiceNumber ?? 'Cette facture'} ne peut plus recevoir d’avoir. Choisissez une autre facture.`}
        />
        <Champ
          label="Facture à corriger"
          type="select"
          value=""
          options={[
            { value: '', label: 'Choisir une facture' },
            ...data.invoices.map((item) => ({
              value: item.id,
              label: `${item.number} · ${companyName(item.client.name, item.client.legalName)} · ${money(item.left)} TTC`,
            })),
          ]}
          onChange={(value) => setPicked(value || null)}
        />
      </>,
    );
  return (
    <Form
      key={`${data.invoices.map((item) => `${item.id}:${item.left}`).join()}`}
      data={data}
      initialId={initial}
      draft={asked && !picked ? draft : undefined}
      templates={templates}
      reason={draft ? undefined : reason}
      commission={draft || picked ? undefined : commission}
      onIssued={onIssued}
      onReload={() => void refetch()}
    />
  );
}

function Form({
  data,
  initialId,
  draft,
  templates,
  reason: initialReason,
  commission,
  onIssued,
  onReload,
}: {
  data: CreditNotesData;
  initialId: string;
  draft?: CreditNoteDraft;
  templates: Template[];
  reason?: string;
  commission?: number;
  onIssued: () => void;
  onReload: () => void;
}) {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const first = data.invoices.find((item) => item.id === initialId)!;
  const [invoiceId, setInvoiceId] = useState(first.id);
  const invoice = data.invoices.find((item) => item.id === invoiceId) ?? first;
  const settled = invoice.settledOn !== null;
  const [scope, setScope] = useState<CreditNoteScope>(draft?.scope ?? 'PARTIAL');
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    if (draft) return Object.fromEntries(draft.lines.map((item) => [item.lineId, typed(item.net)]));
    const line = commission ? commissionLine(first.lines) : undefined;
    return line && commission ? { [line.id]: typed(commission) } : {};
  });
  const [reason, setReason] = useState(draft?.reason ?? initialReason ?? '');
  const [wanted, setWanted] = useState(draft?.templateId ?? '');
  // Hidden or removed since the draft: that of the invoice again.
  const templateId = templates.some((item) => item.id === wanted) ? wanted : null;
  const [chosen, setChosen] = useState<CreditNoteFollowUp | null>(draft?.followUp ?? null);
  // A draft belongs to its invoice: another invoice chosen, and it is a new draft.
  const [saved, setSaved] = useState(draft ? { id: draft.id, invoiceId: draft.invoiceId } : null);
  const draftId = saved?.invoiceId === invoice.id ? saved.id : null;
  const [shown, setShown] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const followUp: CreditNoteFollowUp = settled ? (chosen === 'TRANSFER' ? 'TRANSFER' : 'NEXT_REMITTANCE') : 'DEDUCTED';

  const lines = invoice.lines.map((line) => {
    const text = scope === 'TOTAL' ? typed(line.leftNet) : (amounts[line.id] ?? typed(0));
    const net = scope === 'TOTAL' ? line.leftNet : parseCents(text || '0');
    const problem =
      net === null || net < 0 ? 'Indiquez un montant, par exemple 208.80.' : net > line.leftNet ? `Au plus ${money(line.leftNet)} HT.` : undefined;
    const credited = problem ? 0 : (net ?? 0);
    return { line, text, net: credited, vat: creditedVat(line, credited), problem };
  });
  const net = lines.reduce((sum, item) => sum + item.net, 0);
  const vat = lines.reduce((sum, item) => sum + item.vat, 0);
  const gross = net + vat;
  const errors = {
    reason: reason.trim() ? undefined : 'Indiquez le motif.',
    total: net > 0 ? undefined : 'Indiquez un montant à créditer.',
  };
  const { sheet, focusOn, onLineKey } = useSheetKeys();
  const invalid = lines.some((item) => item.problem) || Object.values(errors).some(Boolean);
  const pick = (id: string) => {
    setInvoiceId(id);
    setAmounts({});
    setChosen(null);
    setFailure(null);
  };
  const body = () => ({
    invoiceId: invoice.id,
    scope,
    lines: scope === 'TOTAL' ? [] : lines.filter((item) => item.net > 0).map((item) => ({ lineId: item.line.id, net: item.net })),
    reason: reason.trim(),
    templateId,
  });
  const sequel =
    followUp === 'NEXT_REMITTANCE'
      ? data.nextRemittance
        ? `Ajouté au reversement du ${formatDate(data.nextRemittance)}`
        : 'Ajouté au prochain reversement'
      : followUp === 'TRANSFER'
        ? 'Remboursé par virement, à la main'
        : 'Déduit de la facture';
  const saveDraft = async () => {
    const sent = { ...body(), followUp: settled ? followUp : 'DEDUCTED' };
    if (draftId) await change(`/credit-notes/drafts/${draftId}`, { method: 'PUT', body: sent });
    else setSaved({ id: (await change('/credit-notes/drafts', { body: sent, schema: z.object({ id: z.string() }) })).id, invoiceId: invoice.id });
    toast({ message: 'Brouillon enregistré. Vous seul le voyez.' });
  };
  const issue = () => {
    setShown(true);
    if (invalid) {
      focusOn('[aria-invalid="true"]');
      return;
    }
    confirm({
      title: `Émettre l’avoir sur ${invoice.number} ?`,
      body: 'Il ne pourra plus être modifié. La facture d’origine reste inchangée.',
      confirmLabel: 'Émettre l’avoir',
      details: [
        { k: 'Numéro', v: `${data.nextNumber} (numéro provisoire)` },
        { k: 'Facture corrigée', v: `${invoice.number} du ${formatDate(invoice.issuedOn)}` },
        { k: 'Client', v: `${softCapitals(invoice.client.legalName)}${invoice.client.siren ? ` · SIREN ${formatSiren(invoice.client.siren)}` : ''}` },
        { k: 'Motif', v: reason.trim() },
        { k: 'Total HT', v: money(net) },
        { k: 'TVA 20 %', v: money(vat) },
        { k: 'Total TTC', v: money(gross) },
        { k: 'Suite', v: sequel },
        ...(directs(user.role) ? [] : [{ k: 'Pour le compte de', v: `${fullName(user.directorName)}, Directeur` }]),
      ],
      onConfirm: async () => {
        try {
          const made = await change('/credit-notes', {
            body: { ...body(), followUp, expectedLeft: invoice.left, draftId },
            schema: z.object({ id: z.string(), number: z.string() }),
          });
          toast({ message: `Avoir ${made.number} émis.` });
          onIssued();
        } catch (problem) {
          const code = problem instanceof ApiError ? (problem.body as { code?: string; missing?: string[] } | null) : null;
          setFailure(
            code?.code === 'FIRM_INCOMPLETE'
              ? { kind: 'firm', missing: code.missing ?? [] }
              : code?.code === 'CHANGED'
                ? { kind: 'changed' }
                : code?.code === 'DEBTOR_NAME'
                  ? { kind: 'debtor' }
                  : { kind: 'error' },
          );
        }
      },
    });
  };
  const missingFirm = Object.entries(data.firm).flatMap(([field, value]) => (value.trim() ? (value.match(PLACEHOLDER) ?? []) : [field]));
  // On a phone the refusal is written under the sheet, or on its reason: it comes into view.
  const alerts = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!failure) return;
    const place = failure.kind === 'debtor' ? sheet.current?.querySelector('[aria-invalid="true"]') : alerts.current;
    place?.scrollIntoView({ block: 'center' });
  }, [failure, sheet]);
  const firmGaps = (failure?.kind === 'firm' && failure.missing.length ? failure.missing : missingFirm).map((item) => FIRM_LABELS[item] ?? item);

  const document = useDocument('/credit-notes/preview', { ...body(), followUp, number: data.nextNumber });
  const { words } = document;
  const clientName = softCapitals(invoice.client.legalName);
  const [, ...clientLines] = words?.client ?? [];
  // As an invoice without a price; an amount that cannot be read is said on its line instead, once asked to issue.
  const nothing = net === 0 && !lines.some((item) => item.problem);
  return (
    <>
      {failure?.kind !== 'firm' && <DocumentAlerts document={document} />}
      <div className={css.workspace}>
        <Feuille ton="bleue" label="Avoir à remplir">
          <div ref={sheet} className={css.content}>
            <SheetHead kind="Avoir" numberLabel="N° d’avoir" number={data.nextNumber} words={words} />
            <Champ
              label="Facture à corriger"
              type="select"
              value={invoice.id}
              options={data.invoices.map((item) => ({
                value: item.id,
                label: `${item.number} · ${companyName(item.client.name, item.client.legalName)} · ${money(item.left)} TTC`,
              }))}
              help={`Émise le ${formatDate(invoice.issuedOn)} · ${settled ? `déduite du reversement du ${formatDate(invoice.settledOn!)}` : 'non réglée'} · ${
                invoice.credited ? `${invoice.credited} avoir${invoice.credited > 1 ? 's' : ''} à ce jour` : 'aucun avoir à ce jour'
              }`}
              onChange={pick}
            />
            <Parties names={['Émetteur', 'Client']} issuer={words?.issuer ?? [data.firm.name, data.firm.address, data.firm.phone]}>
              <strong>{clientName}</strong>
              <PartyLines lines={clientLines} />
            </Parties>
            <GroupeRadio label="Étendue" value={scope} onChange={setScope} className={css.choices}>
              {(
                [
                  ['PARTIAL', 'Avoir partiel', 'Vous choisissez les montants'],
                  ['TOTAL', 'Avoir total', `Annule la facture : ${money(invoice.left)} TTC`],
                ] as const
              ).map(([id, label, hint]) => (
                <label key={id} className={css.choice} data-on={scope === id || undefined}>
                  <span className={layout.inline}>
                    <BoutonRadio value={id} />
                    <strong>{label}</strong>
                  </span>
                  <span className={layout.hint}>{hint}</span>
                </label>
              ))}
            </GroupeRadio>
            <div onKeyDown={(event) => onLineKey(event, lines.length)} className={css.lines}>
              <div className={`${css.line} ${css.credit} ${css.lineHead}`} aria-hidden>
                <span>Ligne de la facture</span>
                <span>Facturé HT</span>
                <span>À créditer HT</span>
              </div>
              {lines.map((item, index) => (
                <div key={item.line.id} data-line={index} className={`${css.line} ${css.credit}`}>
                  <span>
                    <TexteIdentifiants text={item.line.label} />
                  </span>
                  <div className={css.amount}>
                    <span className={css.caption}>Facturé HT</span>
                    <span>{money(item.line.leftNet)}</span>
                  </div>
                  <div data-cell="credit">
                    <span aria-hidden className={css.caption}>
                      À créditer HT
                    </span>
                    <ChampNombre
                      label={`À créditer, ${item.line.label}`}
                      hideLabel
                      kind="amount"
                      min={0}
                      suffix="€"
                      value={item.text}
                      readOnly={scope === 'TOTAL'}
                      error={shown ? item.problem : undefined}
                      onChange={(value) => setAmounts({ ...amounts, [item.line.id]: value })}
                    />
                  </div>
                </div>
              ))}
            </div>
            <Totals
              rows={[
                { label: 'Total HT', value: money(net) },
                { label: 'TVA 20 %', value: money(vat) },
              ]}
              grand={{ label: 'Total de l’avoir TTC', value: money(gross) }}
            />
            <Champ
              label="Motif"
              type="textarea"
              required
              rows={2}
              value={reason}
              maxLength={1000}
              help="Imprimé sur l’avoir. Citez le dossier, jamais le nom du débiteur."
              error={
                failure?.kind === 'debtor'
                  ? 'Le motif contient le nom d’un débiteur : citez plutôt la référence du dossier.'
                  : shown
                    ? errors.reason
                    : undefined
              }
              onChange={(value) => {
                setReason(value);
                if (failure?.kind === 'debtor') setFailure(null);
              }}
            />
            <div className={css.fields}>
              <h3>Suite</h3>
              {settled ? (
                <GroupeRadio label="Suite" value={followUp} onChange={setChosen} className={css.choices}>
                  {(
                    [
                      ['NEXT_REMITTANCE', data.nextRemittance ? `Ajouté au lot du ${formatDate(data.nextRemittance)}` : 'Ajouté au prochain lot'],
                      ['TRANSFER', 'Remboursé à part, à la main'],
                    ] as const
                  ).map(([id, hint]) => (
                    <label key={id} className={css.choice} data-on={followUp === id || undefined}>
                      <span className={layout.inline}>
                        <BoutonRadio value={id} />
                        <strong>{CREDIT_NOTE_FOLLOW_UP_LABELS[id]}</strong>
                      </span>
                      <span className={layout.hint}>{hint}</span>
                    </label>
                  ))}
                </GroupeRadio>
              ) : (
                <span className={layout.text}>
                  <strong>Déduit de la facture</strong>
                  <span className={layout.hint}>Le reste à payer diminue d’autant.</span>
                </span>
              )}
            </div>
            {templates.length > 0 && (
              <Champ
                label="Modèle"
                type="select"
                value={templateId ?? ''}
                options={[{ value: '', label: 'Avoir' }, ...templates.map((item) => ({ value: item.id, label: item.label }))]}
                onChange={setWanted}
              />
            )}
            {/* Its reason and its follow-up are the fields above. */}
            <Words blocks={(words?.after ?? []).filter((block) => !block.boxed)} waiting={document.waiting} />
          </div>
        </Feuille>
        <SheetSide
          total={{ label: 'Total de l’avoir TTC', value: money(gross) }}
          reason={nothing ? errors.total : undefined}
          draft={<Bouton variant="secondary" label="Enregistrer le brouillon" onPress={() => void saveDraft().catch(() => setFailure({ kind: 'error' }))} />}
          issue={<Bouton label="Émettre l’avoir" disabled={nothing} onPress={issue} />}
        >
          <div ref={alerts} className={css.info} hidden={!failure || failure.kind === 'debtor'}>
            {failure?.kind === 'firm' && (
              <Alerte
                tone="danger"
                title="Identité du cabinet incomplète"
                text={
                  firmGaps.length
                    ? `${firmGaps.join(', ')} : à saisir dans Paramètres › Cabinet.`
                    : 'Une valeur de l’identité du cabinet manque : à compléter dans Paramètres › Cabinet.'
                }
                actionLabel="Ouvrir Paramètres"
                actionHref="/parametres/cabinet"
              />
            )}
            {failure?.kind === 'changed' && (
              <Alerte
                tone="warning"
                title="Un autre avoir vient d’être émis"
                text="La facture a changé depuis l’affichage. Vérifiez le reste facturé avant de continuer."
                actionLabel="Recharger"
                onAction={onReload}
              />
            )}
            {failure?.kind === 'error' && (
              <Alerte
                tone="danger"
                title="L’avoir n’a pas été émis."
                text="Aucun numéro n’a été attribué. Votre saisie est conservée : réessayez."
                actionLabel="Réessayer"
                onAction={issue}
              />
            )}
          </div>
          <DocumentButton title={`Avoir ${data.nextNumber}`} document={document} />
          <span className={layout.hint}>
            Reste facturé sur <Identifiant value={invoice.number} /> : {money(invoice.left - gross)}
          </span>
        </SheetSide>
      </div>
    </>
  );
}

export type CreditNoteListRow =
  | { kind: 'draft'; id: string; draft: CreditNoteDraft; client: string; status: string }
  | { kind: 'issued'; id: string; item: CreditNoteRow; client: string; status: string };
/** The drafts, then the credit notes issued: what the tab « Avoirs » lists, filters and counts. */
export const creditNoteRows = (data: CreditNotesData | undefined): CreditNoteListRow[] => [
  ...(data?.drafts ?? []).map((draft) => ({ kind: 'draft' as const, id: draft.id, draft, client: draft.client, status: 'Brouillon' })),
  ...(data?.items ?? []).map((item) => ({ kind: 'issued' as const, id: item.id, item, client: item.client.name, status: creditNoteStatus(item).label })),
];

/** Onglet « Avoirs ». The sending to the creditor from one's mailbox comes with the sendings (lot R, V3). */
export function CreditNotesList({
  query,
  client,
  status,
  onResume,
  onClear,
}: {
  query: string;
  client: string;
  status: string;
  onResume: (draft: CreditNoteDraft) => void;
  onClear: () => void;
}) {
  const { data, isPending, error, refetch } = useApi(creditNotesData, '/credit-notes');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { fetchPdf, pending } = useBillingPdf();
  const sending = useSendDocument();
  const rows = creditNoteRows(data).filter(
    (row) =>
      (client === 'all' || row.client === client) &&
      (status === 'all' || row.status === status) &&
      (row.kind === 'draft'
        ? matches(query, row.draft.invoice, row.client)
        : matches(query, row.item.number, row.client, row.item.invoice, row.item.client.siren ?? '')),
  );
  const pages = usePages(rows, 'avoirs', 'Pagination des avoirs', [client, status, query].join('|'));
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun avoir',
    emptyText: 'Un avoir se crée depuis une facture émise, avec le bouton « Avoir ».',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro d’avoir ou de facture.',
    onRetry: () => void refetch(),
    onClear,
  });
  const remove = (draft: CreditNoteDraft) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer ce brouillon d’avoir ?',
      body: 'Le brouillon n’a pas de numéro : rien n’est émis ni envoyé.',
      confirmLabel: 'Supprimer le brouillon',
      details: [
        { k: 'Facture', v: draft.invoice },
        { k: 'Client', v: companyName(draft.client) },
      ],
      onConfirm: async () => {
        await change(`/credit-notes/drafts/${draft.id}`, { method: 'DELETE' });
        toast({ message: 'Brouillon supprimé.' });
      },
    });
  return (
    <Carte title="Avoirs" description={`${rows.length} documents · l’envoi au créancier depuis votre boîte arrive avec les envois`} padding="none">
      <Tableau
        caption="Avoirs"
        hideCaption
        narrowCards="wide"
        tight
        bordered={false}
        rows={pages.shown}
        rowId={(row) => row.id}
        state={state}
        columns={[
          {
            key: 'number',
            label: 'Numéro',
            value: (row) => (row.kind === 'draft' ? { text: 'Brouillon', strong: true } : { text: row.item.number, strong: true, identifier: true }),
          },
          {
            key: 'client',
            label: 'Client',
            value: (row) => ({
              text: companyName(row.client),
              sub: row.kind === 'issued' && row.item.client.siren ? `SIREN ${formatSiren(row.item.client.siren)}` : undefined,
            }),
          },
          {
            key: 'invoice',
            label: 'Facture corrigée',
            value: (row) =>
              row.kind === 'draft'
                ? { text: row.draft.invoice, identifier: true }
                : {
                    text: row.item.invoice,
                    identifier: true,
                    sub: `statut : ${row.item.invoiceStatus === 'CANCELLED' ? 'Annulée par avoir' : 'Avoir partiel'}`,
                  },
          },
          {
            key: 'date',
            label: 'Date',
            sortValue: (row) => (row.kind === 'draft' ? row.draft.updatedAt : row.item.issuedOn),
            value: (row) => formatDate(row.kind === 'draft' ? row.draft.updatedAt.slice(0, 10) : row.item.issuedOn),
          },
          {
            key: 'amount',
            label: 'Montant TTC',
            align: 'right',
            value: (row) => ({ text: row.kind === 'draft' ? '—' : formatCents(row.item.gross, { decimals: 'always' }), strong: true }),
          },
          {
            key: 'status',
            label: 'Statut',
            render: (row) =>
              row.kind === 'draft' ? <Badge label="Brouillon" tone="neutral" /> : <Badge label={row.status} tone={creditNoteStatus(row.item).tone} />,
          },
          {
            key: 'actions',
            label: 'Actions',
            render: (row) =>
              row.kind === 'draft' ? (
                <span className={layout.inline}>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Reprendre"
                    ariaLabel={`Reprendre le brouillon sur ${row.draft.invoice}`}
                    onPress={() => onResume(row.draft)}
                  />
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Supprimer"
                    ariaLabel={`Supprimer le brouillon sur ${row.draft.invoice}`}
                    onPress={() => remove(row.draft)}
                  />
                </span>
              ) : (
                <span className={layout.inline}>
                  <Bouton
                    variant="ghost"
                    size="sm"
                    icon="eye"
                    iconOnly
                    label="Aperçu"
                    ariaLabel={`Aperçu de ${row.item.number}`}
                    loading={pending === row.item.id}
                    onPress={() => void fetchPdf(row.item.id, `Avoir ${row.item.number}`)}
                  />
                  <Bouton
                    variant="ghost"
                    size="sm"
                    label="Envoyer"
                    icon="send"
                    iconOnly
                    ariaLabel={`Envoyer ${row.item.number} au créancier`}
                    loading={sending.pending === row.item.id}
                    onPress={() => void sending.send(row.item.id, 'CREDIT_NOTE')}
                  />
                </span>
              ),
          },
        ]}
      />
      {pages.bar}
    </Carte>
  );
}
