import {
  AI_PROVIDERS,
  BANK_TOLERANCE_DEFAULT,
  BANK_TOLERANCE_MAX_EUROS,
  bankMatchingOf,
  type BankMatchingMode,
  EMAIL_CHECKS_MONTHLY_DEFAULT,
  PRICE_MAX,
  priceOf,
  SERVICE_SETTINGS,
  serviceFieldProblem,
  type ServiceSettingName,
} from '@legarec/contracts';
import { aiSetup, type AiConfig, type AiSetup } from '../../ai/provider';
import type { Transaction } from '../../platform/database/database';
import type { BucketPlace } from '../../platform/storage/bucket';
import type { Value } from './values';

/**
 * How the services run, from Paramètres techniques (07/12/2026): they were variables of the files of the server. `real`
 * modes only in production: outside it, whatever is recorded, everything stays simulated or in test, as the tests and
 * GitHub Actions always are.
 */
export interface ServiceSetup {
  /** The e-mails of Resend reach the debtors (was RESEND_ENV=production). */
  resend: boolean;
  /** The mailboxes of legarec.fr at OVH (was OVH_ENV=production). */
  ovh: boolean;
  /** The letters of MySendingBox, with the choice of the Director too (was MYSENDINGBOX_ENV=production). */
  letters: boolean;
  /** The SMS of SMS Partner (was SMSPARTNER_ENV=production). */
  sms: boolean;
  /** 3CX, with its two keys and its address (Paramètres techniques › Téléphonie, 11/12/2026): simulated otherwise. */
  telephony: boolean;
  /** The e-mail addresses of the debtors checked (Paramètres techniques › Vérification des e-mails, 13/12/2026). */
  emailChecks: EmailChecksSetup;
  /** The BODACC asked for the company debtors by their SIREN (Paramètres techniques › BODACC, 17/12/2026). */
  bodacc: BodaccSetup;
  /** The dedicated account read by GoCardless Bank Account Data (Paramètres techniques › Banque, 17/12/2026): simulated otherwise. */
  bank: boolean;
  /**
   * The pointing of the credits on the invoices (Paramètres techniques › Banque, 18/12/2026): off until it is changed. Not a
   * service called outside: the same in every environment.
   */
  bankMatching: { mode: BankMatchingMode; tolerance: number };
  /** Where SMS Partner posts the answers (was API_PUBLIC_URL). */
  api: string;
  /** What `aiSetup` reads: off unless everything is there. */
  ai: AiConfig;
  /** Production only, both together, with the two keys of the vault. */
  bucket: BucketPlace | null;
}

/**
 * Hunter.io is asked in production only, once « Mode de la vérification » says « Production », with the key of the vault.
 * Outside production the answer comes from the address itself (`SimulatedVerifier`); in production while the mode says
 * « Simulée », nothing is checked at all: a made-up answer never lands on a real address.
 */
export interface EmailChecksSetup {
  real: boolean;
  /** Something may be checked: outside production (simulated), or Hunter.io in production. */
  active: boolean;
  /** « Vérifications par mois »: beyond it, nothing more until the next month. */
  monthly: number;
  /** « Vérifier les adresses nouvelles »: each address added to a case, within the minute. */
  automatic: boolean;
}

/**
 * The BODACC for the debtors (17/12/2026): on until « BODACC » is turned off. In production the open API of the DILA is
 * asked, with the SIREN alone; elsewhere, and in every test, the answers are made up (`SimulatedBodacc`), never a call.
 */
export interface BodaccSetup {
  /** Something is read for the debtors: the switch is on. */
  active: boolean;
  /** The DILA is asked for real: production, and the switch on. */
  real: boolean;
}

const API_DEFAULT = 'https://api.legarec.fr';
const REGION_DEFAULT = 'eu-west-par';

