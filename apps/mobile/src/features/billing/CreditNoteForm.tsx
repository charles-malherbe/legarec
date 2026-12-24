import {
  CREDIT_NOTE_FOLLOW_UP_LABELS,
  directs,
  formatDate,
  formatSiren,
  fullName,
  softCapitals,
  type CreditNoteDraft,
  type CreditNoteFollowUp,
  type CreditNoteScope,
  type CreditNotesData,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { RefusedError } from '../../lib/refusals';
import { useUser } from '../../lib/session';
import { useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Select } from '../../ui/forms';
import { Button, Card, Fact, Field, Notice, Txt } from '../../ui/kit';
import { ForDirector } from '../Page';
import { useKeepTyped } from '../useKeepTyped';
import { commissionLine, creditedLines, firmGaps, invoiceText, missingOf, money, sequelOf, typedMoney } from './billing';
import { KindSelect } from './DocumentForm';
import type { CreditNotePrefill } from './handOver';

const NO_REASON = 'Indiquez le motif : il est imprimé sur l’avoir.';

/** « Avoir »: corrects an invoice already issued, line by line; its number is drawn at the issuance. */
export function CreditNoteForm(props: {
  data: CreditNotesData;
  initialId: string;
  draft?: CreditNoteDraft;
  prefill?: CreditNotePrefill;
  onReload: () => void;
}) {
  const { data, initialId, draft, prefill, onReload } = props;
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [invoiceId, setInvoiceId] = useState(initialId);
  const invoice = data.invoices.find((item) => item.id === invoiceId) ?? data.invoices[0]!;
  const settled = invoice.settledOn !== null;
  const [scope, setScope] = useState<CreditNoteScope>(draft?.scope ?? 'PARTIAL');
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    if (draft) return Object.fromEntries(draft.lines.map((item) => [item.lineId, typedMoney(item.net)]));
    const line = prefill?.commission ? commissionLine(invoice.lines) : undefined;
    return line && prefill?.commission ? { [line.id]: typedMoney(prefill.commission) } : {};
  });
  const [reason, setReason] = useState(draft?.reason ?? prefill?.reason ?? '');
  const [chosen, setChosen] = useState<CreditNoteFollowUp | null>(draft?.followUp ?? null);
  // A draft belongs to its invoice: another invoice chosen, and it is a new draft.
  const [saved, setSaved] = useState(draft ? { id: draft.id, invoiceId: draft.invoiceId } : null);
  const draftId = saved?.invoiceId === invoice.id ? saved.id : null;
  const [shown, setShown] = useState(false);
  const [refused, setRefused] = useState('');
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(!!prefill);
  const leave = useKeepTyped(touched);
  const followUp: CreditNoteFollowUp = settled ? (chosen === 'TRANSFER' ? 'TRANSFER' : 'NEXT_REMITTANCE') : 'DEDUCTED';
  const { lines, net, vat, gross, wrong } = creditedLines(invoice, scope, amounts);
  const total = net > 0 ? undefined : 'Indiquez au moins un montant à créditer.';
  const sequel = sequelOf(followUp, data.nextRemittance);
  const body = {
    invoiceId: invoice.id,
    scope,
    lines: scope === 'TOTAL' ? [] : lines.filter((item) => item.net > 0).map((item) => ({ lineId: item.line.id, net: item.net })),
    reason: reason.trim(),
    followUp,
  };
  const save = async () => {
    setSaving(true);
    try {
      if (draftId) await change(`/credit-notes/drafts/${draftId}`, { method: 'PUT', body });
      else setSaved({ id: (await change('/credit-notes/drafts', { body, schema: z.object({ id: z.string() }) })).id, invoiceId: invoice.id });
      setTouched(false);
      toast({ message: 'Brouillon enregistré : modifiable et supprimable, le numéro n’est attribué qu’à l’émission.' });
    } catch {
      toast({ tone: 'danger', message: 'Le brouillon n’a pas été enregistré. Votre saisie est conservée : réessayez.' });
    } finally {
      setSaving(false);
    }
  };
  const issue = () => {
    setShown(true);
    setRefused('');
    if (wrong || total || !reason.trim()) return;
    confirm({
      title: `Émettre l’avoir sur ${invoice.number} ?`,
      body: 'Le numéro est attribué à l’émission et l’avoir ne peut plus être modifié ensuite. La facture d’origine reste inchangée.',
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
            body: { ...body, expectedLeft: invoice.left, draftId },
            schema: z.object({ id: z.string(), number: z.string() }),
          });
          toast({ message: `Avoir ${made.number} émis.` });
          leave();
        } catch (error) {
          const code = error instanceof ApiError ? error.code : undefined;
          if (code === 'DEBTOR_NAME') {
            setRefused('Le motif contient le nom d’un débiteur : indiquez plutôt la référence du dossier.');
            throw new RefusedError('Le motif contient le nom d’un débiteur : indiquez plutôt la référence du dossier.');
          }
          if (code === 'FIRM_INCOMPLETE')
            throw new RefusedError(`Identité du cabinet incomplète. ${firmGaps(missingOf(error))} : à saisir dans Paramètres › Cabinet.`);
          if (code === 'CHANGED') {
            setChanged(true);
            throw new RefusedError('Un autre avoir vient d’être émis. La facture a changé depuis l’affichage : vérifiez le reste facturé avant de continuer.');
          }
          throw new RefusedError('L’avoir n’a pas été émis. Aucun numéro n’a été attribué. Votre saisie est conservée : réessayez.');
        }
      },
    });
  };
  return (
    <FormPage
      foot={
        <>
          <Button label="Émettre l’avoir" onPress={issue} />
          <Button look="secondary" label="Enregistrer le brouillon" busy={saving} onPress={() => void save()} />
        </>
      }
    >
      <ForDirector />
      {changed && (
        <>
          <Notice
            tone="warning"
            title="Un autre avoir vient d’être émis"
            text="La facture a changé depuis l’affichage. Vérifiez le reste facturé avant de continuer."
          />
          <Button
            look="secondary"
            icon="refresh"
            label="Recharger"
            onPress={() => {
              setChanged(false);
              onReload();
            }}
          />
        </>
      )}
      <Card>
        {!draft && !prefill && (
          <KindSelect
            value="CREDIT_NOTE"
            onChange={(kind) => kind !== 'CREDIT_NOTE' && router.replace({ pathname: '/facturation/nouveau', params: { type: kind } })}
          />
        )}
        <Select
          label="2. Facture à corriger"
          value={invoice.id}
          options={data.invoices.map((item) => ({ value: item.id, label: invoiceText(item) }))}
          help={`Émise le ${formatDate(invoice.issuedOn)} · ${settled ? `déduite du reversement du ${formatDate(invoice.settledOn!)}` : 'non réglée'} · ${
            invoice.credited ? `${counted(invoice.credited, 'avoir')} à ce jour` : 'aucun avoir à ce jour'
          }`}
          onChange={(id) => {
            setInvoiceId(id);
            setAmounts({});
            setChosen(null);
          }}
        />
        <Select<CreditNoteScope>
          label="3. Étendue"
          value={scope}
          options={[
            { value: 'PARTIAL', label: 'Avoir partiel', hint: 'Corrige une ou plusieurs lignes' },
            { value: 'TOTAL', label: 'Avoir total', hint: `Annule la facture : ${money(invoice.left)} TTC` },
          ]}
          onChange={(next) => {
            setTouched(true);
            setScope(next);
          }}
        />
      </Card>
      <Card title="4. Montants à créditer (HT)">
        {lines.map((item) => (
          <View key={item.line.id} style={{ gap: 6 }}>
            <Fact label={item.line.label} value={money(item.line.leftNet)} />
            <Field
              label="À créditer (€)"
              accessibilityLabel={`À créditer, ${item.line.label}`}
              keyboardType="decimal-pad"
              editable={scope === 'PARTIAL'}
              value={item.text}
              error={shown ? item.problem : undefined}
              onChangeText={(value) => {
                setTouched(true);
                setAmounts({ ...amounts, [item.line.id]: value });
              }}
            />
          </View>
        ))}
        {scope === 'TOTAL' && <Txt kind="small">Avoir total : toutes les lignes, non modifiables.</Txt>}
        {shown && total && <Txt color="danger-fg">{total}</Txt>}
      </Card>
      <Card>
        <Field
          label="5. Motif"
          multiline
          maxLength={1000}
          value={reason}
          help="Imprimé sur l’avoir et conservé 10 ans avec lui ; référence du dossier, jamais le nom du débiteur."
          error={refused || (shown && !reason.trim() ? NO_REASON : undefined)}
          onChangeText={(value) => {
            setTouched(true);
            setRefused('');
            setReason(value);
          }}
        />
        {settled ? (
          <Select<CreditNoteFollowUp>
            label="6. Suite"
            value={followUp}
            options={[
              {
                value: 'NEXT_REMITTANCE',
                label: CREDIT_NOTE_FOLLOW_UP_LABELS.NEXT_REMITTANCE,
                hint: data.nextRemittance ? `Ajouté au lot du ${formatDate(data.nextRemittance)}` : 'Ajouté au prochain lot',
              },
              { value: 'TRANSFER', label: CREDIT_NOTE_FOLLOW_UP_LABELS.TRANSFER, hint: 'Remboursé à part, à la main' },
            ]}
            onChange={setChosen}
          />
        ) : (
          <Fact label="6. Suite" value="Déduit de la facture : le reste à payer diminue d’autant." />
        )}
      </Card>
      <Card title="Totaux">
        <Fact label="Total HT" value={money(net)} />
        <Fact label="TVA 20 %" value={money(vat)} />
        <Fact strong label="Total TTC de l’avoir" value={money(gross)} />
        <Fact label={`Reste facturé sur ${invoice.number}`} value={money(invoice.left - gross)} />
      </Card>
    </FormPage>
  );
}
