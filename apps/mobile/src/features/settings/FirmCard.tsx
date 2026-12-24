import {
  addressLine,
  addressParts,
  checkedPhone,
  ibanGroups,
  isPlaceholder,
  isValidIban,
  openingParts,
  openingText,
  ribOf,
  sirenGroups,
  vatText,
  WEEK_DAYS,
  type FirmAddress,
  type OpeningHours,
} from '@legarec/contracts';
import { searchCompanies, vatNumberOf, type CompanyHit } from '@legarec/platform/publicData';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useDebounced } from '../../lib/useDebounced';
import { Select, TimeField } from '../../ui/forms';
import { Badge, Button, Card, Fact, Field, Problem, Row, Txt } from '../../ui/kit';
import { Sirene } from '../Sirene';
import type { Block, FieldProps, SectionForm } from './form';
import { SettingRow } from './Fields';

/** The blocks of Paramètres › Cabinet drawn with fields of their own; the others as every section draws them. */
export const FIRM_BLOCKS = ['identity', 'bank', 'legal'];
const compact = (value: string) => value.replace(/\s/gu, '').toUpperCase();
const shown = (value: string) => (isPlaceholder(value) ? '' : value);
/** The register is asked for any 9 digits; the key of the SIREN is checked on saving. */
const nineDigits = (value: string) => /^\d{9}$/u.test(compact(value));
const same = (value: string) => value;

/**
 * Paramètres › Cabinet (03/12/2026): each value typed as it is written, and kept as one line of text, as the letters and the
 * pages print it. The register fills some fields of other blocks, on a press only.
 */
export function FirmCard({ block, form }: { block: Block; form: SectionForm }) {
  return (
    <Card title={block.title}>
      {!!block.description && <Txt kind="small">{block.description}</Txt>}
      {block.id === 'legal' && !form.disabled && <LegalFromSiren form={form} />}
      {block.fields.map((field) => (
        <View key={field.id} style={{ gap: 6 }}>
          <FirmRow field={field} form={form} />
          {isPlaceholder(form.text(field.id)) && <Badge label="À compléter" tone="warning" />}
        </View>
      ))}
    </Card>
  );
}

interface TypedProps extends FieldProps {
  placeholder?: string;
  help?: string;
  capitals?: boolean;
  keyboard?: 'number-pad' | 'phone-pad';
  written?: (value: string) => string;
  /** Once the field is left. */
  tidy?: (value: string) => string;
}
/** One value, typed; what is still between brackets is shown empty. */
function Typed({ field, form, placeholder, help, capitals = false, keyboard, written = same, tidy }: TypedProps) {
  const current = form.text(field.id);
  return (
    <Field
      label={field.label}
      help={[field.description, help].filter(Boolean).join('\n')}
      placeholder={placeholder}
      keyboardType={keyboard ?? 'default'}
      autoCapitalize={capitals ? 'characters' : 'sentences'}
      autoComplete="off"
      autoCorrect={false}
      value={shown(current)}
      editable={!form.disabled && !field.locked}
      error={form.problems[field.id]}
      onChangeText={(value) => form.set(field.id, written(value))}
      onBlur={() => {
        if (tidy && current && !isPlaceholder(current) && tidy(current) !== current) form.set(field.id, tidy(current));
      }}
    />
  );
}

