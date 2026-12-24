import {
  isFirmIdentity,
  isLetterMode,
  isMaintenanceSwitch,
  isServiceMode,
  MAINTENANCE_SCHEDULE,
  MAINTENANCE_SWITCH,
  maintenanceMoment,
  SERVICE_MODES,
  turnsOn,
  type SettingField,
  type SettingsSection,
} from '@legarec/contracts';
import { capital } from '../../lib/days';
import type { ConfirmRequest } from '../../ui/feedback';

export type Scope = 'firm' | 'techniques';
export type Block = SettingsSection['blocks'][number];
export type Values = Record<string, string | boolean>;
/** What a section shows of its settings: the values typed, or else those saved. */
export interface SectionForm {
  fields: SettingField[];
  text: (id: string) => string;
  checked: (id: string) => boolean;
  problems: Record<string, string>;
  disabled: boolean;
  set: (id: string, value: string | boolean) => void;
}
export type FieldProps = { field: SettingField; form: SectionForm };

/** What was typed and differs from what is saved, then the values that it replaces. */
export function changesOf(fields: readonly SettingField[], draft: Values): { changed: Values; former: Values } {
  const saved = Object.fromEntries(fields.map((field) => [field.id, field.kind === 'switch' ? field.checked : field.value]));
  const ids = Object.keys(draft).filter((id) => id in saved && draft[id] !== saved[id]);
  const of = (values: Values) => Object.fromEntries(ids.map((id) => [id, values[id]!]));
  return { changed: of(draft), former: of(saved) };
}

/** A contact limit read as it counts (03/12/2026): « 1 par semaine », « 2 par mois »…, smallest first; the value stays the number. */
export function limitOptions(field: SettingField) {
  const per = /mois/u.test(field.description) ? 'par mois' : 'par semaine';
  return [...field.options].sort((a, b) => Number(a) - Number(b)).map((value) => ({ value, label: `${value} ${per}` }));
}

type Question = Omit<ConfirmRequest, 'onConfirm'>;
/**
 * What must be confirmed before a section is saved, with its summary, in the order and the words of the web portal; null
 * when the change is saved at once. `undoable`: false for what is only changed through its own confirmation.
 */
export function questionOf(scope: Scope, section: string, fields: readonly SettingField[], changed: Values): { question: Question | null; undoable: boolean } {
  const keys = Object.keys(changed);
  const valueOf = (id: string) =>
    changed[id] ?? (id === 'autoEnd' ? fields.find((field) => field.id === id)?.checked : fields.find((field) => field.id === id)?.value);
  const identity = keys.filter((key) => scope === 'firm' && isFirmIdentity(section, key));
  const modeKey = keys.find((key) => scope === 'firm' && isLetterMode(section, key));
  const services = keys.filter((key) => scope === 'techniques' && isServiceMode(section, key));
  return {
    question: maintenance() ?? schedule() ?? modes() ?? letters() ?? firm(),
    undoable: identity.length === 0 && modeKey === undefined && services.length === 0,
  };

  // It closes Legarec to the others, or opens it again.
  function maintenance(): Question | null {
    const key = keys.find((id) => scope === 'techniques' && isMaintenanceSwitch(section, id));
    if (key === undefined) return null;
    const on = changed[key] === true;
    return {
      tone: on ? 'danger' : 'primary',
      ...MAINTENANCE_SWITCH[on ? 'on' : 'off'],
      details: [{ k: 'Mode maintenance', v: on ? 'Activé' : 'Désactivé' }],
      confirmLabel: on ? 'Activer le mode maintenance' : 'Rouvrir Legarec',
    };
  }
  function schedule(): Question | null {
    if (scope !== 'techniques' || section !== 'maintenance' || !changed.startsAt) return null;
    const end = String(valueOf('endsAt') ?? '');
    return {
      tone: 'danger',
      ...MAINTENANCE_SCHEDULE,
      details: [
        { k: 'Début programmé', v: capital(maintenanceMoment(String(changed.startsAt))) },
        { k: 'Retour prévu', v: end ? capital(maintenanceMoment(end)) : 'Non indiqué' },
        { k: 'Fin automatique', v: valueOf('autoEnd') && end ? 'Oui, au retour prévu' : 'Non' },
      ],
      confirmLabel: 'Programmer la maintenance',
    };
  }
  function modes(): Question | null {
    if (services.length === 0) return null;
    const on = services.filter((key) => turnsOn(changed[key]!));
    const one = services.length === 1 ? SERVICE_MODES[`${section}.${services[0]}`] : undefined;
    return {
      tone: on.length > 0 ? 'danger' : 'primary',
      title: one ? (on.length > 0 ? one.on : one.off) : 'Changer le mode de ces services ?',
      body:
        on.length > 0
          ? on.map((key) => SERVICE_MODES[`${section}.${key}`]!.body).join(' ')
          : (one?.offBody ?? 'Plus rien de réel ne partira par ce service : les envois suivants seront simulés ou en test.'),
      details: services.map((key) => ({
        k: SERVICE_MODES[`${section}.${key}`]!.label,
        v: typeof changed[key] === 'boolean' ? (changed[key] ? 'En service' : 'Coupé') : String(changed[key]),
      })),
      confirmLabel: on.length > 0 ? (one?.confirmOn ?? 'Confirmer la mise en production') : 'Confirmer',
    };
  }
  function letters(): Question | null {
    if (modeKey === undefined || identity.length > 0) return null;
    const mode = String(changed[modeKey]);
    const real = mode === 'Production';
    return {
      tone: 'danger',
      title: real ? 'Passer les courriers en production ?' : 'Repasser les courriers en test ?',
      body: real
        ? 'Les lettres et les LRAR seront réellement postées et facturées par MySendingBox, si le serveur est aussi en production.'
        : 'Plus aucun courrier réel ne partira : les envois suivants passeront par le compte test de MySendingBox.',
      details: [{ k: 'Mode des courriers', v: mode }],
      confirmLabel: real ? 'Passer en production' : 'Repasser en test',
    };
  }
  function firm(): Question | null {
    if (identity.length === 0) return null;
    return {
      tone: 'danger',
      title: 'Modifier les identifiants du cabinet ?',
      body: 'Ces valeurs sont affichées aux débiteurs et sur les factures. Vérifiez chaque caractère : un IBAN erroné détourne les paiements.',
      details: [...identity, ...(modeKey === undefined ? [] : [modeKey])].map((key) => ({
        k: fields.find((field) => field.id === key)?.label ?? key,
        v: String(changed[key]),
      })),
      confirmLabel: 'Enregistrer ces identifiants',
    };
  }
}
