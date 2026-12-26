import { ROLE_LABELS } from '@legarec/contracts';
import { Champ } from '@legarec/ui';
import { useState } from 'react';
import css from './OwnMailbox.module.css';

/** The usual functions in a company (26/12/2026, request of the user) and those of the firm, as they are written in a signature. */
const USUAL = [
  'Assistant de direction',
  'Assistante de direction',
  'Associé',
  'Associée',
  'Chargé de clientèle',
  'Chargée de clientèle',
  'Chef de projet',
  'Cheffe de projet',
  'Commercial',
  'Commerciale',
  'Comptable',
  'Consultant',
  'Consultante',
  'Directeur',
  'Directrice',
  'Directeur général',
  'Directrice générale',
  'Gérant',
  'Gérante',
  'Gestionnaire',
  'Juriste',
  'Président',
  'Présidente',
  'Responsable administratif et financier',
  'Responsable administrative et financière',
  'Responsable de clientèle',
  'Responsable des ressources humaines',
  'Responsable du recouvrement',
  'Secrétaire',
  'Technicien',
  'Technicienne',
];
const ROLES = [...new Set([...USUAL, ...Object.values(ROLE_LABELS)])].sort((a, b) => a.localeCompare(b, 'fr'));
const OTHER = 'autre';

/** « Fonction »: chosen in a list, or written when it is not there. */
export function RoleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [writing, setWriting] = useState(false);
  const written = writing || (!!value && !ROLES.includes(value));
  return (
    <div className={css.role}>
      <Champ
        label="Fonction"
        optional
        type="select"
        value={written ? OTHER : value}
        options={[{ value: '', label: 'Aucune' }, ...ROLES, { value: OTHER, label: 'Autre…' }]}
        onChange={(chosen) => {
          setWriting(chosen === OTHER);
          onChange(chosen === OTHER ? '' : chosen);
        }}
      />
      {written && (
        <Champ
          label="Votre fonction"
          value={value}
          maxLength={80}
          autocomplete="off"
          onChange={(text) => {
            setWriting(true);
            onChange(text);
          }}
        />
      )}
    </div>
  );
}
