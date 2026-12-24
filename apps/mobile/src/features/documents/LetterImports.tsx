import {
  caseList,
  formatDate,
  LETTER_IMPORT_FIRST_DAY,
  letterImports,
  todayInParis,
  type CaseExchangeItem,
  type LetterImportItem,
  type LetterImportRun,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { failureText, Sheet, useConfirm, useToast } from '../../ui/feedback';
import { DateField } from '../../ui/forms';
import { Button, Card, css, Failure, Loading, Notice, Txt } from '../../ui/kit';
import { standing } from './importStanding';
import { CaseChoice, CaseRows, type ChosenCase } from './CaseChoice';

const PATH = '/letters/imports';
const FOLLOW_MS = 5000;
const pathOf = (id: string) => `${PATH}/${encodeURIComponent(id)}`;
const changed = (failure: unknown) => failure instanceof ApiError && failure.status === 409;
const going = (run: LetterImportRun | null | undefined) => run?.state === 'ASKED' || run?.state === 'RUNNING';
const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`.replace(/-02-29$/u, '-02-28');
const kindOf = (channel: LetterImportItem['channel']) => (channel === 'REGISTERED_LETTER' ? 'LRAR' : 'Courrier simple');
const sentTo = (item: LetterImportItem) => item.recipient ?? 'destinataire non précisé';

/** The letters sent through MySendingBox outside Legarec (13/12/2026): asked from a day, then matched with a case or ignored. */
export function LetterImports({ onClose }: { onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [following, setFollowing] = useState(false);
  const { data, error, refetch } = useApi(letterImports, PATH, { refetchInterval: following ? FOLLOW_MS : undefined });
  const running = going(data?.run);
  if (data && running !== following) setFollowing(running);
  const today = todayInParis();
  const [since, setSince] = useState(() => yearBefore(today));
  const [matching, setMatching] = useState<string | null>(null);
  const item = data?.items.find((one) => one.id === matching);
  if (item) return <Match item={item} onClose={() => setMatching(null)} />;
  const ask = () =>
    confirm({
      title: 'Importer les courriers de MySendingBox ?',
      body: 'Legarec lit les courriers envoyés par MySendingBox en dehors de Legarec depuis cette date. Un courrier rejoint seul son dossier quand un seul de vos dossiers porte le même nom et le même code postal ; les autres attendent ici que vous les rattachiez ou les ignoriez.',
      confirmLabel: 'Importer',
      details: [
        { k: 'Depuis le', v: formatDate(since) },
        { k: 'Courriers', v: 'Envoyés en production seulement : courriers simples et LRAR' },
        { k: 'Déjà dans Legarec', v: 'Jamais repris : ni ceux envoyés par Legarec, ni ceux déjà importés' },
        { k: 'Clé utilisée', v: 'Clé de production de MySendingBox (Paramètres techniques › Secrets)' },
      ],
      onConfirm: async () => {
        await change(PATH, { body: { since } });
        toast({ message: 'Import demandé : les courriers lus chez MySendingBox apparaissent ici au fur et à mesure.' });
      },
    });
  const decide = (id: string, ignored: boolean) => change(pathOf(id), { method: 'PUT', body: { ignored } });
  const ignore = async (one: LetterImportItem) => {
    try {
      await decide(one.id, true);
    } catch (failure) {
      return toast({
        tone: 'danger',
        message: changed(failure) ? 'Ce courrier a changé entre-temps : rien n’a été ignoré.' : 'Le courrier n’a pas pu être ignoré.',
      });
    }
    toast({
      message: `Courrier à ${sentTo(one)} ignoré : il n’est plus proposé.`,
      undo: () => void decide(one.id, false).catch((failure: unknown) => toast({ tone: 'danger', message: failureText(failure) })),
    });
  };
  const state = data?.run && standing(data.run);
  return (
    <Sheet title="Courriers de MySendingBox" description="Envoyés en dehors de Legarec, ou avant sa mise en service" onClose={onClose}>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {state && <Notice {...state} />}
          <DateField label="Importer depuis le" value={since} min={LETTER_IMPORT_FIRST_DAY} max={today} onChange={setSince} />
          <Button look="secondary" icon="download" label="Importer…" disabled={running} onPress={ask} />
          <Txt kind="heading">Courriers importés à rattacher ({data.total})</Txt>
          <Txt kind="small">Rattachez chacun au dossier de son destinataire, ou ignorez-le. Un courrier rattaché ne vaut pas premier courrier.</Txt>
          {data.items.map((one) => (
            <Card key={one.id}>
              <Txt kind="strong">{one.recipient ?? 'Destinataire non précisé'}</Txt>
              {!!one.company && <Txt>{one.company}</Txt>}
              <Txt kind="small">{[one.line, [one.postalCode, one.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Adresse non précisée'}</Txt>
              <Txt kind="small" selectable>
                {[
                  kindOf(one.channel),
                  `envoyé le ${one.date}`,
                  one.delivered && `distribué le ${one.delivered}`,
                  one.tracking && `N° de suivi ${one.tracking}`,
                  one.simulated && 'courrier simulé',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
              <View style={css.wrap}>
                <Button look="secondary" label="Rattacher à…" style={css.grow} onPress={() => setMatching(one.id)} />
                <Button look="secondary" label="Ignorer" onPress={() => void ignore(one)} />
              </View>
            </Card>
          ))}
          {data.total > data.items.length && <Txt kind="small">Les {data.items.length} plus récents sont listés.</Txt>}
        </>
      )}
    </Sheet>
  );
}

const SEARCH = `/cases/search?${new URLSearchParams({ creditor: 'all', status: 'all', officer: 'all' }).toString()}`;
function Match({ item, onClose }: { item: LetterImportItem; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const attach = (chosen: ChosenCase) =>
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
          await change(pathOf(item.id), { method: 'PUT', body: { caseId: chosen.id } });
        } catch (failure) {
          if (!changed(failure)) throw failure;
          return toast({ tone: 'danger', message: 'Ce courrier a changé entre-temps : rien n’a été rattaché.' });
        }
        onClose();
        toast({ message: `Courrier rattaché au dossier ${chosen.debtor}.` });
      },
    });
  return (
    <Sheet title="Rattacher ce courrier" description={`${kindOf(item.channel)} à ${sentTo(item)} du ${item.date}`} onClose={onClose}>
      {item.suggestions.length > 0 ? (
        <>
          <Txt kind="small">Proposés : même code postal, noms les plus proches.</Txt>
          <CaseRows items={item.suggestions} onPick={attach} />
        </>
      ) : (
        <Txt kind="small">Aucun de vos dossiers n’a ce code postal : cherchez le dossier.</Txt>
      )}
      <Txt kind="heading">Autre dossier</Txt>
      <CaseChoice
        name={SEARCH}
        read={async (query, signal) =>
          (await api(caseList, SEARCH, { method: 'POST', body: { query }, signal })).items
            .filter((one) => one.canAct)
            .map((one) => ({ id: one.id, debtor: one.name, creditor: one.creditor, reference: one.reference }))
        }
        onPick={attach}
      />
    </Sheet>
  );
}

/** « Dissocier » of an imported letter: it waits again among those to match; « Annuler » matches it with the same case. */
export function useUnmatch() {
  const change = useChange();
  const toast = useToast();
  return async (row: CaseExchangeItem) => {
    if (!row.importId) return;
    const path = pathOf(row.importId);
    try {
      await change(`${path}/case`, { method: 'DELETE' });
    } catch (failure) {
      return toast({
        tone: 'danger',
        message: changed(failure) ? 'Ce courrier a changé entre-temps : rien n’a été dissocié.' : 'Le courrier n’a pas pu être dissocié.',
      });
    }
    toast({
      message: `Courrier dissocié du dossier ${row.debtor} : il attend de nouveau d’être rattaché.`,
      undo: () =>
        void change(path, { method: 'PUT', body: { caseId: row.caseId } }).catch((failure: unknown) =>
          toast({ tone: 'danger', message: failureText(failure) }),
        ),
    });
  };
}
