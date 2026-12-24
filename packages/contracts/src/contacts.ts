import { z } from 'zod';
import { emailText, firstNameCase, lastNameCase } from './people';

/**
 * The name a person's address seems to give (tab « Contacts », 22/12/2026): « jean.dupont@… » → « Jean DUPONT »,
 * « j.dupont@… » → « J. DUPONT ». A guess for the screen, always said as such: never written to the case, never used to
 * address anyone. Null when the address names a service or gives nothing sure.
 */

/** First names met in both orders (« dupont.jean@… »): they say which part is the first name. Without accents, as in an address. */
const FIRST_NAMES = new Set(
  (
    'adam adele adrien agathe agnes alain alban albert alex alexandra alexandre alexis alice aline amandine amelie anais andre andrea ange anne annie ' +
    'anthony antoine antonio arnaud arthur audrey aurelie aurelien axel baptiste barbara bastien beatrice benedicte benjamin benoit bernard bertrand ' +
    'boris brice brigitte bruno camille carine carole caroline catherine cecile cedric celia celine chantal charles charlotte chloe christelle ' +
    'christian christine christophe claire clara claude clement colette corinne cyril damien daniel daniele david delphine denis denise didier ' +
    'dominique dorothee eddy edouard elena eliane elisabeth elise elodie emilie emma emmanuel emmanuelle eric erwan estelle etienne eva evelyne ' +
    'fabien fabienne fabrice fanny fatima felix florence florian francis franck francois francoise frederic frederique gabriel gael geoffrey georges ' +
    'gerald gerard ghislaine gilbert gilles gregory guillaume guy helene henri herve hugo ines irene isabelle jacqueline jacques jean jeanne jennifer ' +
    'jeremy jerome jessica joel johan jonathan jordan jose joseph josiane julie julien juliette justine karim karine kevin laetitia laura laure ' +
    'laurence laurent lea leila leo lionel lisa loic louis louise luc lucas lucie lucien ludovic lydia madeleine magali manon marc marcel margaux ' +
    'marguerite maria marie marina marine marion martine mathieu mathilde matthieu maud maurice maxime melanie michel michele mickael mireille mohamed ' +
    'monique morgane muriel myriam nadia nadine nathalie nicolas nicole noemie odile olivia olivier pascal pascale patrice patricia patrick paul paula ' +
    'pauline philippe pierre quentin rachel raphael raymond regis remi remy rene richard robert robin roger roland romain roxane sabine sabrina ' +
    'samuel sandra sandrine sarah sebastien serge severine simon simone sofia solange sonia sophie stephane stephanie steven suzanne sylvain sylvie ' +
    'theo therese thibault thierry thomas tony valentin valerie vanessa veronique vincent virginie xavier yann yannick yves yvette yvonne zoe'
  ).split(' '),
);
/** The words of an address that name a service, with what the screen says of it. */
const SERVICES: Record<string, string> = {
  compta: 'Comptabilité',
  comptabilite: 'Comptabilité',
  comptable: 'Comptabilité',
  facture: 'Facturation',
  factures: 'Facturation',
  facturation: 'Facturation',
  invoice: 'Facturation',
  invoices: 'Facturation',
  fournisseur: 'Comptabilité fournisseurs',
  fournisseurs: 'Comptabilité fournisseurs',
  finance: 'Direction financière',
  finances: 'Direction financière',
  daf: 'Direction financière',
  direction: 'Direction',
  gerance: 'Direction',
  gerant: 'Direction',
  juridique: 'Service juridique',
  administration: 'Administration',
  administratif: 'Administration',
  admin: 'Administration',
  secretariat: 'Secrétariat',
  accueil: 'Accueil',
  contact: 'Contact général',
  contacts: 'Contact général',
  info: 'Contact général',
  infos: 'Contact général',
  information: 'Contact général',
  hello: 'Contact général',
  bonjour: 'Contact général',
  bureau: 'Contact général',
  agence: 'Contact général',
  mail: 'Contact général',
  email: 'Contact général',
  commercial: 'Service commercial',
  commerciale: 'Service commercial',
  vente: 'Service commercial',
  ventes: 'Service commercial',
  commande: 'Service commercial',
  commandes: 'Service commercial',
  achat: 'Service achats',
  achats: 'Service achats',
  sav: 'Service client',
  support: 'Service client',
  client: 'Service client',
  clients: 'Service client',
  rh: 'Ressources humaines',
  recrutement: 'Ressources humaines',
};
const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface GuessedContact {
  /** « Jean DUPONT », as the address seems to say it; null when it names nobody. */
  name: string | null;
  /** « Comptabilité », from the address, or the role of the person known under that name. */
  role: string | null;
  /** The name is one the case or the register already knows: no longer a guess. */
  known: boolean;
}
export interface KnownPerson {
  name: string;
  role: string;
}

