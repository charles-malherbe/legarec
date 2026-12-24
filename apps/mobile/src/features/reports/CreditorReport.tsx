import { CREDITOR_REPORT_PARTS, CREDITOR_REPORT_TEXT_MAX, creditorReport, todayInParis } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { api } from '../../lib/api';
import { count } from '../../lib/cases';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, Failure, Field, Loading, Notice, Txt } from '../../ui/kit';
import { Suggestion } from '../Suggestion';
import { useAct } from '../useAct';
import { useAttempts } from '../useAttempts';
import { useKeepTyped } from '../useKeepTyped';
import { endedMonths, monthLabel } from './figures';

type Report = z.infer<typeof creditorReport>;
type Parts = Report['parts'];
type Part = keyof Parts;
const PARTS = Object.entries(CREDITOR_REPORT_PARTS) as [Part, string][];
const FAILURES: Record<NonNullable<Report['last']>['outcome'], string> = {
  SUGGESTED: '',
  FAILED: 'L’IA n’a pas pu proposer de rédaction. Vous pouvez en demander une autre.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Vous pouvez en demander une autre.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : aucune demande ne part avant le mois prochain.',
};
const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/**
 * « Rapport rédigé au créancier »: the four written parts of an ended month. The assistant may propose them; sent after its
 * confirmation, the report joins the monthly report of the creditor's space, and no longer changes.
 */
export function CreditorReport({ creditor, creditorName }: { creditor: string; creditorName: string }) {
  const months = endedMonths(todayInParis());
  const [month, setMonth] = useState(months[0]!.value);
  return (
    <Card title="Rapport rédigé au créancier">
      <Txt kind="small">Synthèse, actions menées, points d’attention et recommandations du mois, joints au rapport mensuel de son espace une fois envoyés.</Txt>
      <Select label="Mois du rapport" value={month} options={months} onChange={setMonth} />
      <Written key={month} creditor={creditor} creditorName={creditorName} month={month} />
    </Card>
  );
}

