import type { Config } from '../../config/config';
import type { Source, SourceContext } from '../../enrich/source';
import type { FieldName } from '../../model/fields';
import { pageOf, type Establishment, type RegistryClient, type Unit } from './client';
import { activitiesOf, HEADCOUNT } from './labels';
import { pick, rank, similarityTo, type Match } from './matching';

const PROVIDES = [
  'siren',
  'siret',
  'headOfficeSiret',
  'company',
  'legalName',
  'nafCode',
  'nafLabel',
  'nafRevision',
  'naf2025Code',
  'naf2025Label',
  'headcountRange',
  'createdOn',
  'address',
  'administrativeStatus',
  'managers',
] as const satisfies FieldName[];

/** What ties the record to the company: how, and how surely. */
interface Link {
  method: string;
  confidence: number;
  verifies: boolean;
  /** The name given contradicts the SIREN given: nothing of that company is filled in, it is only shown. */
  doubtful?: boolean;
  /** The SIREN comes from another source, and the register merely knows it: that is no second confirmation. */
  echo?: boolean;
}
const BY_NUMBER: Link = { method: 'number-lookup', confidence: 0.99, verifies: true };
/** Below, the name given and the name registered are two different names; above the second, the same one. */
const DIFFERENT = 0.5;
const SAME = 0.85;
const CANDIDATES_MAX = 5;

/**
 * An opposition to commercial prospecting (art. R. 123-320 of the Code de commerce), or a partial diffusion asked for (Sirene).
 * It binds prospecting only: `ENRICHMENT_PURPOSE` says whether that is what the service is for.
 */
const opposes = (unit: Unit) => unit.opposition_diffusion_commerciale === true || unit.statut_diffusion === 'P';

/** The French register of companies. First of all the sources, and alone in its stage: the others start from its SIREN. */
export class RegistrySource implements Source {
  readonly id = 'registry';
  readonly provides = PROVIDES;

  constructor(
    private readonly client: RegistryClient,
    private readonly purpose: Config['ENRICHMENT_PURPOSE'],
  ) {}

  private refuses(unit: Unit): boolean {
    return this.purpose === 'prospecting' && opposes(unit);
  }

  applies({ record, known }: Pick<SourceContext, 'record' | 'known'>): boolean {
    return record.country === 'FR' && (known('siren') !== null || known('siret') !== null || (record.company ?? '').length >= 3);
  }

  async run(context: SourceContext): Promise<void> {
    const siren = context.known('siren') as string | null;
    const siret = context.known('siret') as string | null;
    if (siren || siret) await this.byNumber(context, siren, siret);
    else await this.byName(context, context.record.company ?? '');
  }

  private async byNumber(context: SourceContext, siren: string | null, siret: string | null): Promise<void> {
    const { signal } = context;
    // A SIRET of another company than the SIREN given: the SIREN decides, and its head office will contradict the SIRET.
    const coherent = siret !== null && (siren === null || siret.startsWith(siren));
    let place: Establishment | undefined;
    let found = coherent ? await this.client.search(siret, { signal }) : null;
    let unit = found?.units.find((item) => item.siren === siret?.slice(0, 9));
    if (unit) place = [unit.siege, ...(unit.matching_etablissements ?? [])].find((item) => item?.siret === siret) ?? undefined;
    if (!unit) {
      const number = siren ?? siret?.slice(0, 9) ?? '';
      found = await this.client.search(number, { signal });
      unit = found.units.find((item) => item.siren === number);
    }
    // The establishment is not there, while its company is: closed long ago, or withheld. The register does not say.
    if (coherent && !place) context.unknown('siret', false);
    if (!unit || !found) {
      // The register leaves out those who refuse any diffusion: absent is not wrong.
      if (siren) context.unknown('siren', false);
      return;
    }
    if (unit.siren_conserve && unit.siren_conserve !== unit.siren) return this.duplicate(context, unit, found.checkedAt);

    const { company } = context.record;
    // A SIREN read on a site is no surer here than it was there.
    const trust = Math.min(BY_NUMBER.confidence, context.trust('siren') ?? context.trust('siret') ?? 0);
    const byNumber = { ...BY_NUMBER, confidence: trust, verifies: trust >= 0.9, echo: trust < BY_NUMBER.confidence };
    const similarity = company ? similarityTo(unit, company) : null;
    const doubtful = similarity !== null && similarity < DIFFERENT;
    const link = doubtful ? { ...byNumber, method: 'number-lookup-name-mismatch', confidence: 0.5, verifies: false, doubtful } : byNumber;
    // A number that was only probable, and leads to the very name the caller gave: each confirms the other.
    const confirmed =
      similarity !== null && similarity >= SAME && trust < 0.9 ? { ...link, method: 'number-and-name', confidence: 0.95, verifies: true, echo: false } : link;
    this.tell(context, unit, confirmed, found.checkedAt, coherent && !place ? null : place);
    if (company && similarity !== null) {
      const sourceUrl = pageOf(unit.siren);
      const base = { sourceUrl, checkedAt: found.checkedAt };
      if (doubtful) {
        const value = unit.nom_raison_sociale ?? unit.nom_complet;
        if (value) context.report('company', { ...base, value, method: 'name-of-the-siren', confidence: 0.99, verifies: true });
      } else
        context.report('company', {
          ...base,
          value: company,
          method: 'name-comparison',
          confidence: similarity >= SAME ? 0.95 : 0.6,
          verifies: similarity >= SAME,
        });
    }
  }

