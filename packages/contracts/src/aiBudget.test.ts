import { describe, expect, it } from 'vitest';
import { aiBudgetMicro, firmGroups, settingProblems } from './settingsCatalogue';

describe('the monthly budget of the assistant', () => {
  it('reads an amount in euros, as typed or as saved', () => {
    expect(aiBudgetMicro('40 €')).toBe(40_000_000);
    expect(aiBudgetMicro('40')).toBe(40_000_000);
    expect(aiBudgetMicro('12,5')).toBe(12_500_000);
    expect(aiBudgetMicro('1 200,75 €')).toBe(1_200_750_000);
    expect(aiBudgetMicro('0 €')).toBe(0);
    for (const text of ['', 'quarante', '-5', '12,345', '40 $']) expect(aiBudgetMicro(text), text).toBeNull();
  });

  it('is refused when it is not an amount', () => {
    const section = firmGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'ia')!;
    expect(settingProblems(section, { budget: '50 €' })).toEqual({});
    expect(settingProblems(section, { budget: 'beaucoup' })).toEqual({ budget: 'Saisissez un montant en euros, par exemple 40.' });
  });
});