function Written({ creditor, creditorName, month }: { creditor: string; creditorName: string; month: string }) {
  const path = `/creditor-reports?${new URLSearchParams({ creditor, month }).toString()}`;
  const change = useChange();
  const toast = useToast();
  const confirm = useConfirm();
  const { act, busy } = useAct();
  const { data, error, refetch, waiting, watch } = useAttempts(creditorReport, path);
  /** Only what was changed here: a report read again never takes away what is being typed. */
  const [typed, setTyped] = useState<Partial<Parts>>({});
  const [saving, setSaving] = useState(false);
  const dirty = !!data && data.status === 'DRAFT' && PARTS.some(([key]) => typed[key] !== undefined && typed[key] !== data.parts[key]);
  useKeepTyped(dirty);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  if (data.status === 'SENT')
    return (
      <>
        <Notice
          tone="success"
          title={`Envoyé le ${data.sent ?? ''}`}
          text={`Le rapport figure dans le rapport mensuel de ${monthLabel(month)} de l’espace du créancier. Il ne peut plus être modifié.`}
        />
        {PARTS.filter(([key]) => data.parts[key].trim()).map(([key, label]) => (
          <View key={key} style={{ gap: 4 }}>
            <Txt kind="strong" heading>
              {label}
            </Txt>
            <Txt selectable>{data.parts[key].trim()}</Txt>
          </View>
        ))}
      </>
    );
  const parts: Parts = { ...data.parts, ...typed };
  const body = { creditor, month, ...parts };
  const last = data.last;
  const failed = (message: string) => toast({ tone: 'danger', message });
  const save = async () => {
    setSaving(true);
    try {
      await change('/creditor-reports', { method: 'PUT', body });
      setTyped({});
      toast({ message: 'Brouillon enregistré.' });
    } catch (failure) {
      failed(codeOf(failure) === 'ALREADY_SENT' ? 'Ce rapport a déjà été envoyé.' : 'Le brouillon n’a pas été enregistré. Réessayez.');
    } finally {
      setSaving(false);
    }
  };
  const ask = async () => {
    try {
      await change('/creditor-reports/ai', { body: { creditor, month } });
      watch(data.attempts);
    } catch (failure) {
      failed(
        codeOf(failure) === 'AI_OFF'
          ? 'L’assistant IA est désactivé pour les rapports rédigés.'
          : failure instanceof ApiError && failure.status === 429
            ? 'Trop de demandes en une heure : réessayez plus tard.'
            : 'La demande n’a pas abouti. Réessayez dans un instant.',
      );
    }
  };
  const decide = (id: string, decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => change(`/creditor-reports/ai/${id}`, { method: 'PUT', body: { decision } });
  const apply = (proposal: Parts, id: string) => {
    const before = typed;
    setTyped(proposal);
    void act(
      () => decide(id, 'ACCEPTED'),
      'Proposition appliquée à la rédaction : relisez-la avant de l’envoyer.',
      () => {
        setTyped(before);
        return decide(id, 'PENDING');
      },
    );
  };
  const send = () =>
    confirm({
      title: 'Envoyer le rapport rédigé ?',
      body: 'Le rapport rejoint le rapport mensuel de ce mois dans l’espace du créancier. Une fois envoyé, il ne peut plus être modifié.',
      details: [
        { k: 'Créancier', v: creditorName },
        { k: 'Mois', v: monthLabel(month) },
        ...PARTS.map(([key, label]) => ({ k: label, v: parts[key].trim() ? `${count(parts[key].trim().length)} caractères` : 'Vide, absente du rapport' })),
      ],
      confirmLabel: 'Envoyer au créancier',
      onConfirm: async () => {
        try {
          // The text confirmed is the one saved: saved first if it changed, then sent with its version.
          if (dirty || data.version === 0) await change('/creditor-reports', { method: 'PUT', body });
          const fresh = await api(creditorReport, path);
          await change('/creditor-reports/send', { body: { creditor, month, version: fresh.version } });
          setTyped({});
          toast({ message: 'Rapport envoyé : il figure dans le rapport mensuel de l’espace du créancier.' });
        } catch (failure) {
          const code = codeOf(failure);
          failed(
            code === 'CHANGED'
              ? 'Le rapport a changé depuis votre confirmation : relisez-le avant de l’envoyer.'
              : code === 'ALREADY_SENT'
                ? 'Ce rapport a déjà été envoyé.'
                : code === 'INVALID'
                  ? 'Écrivez au moins la synthèse avant d’envoyer le rapport.'
                  : 'L’envoi n’a pas abouti. Réessayez.',
          );
        }
      },
    });
  return (
    <>
      {data.available &&
        (waiting ? (
          <Txt color="text-2">Rédaction en cours de préparation…</Txt>
        ) : last?.outcome === 'SUGGESTED' && last.parts ? (
          <Suggestion
            title="Rédaction proposée"
            subtitle={`Proposée le ${last.made}`}
            status={last.decision === 'ACCEPTED' ? 'applied' : last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
            applyLabel="Appliquer à la rédaction"
            appliedText="Proposition appliquée : relisez et complétez la rédaction ci-dessous avant de l’envoyer."
            ignoredText="Proposition ignorée : la rédaction reste la vôtre."
            note="Proposé par l’IA, à vérifier : rédigé à partir des seuls chiffres et actions du mois, sans nom ni référence."
            onApply={() => apply(last.parts!, last.id)}
            onIgnore={() =>
              void act(
                () => decide(last.id, 'IGNORED'),
                'Proposition ignorée.',
                () => decide(last.id, 'PENDING'),
              )
            }
            onUndo={() => void act(() => decide(last.id, 'PENDING'))}
          >
            {PARTS.filter(([key]) => last.parts![key].trim()).map(([key, label]) => (
              <View key={key}>
                <Txt kind="label">{label}</Txt>
                <Txt>{last.parts![key]}</Txt>
              </View>
            ))}
          </Suggestion>
        ) : (
          last && <Txt color="text-2">{FAILURES[last.outcome]}</Txt>
        ))}
      {data.available && (
        <Button
          look="secondary"
          icon="sparkle"
          label={last ? 'Proposer une autre rédaction' : 'Proposer une rédaction'}
          busy={waiting || busy}
          onPress={() => void ask()}
        />
      )}
      {PARTS.map(([key, label]) => (
        <Field
          key={key}
          label={key === 'synthesis' ? label : `${label} (facultatif)`}
          multiline
          maxLength={CREDITOR_REPORT_TEXT_MAX}
          help={key === 'attention' ? 'Laissée vide, cette partie n’apparaît pas dans le rapport.' : undefined}
          value={parts[key]}
          onChangeText={(value) => setTyped((before) => ({ ...before, [key]: value }))}
        />
      ))}
      <Button look="secondary" label="Enregistrer le brouillon" busy={saving} disabled={!dirty} onPress={() => void save()} />
      <Button icon="send" label="Envoyer au créancier" disabled={!parts.synthesis.trim()} onPress={send} />
    </>
  );
}