  /** Several SIREN were given to this company by mistake: only the one kept may still be used. */
  private async duplicate(context: SourceContext, unit: Unit, checkedAt: string): Promise<void> {
    const kept = unit.siren_conserve!;
    if (this.refuses(unit)) return context.refuse();
    // Said before it is asked: the orchestrator stops there when the company kept is on the opt-out list.
    if (context.refuses({ siren: kept })) return context.report('siren', { value: kept, method: 'duplicate-siren', confidence: 0.99, checkedAt });
    const { units, checkedAt: day } = await this.client.search(kept, { signal: context.signal });
    const target = units.find((item) => item.siren === kept);
    if (target) this.tell(context, target, { ...BY_NUMBER, method: 'duplicate-siren' }, day);
    else context.report('siren', { value: kept, method: 'duplicate-siren', confidence: 0.99, verifies: true, sourceUrl: pageOf(unit.siren), checkedAt });
  }

  private async byName(context: SourceContext, company: string): Promise<void> {
    const { record, signal } = context;
    const postalCode = record.postalCode?.replace(/\s/gu, '');
    const place = { postalCode, city: record.city };
    let found = /^\d{5}$/u.test(postalCode ?? '') ? await this.client.search(company, { postalCode, signal }) : null;
    let matches = rank(found?.units ?? [], company, place);
    if (!matches.some((match) => match.eligible)) {
      const wider = await this.client.search(company, { signal });
      const seen = new Set(matches.map((match) => match.unit.siren));
      matches = [
        ...matches,
        ...rank(
          wider.units.filter((unit) => !seen.has(unit.siren)),
          company,
          place,
        ),
      ];
      found = wider;
    }
    if (!matches.length || !found) return;
    const { checkedAt } = found;
    const chosen = pick(matches);
    if (chosen) {
      const link = { method: 'name-search', confidence: chosen.confidence, verifies: chosen.confidence >= 0.9 };
      this.tell(context, chosen.unit, link, checkedAt);
      context.report('company', {
        value: company,
        method: 'name-comparison',
        confidence: chosen.confidence,
        verifies: link.verifies,
        sourceUrl: pageOf(chosen.unit.siren),
        checkedAt,
      });
      return;
    }
    this.hesitate(context, matches, checkedAt);
  }

  /** Several companies, none chosen: they are listed on the SIREN, and nothing else is said. */
  private hesitate(context: SourceContext, matches: readonly Match[], checkedAt: string): void {
    for (const { unit, confidence } of matches.filter((match) => !this.refuses(match.unit)).slice(0, CANDIDATES_MAX)) {
      const where = [unit.siege?.code_postal, unit.siege?.libelle_commune].filter(Boolean).join(' ');
      const label = [unit.nom_complet, where, unit.etat_administratif === 'C' ? 'cessée' : ''].filter(Boolean).join(', ');
      context.report('siren', { value: unit.siren, label, candidate: true, method: 'name-search', confidence, sourceUrl: pageOf(unit.siren), checkedAt });
    }
    for (const field of PROVIDES) context.unknown(field, false);
  }

  /** Everything the register says of one company. `place`: the establishment of the SIRET given;
   * without one, the head office; null when the SIRET given is unknown there: the head office does not contradict it. */
  private tell(context: SourceContext, unit: Unit, link: Link, checkedAt: string, place?: Establishment | null): void {
    if (this.refuses(unit)) return context.refuse();
    const { method, confidence, verifies } = link;
    const provenance = { method, confidence, verifies, sourceUrl: pageOf(unit.siren), checkedAt };
    if (!link.echo) context.report('siren', { ...provenance, value: unit.siren });
    const { current, next } = activitiesOf(unit);
    const where = place ?? unit.siege;
    const closed =
      unit.etat_administratif === 'C'
        ? 'CLOSED'
        : where?.etat_administratif === 'F'
          ? 'ESTABLISHMENT_CLOSED'
          : unit.etat_administratif === 'A'
            ? 'ACTIVE'
            : null;
    const values: Partial<Record<FieldName, string | string[] | null | undefined>> = {
      siret: place === null ? null : where?.siret,
      headOfficeSiret: unit.siege?.siret,
      company: context.record.company ? null : (unit.nom_raison_sociale ?? unit.nom_complet),
      legalName: unit.nom_raison_sociale ?? unit.nom_complet,
      nafCode: current?.code,
      nafLabel: current?.label,
      nafRevision: current?.revision,
      naf2025Code: next?.code,
      naf2025Label: next?.label,
      headcountRange: HEADCOUNT[unit.tranche_effectif_salarie ?? ''],
      createdOn: unit.date_creation,
      address: where?.adresse,
      administrativeStatus: closed,
      managers: managersOf(unit),
    };
    for (const [field, value] of Object.entries(values) as [FieldName, string | string[] | null | undefined][])
      if (value?.length) context.report(field, { ...provenance, value, candidate: link.doubtful ?? false });
  }
}

/** « Marie Dubreuil, Présidente ». Auditors do not run the company; nothing else of a person is kept. */
function managersOf(unit: Unit): string[] {
  const lines = (unit.dirigeants ?? [])
    .filter((person) => !/commissaire aux comptes/iu.test(person.qualite ?? ''))
    .flatMap((person) => {
      const name = person.denomination ?? [person.prenoms?.split(/[\s,]+/u)[0], person.nom].filter(Boolean).join(' ');
      return name ? [[name, person.qualite].filter(Boolean).join(', ')] : [];
    });
  return [...new Set(lines)];
}
