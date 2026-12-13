import {
  addressLine,
  addressParts,
  checkedPhone,
  ibanGroups,
  isPlaceholder,
  isValidIban,
  openingParts,
  openingText,
  phoneGroups,
  ribOf,
  sirenGroups,
  vatText,
  WEEK_DAYS,
  type OpeningHours,
  type SettingsSection,
} from '@legarec/contracts';
import { searchCompanies, vatNumberOf, type CompanyHit } from '@legarec/platform';
import { useDebouncedValue } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { Badge, Bouton, Carte, Champ, ChampAdresse, FicheSirene, Identifiant, Reglage } from '@legarec/ui';
import css from './Settings.module.css';

type Block = SettingsSection['blocks'][number];
type Field = Block['fields'][number];
export interface FirmCardProps {
  block: Block;
  /** Every field of Paramètres › Cabinet: the register fills some of other blocks. */
  fields: Field[];
  valueOf: (fieldId: string, saved: string) => string;
  problems: Record<string, string>;
  disabled: boolean;
  onChange: (fieldId: string, value: string) => void;
}

/** The blocks of Paramètres › Cabinet drawn with fields of their own; the others as every section draws them. */
export const FIRM_BLOCKS = ['identity', 'bank', 'legal'];

const compact = (value: string) => value.replace(/\s/gu, '').toUpperCase();
const shown = (value: string) => (isPlaceholder(value) ? '' : value);
const COUNTRIES = new Intl.DisplayNames('fr-FR', { type: 'region' });
/** Under the host's number: the country whose numbering plan knows it (checked in the browser, nothing is sent). */
const phoneHint = (value: string) => {
  const found = isPlaceholder(value) || !value.trim() ? null : checkedPhone(value.trim());
  return found
    ? `Numéro vérifié · ${found.country ? (COUNTRIES.of(found.country) ?? found.country) : 'numéro international'}`
    : 'Avec l’indicatif pour un numéro à l’étranger, par exemple +353 1 234 5678.';
};
/** The register is asked for any 9 digits; the key of the SIREN is checked on saving. */
const nineDigits = (value: string) => /^\d{9}$/u.test(compact(value));

/**
 * Paramètres › Cabinet (03/12/2026): each value typed as it is written. The SIREN looks up the Sirene register and gives
 * the name, the head office and the VAT number; an address is proposed by the Base Adresse Nationale; the IBAN is grouped
 * by 4 and shown as a RIB; the opening hours are two days and two times. What is saved stays one line of text per value,
 * as the letters and the pages print it.
 */
