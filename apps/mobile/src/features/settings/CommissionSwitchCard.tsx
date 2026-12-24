import { commissionSwitch, formatDate, todayInParis } from '@legarec/contracts';
import { useState } from 'react';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { RefusedError } from '../../lib/refusals';
import { DateField } from '../../ui/forms';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, Failure, Loading, Notice, Txt } from '../../ui/kit';

/**
 * « Date de bascule » (17/12/2026): from that day, the commission is invoiced each month instead of being kept on the
 * remittances. The Director alone, in their own name; never a day that would put a payment in both regimes.
 */
export function CommissionSwitchCard() {
  const { data, error, refetch } = useApi(commissionSwitch, '/accounting/switch');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [day, setDay] = useState('');
  const [problem, setProblem] = useState<string>();
  if (!data) return <Card title="Date de bascule de la commission">{error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />}</Card>;
  const today = todayInParis();
  const earliest = data.earliest && data.earliest > today ? data.earliest : today;
  const save = (wanted: string | null) => {
    if (wanted !== null && (wanted < earliest || (data.latest !== null && wanted > data.latest)))
      return setProblem(
        data.latest !== null
          ? `Choisissez un jour entre le ${formatDate(earliest)} et le ${formatDate(data.latest)}.`
          : `Choisissez un jour à partir du ${formatDate(earliest)}.`,
      );
    setProblem(undefined);
    confirm({
      tone: wanted === null ? 'danger' : 'primary',
      title: wanted === null ? 'Retirer la date de bascule ?' : 'Fixer la date de bascule ?',
      body:
        wanted === null
          ? 'Les reversements retiendront de nouveau la commission sur chaque paiement. Aucune facture de commission mensuelle ne sera préparée.'
          : 'À partir de ce jour, les reversements versent tout le montant payé (hors frais d’ouverture) et la commission est facturée chaque mois, par créancier. Un paiement définitif avant ce jour reste retenu sur son reversement.',
      confirmLabel: wanted === null ? 'Retirer la date' : 'Fixer la date',
      details: [
        { k: 'Date actuelle', v: data.switchOn ? formatDate(data.switchOn) : 'aucune' },
        { k: 'Nouvelle date', v: wanted ? formatDate(wanted) : 'aucune' },
        { k: 'Paiements avant cette date', v: 'commission retenue au reversement' },
        { k: 'Paiements à partir de cette date', v: 'commission facturée chaque mois' },
      ],
      onConfirm: async () => {
        try {
          await change('/accounting/switch', { method: 'PUT', body: { switchOn: wanted, expected: data.switchOn } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          throw new RefusedError('Cette date mettrait un paiement dans les deux régimes, ou elle a changé entre-temps : la page est à jour.');
        }
        setDay('');
        toast({ message: wanted ? `Date de bascule fixée au ${formatDate(wanted)}.` : 'Date de bascule retirée.' });
      },
    });
  };
  return (
    <Card title="Date de bascule de la commission">
      <Badge label={data.switchOn ? formatDate(data.switchOn) : 'Non fixée'} tone={data.switchOn ? 'success' : 'neutral'} />
      <Txt>
        {data.switchOn
          ? `Depuis le ${formatDate(data.switchOn)}, la commission est facturée chaque mois (Trésorerie › Commission) et n’est plus retenue sur les reversements.`
          : 'Aucune date : la commission est retenue sur chaque reversement, comme aujourd’hui.'}
      </Txt>
      {data.setBy && data.setAt && <Txt kind="small">{`Choisie par ${data.setBy} le ${formatDate(data.setAt.slice(0, 10))}.`}</Txt>}
      {data.canChange ? (
        <>
          <DateField
            label="Nouvelle date de bascule"
            value={day}
            min={earliest}
            max={data.latest ?? undefined}
            help={
              data.latest !== null
                ? `Entre le ${formatDate(earliest)} et le ${formatDate(data.latest)} : un paiement déjà facturé ne peut pas revenir sur un reversement.`
                : `À partir du ${formatDate(earliest)} : jamais dans le passé.`
            }
            error={problem}
            onChange={setDay}
          />
          <Button label="Fixer la date" disabled={!day} onPress={() => save(day)} />
          {data.switchOn && !data.invoiced && <Button look="secondary" label="Retirer la date" onPress={() => save(null)} />}
        </>
      ) : (
        <Notice tone="info" text="Seul le Directeur, en son nom, fixe ou change la date de bascule." />
      )}
    </Card>
  );
}