/** What is set, by the former name of each value; what is absent or does not fit is the safe value. */
export function serviceSetup(stored: (key: string) => Value | undefined, nodeEnv: string): ServiceSetup {
  const production = nodeEnv === 'production';
  const raw = (name: ServiceSettingName) => stored(SERVICE_SETTINGS[name]);
  /** A text that the screen would have refused is no value at all. */
  const text = (name: ServiceSettingName): string | undefined => {
    const value = raw(name);
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const [, section, field] = SERVICE_SETTINGS[name].split('.') as [string, string, string];
    return serviceFieldProblem(section, field, value) === null ? value.trim() : undefined;
  };
  const price = (name: ServiceSettingName) => {
    const value = text(name);
    const field = SERVICE_SETTINGS[name].split('.')[2]!;
    return value === undefined ? undefined : (priceOf(value, PRICE_MAX[field]!) ?? undefined);
  };
  const on = (name: ServiceSettingName) => production && raw(name) === 'Production';
  const provider = raw('AI_PROVIDER');
  const bucket = production ? text('S3_DOCUMENTS_BUCKET') : undefined;
  const region = text('S3_REGION') ?? (raw('S3_REGION') === undefined ? REGION_DEFAULT : undefined);
  return {
    resend: on('RESEND_ENV'),
    ovh: on('OVH_ENV'),
    letters: on('MYSENDINGBOX_ENV'),
    sms: on('SMSPARTNER_ENV'),
    telephony: on('TCX_ENV'),
    emailChecks: {
      real: on('HUNTER_ENV'),
      active: !production || on('HUNTER_ENV'),
      // A number the screen would have refused is no number: none at all is checked rather than too many.
      monthly: raw('EMAIL_CHECKS_MONTHLY') === undefined ? EMAIL_CHECKS_MONTHLY_DEFAULT : Number(text('EMAIL_CHECKS_MONTHLY') ?? 0),
      automatic: raw('EMAIL_CHECKS_NEW') !== false,
    },
    // Safe on: a debtor in collective procedure must not be pursued (art. L. 622-21 du Code de commerce); only `false` turns it off.
    bodacc: { active: raw('BODACC_ENABLED') !== false, real: production && raw('BODACC_ENABLED') !== false },
    bank: on('BANK_ENV'),
    bankMatching: {
      mode: bankMatchingOf(raw('BANK_MATCHING')),
      tolerance: Math.round((priceOf(text('BANK_TOLERANCE') ?? BANK_TOLERANCE_DEFAULT, BANK_TOLERANCE_MAX_EUROS) ?? 0) * 100),
    },
    api: (text('API_PUBLIC_URL') ?? API_DEFAULT).replace(/\/$/u, ''),
    ai: {
      NODE_ENV: nodeEnv,
      AI_ENABLED: raw('AI_ENABLED') === true ? 'true' : undefined,
      AI_PROVIDER:
        typeof provider === 'string' && Object.hasOwn(AI_PROVIDERS, provider) ? AI_PROVIDERS[provider as keyof typeof AI_PROVIDERS] : 'openai-compatible',
      AI_BASE_URL: text('AI_BASE_URL'),
      IA_MODELE_RAPIDE: text('IA_MODELE_RAPIDE'),
      IA_MODELE_AVANCE: text('IA_MODELE_AVANCE'),
      AI_PRICE_INPUT: price('AI_PRICE_INPUT'),
      AI_PRICE_OUTPUT: price('AI_PRICE_OUTPUT'),
      AI_TRANSCRIPTION_MODEL: text('AI_TRANSCRIPTION_MODEL'),
      AI_PRICE_TRANSCRIPTION: price('AI_PRICE_TRANSCRIPTION'),
    },
    bucket: bucket && region ? { bucket, region } : null,
  };
}

/** Read in the transaction of whoever asks (team, creditor, debtor, worker), through `app.service_settings()` alone. */
export async function readServices(tx: Transaction, nodeEnv: string): Promise<ServiceSetup> {
  const rows = await tx.$queryRaw<{ key: string; value: Value }[]>`SELECT key, value FROM app.service_settings()`;
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  return serviceSetup((key) => values.get(key), nodeEnv);
}

/** The AI as Paramètres techniques › Assistant IA sets it, read in the transaction of the request: null, it is off. */
export const readAiSetup = async (tx: Transaction, nodeEnv: string): Promise<AiSetup | null> => aiSetup((await readServices(tx, nodeEnv)).ai);

type Logger = { warn(fields: Record<string, unknown>, message: string): void };

/**
 * The worker's copy, read again every minute without a restart: the tasks ask it without waiting. Until the first reading,
 * and when a reading fails, the safe values, then the last ones read.
 */
export class LiveServices {
  private value: ServiceSetup;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly read: () => Promise<ServiceSetup>,
    private readonly logger: Logger,
    nodeEnv: string,
  ) {
    this.value = serviceSetup(() => undefined, nodeEnv);
  }

  get current(): ServiceSetup {
    return this.value;
  }

  async refresh(): Promise<void> {
    try {
      this.value = await this.read();
    } catch {
      this.logger.warn({ kind: 'service-settings' }, 'service settings unreadable, previous ones kept');
    }
  }

  /** Read now, then every `ms`. */
  async start(ms = 60_000): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), ms);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }
}

/** « Pointage des virements » and « Écart toléré », read in the transaction of whoever asks (team or worker). */
export const readBankMatching = async (tx: Transaction) => (await readServices(tx, 'any')).bankMatching;