export function FirmCard({ block, fields, valueOf, problems, disabled: locked, onChange }: FirmCardProps) {
  const value = (id: string) => valueOf(id, fields.find((field) => field.id === id)?.value ?? '');
  const row = (field: Field, index: number) => {
    const current = value(field.id);
    // The identity is the Director's alone: locked for everyone else (question 116).
    const disabled = locked || field.locked;
    // A value still between brackets is said to be missing, whatever its field.
    const missing = isPlaceholder(current) ? { badge: 'À compléter', badgeTone: 'warning' as const } : {};
    const common = {
      key: field.id,
      first: index === 0,
      label: field.label,
      description: field.description || undefined,
      error: problems[field.id],
      ...missing,
    };
    switch (field.id) {
      case 'address':
      case 'chequeAddress':
      case 'hostAddress':
        return (
          <Reglage {...common} kind="custom" wide>
            <ChampAdresse label="Numéro et voie" value={addressParts(current)} disabled={disabled} onChange={(next) => onChange(field.id, addressLine(next))} />
            {problems[field.id] && <p className={css.fieldError}>{problems[field.id]}</p>}
          </Reglage>
        );
      case 'host':
        return (
          <Reglage {...common} kind="custom" wide>
            <HostName
              label={field.label}
              value={shown(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next)}
              onPick={(hit) => {
                onChange(field.id, hit.name);
                onChange('hostAddress', addressLine({ address: hit.line, postalCode: hit.postalCode, city: hit.city }));
              }}
            />
          </Reglage>
        );
      case 'phone':
      case 'hostPhone':
        return (
          <Reglage {...common} kind="custom" wide>
            <Champ
              label={field.label}
              hideLabel
              type="tel"
              inputMode="tel"
              autocomplete="tel"
              value={field.id === 'hostPhone' ? shown(current) : current}
              error={problems[field.id]}
              help={field.id === 'hostPhone' ? phoneHint(current) : undefined}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next)}
              // A number abroad keeps its own grouping (+353 1 234 5678); a French one is written 01 23 45 67 89.
              onBlur={() => onChange(field.id, field.id === 'hostPhone' ? (checkedPhone(current.trim())?.formatted ?? current) : phoneGroups(current))}
            />
          </Reglage>
        );
      case 'hours':
        return <HoursRow key={field.id} common={common} current={current} disabled={disabled} onChange={(next) => onChange(field.id, next)} />;
      case 'siren':
        return (
          <Reglage {...common} kind="custom" wide>
            <Champ
              label={field.label}
              hideLabel
              inputMode="numeric"
              maxLength={11}
              placeholder="123 456 789"
              value={shown(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next.replace(/[^\d\s]/gu, ''))}
              onBlur={() => onChange(field.id, sirenGroups(current))}
            />
            {!disabled && nineDigits(current) && (
              <FicheSirene
                number={current}
                onUse={(record) => {
                  const office = addressLine({ address: record.line, postalCode: record.postalCode, city: record.city });
                  onChange('name', record.name);
                  onChange('address', office);
                  onChange('vat', record.vatNumber);
                  // The legal notices and the account: only what is still to be typed (03/12/2026). The register has
                  // no share capital, and the registry is the one of the head office, to be checked before saving.
                  const fill = (id: string, next: string) => next && isPlaceholder(value(id)) && onChange(id, next);
                  fill('legalForm', record.legalForm && (record.hasCapital ? `${record.legalForm} au capital de [MONTANT DU CAPITAL] €` : record.legalForm));
                  fill('rcs', record.city && `RCS ${record.city} ${sirenGroups(record.siren)}`);
                  fill('publisher', record.manager);
                  fill('holder', record.name);
                  fill('chequePayee', record.name);
                  fill('chequeAddress', office);
                }}
              />
            )}
          </Reglage>
        );
      case 'vat': {
        const siren = compact(value('siren'));
        const computed = nineDigits(siren) ? vatNumberOf(siren) : '';
        return (
          <Reglage {...common} kind="custom" wide>
            <Champ
              label={field.label}
              hideLabel
              mono
              maxLength={20}
              placeholder="FR00 123456789"
              value={shown(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next.toUpperCase())}
              onBlur={() => onChange(field.id, compact(current))}
            />
            {computed && compact(current) !== computed && !disabled && (
              <div className={css.hintRow}>
                <span>
                  Calculé à partir du SIREN : <Identifiant value={vatText(computed)} />
                </span>
                <Bouton variant="secondary" size="sm" label="Utiliser ce numéro" onPress={() => onChange(field.id, computed)} />
              </div>
            )}
            {computed && compact(current) === computed && <Badge label="Conforme au SIREN" tone="success" />}
          </Reglage>
        );
      }
      case 'iban': {
        const rib = ribOf(current);
        const valid = isValidIban(current);
        return (
          <Reglage {...common} kind="custom" wide>
            <Champ
              label={field.label}
              hideLabel
              mono
              maxLength={42}
              placeholder="FR76 3000 1007 9412 3456 7890 185"
              autocomplete="off"
              value={shown(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, ibanGroups(next))}
            />
            {valid && rib && (
              <dl className={css.rib} aria-label="Relevé d’identité bancaire">
                <div>
                  <dt>Banque</dt>
                  <dd>{rib.bank}</dd>
                </div>
                <div>
                  <dt>Guichet</dt>
                  <dd>{rib.branch}</dd>
                </div>
                <div>
                  <dt>N° de compte</dt>
                  <dd>{rib.account}</dd>
                </div>
                <div>
                  <dt>Clé RIB</dt>
                  <dd>{rib.key}</dd>
                </div>
              </dl>
            )}
            {valid && <Badge label="Clé de contrôle exacte" tone="success" />}
            {!valid && compact(shown(current)).length >= 15 && !problems[field.id] && (
              <Badge label="Clé de contrôle inexacte : vérifiez l’IBAN" tone="danger" />
            )}
          </Reglage>
        );
      }
      case 'bic': {
        const bic = compact(current);
        const country = compact(value('iban')).slice(0, 2);
        const mismatch = /^[A-Z]{6}/u.test(bic) && /^[A-Z]{2}$/u.test(country) && bic.slice(4, 6) !== country;
        return (
          <Reglage {...common} kind="custom" wide>
            <Champ
              label={field.label}
              hideLabel
              mono
              maxLength={11}
              placeholder="BNPAFRPPXXX"
              autocomplete="off"
              value={shown(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next.replace(/[^A-Za-z\d]/gu, '').toUpperCase())}
            />
            {mismatch && <Badge label={`Pays du BIC (${bic.slice(4, 6)}) différent de celui de l’IBAN (${country})`} tone="warning" />}
          </Reglage>
        );
      }
      default:
        return <Reglage {...common} kind="text" value={current} disabled={disabled} onChange={(next) => onChange(field.id, next)} />;
    }
  };
  return (
    <Carte title={block.title} description={block.description} padding="none">
      {block.id === 'legal' && (
        <LegalFromSiren
          siren={value('siren')}
          sirenLocked={locked || Boolean(fields.find((field) => field.id === 'siren')?.locked)}
          disabled={locked}
          value={value}
          onChange={onChange}
        />
      )}
      {block.fields.map(row)}
    </Carte>
  );
}

/**
 * Mentions légales from the SIREN (05/12/2026): the register gives the legal form, the registry and the publisher, on a click,
 * replacing what is there; the share capital and the host are not in it and stay to be typed.
 */
