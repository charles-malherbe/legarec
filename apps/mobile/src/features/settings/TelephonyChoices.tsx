import { TCX_LICENCES, type SettingField } from '@legarec/contracts';
import { Pressable, StyleSheet, View } from 'react-native';
import { Badge, Card, css, Icon, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import type { Block, SectionForm } from './form';

interface Choice {
  value: string;
  title: string;
  text: string;
  points: string[];
  /** What the choice does not give. */
  without?: string[];
}
/** « Mode de la téléphonie » and « Licence 3CX » (19/12/2026): what each choice changes is read on it, before it is picked. */
const MODES: Choice[] = [
  {
    value: 'Simulé',
    title: 'Simulé',
    text: 'Pour découvrir la page Appels, sans 3CX.',
    points: [
      'La page Appels montre des débiteurs d’exemple, avec un bandeau qui le dit',
      'Aucun numéro n’est composé, rien n’est enregistré dans un dossier',
      'Ni clé ni adresse à saisir',
    ],
  },
  {
    value: 'Production',
    title: 'Production',
    text: 'Pour appeler vos débiteurs.',
    points: [
      'La page Appels montre votre vraie file de dossiers',
      'L’application 3CX de chacun passe l’appel',
      'Le résultat de l’appel rejoint l’historique du dossier',
    ],
  },
];
const ALWAYS = ['Appel lancé depuis Legarec', 'Durée et fiche d’appel gardées'];
const WITH_API = ['Fenêtre « Appel entrant »', 'État des postes de l’équipe', 'Raccrocher depuis Legarec', 'Enregistrements écoutés dans Legarec'];
const LICENCES: Choice[] = [
  {
    value: TCX_LICENCES[0],
    title: '8 postes, avec clé d’API',
    text: 'Legarec suit les appels en direct, par l’API Call Control de 3CX.',
    points: [...ALWAYS, ...WITH_API],
  },
  {
    value: TCX_LICENCES[1],
    title: '4 postes, sans clé d’API',
    text: 'L’appel se suit dans l’application 3CX. Aucune clé à saisir.',
    points: ALWAYS,
    without: WITH_API,
  },
];

export function TelephonyChoices({ block, form }: { block: Block; form: SectionForm }) {
  const mode = block.fields.find((field) => field.id === 'mode');
  const licence = block.fields.find((field) => field.id === 'licence');
  if (!mode || !licence) return null;
  return (
    <>
      <Card title={mode.label}>
        <Txt kind="small">Ce que fait la page Appels.</Txt>
        <Choices field={mode} choices={MODES} form={form} />
      </Card>
      <Card title={licence.label}>
        <Txt kind="small">
          {form.text('mode') === 'Production'
            ? 'Celle de votre contrat 3CX : elle décide de ce que Legarec peut suivre.'
            : 'Celle de votre contrat 3CX. Elle ne compte qu’une fois la téléphonie en production.'}
        </Txt>
        <Choices field={licence} choices={LICENCES} form={form} />
      </Card>
    </>
  );
}

function Choices({ field, choices, form }: { field: SettingField; choices: Choice[]; form: SectionForm }) {
  const colors = useColors();
  return choices.map((choice) => {
    const chosen = form.text(field.id) === choice.value;
    return (
      <Pressable
        key={choice.value}
        accessibilityRole="radio"
        accessibilityState={{ checked: chosen, disabled: form.disabled }}
        accessibilityLabel={[choice.title, choice.text, ...choice.points, ...(choice.without ?? []).map((text) => `Non compris : ${text}`)].join('. ')}
        disabled={form.disabled}
        onPress={() => form.set(field.id, choice.value)}
        style={[local.choice, { borderColor: chosen ? colors['marine-text'] : colors.border, backgroundColor: colors[chosen ? 'bleu-pale' : 'surface'] }]}
      >
        <View style={css.between}>
          <Txt kind="strong" style={css.grow}>
            {choice.title}
          </Txt>
          {choice.value === field.value && <Badge label="En place" tone="success" />}
          {chosen && <Icon name="check" color="marine-text" />}
        </View>
        <Txt kind="small">{choice.text}</Txt>
        {choice.points.map((text) => (
          <Point key={text} text={text} has />
        ))}
        {choice.without?.map((text) => (
          <Point key={text} text={text} />
        ))}
      </Pressable>
    );
  });
}
const Point = ({ text, has = false }: { text: string; has?: boolean }) => (
  <View style={local.point}>
    <Icon name={has ? 'check' : 'close'} size={16} color={has ? 'success-fg' : 'text-3'} />
    <Txt kind="small" color={has ? 'text' : 'text-3'} style={css.grow}>
      {text}
    </Txt>
  </View>
);
const local = StyleSheet.create({
  choice: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8, minHeight: 48 },
  point: { flexDirection: 'row', gap: 8 },
});