function FirmRow({ field, form }: FieldProps) {
  const current = form.text(field.id);
  const disabled = form.disabled || field.locked;
  switch (field.id) {
    case 'address':
    case 'chequeAddress':
    case 'hostAddress':
      return <AddressRow field={field} form={form} />;
    case 'host':
      return <HostRow field={field} form={form} />;
    case 'phone':
      return <Typed field={field} form={form} keyboard="phone-pad" />;
    case 'hostPhone':
      return <Typed field={field} form={form} keyboard="phone-pad" help={phoneHint(current)} />;
    case 'hours':
      return <OpeningRow field={field} form={form} />;
    case 'siren':
      return (
        <>
          <Typed field={field} form={form} keyboard="number-pad" placeholder="123 456 789" tidy={sirenGroups} />
          {!disabled && nineDigits(current) && (
            <Sirene
              number={current}
              onUse={(record) => {
                const office = addressLine({ address: record.line, postalCode: record.postalCode, city: record.city });
                form.set('name', record.name);
                form.set('address', office);
                form.set('vat', record.vatNumber);
                // The legal notices and the account: only what is still to be typed (03/12/2026).
                const fill = (id: string, next: string) => {
                  if (next && isPlaceholder(form.text(id))) form.set(id, next);
                };
                fill('legalForm', record.legalForm && (record.hasCapital ? `${record.legalForm} au capital de [MONTANT DU CAPITAL] €` : record.legalForm));
                fill('rcs', record.city && `RCS ${record.city} ${sirenGroups(record.siren)}`);
                fill('publisher', record.manager);
                fill('holder', record.name);
                fill('chequePayee', record.name);
                fill('chequeAddress', office);
              }}
            />
          )}
        </>
      );
    case 'vat': {
      const siren = compact(form.text('siren'));
      const computed = nineDigits(siren) ? vatNumberOf(siren) : '';
      return (
        <>
          <Typed field={field} form={form} capitals placeholder="FR 00 123 456 789" written={(value) => value.toUpperCase()} tidy={compact} />
          {computed && compact(current) === computed && <Badge label="Conforme au SIREN" tone="success" />}
          {computed && compact(current) !== computed && !disabled && (
            <>
              <Txt kind="small">Calculé à partir du SIREN : {vatText(computed)}</Txt>
              <Button look="secondary" label="Utiliser ce numéro" onPress={() => form.set('vat', computed)} />
            </>
          )}
        </>
      );
    }
    case 'iban': {
      const rib = ribOf(current);
      const valid = isValidIban(current);
      return (
        <>
          <Typed field={field} form={form} capitals placeholder="FR76 3000 1007 9412 3456 7890 185" written={ibanGroups} />
          {valid && rib && (
            <View accessibilityLabel="Relevé d’identité bancaire">
              <Fact label="Banque" value={rib.bank} />
              <Fact label="Guichet" value={rib.branch} />
              <Fact label="N° de compte" value={rib.account} />
              <Fact label="Clé RIB" value={rib.key} />
            </View>
          )}
          {valid && <Badge label="Clé de contrôle exacte" tone="success" />}
          {!valid && compact(shown(current)).length >= 15 && !form.problems[field.id] && (
            <Txt kind="label" color="danger-fg">
              Clé de contrôle inexacte : vérifiez l’IBAN
            </Txt>
          )}
        </>
      );
    }
    case 'bic': {
      const bic = compact(current);
      const country = compact(form.text('iban')).slice(0, 2);
      const mismatch = /^[A-Z]{6}/u.test(bic) && /^[A-Z]{2}$/u.test(country) && bic.slice(4, 6) !== country;
      return (
        <>
          <Typed field={field} form={form} capitals placeholder="BNPAFRPPXXX" written={(value) => value.replace(/[^A-Za-z\d]/gu, '').toUpperCase()} />
          {mismatch && (
            <Txt kind="label" color="warning-fg">
              {`Pays du BIC (${bic.slice(4, 6)}) différent de celui de l’IBAN (${country})`}
            </Txt>
          )}
        </>
      );
    }
    default:
      return <SettingRow field={field} form={form} />;
  }
}

/** Under the host's number: whether the numbering plan of a country knows it (checked on the phone, nothing is sent). */
function phoneHint(value: string) {
  const found = shown(value).trim() ? checkedPhone(value.trim()) : null;
  return found
    ? `Numéro vérifié · ${found.country && found.country !== 'FR' ? 'numéro international' : 'France'}`
    : 'Pour un numéro à l’étranger, commencez par son indicatif, par exemple +353.';
}

/** Kept apart while it is typed: the line of text would lose a space, or a postal code not finished yet. */
function AddressRow({ field, form }: FieldProps) {
  const current = form.text(field.id);
  const [parts, setParts] = useState<FirmAddress>(() => addressParts(current));
  const [line, setLine] = useState(current);
  // Changed by something else: the register, « Annuler », a colleague.
  if (current !== line) {
    setLine(current);
    setParts(addressParts(current));
  }
  const set = (change: Partial<FirmAddress>) => {
    const next = { ...parts, ...change };
    setParts(next);
    setLine(addressLine(next));
    form.set(field.id, addressLine(next));
  };
  const common = { editable: !form.disabled && !field.locked, autoComplete: 'off', autoCorrect: false } as const;
  const name = field.label;
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="strong">{name}</Txt>
      {!!field.description && <Txt kind="small">{field.description}</Txt>}
      <Field
        {...common}
        label="Numéro et voie"
        accessibilityLabel={`${name}, numéro et voie`}
        value={parts.address}
        onChangeText={(address) => set({ address })}
      />
      <Field
        {...common}
        label="Code postal"
        accessibilityLabel={`${name}, code postal`}
        keyboardType="number-pad"
        value={parts.postalCode}
        onChangeText={(postalCode) => set({ postalCode })}
      />
      <Field {...common} label="Ville" accessibilityLabel={`${name}, ville`} value={parts.city} onChangeText={(city) => set({ city })} />
      {!!form.problems[field.id] && <Problem text={form.problems[field.id]!} />}
    </View>
  );
}

