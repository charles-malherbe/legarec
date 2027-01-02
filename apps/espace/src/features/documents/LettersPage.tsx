import {
  caseExchangeList,
  DELIVERY_GROUP_LABELS,
  DELIVERY_GROUPS,
  DELIVERY_LABELS,
  IMPORTED_LETTER_LABEL,
  importsLetters,
  type CaseExchangeItem,
  type CaseExchangeList,
  type DeliveryGroup,
  caseLabel,
} from '@legarec/contracts';
import {
  AffichageCompact,
  Badge,
  Bouton,
  BoutonLibre,
  Carte,
  LigneSections,
  Onglets,
  PageHeader,
  VoletDetail,
  Pagination,
  Tableau,
  Toolbar,
  useDebouncedValue,
  TexteIdentifiants,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { use, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { soonAt } from '../../app/features';
import { useCurrentUser } from '../../app/session';
import { useExport } from '../../app/exportFile';
import { useTabParam } from '../../app/tabs';
import css from './Documents.module.css';
import { listState } from '../../shared/listState';
import { CHANNEL, DELIVERY } from '../cases/exchangeBadges';
import { ACKNOWLEDGMENT_PARAM, AcknowledgmentWindow, type Acknowledgment } from './AcknowledgmentWindow';
import { LetterPane } from './LetterPane';
import { followEvery, ImportAsk, ImportStatus, PendingImports, useUnmatch, usePendingImports } from './LetterImports';

/**
 * What the filter « Statut » offers: all, the groups the key figures lead to (13/12/2026), then each state a paper letter
 * goes through.
 */
const GROUPS = ['ON_THE_WAY', 'ARRIVED', 'TO_CHECK'] as const satisfies readonly DeliveryGroup[];
const STATES = ['all', ...GROUPS, 'QUEUED', 'SENT', 'DELIVERED', 'ACKNOWLEDGED', 'UNDELIVERED', 'UNCERTAIN', 'FAILED'] as const;
type State = (typeof STATES)[number];
const stateLabel = (state: State) =>
  state === 'all'
    ? 'Tous les statuts'
    : state in DELIVERY_GROUPS
      ? DELIVERY_GROUP_LABELS[state as DeliveryGroup]
      : DELIVERY_LABELS[state as keyof typeof DELIVERY_LABELS];
/** The letters of a group, out of those counted. */
const counted = (counts: CaseExchangeList['counts'] | undefined, group: DeliveryGroup | 'all') =>
  counts
    ? Object.entries(counts).reduce(
        (sum, [state, count]) => sum + (group === 'all' || (DELIVERY_GROUPS[group] as readonly string[]).includes(state) ? count : 0),
        0,
      )
    : null;
const KINDS = [
  ['POSTAL', 'Tous'],
  ['LETTER', 'Courriers simples'],
  ['REGISTERED_LETTER', 'LRAR'],
] as const;
const PERIODS = [
  ['30', '30 derniers jours'],
  ['90', '90 derniers jours'],
  ['365', '12 derniers mois'],
  ['all', 'Depuis le début'],
] as const;

/** The letters imported that wait for their case, apart from those sent (request of the user, 02/01/2027). */
const SECTIONS = { sent: 'envoyes', pending: 'a-rattacher' } as const;

const ASK_PANEL = 'importer-mysendingbox';

/**
 * « Suivi des courriers » (13/12/2026): the paper letters, simple and registered, sent through MySendingBox for all the
 * cases the account reads, with what MySendingBox and La Poste said of each. The API decides which cases. The Director, the
 * manager and the Developer for the Director also import those sent outside Legarec, and match them with their cases.
 */
export function LettersPage() {
  const compact = use(AffichageCompact);
  /** In the application, the letter shown beside the list. */
  const [picked, setPicked] = useState<string | null>(null);
  const scope = useCreditorScope();
  const imports = importsLetters(useCurrentUser());
  const unmatch = useUnmatch();
  const { exporting, exportFile } = useExport();
  const [asking, setAsking] = useState(false);
  // An import asked: the page reads again for a few minutes what the worker found.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const [section, setSection] = useTabParam(SECTIONS, 'sent');
  const pending = imports && section === 'pending';
  const toMatch = usePendingImports(askedAt, imports);
  const run = toMatch.data?.run;
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('POSTAL');
  const [state, setState] = useState<State>('all');
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('90');
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const params = new URLSearchParams({ creditor: scope.id, channel: kind, direction: 'OUT', state, period, page: String(page), size: String(size) });
  const path = `/cases/exchanges?${params}`;
  const { data, isPending, error, refetch } = useQuery({
    queryKey: [path, search],
    queryFn: () => api(caseExchangeList, path, { method: 'POST', body: { query: search } }),
    placeholderData: keepPreviousData,
    refetchInterval: followEvery(askedAt),
  });
  const reset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const rows = data?.items ?? [];
  // The key figures: the letters found on the period, the search and the type, whatever the filter « Statut ». Figures
  // only, never buttons (14/12/2026, user's request): the filter « Statut » chooses what the list shows.
  const figure = (group: DeliveryGroup | 'all') => (data ? String(counted(data.counts, group)) : '');
  const acknowledged = data?.counts.ACKNOWLEDGED ?? 0;
  const toCheck = counted(data?.counts, 'TO_CHECK') ?? 0;
  // The whole list as the screen filters it, without any page: an Excel file, the search kept out of the address.
  const exportParams = new URLSearchParams({ creditor: scope.id, channel: kind, direction: 'OUT', state, period });
  // « Voir l’accusé de réception » (19/12/2026): a window over the list; the link it copies opens it here, by the id alone.
  const [searchParams, setSearchParams] = useSearchParams();
  const [opened, setOpened] = useState<Acknowledgment | null>(null);
  const linked = searchParams.get(ACKNOWLEDGMENT_PARAM);
  const linkedRow = linked ? rows.find((row) => row.acknowledgmentId === linked) : undefined;
  const acknowledgment: Acknowledgment | null =
    opened ?? (linked ? { id: linked, reference: linkedRow?.reference, letter: linkedRow && `${linkedRow.title} du ${linkedRow.date}` } : null);
  const closeAcknowledgment = () => {
    setOpened(null);
    if (linked)
      setSearchParams(
        (current) => {
          current.delete(ACKNOWLEDGMENT_PARAM);
          return current;
        },
        { replace: true },
      );
  };
  const showAcknowledgment = (row: CaseExchangeItem) =>
    setOpened({ id: row.acknowledgmentId!, reference: row.reference, letter: `${row.title} du ${row.date}` });
  const chosen = rows.find((row) => row.id === picked);
  const list = (
    <>
      <Tableau<CaseExchangeItem>
        caption="Courriers envoyés"
        opens="debtor"
        activeRowId={compact ? (picked ?? undefined) : undefined}
        bordered={compact ? false : undefined}
        hideCaption
        rows={rows}
        rowId={(row) => row.id}
        narrowCards
        state={listState({
          pending: isPending,
          error: !!error,
          count: rows.length,
          query: search,
          empty: 'Aucun courrier sur la période',
          emptyText: 'Les courriers envoyés depuis les dossiers apparaissent ici, avec leur suivi.',
          noResultText: 'Essayez un autre nom, une référence ou un numéro de suivi.',
          errorTitle: 'Les courriers n’ont pas pu être chargés',
          onRetry: () => void refetch(),
          onClear: () => setQuery(''),
        })}
        columns={[
          { key: 'date', label: 'Date', value: (row) => row.date },
          {
            key: 'debtor',
            label: 'Débiteur',
            render: (row) => (
              <span className={layout.text}>
                {compact ? (
                  <BoutonLibre className={css.letterPick} aria-pressed={row.id === picked} onClick={() => setPicked(row.id)}>
                    {row.debtor}
                  </BoutonLibre>
                ) : (
                  <Link className={layout.link} to={`/debiteurs/${row.caseId}?onglet=echanges`}>
                    {row.debtor}
                  </Link>
                )}
                {!compact && (
                  <span className={`${layout.hint} ${css.letterReference}`}>
                    <TexteIdentifiants text={caseLabel(row.siret, row.reference)} />
                  </span>
                )}
                <span className={layout.hint}>{row.creditor}</span>
              </span>
            ),
          },
          {
            key: 'title',
            label: 'Courrier',
            // Its type, and for a letter imported from MySendingBox its badge and « Dissocier » for whoever may.
            render: (row) => (
              <span className={layout.text}>
                <span>{row.title}</span>
                <span className={layout.inline}>
                  <Badge label={CHANNEL[row.channel].label} tone={CHANNEL[row.channel].tone} />
                  {row.imported && <Badge label={IMPORTED_LETTER_LABEL} tone="neutral" variant="outline" />}
                  {row.importId && !compact && (
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Dissocier"
                      ariaLabel={`Dissocier du dossier ${row.debtor} : courrier du ${row.date}`}
                      onPress={() => void unmatch(row)}
                    />
                  )}
                </span>
              </span>
            ),
          },
          {
            key: 'delivery',
            label: 'Statut',
            // What MySendingBox and La Poste said, under the state: the number La Poste follows it by, the notice of the
            // postman, its delivery or its return; and the signed acknowledgment once back and found clean.
            render: (row) =>
              row.delivery ? (
                <span className={layout.text}>
                  <span>
                    <Badge label={DELIVERY_LABELS[row.delivery]} tone={DELIVERY[row.delivery]} />
                  </span>
                  {row.text && !compact && (
                    <span className={layout.hint}>
                      <TexteSuivi text={row.text} />
                    </span>
                  )}
                  {row.acknowledgmentId && !compact && (
                    <span>
                      <Bouton
                        variant="link"
                        size="sm"
                        label="Voir l’accusé de réception"
                        ariaLabel={`Voir l’accusé de réception : courrier à ${row.debtor} du ${row.date}`}
                        haspopup="dialog"
                        onPress={() => showAcknowledgment(row)}
                      />
                    </span>
                  )}
                </span>
              ) : (
                '—'
              ),
          },
        ]}
      />
      {data && data.total > size && (
        <Pagination total={data.total} page={page} size={size} unit="courriers" label="Pagination des courriers" onPage={setPage} onSize={reset(setSize)} />
      )}
      {data?.limited && <p className={layout.hint}>Liste limitée aux envois les plus récents : choisissez une période plus courte ou un filtre.</p>}
    </>
  );
  return (
    <>
      <PageHeader
        title="Courriers envoyés"
        description="Lettres simples et recommandées, avec leur suivi postal"
        statsLabel="Courriers de la période"
        loading={isPending}
        stats={
          pending
            ? []
            : [
                {
                  label: 'Courriers',
                  value: figure('all'),
                  sub: PERIODS.find(([value]) => value === period)?.[1] ?? ' ',
                },
                {
                  label: 'En cours d’acheminement',
                  value: figure('ON_THE_WAY'),
                  sub: 'en attente ou envoyés',
                },
                {
                  label: 'Distribués',
                  value: figure('ARRIVED'),
                  tone: 'success',
                  sub: acknowledged ? `dont ${acknowledged} avec accusé de réception` : 'avec ou sans accusé de réception',
                },
                {
                  label: 'À vérifier',
                  value: figure('TO_CHECK'),
                  tone: toCheck ? 'danger' : 'default',
                  sub: 'non distribués, incertains ou en erreur',
                },
              ]
        }
        actions={[
          // The list and its figures are those of the letters sent.
          ...(pending
            ? []
            : [
                {
                  label: 'Exporter',
                  icon: 'download' as const,
                  iconOnly: true,
                  loading: exporting,
                  onPress: () => void exportFile(`/cases/exchanges/export?${exportParams}`, { query: search }),
                },
              ]),
          ...(imports
            ? [
                {
                  label: 'Importer',
                  icon: 'upload' as const,
                  iconOnly: true,
                  expanded: asking,
                  controls: ASK_PANEL,
                  onPress: () => setAsking((value) => !value),
                },
              ]
            : []),
          { label: 'Nouveau courrier', primary: true, kbd: 'N', href: '/documents/rediger', soon: soonAt('/documents/rediger') },
        ]}
      />
      {imports && asking && (
        <ImportAsk
          id={ASK_PANEL}
          onClose={() => setAsking(false)}
          onAsked={() => {
            setAskedAt(Date.now());
            setSection('pending');
          }}
        />
      )}
      {imports && (
        <LigneSections>
          <Onglets
            label="Sections des courriers"
            variant="underline"
            items={[
              { label: 'Envoyés', selected: !pending, pick: () => setSection('sent') },
              { label: 'À rattacher', count: toMatch.data?.total || undefined, selected: pending, pick: () => setSection('pending') },
            ]}
          />
        </LigneSections>
      )}
      {/* An import going on, or that did not end, is said on both; what it found, beside the letters to match. */}
      {run && run.state !== 'DONE' && <ImportStatus run={run} />}
      {pending ? (
        <PendingImports query={toMatch} />
      ) : (
        <>
          <Toolbar
            // In the desktop application, the line of the sections takes the buttons of the page where there is one.
            main={!imports}
            label="Filtrer les courriers"
            placeholder="Débiteur, référence, suivi…"
            query={query}
            onQuery={reset(setQuery)}
            tabs={KINDS.map(([id, label]) => ({ label, selected: kind === id, pick: () => reset(setKind)(id) }))}
            tabsLabel="Type de courrier"
            filters={[
              {
                label: 'Statut',
                value: state,
                options: STATES.map((value) => ({ value, label: stateLabel(value) })),
                onChange: (value) => reset(setState)(value as State),
              },
              {
                label: 'Période',
                value: period,
                options: PERIODS.map(([value, label]) => ({ value, label })),
                onChange: (value) => reset(setPeriod)(value as (typeof PERIODS)[number][0]),
              },
            ]}
          />
          {compact ? (
            <VoletDetail
              label="Courrier choisi"
              shown={picked ?? undefined}
              onClose={() => setPicked(null)}
              detail={chosen && <LetterPane row={chosen} onAcknowledgment={() => showAcknowledgment(chosen)} onUnmatch={() => void unmatch(chosen)} />}
            >
              <Carte padding="none">{list}</Carte>
            </VoletDetail>
          ) : (
            list
          )}
        </>
      )}
      <AcknowledgmentWindow shown={acknowledgment} onClose={closeAcknowledgment} />
    </>
  );
}