function LegalFromSiren({
  siren,
  sirenLocked,
  disabled,
  value,
  onChange,
}: {
  siren: string;
  sirenLocked: boolean;
  disabled: boolean;
  value: (id: string) => string;
  onChange: (fieldId: string, value: string) => void;
}) {
  if (disabled) return null;
  if (!nineDigits(siren))
    return (
      <p className={css.sireneRow}>
        {sirenLocked
          ? 'Le SIREN du cabinet n’est pas encore saisi : le Directeur l’indique dans « Identifiants et compte dédié », puis le répertoire Sirene peut remplir ces mentions.'
          : 'Saisissez le SIREN du cabinet dans « Identifiants et compte dédié » : le répertoire Sirene remplira ensuite ces mentions.'}
      </p>
    );
  return (
    <div className={css.sireneRow}>
      <FicheSirene
        number={siren}
        intro={`Le répertoire Sirene de l’Insee peut remplir la forme juridique, le RCS et le directeur de la publication à partir du SIREN ${sirenGroups(siren)}. Le capital et l’hébergeur restent à saisir.`}
        askLabel="Remplir depuis le SIREN"
        useLabel="Reprendre dans les mentions légales"
        onUse={(record) => {
          // The capital is not in the register: an amount already typed is kept, otherwise it stays to be typed.
          const capital = /au capital de (.+)$/u.exec(value('legalForm'))?.[1];
          if (record.legalForm)
            onChange('legalForm', record.hasCapital ? `${record.legalForm} au capital de ${capital ?? '[MONTANT DU CAPITAL] €'}` : record.legalForm);
          if (record.city) onChange('rcs', `RCS ${record.city} ${sirenGroups(record.siren)}`);
          if (record.manager) onChange('publisher', record.manager);
        }}
      />
    </div>
  );
}

/**
 * The name of the host of the site (05/12/2026): typed, with the companies of the Sirene register of that name proposed;
 * choosing one also gives the address of its head office, to be checked.
 */
function HostName({
  label,
  value,
  error,
  disabled,
  onChange,
  onPick,
}: {
  label: string;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (next: string) => void;
  onPick: (hit: CompanyHit) => void;
}) {
  const [typed, setTyped] = useState(false);
  const [query] = useDebouncedValue(typed ? value : '', 300);
  const [answer, setAnswer] = useState<{ query: string; hits: CompanyHit[] }>({ query: '', hits: [] });
  useEffect(() => {
    const stop = new AbortController();
    if (query.trim().length >= 3)
      void searchCompanies(query, stop.signal).then((hits) => {
        if (!stop.signal.aborted) setAnswer({ query, hits });
      });
    return () => stop.abort();
  }, [query]);
  const hits = answer.query === query ? answer.hits : [];
  return (
    <Champ
      label={label}
      hideLabel
      value={value}
      error={error}
      disabled={disabled}
      placeholder="OVH, Scaleway, o2switch…"
      help="Le répertoire Sirene propose les entreprises de ce nom ; en choisir une remplit aussi l’adresse de son siège."
      suggestions={{
        label: 'Entreprises du répertoire Sirene',
        items: hits.map((hit) => ({ value: hit.siren, label: hit.name, hint: [hit.postalCode, hit.city].filter(Boolean).join(' ') })),
        onPick: (siren) => {
          const hit = hits.find((item) => item.siren === siren);
          if (!hit) return;
          setTyped(false);
          onPick(hit);
        },
      }}
      onChange={(next) => {
        setTyped(true);
        onChange(next);
      }}
    />
  );
}

function HoursRow({
  common,
  current,
  disabled,
  onChange,
}: {
  common: { first: boolean; label: string; description?: string; error?: string; badge?: string; badgeTone?: 'warning' };
  current: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const parts = openingParts(current);
  // Written otherwise before: kept as it is, typed as text.
  if (!parts) return <Reglage {...common} kind="text" value={current} disabled={disabled} onChange={onChange} />;
  const set = (change: Partial<OpeningHours>) => onChange(openingText({ ...parts, ...change }));
  const days = WEEK_DAYS.map((day) => ({ value: day, label: day }));
  return (
    <Reglage {...common} kind="custom" wide>
      <div className={css.hoursGrid}>
        <Champ label="Du" type="select" value={parts.from} options={days} disabled={disabled} onChange={(day) => set({ from: day as OpeningHours['from'] })} />
        <Champ label="Au" type="select" value={parts.to} options={days} disabled={disabled} onChange={(day) => set({ to: day as OpeningHours['to'] })} />
        <Champ label="Ouverture" type="time" value={parts.opens} disabled={disabled} onChange={(time) => time && set({ opens: time })} />
        <Champ label="Fermeture" type="time" value={parts.closes} disabled={disabled} onChange={(time) => time && set({ closes: time })} />
      </div>
      <span className={css.hoursText}>Affiché : {current}</span>
      {common.error && <p className={css.fieldError}>{common.error}</p>}
    </Reglage>
  );
}
