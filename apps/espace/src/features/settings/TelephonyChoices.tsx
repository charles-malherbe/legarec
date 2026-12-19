import { TCX_LICENCES, type SettingsSection } from '@legarec/contracts';
import { Badge, Carte, Icone } from '@legarec/ui';
import { useId } from 'react';
import css from './TelephonyChoices.module.css';

type Field = SettingsSection['blocks'][number]['fields'][number];
interface Point {
  text: string;
  /** Whether the choice gives it; a plain fact otherwise. */
  has?: boolean;
}
interface Choice {
  value: string;
  title: string;
  text: string;
  points: Point[];
}

/** « Mode de la téléphonie » and « Licence 3CX » (19/12/2026): what each choice changes is read on it, before it is picked. */
const MODES: Choice[] = [
  {
    value: 'Simulé',
    title: 'Simulé',
    text: 'Pour découvrir la page Appels, sans 3CX.',
    points: [
      { text: 'La page Appels montre des débiteurs d’exemple, sous un bandeau « Démonstration »' },
      { text: 'Aucun numéro n’est composé, rien n’est enregistré dans un dossier' },
      { text: 'Ni clé ni adresse à saisir' },
    ],
  },
  {
    value: 'Production',
    title: 'Production',
    text: 'Pour appeler vos débiteurs.',
    points: [
      { text: 'La page Appels montre votre vraie file de dossiers' },
      { text: 'L’application 3CX de chacun passe l’appel' },
      { text: 'Le résultat de l’appel rejoint l’historique du dossier' },
    ],
  },
];
const LICENCES: Choice[] = [
  {
    value: TCX_LICENCES[0],
    title: '8 postes, avec clé d’API',
    text: 'Legarec suit les appels en direct, par l’API Call Control de 3CX.',
    points: [
      { text: 'Appel lancé depuis Legarec', has: true },
      { text: 'Durée et fiche d’appel gardées', has: true },
      { text: 'Fenêtre « Appel entrant »', has: true },
      { text: 'État des postes de l’équipe', has: true },
      { text: 'Raccrocher depuis Legarec', has: true },
      { text: 'Enregistrements écoutés dans Legarec', has: true },
    ],
  },
  {
    value: TCX_LICENCES[1],
    title: '4 postes, sans clé d’API',
    text: 'L’appel se suit dans l’application 3CX. Aucune clé à saisir.',
    points: [
      { text: 'Appel lancé depuis Legarec', has: true },
      { text: 'Durée et fiche d’appel gardées', has: true },
      { text: 'Fenêtre « Appel entrant »', has: false },
      { text: 'État des postes de l’équipe', has: false },
      { text: 'Raccrocher depuis Legarec', has: false },
      { text: 'Enregistrements écoutés dans Legarec', has: false },
    ],
  },
];

interface Props {
  fields: readonly Field[];
  valueOf: (fieldId: string, saved: string) => string;
  disabled: boolean;
  onChange: (fieldId: string, value: string) => void;
}
export function TelephonyChoices({ fields, valueOf, disabled, onChange }: Props) {
  const field = (id: string) => fields.find((one) => one.id === id);
  const mode = field('mode');
  const licence = field('licence');
  if (!mode || !licence) return null;
  const chosen = valueOf('mode', mode.value);
  return (
    <>
      <Carte title={mode.label} description="Ce que fait la page Appels.">
        <Choices field={mode} choices={MODES} value={chosen} disabled={disabled} onChange={onChange} />
      </Carte>
      <Carte
        title={licence.label}
        description={
          chosen === 'Production'
            ? 'Celle de votre contrat 3CX : elle décide de ce que Legarec peut suivre.'
            : 'Celle de votre contrat 3CX. Elle ne compte qu’une fois la téléphonie en production.'
        }
      >
        <Choices field={licence} choices={LICENCES} value={valueOf('licence', licence.value)} disabled={disabled} onChange={onChange} />
      </Carte>
    </>
  );
}

function Choices({
  field,
  choices,
  value,
  disabled,
  onChange,
}: {
  field: Field;
  choices: Choice[];
  value: string;
  disabled: boolean;
  onChange: Props['onChange'];
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={field.label} className={css.choices}>
      {choices.map((choice, index) => (
        <div key={choice.value} className={css.choice} data-chosen={choice.value === value || undefined}>
          <label className={css.head}>
            <input
              type="radio"
              name={id}
              value={choice.value}
              checked={choice.value === value}
              disabled={disabled}
              aria-describedby={`${id}-${index}`}
              onChange={() => onChange(field.id, choice.value)}
            />
            <span className={css.title}>{choice.title}</span>
            {choice.value === field.value && <Badge label="En place" tone="success" />}
          </label>
          <div id={`${id}-${index}`}>
            <p className={css.text}>{choice.text}</p>
            <ul className={css.points}>
              {choice.points.map((point) => (
                <li key={point.text} data-without={point.has === false || undefined}>
                  <span className={css.mark}>
                    <Icone
                      icon={point.has === false ? 'x' : 'check'}
                      size={16}
                      label={point.has === undefined ? undefined : point.has ? 'Compris :' : 'Non compris :'}
                    />
                  </span>
                  <span>{point.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ))}
    </div>
  );
}
