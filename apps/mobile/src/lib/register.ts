import { formatDate } from '@legarec/contracts';
import { findDebtorCompany, sameAddress, type DebtorCompany } from '@legarec/platform/publicData';

/** What the register says of the address of a case. Information only: the letter may leave whatever it says (RegisterCard.tsx). */
export function registerComparison(record: DebtorCompany | null, address: string): string {
  if (!record) return 'Répertoire injoignable ou SIRET inconnu : adresse non comparée';
  const place = record.establishment;
  if (!record.active) return `Entreprise cessée au répertoire${record.ceasedOn ? ` depuis le ${formatDate(record.ceasedOn)}` : ''}`;
  if (!place) return 'Établissement absent du répertoire : adresse non comparée';
  if (!place.active) return `Établissement fermé au répertoire${place.closedOn ? ` depuis le ${formatDate(place.closedOn)}` : ''}`;
  if (sameAddress(address, place)) return 'Adresse identique au répertoire';
  const shown = [place.line, [place.postalCode, place.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return `Adresse différente du répertoire : ${shown}`;
}
const WAIT_MS = 4000;
/** The line « Répertoire Sirene » of the confirmation of a registered letter: the SIRET alone leaves the phone, 4 seconds at most. */
export async function registerLine(siret: string, address: string): Promise<{ k: string; v: string }> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  const record = await findDebtorCompany(siret, stop.signal).catch(() => null);
  clearTimeout(timer);
  return { k: 'Répertoire Sirene', v: registerComparison(record, address) };
}
