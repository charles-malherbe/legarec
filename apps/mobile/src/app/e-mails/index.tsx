import { EMAIL_CATEGORIES, emailCategory, type EmailDraft, type EmailThread } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { FILTERS, THREAD_FOLDERS, type AutomaticEmail, type Filter, type Folder } from '../../features/emails/mailbox';
import { AutomaticLine, DraftLine, MailLine } from '../../features/emails/MailLines';
import { useMailbox } from '../../features/emails/useMailbox';
import { PagedList } from '../../features/PagedList';
import { count } from '../../lib/cases';
import { matches } from '../../lib/text';
import { Select } from '../../ui/forms';
import { Button, Chips, css, SearchField, Stat, Txt } from '../../ui/kit';

const EMPTY: Record<Folder, { title: string; text: string }> = {
  inbox: { title: 'Boîte vide', text: 'Aucun e-mail dans ce dossier pour le moment.' },
  sent: { title: 'Boîte vide', text: 'Aucun e-mail dans ce dossier pour le moment.' },
  archive: { title: 'Boîte vide', text: 'Aucun e-mail dans ce dossier pour le moment.' },
  drafts: { title: 'Aucun brouillon', text: 'Les messages enregistrés sans être envoyés apparaissent ici.' },
  auto: { title: 'Aucune relance automatique', text: 'Les envois des scénarios apparaissent ici.' },
};
const LABELS = [
  { value: 'all' as const, label: 'Toutes les étiquettes' },
  ...emailCategory.options.map((value) => ({ value, label: EMAIL_CATEGORIES[value].tag })),
];
type Item = { id: string } & ({ kind: 'mail'; mail: EmailThread } | { kind: 'draft'; draft: EmailDraft } | { kind: 'auto'; auto: AutomaticEmail });

export default function Emails() {
  const { data, error, isPending, isRefetching, refetch, collect, collecting } = useMailbox();
  const [folder, setFolder] = useState<Folder>('inbox');
  const [filter, setFilter] = useState<Filter>('all');
  const [label, setLabel] = useState<(typeof LABELS)[number]['value']>('all');
  const [query, setQuery] = useState('');
  const threads = data?.threads ?? [];
  const list = folder === 'drafts' || folder === 'auto' ? null : THREAD_FOLDERS[folder];
  const inFolder = list ? threads.filter(list.test) : [];
  const said = (...texts: (string | null | undefined)[]) => matches(query, texts.filter(Boolean).join(' '));
  const items: Item[] =
    folder === 'drafts'
      ? (data?.drafts ?? [])
          .filter((draft) => said(draft.to, draft.subject, draft.text, draft.recipient?.name))
          .map((draft) => ({ id: draft.id, kind: 'draft', draft }))
      : folder === 'auto'
        ? (data?.automatic ?? []).filter((auto) => said(auto.debtor, auto.creditor, auto.subject)).map((auto) => ({ id: auto.id, kind: 'auto', auto }))
        : inFolder
            .filter((mail) => FILTERS[filter].test(mail) && (label === 'all' || mail.category === label))
            .filter((mail) => said(mail.from, mail.email, mail.subject, mail.body, mail.debtor, mail.reference, mail.siren, mail.creditor))
            .map((mail) => ({ id: mail.id, kind: 'mail', mail }));
  const synced = data?.syncedMinutesAgo;
  return (
    <PagedList
      items={items}
      pending={isPending}
      error={data ? null : error}
      refreshing={isRefetching && !collecting}
      onRefresh={() => void refetch()}
      empty={
        query
          ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par numéro SIREN ou de facture.' }
          : list && inFolder.length > 0
            ? { title: 'Aucun e-mail avec ces filtres' }
            : EMPTY[folder]
      }
      row={(item) =>
        item.kind === 'mail' ? <MailLine item={item.mail} /> : item.kind === 'draft' ? <DraftLine item={item.draft} /> : <AutomaticLine item={item.auto} />
      }
      header={
        <View style={{ paddingVertical: 12, gap: 12 }}>
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            <View style={css.wrap}>
              <Button icon="edit" label="Rédiger" onPress={() => router.push('/e-mails/nouveau')} />
              <Button look="secondary" icon="refresh" label="Relever" hint="Demande les nouveaux e-mails" busy={collecting} onPress={() => void collect()} />
            </View>
            {data && (
              <>
                <Txt kind="small">{synced === null ? 'Boîte jamais synchronisée' : `Boîte synchronisée il y a ${synced} min`}</Txt>
                <View style={[css.wrap, { alignItems: 'stretch' }]}>
                  <Stat label="Non lus" value={count(data.stats.unread)} sub="dans la boîte partagée" />
                  <Stat label="À traiter" value={count(data.stats.todo)} sub="échéancier, litige, rebond" tone="warning" />
                </View>
              </>
            )}
            <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIREN, objet…" />
          </View>
          <Chips<Folder>
            label="Boîte"
            value={folder}
            onChange={setFolder}
            choices={[
              { value: 'inbox', label: THREAD_FOLDERS.inbox.label },
              { value: 'sent', label: THREAD_FOLDERS.sent.label },
              { value: 'drafts', label: 'Brouillons', count: data?.folders.drafts },
              { value: 'auto', label: 'Relances auto.' },
              { value: 'archive', label: THREAD_FOLDERS.archive.label },
            ]}
          />
          {list && (
            <>
              <Chips<Filter>
                label="Filtrer les e-mails"
                value={filter}
                onChange={setFilter}
                choices={(Object.keys(FILTERS) as Filter[]).map((value) => ({
                  value,
                  label: FILTERS[value].label,
                  count: data ? inFolder.filter(FILTERS[value].test).length : undefined,
                }))}
              />
              <View style={{ paddingHorizontal: 16, gap: 8 }}>
                <Select label="Étiquette" value={label} options={LABELS} onChange={setLabel} />
                {data && data.total > threads.length && (
                  <Txt kind="small">
                    {count(threads.length)} conversations les plus récentes sur {count(data.total)}
                  </Txt>
                )}
              </View>
            </>
          )}
        </View>
      }
    />
  );
}