/** `known`: the main contact of the case and the managers of the register; their name wins over the guess when the address fits it. */
export function guessContact(address: string, known: readonly KnownPerson[] = []): GuessedContact {
  const none = { name: null, role: null, known: false };
  const [local = '', domain] = emailText(address).split('@');
  if (!domain) return none;
  const words = plain(local.split('+')[0]!)
    .split(/[._\s]+/u)
    .filter(Boolean);
  const service = words.flatMap((word) => word.split('-')).find((word) => SERVICES[word]);
  if (service) return { name: null, role: SERVICES[service]!, known: false };

  // « j.dupont », « jdupont », « dupont.jean », « dupont »: an address of a person already known.
  const joined = words.join('').replaceAll('-', '');
  const match = known.filter(({ name }) => {
    const parts = plain(name)
      .split(/[\s'’-]+/u)
      .filter(Boolean);
    if (parts.length < 2) return false;
    const first = parts[0]!;
    const last = parts.slice(1).join('');
    return last.length > 2 && [first + last, last + first, first[0]! + last, last + first[0]!, last].includes(joined);
  });
  if (match.length === 1) return { name: match[0]!.name, role: match[0]!.role || null, known: true };

  if (words.length !== 2 || words.some((word) => !/^[a-z]+(?:-[a-z]+)*$/u.test(word))) return none;
  const isFirst = (word: string) => word.split('-').every((part) => FIRST_NAMES.has(part));
  const swapped = (isFirst(words[1]!) && !isFirst(words[0]!)) || (words[1]!.length === 1 && words[0]!.length > 1);
  const [first, last] = (swapped ? [words[1]!, words[0]!] : words) as [string, string];
  if (last.length < 2) return none;
  // Two whole words without a known first name may be a trade name (« garage.valmont@… »): nothing is guessed.
  if (first.length > 1 && !isFirst(first)) return none;
  return { name: `${first.length === 1 ? `${first.toUpperCase()}.` : firstNameCase(first)} ${lastNameCase(last)}`, role: null, known: false };
}

/** What Société Contacts publishes for the company of a debtor, minus what the case already has. */
export const contactSuggestions = z.object({
  /**
   * OFF: no key in Secrets et clés. NOT_A_COMPANY: an individual, a sole trader or no SIREN. NEVER: not read for thirty
   * days. READ: read, perhaps with nothing new.
   */
  state: z.enum(['OFF', 'NOT_A_COMPANY', 'NEVER', 'READ']),
  checkedAt: z.iso.datetime().nullable(),
  /**
   * The search by SIRET (22/12/2026), started when the tab opens (23/12/2026) and counted in the subscription of the firm: NONE, not possible (no key, no
   * SIRET, not a company, case closed). READY: may be asked. RUNNING, then READ or FAILED; asked again only after a failure
   * or thirty days.
   */
  search: z.enum(['NONE', 'READY', 'RUNNING', 'READ', 'FAILED']),
  /**
   * Why the last search failed (24/12/2026): the key refused, the subscription ended, its quota reached, the provider, or
   * no answer after a day. Null otherwise.
   */
  failure: z.enum(['KEY', 'SUBSCRIPTION', 'QUOTA', 'PROVIDER', 'SLOW']).nullable(),
  /** When the last search was asked: a new one changes it. */
  searchedAt: z.iso.datetime().nullable(),
  /** The first of each is the one proposed by default; what the search by SIRET found comes first. */
  emails: z.array(z.string()).max(10),
  phones: z.array(z.string()).max(10),
});
export type ContactSuggestions = z.infer<typeof contactSuggestions>;
