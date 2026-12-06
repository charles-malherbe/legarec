import { companyName, formatDate, siretText, type CaseDetail } from '@legarec/contracts';
import { findDebtorCompany } from '@legarec/platform';
import { Alerte, Bouton, Carte } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

/** Letters and digits only, without accents or legal form: « SAS Batiplus » and « BATIPLUS » are the same name. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/\b(?:SAS|SASU|SARL|EURL|SA|SNC|SCI|SELARL|SELAS|EI)\b/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
const postalCodeOf = (address: string) => /\b(\d{5})\b/u.exec(address)?.[1] ?? '';

export interface RegisterCardProps {
  data: CaseDetail;
  /** Opens « Modifier le débiteur », when the person may correct it. */
  onCorrect?: () => void;
}

/**
 * The company of the debtor as the Sirene register knows it (06/12/2026), read by the browser from the SIRET alone.
 * A company is read when the case opens; a sole trader, whose number names a person, on a click only (decision of
 * 28/11/2026). Nothing is written: what differs is said, and « Modifier le débiteur » takes it.
 */
export function RegisterCard({ data, onCorrect }: RegisterCardProps) {
  const register = data.register;
  const [asked, setAsked] = useState(register?.kind === 'COMPANY');
  const {
    data: record,
    isFetching,
    isFetched,
  } = useQuery({
    queryKey: ['sirene', register?.siret],
    queryFn: ({ signal }) => findDebtorCompany(register?.siret ?? '', signal),
    enabled: !!register && asked,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (!register) return null;
  const title = 'Entreprise (répertoire Sirene)';
  if (!asked)
    return (
      <Carte title={title}>
        <div className={layout.stack}>
          <span className={layout.hint}>Entrepreneur individuel : son numéro désigne une personne, le répertoire n’est interrogé que sur demande.</span>
          <div>
            <Bouton variant="secondary" size="sm" label="Chercher dans le répertoire Sirene" onPress={() => setAsked(true)} />
          </div>
        </div>
      </Carte>
    );
  if (isFetching && !record)
    return (
      <Carte title={title}>
        <span role="status" className={layout.hint}>
          Lecture du répertoire Sirene…
        </span>
      </Carte>
    );
  if (!record)
    return (
      <Carte title={title}>
        <span role="status" className={layout.hint}>
          {isFetched
            ? `Aucune entreprise trouvée pour le SIRET ${siretText(register.siret)} dans le répertoire Sirene, ou le répertoire ne répond pas : vérifiez le numéro.`
            : 'Lecture du répertoire Sirene…'}
        </span>
      </Carte>
    );
  const place = record.establishment;
  const otherName = plain(record.name) !== plain(data.name);
  const known = postalCodeOf(data.mainContact.address);
  const otherPlace = !!place && !!known && place.postalCode !== '' && place.postalCode !== known;
  const facts: [string, string][] = [
    ['Raison sociale', companyName(record.name)],
    ['Forme juridique', record.legalForm || '—'],
    ['Création', record.createdOn ? formatDate(record.createdOn) : '—'],
    ['Activité', record.activity ? [record.activity, record.sector].filter(Boolean).join(' · ') : '—'],
    ['Effectif', record.workforce || '—'],
    ['Dirigeants', record.managers.length > 0 ? record.managers.join(' ; ') : '—'],
    ['TVA', record.vatNumber || '—'],
    ['Siège', [record.line, [record.postalCode, record.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—'],
  ];
  if (place && place.siret !== record.siret)
    facts.push(['Établissement', [place.line, [place.postalCode, place.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—']);
  return (
    <Carte title={title} badge={record.active ? 'Active' : 'Cessée'} badgeTone={record.active ? 'success' : 'danger'}>
      <div className={layout.stack}>
        {!record.active && (
          <Alerte
            tone="danger"
            compact
            title="Entreprise cessée"
            text={`Le répertoire la dit cessée${record.ceasedOn ? ` depuis le ${formatDate(record.ceasedOn)}` : ''} : vérifiez une éventuelle procédure avant toute relance.`}
          />
        )}
        {record.active && place && !place.active && (
          <Alerte
            tone="warning"
            compact
            title="Établissement fermé"
            text={`L’établissement du SIRET ${siretText(place.siret)} est fermé${place.closedOn ? ` depuis le ${formatDate(place.closedOn)}` : ''} ; le siège reste actif.`}
          />
        )}
        {record.active && !place && (
          <Alerte tone="warning" compact text={`Le répertoire ne liste pas l’établissement du SIRET ${siretText(register.siret)} : vérifiez le numéro.`} />
        )}
        {(otherName || otherPlace) && (
          <Alerte
            tone="info"
            compact
            title="Le dossier diffère du répertoire"
            text={[
              otherName && `Nom au répertoire : ${companyName(record.name)}.`,
              otherPlace && place && `Établissement au répertoire : ${place.postalCode} ${place.city}.`,
            ]
              .filter(Boolean)
              .join(' ')}
            actionLabel={onCorrect ? 'Modifier le débiteur' : undefined}
            onAction={onCorrect}
          />
        )}
        <dl className={layout.stacked}>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <span className={layout.hint}>Source : répertoire Sirene de l’Insee (API Recherche d’entreprises). Rien n’est modifié dans le dossier.</span>
      </div>
    </Carte>
  );
}
