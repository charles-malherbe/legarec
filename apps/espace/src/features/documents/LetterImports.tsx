import {
  caseList,
  formatDate,
  LETTER_IMPORT_FIRST_DAY,
  letterImports,
  todayInParis,
  type CaseExchangeItem,
  type LetterImportCase,
  type LetterImportItem,
} from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import { Badge, Bouton, Carte, Champ, EtatListe, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { CHANNEL } from '../cases/exchangeBadges';
import css from './Documents.module.css';

/** How long the page asks again for what the import found, once it is asked: the worker reads MySendingBox meanwhile. */
export const IMPORT_FOLLOWED_MS = 3 * 60_000;
const FOLLOW_EVERY_MS = 5_000;
export const followEvery = (since: number | null) => () => (since !== null && Date.now() - since < IMPORT_FOLLOWED_MS ? FOLLOW_EVERY_MS : false);
/** Twelve months back, by default: MySendingBox keeps the letters of the account for longer. */
const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`.replace(/-02-29$/u, '-02-28');
const sentTo = (item: Pick<LetterImportItem, 'recipient'>) => item.recipient ?? 'destinataire non précisé';
const kindOf = (channel: LetterImportItem['channel']) => (channel === 'REGISTERED_LETTER' ? 'LRAR' : 'Courrier simple');

/**
 * « Importer depuis MySendingBox » (request of the user, 13/12/2026): the letters sent through MySendingBox outside Legarec,
 * from a day, after a confirmation that says which ones. The worker reads them; the API checks who asks.
 */
export function ImportAsk({ id, onClose, onAsked }: { id: string; onClose: () => void; onAsked: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  const [since, setSince] = useState(() => yearBefore(today));
  const error = !since
    ? 'Choisissez une date.'
    : since > today
      ? 'Choisissez une date passée.'
      : since < LETTER_IMPORT_FIRST_DAY
        ? `MySendingBox ne garde aucun courrier avant le ${formatDate(LETTER_IMPORT_FIRST_DAY)}.`
        : undefined;
  const ask = () =>
    confirm({
      title: 'Importer les courriers de MySendingBox ?',
      body: 'Legarec lit les courriers envoyés par MySendingBox en dehors de Legarec depuis cette date. Un courrier rejoint seul son dossier quand un seul de vos dossiers porte le même nom et le même code postal ; les autres attendent sur cette page que vous les rattachiez ou les ignoriez.',
      confirmLabel: 'Importer',
      details: [
        { k: 'Depuis le', v: formatDate(since) },
        { k: 'Courriers', v: 'Envoyés en production seulement : courriers simples et LRAR' },
        { k: 'Déjà dans Legarec', v: 'Jamais repris : ni ceux envoyés par Legarec, ni ceux déjà importés' },
      ],
      onConfirm: async () => {
        await change('/letters/imports', { body: { since } });
        onAsked();
        onClose();
        toast({ message: 'Import demandé : les courriers lus chez MySendingBox apparaissent sur cette page dans quelques minutes.' });
      },
    });
  return (
    <div id={id}>
      <Carte
        title="Importer depuis MySendingBox"
        description="Les courriers envoyés par MySendingBox en dehors de Legarec : avant sa mise en service, ou depuis le site de MySendingBox."
      >
        <div className={layout.stack}>
          <div className={layout.form}>
            <Champ label="Depuis le" type="date" required value={since} error={error} help="Courriers envoyés à partir de ce jour." onChange={setSince} />
          </div>
          <div className={layout.end}>
            <Bouton variant="secondary" label="Fermer" onPress={onClose} />
            <Bouton label="Importer…" disabled={!!error} onPress={ask} />
          </div>
        </div>
      </Carte>
    </div>
  );
}

/**
 * « Courriers importés à rattacher (N) »: the letters read from MySendingBox that no single case claimed, each with the cases
 * proposed (same postal code, the closest names), the search of another one, and « Ignorer ». Nothing when there is none.
 */
export function PendingImports({ followedSince }: { followedSince: number | null }) {
  const { data } = useApi(letterImports, '/letters/imports', { refetchInterval: followEvery(followedSince) });
  if (!data || data.total === 0) return null;
  return (
    <Carte
      title={`Courriers importés à rattacher (${data.total})`}
      description="Envoyés par MySendingBox en dehors de Legarec : rattachez chacun au dossier de son destinataire, ou ignorez-le. Un courrier rattaché ne vaut pas premier courrier."
      padding="none"
    >
      <ul className={layout.list} aria-label="Courriers importés à rattacher">
        {data.items.map((item) => (
          <PendingLetter key={item.id} item={item} />
        ))}
      </ul>
      {data.total > data.items.length && <p className={`${layout.hint} ${css.importsMore}`}>Les {data.items.length} plus récents sont listés.</p>}
    </Carte>
  );
}

function PendingLetter({ item }: { item: LetterImportItem }) {
  const change = useChange();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const panel = `rattacher-courrier-${item.id}`;
  const about = `courrier à ${sentTo(item)} du ${item.date}`;
  const place = [item.line, [item.postalCode, item.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const decide = (ignored: boolean) => change(`/letters/imports/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { ignored } });
  const ignore = async () => {
    try {
      await decide(true);
    } catch (failure) {
      toast({ message: changed(failure) ? 'Ce courrier a changé entre-temps : rien n’a été ignoré.' : 'Le courrier n’a pas pu être ignoré.', tone: 'danger' });
      return;
    }
    toast({ message: `Courrier à ${sentTo(item)} ignoré : il n’est plus proposé.`, undo: () => void decide(false).catch(() => undefined) });
  };
  return (
    <li className={css.imported}>
      <Badge label={CHANNEL[item.channel].label} tone={CHANNEL[item.channel].tone} />
      <span className={`${layout.text} ${layout.grow}`}>
        <strong className={layout.strong}>{item.recipient ?? 'Destinataire non précisé'}</strong>
        <span className={layout.muted}>{place || 'Adresse non précisée'}</span>
        <span className={layout.hint}>
          {[
            `Envoyé le ${item.date}`,
            item.delivered ? `distribué le ${item.delivered}` : null,
            item.tracking ? `N° de suivi ${item.tracking}` : null,
            item.simulated ? 'courrier simulé' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className={layout.inline}>
        <Bouton
          variant="secondary"
          size="sm"
          label="Rattacher à…"
          ariaLabel={`Rattacher à un dossier : ${about}`}
          expanded={open}
          controls={panel}
          onPress={() => setOpen((value) => !value)}
        />
        <Bouton variant="ghost" size="sm" label="Ignorer" ariaLabel={`Ignorer : ${about}`} onPress={() => void ignore()} />
      </span>
      {open && <MatchPanel id={panel} item={item} />}
    </li>
  );
}

const changed = (failure: unknown) => failure instanceof ApiError && failure.status === 409;
const SEARCH = `/cases/search?${new URLSearchParams({ creditor: 'all', status: 'all', officer: 'all' })}`;
/** Cases found shown at once: beyond, the search is to be made more precise. */
const FOUND_SHOWN = 8;

/** The cases a letter may join: those proposed, or another one found by its debtor, its SIRET or its reference (in the body). */
function MatchPanel({ id, item }: { id: string; item: LetterImportItem }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query.trim(), 250);
  const { data, error, refetch } = useQuery({
    queryKey: [SEARCH, search],
    queryFn: () => api(caseList, SEARCH, { method: 'POST', body: { query: search } }),
    enabled: search.length > 1,
  });
  const matching = (data?.items ?? []).filter((one) => one.canAct);
  const found: LetterImportCase[] = matching
    .slice(0, FOUND_SHOWN)
    .map((one) => ({ id: one.id, reference: one.reference, debtor: one.name, creditor: one.creditor }));
  const attach = (chosen: LetterImportCase) =>
    confirm({
      title: `Rattacher ce courrier au dossier ${chosen.debtor} ?`,
      body: 'Le courrier rejoint les échanges du dossier à sa date d’envoi, avec son suivi ; MySendingBox donne ensuite sa copie et ses preuves. Il ne vaut pas premier courrier. « Dissocier », dans la liste, le retire.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Courrier', v: `${kindOf(item.channel)} du ${item.date}` },
        { k: 'Destinataire', v: [sentTo(item), [item.postalCode, item.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ') },
        { k: 'Dossier', v: `${chosen.debtor} · ${chosen.reference}` },
        { k: 'Créancier', v: chosen.creditor },
      ],
      onConfirm: async () => {
        try {
          await change(`/letters/imports/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { caseId: chosen.id } });
        } catch (failure) {
          // Matched or ignored by someone else meanwhile: the list is read again, nothing was matched.
          if (!changed(failure)) throw failure;
          toast({ message: 'Ce courrier a changé entre-temps : rien n’a été rattaché.' });
          return;
        }
        toast({ message: `Courrier rattaché au dossier ${chosen.debtor}.` });
      },
    });
  const choices = (cases: LetterImportCase[], label: string) => (
    <ul className={css.cases} aria-label={label}>
      {cases.map((one) => (
        <li key={one.id} className={layout.between}>
          <span className={layout.text}>
            <strong className={layout.strong}>{one.debtor}</strong>
            <span className={layout.hint}>
              {one.reference} · {one.creditor}
            </span>
          </span>
          <Bouton
            variant="secondary"
            size="sm"
            label="Rattacher"
            ariaLabel={`Rattacher au dossier ${one.debtor}, ${one.reference}`}
            onPress={() => attach(one)}
          />
        </li>
      ))}
    </ul>
  );
  return (
    <div id={id} className={`${css.panel} ${layout.stack}`}>
      {item.suggestions.length > 0 ? (
        <div className={layout.tightStack}>
          <p className={layout.hint}>Proposés : même code postal, noms les plus proches.</p>
          {choices(item.suggestions, 'Dossiers proposés')}
        </div>
      ) : (
        <p className={layout.hint}>Aucun de vos dossiers n’a ce code postal : cherchez le dossier.</p>
      )}
      <Champ
        label="Autre dossier"
        type="search"
        value={query}
        placeholder="Débiteur, SIRET ou référence"
        help="Parmi les dossiers sur lesquels vous agissez."
        onChange={setQuery}
      />
      {search.length > 1 &&
        (!data ? (
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} count={2} compact />
        ) : found.length === 0 ? (
          <EtatListe
            kind="noresult"
            title="Aucun dossier"
            text="Aucun dossier sur lequel vous agissez ne correspond à cette recherche."
            onAction={() => setQuery('')}
            compact
          />
        ) : (
          <div className={layout.tightStack}>
            {choices(found, 'Dossiers trouvés')}
            {matching.length > FOUND_SHOWN && <p className={layout.hint}>{matching.length} dossiers correspondent : précisez la recherche.</p>}
          </div>
        ))}
    </div>
  );
}

/**
 * « Dissocier » of an imported letter in the list: it leaves its case, with the files MySendingBox gave for it, and waits
 * again among those to match; « Annuler » matches it again with the same case.
 */
export function useUnmatch() {
  const change = useChange();
  const toast = useToast();
  return async (row: CaseExchangeItem) => {
    if (!row.importId) return;
    const path = `/letters/imports/${encodeURIComponent(row.importId)}`;
    try {
      await change(`${path}/case`, { method: 'DELETE' });
    } catch (failure) {
      toast({
        message: changed(failure) ? 'Ce courrier a changé entre-temps : rien n’a été dissocié.' : 'Le courrier n’a pas pu être dissocié.',
        tone: 'danger',
      });
      return;
    }
    toast({
      message: `Courrier dissocié du dossier ${row.debtor} : il attend de nouveau d’être rattaché.`,
      undo: () => void change(path, { method: 'PUT', body: { caseId: row.caseId } }).catch(() => undefined),
    });
  };
}
