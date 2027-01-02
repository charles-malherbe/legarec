import {
  canAccessTechnicalSettings,
  caseList,
  formatDate,
  LETTER_IMPORT_FIRST_DAY,
  letterImports,
  todayInParis,
  type CaseExchangeItem,
  type LetterImportCase,
  type LetterImportItem,
  type LetterImportRun,
  caseLabel,
} from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  ElementListe,
  EtatListe,
  ListeElements,
  useConfirm,
  useToast,
  useDebouncedValue,
  TexteIdentifiants,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { CHANNEL } from '../cases/exchangeBadges';
import css from './Documents.module.css';

/** How long the page asks again for what the import found, once it is asked: the worker reads MySendingBox meanwhile. */
export const IMPORT_FOLLOWED_MS = 3 * 60_000;
const FOLLOW_EVERY_MS = 5_000;
export const followEvery = (since: number | null) => () => (since !== null && Date.now() - since < IMPORT_FOLLOWED_MS ? FOLLOW_EVERY_MS : false);
/** An import asked or running: the page reads it again until it ends. */
const going = (run: LetterImportRun | null | undefined) => run?.state === 'ASKED' || run?.state === 'RUNNING';
const IMPORTS_PATH = '/letters/imports';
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
  const { data } = useApi(letterImports, IMPORTS_PATH);
  const running = going(data?.run);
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
      body: 'Legarec lit les courriers envoyés par MySendingBox en dehors de Legarec depuis cette date. Un courrier rejoint seul son dossier quand un seul de vos dossiers porte le même nom (ou celui de la société de l’adresse) et le même code postal, ou, entre plusieurs dossiers de ce nom, un seul à la même rue. Les courriers qui attendent déjà sont comparés de nouveau ; les autres attendent dans l’onglet « À rattacher » que vous les rattachiez ou les ignoriez.',
      confirmLabel: 'Importer',
      details: [
        { k: 'Depuis le', v: formatDate(since) },
        { k: 'Courriers', v: 'Envoyés en production seulement : courriers simples et LRAR' },
        { k: 'Déjà dans Legarec', v: 'Jamais repris : ni ceux envoyés par Legarec, ni ceux déjà importés' },
        { k: 'Clé utilisée', v: 'Clé de production de MySendingBox (Paramètres techniques › Secrets)' },
      ],
      onConfirm: async () => {
        await change('/letters/imports', { body: { since } });
        onAsked();
        onClose();
        toast({ message: 'Import demandé : cette page dit où il en est, et les courriers lus chez MySendingBox y apparaissent au fur et à mesure.' });
      },
    });
  return (
    <div id={id}>
      <Carte title="Importer" info="Les courriers envoyés par MySendingBox en dehors de Legarec : avant sa mise en service, ou depuis le site de MySendingBox.">
        <div className={layout.stack}>
          <div className={layout.form}>
            <Champ label="Depuis le" type="date" required value={since} error={error} help="Courriers envoyés à partir de ce jour." onChange={setSince} />
          </div>
          <div className={layout.end}>
            {running && <span className={layout.hint}>Un import est en cours : attendez qu’il se termine.</span>}
            <Bouton variant="secondary" label="Fermer" onPress={onClose} />
            <Bouton label="Importer…" disabled={!!error || running} onPress={ask} />
          </div>
        </div>
      </Carte>
    </div>
  );
}

/** The letters to match and where the last import stands, for whoever imports; read again while an import goes on. */
export const usePendingImports = (followedSince: number | null, enabled: boolean) =>
  useApi(letterImports, IMPORTS_PATH, {
    enabled,
    refetchInterval: (query) => (going(query.state.data?.run) ? FOLLOW_EVERY_MS : followEvery(followedSince)()),
  });

/**
 * The tab « À rattacher » of « Courriers envoyés » (request of the user, 02/01/2027): the letters read from MySendingBox that
 * no single case claimed, each with the cases proposed (same postal code, the closest names), the search of another one, and
 * « Ignorer »; above them, what the last import found.
 */