/** The host of the site (05/12/2026): the companies of that name in the register are proposed, with the address of their office. */
function HostRow({ field, form }: FieldProps) {
  const current = shown(form.text(field.id));
  const [typed, setTyped] = useState(false);
  const query = useDebounced(typed ? current : '');
  const [answer, setAnswer] = useState<{ query: string; hits: CompanyHit[] }>({ query: '', hits: [] });
  useEffect(() => {
    if (query.trim().length < 3) return;
    const stop = new AbortController();
    void searchCompanies(query, stop.signal).then((hits) => {
      if (!stop.signal.aborted) setAnswer({ query, hits });
    });
    return () => stop.abort();
  }, [query]);
  const hits = typed && answer.query === query ? answer.hits : [];
  return (
    <>
      <Typed
        field={field}
        form={{
          ...form,
          set: (id, value) => {
            setTyped(true);
            form.set(id, value);
          },
        }}
        placeholder="OVH, Scaleway, o2switch…"
        help="Le répertoire Sirene propose les entreprises de ce nom ; en choisir une remplit aussi l’adresse de son siège."
      />
      {hits.map((hit, index) => (
        <Row
          key={hit.siren}
          last={index === hits.length - 1}
          label={`Choisir ${hit.name}, ${hit.postalCode} ${hit.city}`}
          onPress={() => {
            setTyped(false);
            form.set('host', hit.name);
            form.set('hostAddress', addressLine({ address: hit.line, postalCode: hit.postalCode, city: hit.city }));
          }}
        >
          <Txt kind="strong">{hit.name}</Txt>
          <Txt kind="small">{[hit.postalCode, hit.city].filter(Boolean).join(' ')}</Txt>
        </Row>
      ))}
    </>
  );
}

function OpeningRow({ field, form }: FieldProps) {
  const current = form.text(field.id);
  const parts = openingParts(current);
  // Written otherwise before: kept as it is, typed as text.
  if (!parts) return <SettingRow field={field} form={form} />;
  const set = (change: Partial<OpeningHours>) => form.set(field.id, openingText({ ...parts, ...change }));
  const days = WEEK_DAYS.map((day) => ({ value: day, label: day }));
  const disabled = form.disabled || field.locked;
  const pair = (left: ReactNode, right: ReactNode) => (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ flex: 1 }}>{left}</View>
      <View style={{ flex: 1 }}>{right}</View>
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="strong">{field.label}</Txt>
      {!!field.description && <Txt kind="small">{field.description}</Txt>}
      {pair(
        <Select label="Du" value={parts.from} options={days} disabled={disabled} onChange={(from) => set({ from })} />,
        <Select label="Au" value={parts.to} options={days} disabled={disabled} onChange={(to) => set({ to })} />,
      )}
      {pair(
        <TimeField label="Ouverture" value={parts.opens} disabled={disabled} onChange={(opens) => set({ opens })} />,
        <TimeField label="Fermeture" value={parts.closes} disabled={disabled} onChange={(closes) => set({ closes })} />,
      )}
      <Txt kind="small">Affiché : {current}</Txt>
      {!!form.problems[field.id] && <Problem text={form.problems[field.id]!} />}
    </View>
  );
}

/** The legal notices from the SIREN (05/12/2026): the share capital and the host are not in the register. */
function LegalFromSiren({ form }: { form: SectionForm }) {
  const siren = form.text('siren');
  if (!nineDigits(siren))
    return (
      <Txt kind="small">
        {form.fields.find((field) => field.id === 'siren')?.locked
          ? 'Le SIREN du cabinet n’est pas encore saisi : le Directeur l’indique dans « Identifiants et compte dédié », puis le répertoire Sirene peut remplir ces mentions.'
          : 'Saisissez le SIREN du cabinet dans « Identifiants et compte dédié » : le répertoire Sirene remplira ensuite ces mentions.'}
      </Txt>
    );
  return (
    <>
      <Txt kind="small">
        {`Le répertoire Sirene de l’Insee peut remplir la forme juridique, le RCS et le directeur de la publication à partir du SIREN ${sirenGroups(siren)}. Le capital et l’hébergeur restent à saisir.`}
      </Txt>
      <Sirene
        number={siren}
        onUse={(record) => {
          // An amount already typed is kept, otherwise it stays to be typed.
          const capital = /au capital de (.+)$/u.exec(form.text('legalForm'))?.[1];
          if (record.legalForm)
            form.set('legalForm', record.hasCapital ? `${record.legalForm} au capital de ${capital ?? '[MONTANT DU CAPITAL] €'}` : record.legalForm);
          if (record.city) form.set('rcs', `RCS ${record.city} ${sirenGroups(record.siren)}`);
          if (record.manager) form.set('publisher', record.manager);
        }}
      />
    </>
  );
}
