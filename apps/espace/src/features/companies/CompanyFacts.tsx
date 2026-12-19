import { companyName, formatDate, siretText, vatText, type CompanyRecord } from '@legarec/contracts';
import { companyCardOf, sameAddress, sectorOf, type CompanyCard } from '@legarec/platform';
import { Alerte, Carte, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';

/** The title of the activity (« Autres travaux de finition »), whose 732 titles load when a company is shown. */
const useSector = (activity: string) =>
  useQuery({ queryKey: ['naf', activity], queryFn: () => sectorOf(activity), enabled: activity !== '', staleTime: Infinity }).data ?? '';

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
  /** Of a debtor only: to whom a formal notice is addressed. */
  withManagers?: boolean;
}
/** What the register says of a company, for the page of a case and the page of a creditor (19/12/2026). */
export function CompanyFacts({ company, knownAddress = '', knownSiret = '', establishment, withManagers = false }: CompanyFactsProps) {
  const sector = useSector(company.activity);
  const facts: [string, string][] = [
    ['Raison sociale', companyName(company.name)],
    ['Forme juridique', company.legalForm || '—'],
    ['Création', company.createdOn ? formatDate(company.createdOn) : '—'],
    ['Activité', company.activity ? [company.activity, sector].filter(Boolean).join(' · ') : '—'],
    ['Effectif', company.workforce || '—'],
    ['Taille', company.size || '—'],
  ];
  if (withManagers) facts.push(['Direction', company.managers.join(' ; ') || '—']);
  facts.push(['TVA', vatText(company.vatNumber) || '—']);
  if (placeText(company) && !sameAddress(knownAddress, company)) facts.push(['Siège', placeText(company)]);
  if (company.siret && company.siret !== knownSiret) facts.push(['SIRET du siège', siretText(company.siret)]);
  if (establishment && placeText(establishment)) facts.push(['Établissement', placeText(establishment)]);
  return (
    <dl className={layout.stacked}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <TexteIdentifiants text={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The source of the facts, and the day the worker read them; none for a reading of the moment. */
export const companySource = (checkedAt?: string) =>
  `Source : registre public des entreprises (Insee et INPI)${checkedAt ? `, lu le ${formatDate(checkedAt.slice(0, 10))}` : ''}.`;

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
        <span className={layout.hint}>{companySource(company.checkedAt)} Rien n’est modifié dans la fiche.</span>
      </div>
    </Carte>
  );
}
