import { fullName, personName } from '@legarec/contracts';

/**
 * The options of a « Gestionnaire » filter: everyone, oneself, then the active colleagues of the firm as `/cases/choices`
 * gives them (Dossiers, Relances; 06/12/2026).
 */
export const officerOptions = (me: { userId: string; firstName: string; lastName: string }, colleagues: readonly { id: string; name: string }[]) => [
  { value: 'all', label: 'Tous les gestionnaires' },
  { value: me.userId, label: `Moi-même (${personName(me.firstName, me.lastName)})` },
  ...colleagues.map((person) => ({ value: person.id, label: fullName(person.name) })),
];
