import { commissionSwitch, formatDate, todayInParis } from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import { Alerte, Bouton, Carte, Champ, EtatListe, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';

/**
 * « Date de bascule » (Paramètres › Facturation, 17/12/2026): from that day, the remittances keep no commission any more
 * and the commission of each creditor is invoiced each month (Comptabilité › Commission). The Director alone, in their
 * own name, with a proof of identity; never a day that would put a payment in both regimes.
 */
export function CommissionSwitchCard() {
  const { data, error, isPending, refetch } = useApi(commissionSwitch, '/accounting/switch');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [day, setDay] = useState('');
  const [problem, setProblem] = useState<string>();
  if (error || isPending || !data)
    return (
      <Carte title="Date de bascule de la commission">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  const today = todayInParis();
  const earliest = [today, data.earliest ?? today].sort().at(-1)!;
  const save = (wanted: string | null) => {
    setProblem(undefined);
    if (wanted !== null && (wanted < earliest || (data.latest !== null && wanted > data.latest))) {
      setProblem(
        data.latest !== null
          ? `Choisissez un jour entre le ${formatDate(earliest)} et le ${formatDate(data.latest)}.`
          : `Choisissez un jour à partir du ${formatDate(earliest)}.`,
      );
      return;
    }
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
          setDay('');
          toast({ message: wanted ? `Date de bascule fixée au ${formatDate(wanted)}.` : 'Date de bascule retirée.' });
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 409)
            setProblem('Cette date mettrait un paiement dans les deux régimes, ou elle a changé entre-temps : la page est à jour.');
          else throw failure;
        }
      },
    });
  };
  return (
    <Carte
      title="Date de bascule de la commission"
      description={
        data.switchOn
          ? `Depuis le ${formatDate(data.switchOn)}, la commission est facturée chaque mois (Comptabilité › Commission) et n’est plus retenue sur les reversements.`
          : 'Aucune date : la commission est retenue sur chaque reversement, comme aujourd’hui.'
      }
      badge={data.switchOn ? formatDate(data.switchOn) : 'Non fixée'}
      badgeTone={data.switchOn ? 'success' : 'neutral'}
    >
      <div className={layout.stack}>
        {data.setBy && data.setAt && <p>{`Choisie par ${data.setBy} le ${formatDate(data.setAt.slice(0, 10))}.`}</p>}
        {!data.canChange ? (
          <Alerte tone="info" compact text="Seul le Directeur, en son nom, fixe ou change la date de bascule." />
        ) : (
          <>
            <Champ
              label="Nouvelle date de bascule"
              type="date"
              value={day}
              onChange={setDay}
              help={
                data.latest !== null
                  ? `Entre le ${formatDate(earliest)} et le ${formatDate(data.latest)} : un paiement déjà facturé ne peut pas revenir sur un reversement.`
                  : `À partir du ${formatDate(earliest)} : jamais dans le passé.`
              }
              error={problem}
            />
            <div className={layout.inline}>
              <Bouton label="Fixer la date" disabled={!day} onPress={() => save(day)} />
              {data.switchOn && !data.invoiced && <Bouton label="Retirer la date" variant="secondary" onPress={() => save(null)} />}
            </div>
          </>
        )}
      </div>
    </Carte>
  );
}
