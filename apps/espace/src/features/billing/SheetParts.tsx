import { billingPreview, formatDate, todayInParis } from '@legarec/contracts';
import { Alerte, Bouton, Identifiant, Logo, PageA4, TexteIdentifiants, useDebouncedValue, useFenetre, useSuiviFenetre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../../app/api';
import { framed } from '../templates/framed';
import { wordsOf, type Block, type DocumentWords } from './documentWords';
import css from './Sheet.module.css';

/** The values of Paramètres › Cabinet a document prints, as that page names them. */
export const FIRM_LABELS: Record<string, string> = {
  name: 'Nom du cabinet',
  address: 'Adresse',
  phone: 'Téléphone',
  siren: 'SIREN',
  vat: 'N° TVA',
  rcs: 'Capital et RCS',
  legalForm: 'Forme juridique',
  lateRate: 'Taux des pénalités de retard',
};

export interface TypedDocument {
  /** What the page prints besides what is typed; undefined until its first answer. */
  words: DocumentWords | undefined;
  html: string | undefined;
  missing: string[];
  waiting: boolean;
  failed: boolean;
  retry: () => void;
}

/**
 * The very document that would be issued (27/12/2026), written by the API with the template in service, as its PDF, and
 * asked again a moment after what is typed. The sheet takes its words from it; « Voir le document » shows it.
 */
export function useDocument(path: '/billing/preview' | '/credit-notes/preview', body: object | null): TypedDocument {
  const typed = body && JSON.stringify(body);
  const [asked] = useDebouncedValue(typed, 400);
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: ['billing-preview', path, asked],
    queryFn: () => api(billingPreview, path, { method: 'POST', body: JSON.parse(asked!) as object }),
    enabled: asked !== null,
    // The page before stays in place while the next one is written; none is kept long, it names a client.
    placeholderData: keepPreviousData,
    gcTime: 60_000,
    retry: false,
  });
  const html = typed === null || error ? undefined : data?.html;
  const words = useMemo(() => (html ? wordsOf(html) : undefined), [html]);
  return {
    words,
    html,
    missing: html ? data!.missing : [],
    waiting: typed !== null && !error && (!data || isPlaceholderData || typed !== asked),
    failed: Boolean(error),
    retry: () => void refetch(),
  };
}

/** The one window of the document being written: opened again, it comes back to the front. */
const PREVIEW = 'apercu-facturation';
/**
 * The page of the PDF in a window, once it is that of what is typed. The window does not block the sheet: left open, it
 * shows each new page as soon as it is written (28/12/2026), the one before staying meanwhile, and closes with the sheet.
 */
export function DocumentButton({ title, document }: { title: string; document: TypedDocument }) {
  const openWindow = useFenetre();
  const follow = useSuiviFenetre();
  const { html, waiting } = document;
  const page = html && !waiting ? html : undefined;
  const shown = useMemo(
    () =>
      page === undefined
        ? null
        : {
            title,
            content: (
              <div className={css.page}>
                <PageA4 title={title} srcDoc={framed(page)} />
              </div>
            ),
          },
    [page, title],
  );
  useEffect(() => {
    if (shown) follow(PREVIEW, shown);
  }, [shown, follow]);
  // Another sheet, or none: what the window showed is no longer being written.
  useEffect(() => () => follow(PREVIEW, null), [follow]);
  return <Bouton variant="secondary" icon="eye" label="Voir le document" disabled={!shown} onPress={() => shown && openWindow({ id: PREVIEW, ...shown })} />;
}

/** What stops the issuance, or the words of the document, said before the sheet in a line or two. */
export function DocumentAlerts({ document }: { document: TypedDocument }) {
  const { failed, missing, retry } = document;
  if (failed)
    return (
      <Alerte tone="warning" title="Texte du modèle indisponible" text="Vous pouvez quand même remplir la feuille." actionLabel="Réessayer" onAction={retry} />
    );
  if (missing.length === 0) return null;
  return (
    <Alerte tone="warning" compact>
      <span>
        <strong>À compléter avant d’émettre</strong>, dans <Link to="/parametres/cabinet">Paramètres › Cabinet</Link> :{' '}
        {missing.map((item) => FIRM_LABELS[item] ?? item).join(', ')}.
      </span>
    </Alerte>
  );
}

