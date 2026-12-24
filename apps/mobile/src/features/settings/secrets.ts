import { SERVICE_SECRETS, type SecretItem, type ServiceSecret } from '@legarec/contracts';
import type { Tone } from '../../ui/theme';

export const SECRET_STATUS: Record<SecretItem['status'], { label: string; tone: Tone }> = {
  VALID: { label: 'Valide', tone: 'success' },
  EXPIRING: { label: 'Expire sous 15 j', tone: 'warning' },
  REVOKE_PENDING: { label: 'Révocation à valider', tone: 'danger' },
  REVOKED: { label: 'Révoqué', tone: 'neutral' },
};
/** A line of the list: a saved key, or a key of the catalogue not typed yet (`item` null). */
interface SecretRow {
  id: string;
  name: string;
  service: string;
  item: SecretItem | null;
}
const CATALOGUE = Object.keys(SERVICE_SECRETS) as ServiceSecret[];
const order = (name: string) => {
  const index = (CATALOGUE as string[]).indexOf(name);
  return index === -1 ? CATALOGUE.length : index;
};
/** Every key the application can use, in the order of the catalogue, then those that the API draws itself. */
export function secretRows(items: readonly SecretItem[]) {
  const saved = items.filter((item) => item.status !== 'REVOKED');
  const line = (item: SecretItem): SecretRow => ({ id: item.id, name: item.name, service: item.service, item });
  const missing = CATALOGUE.filter((name) => !saved.some((item) => item.name === name));
  return {
    rows: [
      ...[
        ...saved.filter((item) => !item.internal).map(line),
        ...missing.map((name): SecretRow => ({ id: `missing-${name}`, name, service: SERVICE_SECRETS[name], item: null })),
      ].sort((a, b) => order(a.name) - order(b.name)),
      ...saved.filter((item) => item.internal).map(line),
    ],
    active: saved.length,
    missing: missing.length,
    expiring: saved.filter((item) => item.status === 'EXPIRING').length,
  };
}
/** Whether what a service needs is recorded: names and states alone are read, never a value. */
export function keyState(items: readonly SecretItem[], names: readonly ServiceSecret[], needed: boolean): { state: string; tone: Tone } {
  const missing = names.filter((name) => !items.some((item) => item.name === name && item.status !== 'REVOKED'));
  if (missing.length === 0) return { state: 'Enregistrée', tone: 'success' };
  return { state: names.length > 1 && missing.length < names.length ? 'Incomplet' : needed ? 'À saisir' : 'Non saisie', tone: needed ? 'warning' : 'neutral' };
}
