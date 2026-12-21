import type { Source, SourceContext } from '../../enrich/source';
import { VIES_PAGE, type ViesClient } from './vies';

/** The VAT number the tax office gives to a French company: FR, a key of two digits drawn from the SIREN, the SIREN. */
export function frenchVatNumber(siren: string): string {
  const key = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(key).padStart(2, '0')}${siren}`;
}

/**
 * The VAT number of a French company, computed from its SIREN and answered only once VIES says it is active. The computed
 * number always exists on paper, even for a company that is exempt from VAT: inactive, it is « not found »; unconfirmed, it is
 * « unknown ». In neither case is it shown, so that nobody mistakes it for a valid one.
 */
export class VatSource implements Source {
  readonly id = 'vies';
  readonly provides = ['vatNumber'] as const;

  constructor(private readonly vies: ViesClient) {}

  applies({ record, known }: Pick<SourceContext, 'record' | 'known'>): boolean {
    return record.country === 'FR' && known('siren') !== null && known('administrativeStatus') !== 'CLOSED';
  }

  async run(context: SourceContext): Promise<void> {
    const value = frenchVatNumber(context.known('siren') as string);
    const { active, checkedAt } = await this.vies.check(value);
    if (!active) return;
    // VIES confirms the number, not that this SIREN is the right one for the record.
    const confidence = Math.min(0.99, context.trust('siren') ?? 0);
    context.report('vatNumber', { value, method: 'computed-from-siren', confidence, verifies: confidence >= 0.9, sourceUrl: VIES_PAGE, checkedAt });
  }
}
