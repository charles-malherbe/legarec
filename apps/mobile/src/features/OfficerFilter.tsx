import { caseChoices, directs, fullName, personName } from '@legarec/contracts';
import { useApi } from '../lib/data';
import { useUser } from '../lib/session';
import { Select } from '../ui/forms';

/** « Gestionnaire »: for the Director and the manager, among the active accounts of the firm; an officer sees their own. */
export function OfficerFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const user = useUser();
  const chooses = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const choices = useApi(caseChoices, '/cases/choices', { enabled: chooses });
  if (!chooses) return null;
  return (
    <Select
      label="Gestionnaire"
      value={value}
      onChange={onChange}
      options={[
        { value: 'all', label: 'Tous les gestionnaires' },
        { value: user.userId, label: `Moi-même (${personName(user.firstName, user.lastName)})` },
        ...(choices.data?.officers ?? []).map((person) => ({ value: person.id, label: fullName(person.name) })),
      ]}
    />
  );
}