/** The top of the sheet: the logo, what it is, its number in red, its days. */
export function SheetHead({
  kind,
  numberLabel,
  number,
  words,
  days = [],
}: {
  kind: string;
  /** « N° de facture ». */
  numberLabel: string;
  number: string;
  words: DocumentWords | undefined;
  /** The other days of the document: « À payer avant le », « Valable jusqu’au ». */
  days?: { label: string; day: string }[];
}) {
  return (
    <>
      <header className={css.head}>
        <Logo size="lg" label="" />
        <div className={css.kind}>
          <h2>{kind}</h2>
          {words?.subtitle && <span>{words.subtitle}</span>}
        </div>
      </header>
      <dl className={css.meta}>
        <div>
          <dt>{numberLabel}</dt>
          {number ? (
            <>
              <dd className={css.number}>
                <Identifiant value={number} />
              </dd>
              <dd className={css.note}>provisoire</dd>
            </>
          ) : (
            <dd>Donné à l’émission</dd>
          )}
        </div>
        {[{ label: 'Date', day: todayInParis() }, ...days].map(({ label, day }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatDate(day)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The lines printed under a name. */
export function PartyLines({ lines }: { lines: readonly string[] }) {
  return lines.map((line, index) => (
    <span key={index}>
      <TexteIdentifiants text={line} />
    </span>
  ));
}
/** The firm on the left, who receives the document on the right. */
export function Parties({ names, issuer, children }: { names: readonly [string, string]; issuer: readonly string[]; children: ReactNode }) {
  const [name, ...rest] = issuer;
  return (
    <div className={css.parties}>
      <div className={css.party}>
        <h3>{names[0]}</h3>
        <strong>{name}</strong>
        <PartyLines lines={rest} />
      </div>
      <div className={css.party}>
        <h3>{names[1]}</h3>
        {children}
      </div>
    </div>
  );
}

/** The paragraphs of the template, as printed; they are changed in Paramètres › Modèles. */
export function Words({ blocks, waiting }: { blocks: readonly Block[]; waiting: boolean }) {
  if (blocks.length === 0) return null;
  return (
    <div className={css.words} aria-busy={waiting}>
      {blocks.map((block, index) =>
        block.title ? (
          <h3 key={index}>{block.text}</h3>
        ) : (
          <p key={index} data-boxed={block.boxed || undefined}>
            <TexteIdentifiants text={block.text} />
          </p>
        ),
      )}
    </div>
  );
}
/** The words of the template before their first answer. */
export const WordsLoading = ({ document }: { document: TypedDocument }) =>
  !document.words && document.waiting ? <p className={layout.hint}>Chargement du texte…</p> : null;

export function Totals({ rows, grand }: { rows: { label: ReactNode; value: string }[]; grand: { label: string; value: string } }) {
  return (
    <dl className={css.totals} aria-label="Totaux">
      {rows.map((row, index) => (
        <div key={index}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
      <div className={css.grand}>
        <dt>{grand.label}</dt>
        <dd>{grand.value}</dd>
      </div>
    </dl>
  );
}

const PHONE = '(max-width: 639px)';
const watchPhone = (changed: () => void) => {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
};
/**
 * Beside the sheet on a wide screen; under it otherwise, with the amount and the buttons kept in sight at the foot of the
 * screen. A phone has room there for the issuance alone: the draft joins what is under the sheet.
 * `reason`: why it cannot be issued yet, in a few words.
 */
export function SheetSide({
  children,
  total,
  reason,
  draft,
  issue,
}: {
  children?: ReactNode;
  total?: { label: string; value: string };
  reason?: string;
  draft: ReactNode;
  issue: ReactNode;
}) {
  const phone = useSyncExternalStore(watchPhone, () => window.matchMedia?.(PHONE).matches ?? false);
  return (
    <div className={css.side}>
      <div className={css.info}>
        {children}
        {phone && draft}
      </div>
      <div className={css.bar}>
        {total && (
          <div className={css.barTotal}>
            <span>{total.label}</span>
            <strong>{total.value}</strong>
          </div>
        )}
        <span role="status" className={`${layout.hint} ${css.reason}`} hidden={!reason}>
          {reason}
        </span>
        <div className={css.buttons}>
          {!phone && draft}
          {issue}
        </div>
      </div>
    </div>
  );
}

/** The field of a line: « price » of the third one. */
export const cellOf = (line: number, name: string) => `[data-line="${line}"] [data-cell="${name}"] input`;
/**
 * The lines of a sheet with the keyboard: Entrée goes down to the same column of the next line; on the last one, `onLast`
 * adds a line, or nothing. `focusOn` moves to a field once it is drawn (a line just added, the neighbour of one removed).
 */
export function useSheetKeys() {
  const sheet = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted.current) return;
    sheet.current?.querySelector<HTMLElement>(wanted.current)?.focus();
    wanted.current = null;
  });
  const focusOn = (selector: string) => {
    wanted.current = selector;
  };
  const onLineKey = (event: KeyboardEvent<HTMLElement>, count: number, onLast?: () => void) => {
    const { target } = event;
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(target instanceof HTMLInputElement)) return;
    const name = target.closest<HTMLElement>('[data-cell]')?.dataset.cell;
    const line = Number(target.closest<HTMLElement>('[data-line]')?.dataset.line);
    if (!name || Number.isNaN(line)) return;
    event.preventDefault();
    if (line + 1 < count) sheet.current?.querySelector<HTMLElement>(cellOf(line + 1, name))?.focus();
    else onLast?.();
  };
  return { sheet, focusOn, onLineKey };
}
