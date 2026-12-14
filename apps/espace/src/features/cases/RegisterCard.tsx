import { ADDRESS_CHECK_REASONS, addressCheckText, companyName, formatDate, fullName, siretText, vatText, type CaseDetail } from '@legarec/contracts';
import { findDebtorCompany, sameAddress, type DebtorCompany } from '@legarec/platform';
import { Alerte, Bouton, Carte, TexteIdentifiants, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

/** Letters and digits only, without accents or legal form: « SAS Batiplus » and « BATIPLUS » are the same name. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/\b(?:SAS|SASU|SARL|EURL|SA|SNC|SCI|SELARL|SELAS|EI)\b/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
const postalCodeOf = (address: string) => /\b(\d{5})\b/u.exec(address)?.[1] ?? '';

/**
 * What the register says of a SIRET, for the card of the case and the confirmation of a registered letter (lot 8): read
 * once an hour at most, the SIRET alone leaving the browser. Null when the SIRET is unknown or the register out of reach.
 */
export const sireneQuery = (siret: string) =>
  queryOptions({
    queryKey: ['sirene', siret],
    queryFn: ({ signal }) => findDebtorCompany(siret, signal),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

/**
 * The line of the confirmation of a registered letter that compares the address of the case with the register (lot 8,
 * 07/12/2026). Information only: the letter may leave whatever it says.
 */
export function registerComparison(record: DebtorCompany | null, address: string): string {
  if (!record) return 'Répertoire injoignable ou SIRET inconnu : adresse non comparée';
  const place = record.establishment;
  if (!record.active) return `Entreprise cessée au répertoire${record.ceasedOn ? ` depuis le ${formatDate(record.ceasedOn)}` : ''}`;
  if (!place) return 'Établissement absent du répertoire : adresse non comparée';
  if (!place.active) return `Établissement fermé au répertoire${place.closedOn ? ` depuis le ${formatDate(place.closedOn)}` : ''}`;
  if (sameAddress(address, place)) return 'Adresse identique au répertoire';
  const shown = [place.line, [place.postalCode, place.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return `Adresse différente du répertoire : ${shown}`;
}

/** How long the confirmation of a registered letter waits for the register before saying it out of reach (lot 8). */
export const REGISTER_WAIT = 4000;
/** The answer of `promise`, or null once `ms` have passed or if it fails. */
const within = <T,>(promise: Promise<T>, ms: number) =>
  new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });

/**
 * The line « Répertoire Sirene » of the confirmation of a registered letter (lot 8; question 342: every registered letter,
 * sole traders included, from the case and from Rédiger un courrier): read from the cache, or asked, 4 seconds at most.
 */
export async function registerLine(client: QueryClient, siret: string, address: string): Promise<{ k: string; v: string }> {
  const record = await within(client.fetchQuery(sireneQuery(siret)), REGISTER_WAIT);
  return { k: 'Répertoire Sirene', v: registerComparison(record, address) };
}

export interface RegisterCardProps {
  data: CaseDetail;
  /** Opens « Modifier le débiteur », when the person may correct it. */
  onCorrect?: () => void;
}

/**
 * A letter came back for want of a right address (lot 7, 07/12/2026), said above the card of the register, which helps to
 * check it: no letter leaves until the manager or the Director confirms the address (question 341), or changes it
 * (« Modifier le débiteur »).
 * E-mails and texts are not concerned. Read only: said, without the button.
 */
export function AddressCheck({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const check = data.addressCheck;
  // The manager and the Director on a case they act on (question 341), as « Modifier le débiteur »: never a claims officer.
  const mayConfirm = data.canAct && data.correctable !== null;
  if (!check) return null;
  const confirmAddress = () =>
    confirm({
      title: 'Confirmer l’adresse ?',
      tone: 'primary',
      body: 'Vous avez vérifié l’adresse postale du dossier : les courriers pourront de nouveau partir à cette adresse. La confirmation est notée dans l’historique du dossier.',
      confirmLabel: 'Confirmer l’adresse',
      details: [
        { k: 'Débiteur', v: data.isIndividual ? fullName(data.name) : companyName(data.name) },
        { k: 'Adresse', v: data.mainContact.address || '—' },
        { k: 'Courrier retourné', v: `${formatDate(check.since)} (${ADDRESS_CHECK_REASONS[check.reason]})` },
      ],
      onConfirm: async () => {
        try {
          await change(`/cases/${data.id}/address/confirm`, { body: { sending: check.sending } });
        } catch (error) {
          // Confirmed or changed meanwhile, or another letter came back: the page is read again, nothing is confirmed.
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          toast({ message: 'L’adresse a déjà été confirmée ou modifiée, ou un autre courrier est revenu : la fiche est à jour.', tone: 'danger' });
          return;
        }
        toast({ message: 'Adresse confirmée : les courriers peuvent repartir.' });
      },
    });
  return (
    <Alerte
      tone="warning"
      title={addressCheckText(check)}
      text="Aucun courrier ne part tant que l’adresse n’est pas confirmée ou corrigée. Les e-mails et les SMS ne sont pas concernés."
      actionLabel={mayConfirm ? 'Confirmer l’adresse' : undefined}
      onAction={mayConfirm ? confirmAddress : undefined}
    />
  );
}

/**
 * The company of the debtor as the Sirene register knows it (06/12/2026), read by the browser from the SIRET alone.
 * A company is read when the case opens; a sole trader, whose number names a person, on a click only (decision of
 * 28/11/2026). Nothing is written: what differs is said, and « Modifier le débiteur » takes it.
 */
export function RegisterCard({ data, onCorrect }: RegisterCardProps) {
  const register = data.register;
  const [asked, setAsked] = useState(register?.kind === 'COMPANY');
  const { data: record, isFetching, isFetched } = useQuery({ ...sireneQuery(register?.siret ?? ''), enabled: !!register && asked });
  if (!register) return null;
  const title = 'Identité de l’entreprise';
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
          <TexteIdentifiants
            text={
              isFetched
                ? `Aucune entreprise trouvée pour le SIRET ${siretText(register.siret)} dans le répertoire Sirene, ou le répertoire ne répond pas : vérifiez le numéro.`
                : 'Lecture du répertoire Sirene…'
            }
          />
        </span>
      </Carte>
    );
  const place = record.establishment;
  const otherName = plain(record.name) !== plain(data.name);
  const known = postalCodeOf(data.mainContact.address);
  const otherPlace = !!place && !!known && place.postalCode !== '' && place.postalCode !== known;
  // An address already written in « Contact principal » is not written twice: its line leaves the card (14/12/2026, demande
  // de l'utilisateur).
  const placeText = (where: { line: string; postalCode: string; city: string }) =>
    [where.line, [where.postalCode, where.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—';
  const elsewhere = (where: { line: string; postalCode: string; city: string }) => !sameAddress(data.mainContact.address, where);
  const facts: [string, string][] = [
    ['Raison sociale', companyName(record.name)],
    ['Forme juridique', record.legalForm || '—'],
    ['Création', record.createdOn ? formatDate(record.createdOn) : '—'],
    ['Activité', record.activity ? [record.activity, record.sector].filter(Boolean).join(' · ') : '—'],
    ['Effectif', record.workforce || '—'],
    ['TVA', vatText(record.vatNumber) || '—'],
  ];
  if (elsewhere(record)) facts.push(['Siège', placeText(record)]);
  if (place && place.siret !== record.siret && elsewhere(place)) facts.push(['Établissement', placeText(place)]);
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
              <dd>
                <TexteIdentifiants text={value} />
              </dd>
            </div>
          ))}
        </dl>
        <span className={layout.hint}>Source : répertoire Sirene de l’Insee (API Recherche d’entreprises). Rien n’est modifié dans le dossier.</span>
      </div>
    </Carte>
  );
}
