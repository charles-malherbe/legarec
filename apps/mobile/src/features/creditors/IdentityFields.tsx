import { fullName, type CreditorFile, nameKept } from '@legarec/contracts';
import { View } from 'react-native';
import { Select, Toggle } from '../../ui/forms';
import { Button, Field, Problem, Txt } from '../../ui/kit';
import { Sirene } from '../Sirene';

export type Errors = Record<string, string | undefined>;
export const errorsOf = (issues: readonly { path: readonly PropertyKey[]; message: string }[], prefix = ''): Errors =>
  Object.fromEntries(issues.map((issue) => [prefix + issue.path.map(String).join('.'), issue.message]));
export type Identity = CreditorFile['identity'];
export const EMPTY_IDENTITY: Identity = {
  legalName: '',
  name: '',
  sector: '',
  vatNumber: '',
  address: '',
  postalCode: '',
  city: '',
  managerId: null,
  portalEnabled: true,
};
export const EMPTY_CONTACT = { name: '', title: '', email: '', phone: '', isMain: false };
export type ContactText = typeof EMPTY_CONTACT;

export function IdentityFields(props: {
  value: Identity;
  onChange: (value: Identity) => void;
  errors: Errors;
  managers: { id: string; name: string }[];
  siren: { value: string; onChange: (value: string) => void; problem?: string; help: string };
}) {
  const { value, onChange, errors, managers, siren } = props;
  const field = (key: Exclude<keyof Identity, 'managerId' | 'portalEnabled'>, label: string, help?: string) => (
    <Field
      label={label}
      help={help}
      keyboardType={key === 'postalCode' ? 'number-pad' : 'default'}
      autoComplete="off"
      autoCorrect={false}
      value={value[key]}
      error={errors[`identity.${key}`]}
      onChangeText={(text) => onChange({ ...value, [key]: text })}
    />
  );
  return (
    <>
      <Field
        label="SIREN"
        keyboardType="number-pad"
        maxLength={11}
        help={siren.help}
        value={siren.value}
        error={errors.siren ?? siren.problem}
        onChangeText={siren.onChange}
      />
      <Sirene
        number={siren.value}
        onUse={(record) =>
          onChange({
            ...value,
            legalName: record.name,
            name: nameKept(value.name, record.name, value.legalName),
            vatNumber: record.vatNumber,
            sector: record.sector || value.sector,
            address: record.line,
            postalCode: record.postalCode,
            city: record.city,
          })
        }
      />
      {field('legalName', 'Raison sociale')}
      {field('name', 'Nom affiché')}
      {field('sector', 'Secteur (facultatif)')}
      {field('vatNumber', 'N° de TVA (facultatif)', 'Calculé d’après le SIREN, modifiable')}
      {field('address', 'Adresse')}
      {field('postalCode', 'Code postal')}
      {field('city', 'Ville')}
      <Select
        label="Gestionnaire du compte (facultatif)"
        help="Reçoit les messages du créancier"
        value={value.managerId ?? ''}
        error={errors['identity.managerId']}
        options={[{ value: '', label: 'Aucun' }, ...managers.map((manager) => ({ value: manager.id, label: fullName(manager.name) }))]}
        onChange={(managerId) => onChange({ ...value, managerId: managerId || null })}
      />
    </>
  );
}

export function ContactFields({ value, onChange, errors }: { value: ContactText[]; onChange: (value: ContactText[]) => void; errors: Errors }) {
  const change = (index: number, some: Partial<ContactText>) => onChange(value.map((item, at) => (at === index ? { ...item, ...some } : item)));
  const remove = (index: number) => {
    const rest = value.filter((_, at) => at !== index);
    onChange(rest.some((item) => item.isMain) ? rest : rest.map((item, at) => ({ ...item, isMain: at === 0 })));
  };
  return (
    <>
      {!!errors.contacts && <Problem text={errors.contacts} />}
      {value.map((contact, index) => {
        const field = (key: Exclude<keyof ContactText, 'isMain'>, label: string) => (
          <Field
            label={label}
            keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'}
            autoCapitalize={key === 'email' ? 'none' : key === 'name' ? 'words' : 'sentences'}
            autoComplete="off"
            autoCorrect={false}
            value={contact[key]}
            error={errors[`contacts.${index}.${key}`]}
            onChangeText={(text) => change(index, { [key]: text })}
          />
        );
        return (
          <View key={index} style={{ gap: 12 }}>
            {value.length > 1 && <Txt kind="strong">Interlocuteur {index + 1}</Txt>}
            {field('name', 'Nom')}
            {field('title', 'Fonction (facultatif)')}
            {field('email', 'E-mail')}
            {field('phone', 'Téléphone (facultatif)')}
            <Toggle
              label="Interlocuteur principal"
              value={contact.isMain}
              disabled={contact.isMain}
              onChange={() => onChange(value.map((item, at) => ({ ...item, isMain: at === index })))}
            />
            {value.length > 1 && <Button look="link" icon="trash" label={`Retirer l’interlocuteur ${index + 1}`} onPress={() => remove(index)} />}
          </View>
        );
      })}
      <Button look="secondary" icon="plus" label="Ajouter un interlocuteur" disabled={value.length >= 20} onPress={() => onChange([...value, EMPTY_CONTACT])} />
    </>
  );
}
