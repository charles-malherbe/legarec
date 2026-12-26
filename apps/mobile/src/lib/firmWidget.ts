import { type Dashboard } from '@legarec/contracts';
import * as Vault from 'expo-secure-store';
import { euros } from './cases';

/** Few digits, for a small place: « 8 420 € », « 312 k€ », « 1,3 M€ ». */
export function shortEuros(cents: number): string {
  const amount = cents / 100;
  if (Math.abs(amount) < 10_000) return euros(cents);
  if (Math.abs(amount) < 999_500) return `${Math.round(amount / 1000)}\u00a0k€`;
  return `${(amount / 1_000_000).toFixed(1).replace(/\.0$/u, '').replace('.', ',')}\u00a0M€`;
}
/** « 23 dossiers »: the number alone. */
const numberOf = (text: string) => text.replace(/\s\D+$/u, '');

/**
 * What the widget of the Director says (modules/legarec-widget, FirmWidget). Whoever sees the phone reads it: without `amounts`,
 * it counts cases and payments, and says the share of the goal; no amount is handed over.
 */
export function firmWords(data: Dashboard, amounts: boolean): { words: Record<string, string>; percent: number | null } {
  const { recovered, recoveredSub, targetRatio } = data.periods.month;
  const percent = targetRatio === null ? null : Math.round(targetRatio);
  const share = percent === null ? null : `${percent}\u00a0%`;
  const late = 'en retard de plus de 30 jours';
  const month = amounts
    ? { month: euros(recovered), monthLabel: 'recouvrés ce mois', monthMore: [share && `${share} de l’objectif`, recoveredSub].filter(Boolean).join(' · ') }
    : share
      ? { month: share, monthLabel: 'de l’objectif du mois', monthMore: `${recoveredSub} ce mois` }
      : { month: recoveredSub, monthLabel: 'ce mois', monthMore: 'Aucun objectif fixé' };
  const debtors = data.debtors.toLocaleString('fr-FR');
  return {
    percent,
    words: {
      ...month,
      ...(amounts
        ? { outstanding: shortEuros(data.outstanding), outstandingLabel: 'Encours', outstandingSaid: `${shortEuros(data.outstanding)} d’encours` }
        : { outstanding: debtors, outstandingLabel: 'Débiteurs', outstandingSaid: `${debtors} débiteurs` }),
      late: amounts ? shortEuros(data.overdue30) : numberOf(data.overdue30Sub),
      lateLabel: 'Retard +30 j',
      lateSaid: `${amounts ? shortEuros(data.overdue30) : data.overdue30Sub} ${late}`,
      delay: `${data.dsoDays}\u00a0j`,
      delayLabel: 'Délai moyen',
      delaySaid: `${data.dsoDays} jours de délai moyen de paiement`,
    },
  };
}

/** « Montrer les montants »: asked for by this person, on this phone. */
const CHOICE = 'legarec.widget.amounts';
export const showsAmounts = async (userId: string) => (await Vault.getItemAsync(CHOICE).catch(() => null)) === userId;
export const chooseAmounts = (userId: string, shown: boolean) => (shown ? Vault.setItemAsync(CHOICE, userId) : Vault.deleteItemAsync(CHOICE));
