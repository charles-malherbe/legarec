import { companyName, formatDate, siretText, vatText, type CompanyRecord } from '@legarec/contracts';
import { companyCardOf, sameAddress, sectorOf, shortSectorOf, type CompanyCard } from '@legarec/platform';
import { Alerte, Carte, Icone, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import css from './Company.module.css';
import { useQuery } from '@tanstack/react-query';

/** The titles of the activity, the short one and the official one; they load when a company is shown. */
const useSector = (activity: string) =>
  useQuery({
    queryKey: ['naf', activity],
    queryFn: async () => ({ short: await shortSectorOf(activity), full: await sectorOf(activity) }),
    enabled: activity !== '',
    staleTime: Infinity,
  }).data;

const placeText = (where: { line: string; postalCode: string; city: string }) =>
  [where.line, [where.postalCode, where.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

export interface CompanyFactsProps {
  company: CompanyCard;
  /** The address already written on the page: the head office there is not written twice (14/12/2026). */
  knownAddress?: string;
  /** The SIRET already written on the page: the one of the head office is said when it is another. */
  knownSiret?: string;
  /** The establishment of the SIRET, when it is elsewhere. */
  establishment?: { line: string; postalCode: string; city: string };
}
/** What the register says of a company, for the page of a case and the page of a creditor (19/12/2026). */
export function CompanyFacts({ company, knownAddress = '', knownSiret = '', establishment }: CompanyFactsProps) {
  const sector = useSector(company.activity);
  const facts: [string, string][] = [
    ['Raison sociale', companyName(company.name)],
    ['Forme juridique', company.legalForm || '—'],
    ['Création', company.createdOn ? formatDate(company.createdOn) : '—'],
    ['Activité', company.activity ? [company.activity, sector?.short].filter(Boolean).join(' · ') : '—'],
    ['Effectif', company.workforce || '—'],
    ['Taille', company.size || '—'],
  ];
  // No « Direction » (20/12/2026, « Retirer Direction dans identité entreprise »).
  facts.push(['TVA', vatText(company.vatNumber) || '—']);
  if (placeText(company) && !sameAddress(knownAddress, company)) facts.push(['Siège', placeText(company)]);
  if (company.siret && company.siret !== knownSiret) facts.push(['SIRET du siège', siretText(company.siret)]);
  if (establishment && placeText(establishment)) facts.push(['Établissement', placeText(establishment)]);
  return (
    <dl className={layout.stacked}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          {/* The code and the short title on one line (21/12/2026); the official title when the pointer rests on it. */}
          <dd {...(label === 'Activité' ? { className: css.oneLine, title: sector?.full || undefined } : {})}>
            <TexteIdentifiants text={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The source at the foot of a card (21/12/2026, « améliorer son aspect visuel »): set apart by a thin line, a small icon,
 * who said it, then when it was read; the words are those of « Simplifier source » (20/12/2026).
 */
export function CompanySource({ checkedAt }: { checkedAt?: string }) {
  return (
    <p className={css.source}>
      <Icone icon="database" size={14} />
      <span>
        Source : <span className={css.provider}>Insee et INPI</span>
        {checkedAt && <span className={css.read}> · lu le {formatDate(checkedAt.slice(0, 10))}</span>}
      </span>
    </p>
  );
}

/** The company of a creditor, on its page: read every month with its SIREN alone, never its managers. */
export function CreditorCompanyCard({ company }: { company: CompanyRecord | null }) {
  if (!company) return null;
  return (
    <Carte title="Identité de l’entreprise" badge={company.active ? 'Active' : 'Cessée'} badgeTone={company.active ? 'success' : 'danger'}>
      <div className={layout.stack}>
        {!company.active && (
          <Alerte
            tone="danger"
            compact
            title="Entreprise cessée"
            text={`Le registre la dit cessée${company.ceasedOn ? ` depuis le ${formatDate(company.ceasedOn)}` : ''} : vérifiez le mandat et le compte des reversements.`}
          />
        )}
        <CompanyFacts company={companyCardOf(company)} />
        <CompanySource checkedAt={company.checkedAt} />
      </div>
    </Carte>
  );
}