export function PendingImports({ query: { data, error, refetch } }: { query: ReturnType<typeof usePendingImports> }) {
  if (!data)
    return (
      <EtatListe
        kind={error ? 'error' : 'loading'}
        title={error ? 'Les courriers à rattacher n’ont pas pu être chargés' : undefined}
        onAction={() => void refetch()}
      />
    );
  return (
    <>
      {data.run?.state === 'DONE' && <ImportStatus run={data.run} />}
      {data.total > 0 ? (
        <PendingList data={data} />
      ) : (
        <Carte padding="none">
          <EtatListe
            kind="empty"
            title="Aucun courrier à rattacher"
            text="Les courriers envoyés par MySendingBox en dehors de Legarec attendent ici quand un import ne trouve pas leur dossier."
          />
        </Carte>
      )}
    </>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
/** Why an import failed, as the worker wrote its code: what to do next, never what MySendingBox answered. */
const FAILURES: Record<string, string> = {
  NO_PROVIDER_KEY:
    'La clé de production de MySendingBox n’est pas saisie : le Directeur ou le Développeur l’ajoute dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_KEY_REFUSED:
    'MySendingBox a refusé la clé de production : le Directeur ou le Développeur la vérifie dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_BUSY: 'MySendingBox reçoit trop de demandes : relancez l’import dans quelques minutes. Les courriers déjà lus restent.',
};
const KEY_FAILURES = new Set(['NO_PROVIDER_KEY', 'PROVIDER_KEY_REFUSED']);

/**
 * Where the last import stands (13/12/2026): asked or running, with what it read so far; done, with its counts; failed,
 * with what to do; or stalled on the way. Read again every few seconds while it runs.
 */
export function ImportStatus({ run }: { run: LetterImportRun }) {
  const technical = canAccessTechnicalSettings(useCurrentUser());
  if (run.state === 'ASKED' || run.state === 'RUNNING')
    return (
      <Alerte
        tone="info"
        title="Import en cours"
        text={`Courriers envoyés depuis le ${run.since}, demandé le ${run.askedAt} : ${
          run.state === 'ASKED' ? 'MySendingBox est lu dans un instant.' : `${plural(run.read, 'courrier lu', 'courriers lus')} pour l’instant.`
        }`}
      />
    );
  if (run.state === 'STALLED')
    return (
      <Alerte
        tone="warning"
        title="L’import ne s’est pas terminé"
        text={`Demandé le ${run.askedAt}, il s’est arrêté en route : relancez-le. Les courriers déjà lus restent.`}
      />
    );
  if (run.state === 'FAILED') {
    const key = KEY_FAILURES.has(run.failure ?? '');
    return (
      <Alerte
        tone="danger"
        title={`L’import du ${run.askedAt} n’a pas abouti`}
        text={FAILURES[run.failure ?? ''] ?? 'MySendingBox n’a pas répondu comme prévu : relancez l’import plus tard. Les courriers déjà lus restent.'}
        {...(key && technical ? { actionLabel: 'Ouvrir Secrets et clés', actionHref: '/parametres/techniques/secrets' } : {})}
      />
    );
  }
  const waiting = run.added - run.matched;
  // Letters still waiting from an earlier import, matched by this one (14/12/2026).
  const earlier = run.earlier
    ? ` ${plural(run.earlier, 'courrier qui attendait a rejoint son dossier', 'courriers qui attendaient ont rejoint leur dossier')}.`
    : '';
  const text =
    run.read === 0
      ? `aucun courrier envoyé par MySendingBox en dehors de Legarec depuis le ${run.since}.`
      : run.added === 0
        ? `${plural(run.read, 'courrier lu', 'courriers lus')} depuis le ${run.since}, ${run.read > 1 ? 'tous déjà' : 'déjà'} dans Legarec.`
        : `${plural(run.read, 'courrier lu', 'courriers lus')} depuis le ${run.since}, dont ${plural(run.added, 'nouveau', 'nouveaux')} : ${plural(
            run.matched,
            'rattaché seul à son dossier',
            'rattachés seuls à leur dossier',
          )}, ${waiting} à rattacher ci-dessous.`;
  return <Alerte compact tone="success" title="Dernier import" text={`Le ${run.finishedAt ?? run.askedAt} : ${text}${earlier}`} />;
}

function PendingList({ data }: { data: { items: LetterImportItem[]; total: number } }) {
  return (
    <Carte
      title={`Courriers importés à rattacher (${data.total})`}
      info="Envoyés par MySendingBox en dehors de Legarec : rattachez chacun au dossier de son destinataire, ou ignorez-le. Un courrier rattaché ne vaut pas premier courrier."
      padding="none"
    >
      <ListeElements label="Courriers importés à rattacher">
        {data.items.map((item) => (
          <PendingLetter key={item.id} item={item} />
        ))}
      </ListeElements>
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
    <ElementListe
      title={
        <span className={layout.inline}>
          {item.recipient ?? 'Destinataire non précisé'}
          <Badge label={CHANNEL[item.channel].label} tone={CHANNEL[item.channel].tone} />
        </span>
      }
      description={[
        item.company,
        place || 'Adresse non précisée',
        <TexteSuivi
          key="suivi"
          text={[
            `Envoyé le ${item.date}`,
            item.delivered ? `distribué le ${item.delivered}` : null,
            item.tracking ? `N° de suivi ${item.tracking}` : null,
            item.simulated ? 'courrier simulé' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        />,
      ]}
      actions={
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
      }
    >
      {open && <MatchPanel id={panel} item={item} />}
    </ElementListe>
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
    .map((one) => ({ id: one.id, reference: one.reference, siret: one.identifier, debtor: one.name, creditor: one.creditor }));
  const attach = (chosen: LetterImportCase) =>
    confirm({
      title: `Rattacher ce courrier au dossier ${chosen.debtor} ?`,
      body: 'Le courrier rejoint les échanges du dossier à sa date d’envoi, avec son suivi ; MySendingBox donne ensuite sa copie et ses preuves. Il ne vaut pas premier courrier. « Dissocier », dans la liste, le retire.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Courrier', v: `${kindOf(item.channel)} du ${item.date}` },
        { k: 'Destinataire', v: [sentTo(item), [item.postalCode, item.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ') },
        { k: 'Dossier', v: `${chosen.debtor} · ${caseLabel(chosen.siret, chosen.reference)}` },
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
    <ListeElements framed dense label={label}>
      {cases.map((one) => (
        <ElementListe
          key={one.id}
          title={one.debtor}
          description={<TexteIdentifiants text={`${caseLabel(one.siret, one.reference)} · ${one.creditor}`} />}
          actions={
            <Bouton
              variant="secondary"
              size="sm"
              label="Rattacher"
              ariaLabel={`Rattacher au dossier ${one.debtor}, ${caseLabel(one.siret, one.reference)}`}
              onPress={() => attach(one)}
            />
          }
        />
      ))}
    </ListeElements>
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
