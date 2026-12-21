import { DOCUMENT_CATEGORIES, documentList, importedDocument, type CaseDetail, type DocumentCategory } from '@legarec/contracts';
import { ApiError, upload } from '@legarec/platform';
import { Bouton, Carte, DepotFichiers, Onglets, Pagination, tailleFichier, useConfirm, useToast, type EtatFichier } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../app/api';
import { soonAt } from '../../app/features';
import { counted } from '../../shared/groupAction';
import { listState } from '../../shared/listState';
import { DocumentDetail } from '../documents/DocumentDetail';
import { DocumentList } from '../documents/DocumentList';
import css from './CaseDocumentsTab.module.css';
import { CreditorFileForm } from './CreditorFileForm';

/**
 * « Documents » of a case (11/12/2026): those of Tous les documents that belong to it, by category, each opened under the
 * list with its preview and what may be done with it. Whoever acts on the case drops files there (13/12/2026).
 */
export function CaseDocumentsTab({ data }: { data: CaseDetail }) {
  const [category, setCategory] = useState<DocumentCategory | 'all'>('all');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [selected, setSelected] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const path = `/documents/search?${new URLSearchParams({ case: data.id, category, page: String(page), size: String(size) })}`;
  const {
    data: found,
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: [path, ''],
    queryFn: () => api(documentList, path, { method: 'POST', body: { query: '' } }),
    placeholderData: keepPreviousData,
  });
  const items = found?.items ?? [];
  const current = items.find((item) => item.id === selected);
  const shown = current?.id;
  // Opened under the list: brought into view, and the focus with it.
  useEffect(() => {
    if (!shown) return;
    detail.current?.scrollIntoView?.({ block: 'nearest' });
    detail.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [shown]);
  const counts = Object.entries(found?.counts ?? {}) as [DocumentCategory, number][];
  const all = counts.reduce((sum, [, count]) => sum + count, 0);
  const choose = (value: DocumentCategory | 'all') => {
    setCategory(value);
    setPage(1);
  };
  const row = (id: string) => [...(list.current?.querySelectorAll<HTMLElement>('[data-document]') ?? [])].find((node) => node.dataset.document === id);
  const close = () => {
    const from = current && row(current.id);
    setSelected(null);
    from?.scrollIntoView?.({ block: 'center' });
    from?.focus({ preventScroll: true });
  };
  // A settled or lost case takes no more file: the API would refuse it.
  const open = data.status !== 'SETTLED' && data.status !== 'LOST';
  return (
    <>
      {preparing && data.canAct && (
        <CreditorFileForm
          data={data}
          onClose={() => setPreparing(false)}
          onReady={(id) => {
            // The latest document comes first: the list shows it, opened to be read before it is shared.
            choose('all');
            setSelected(id);
            setPreparing(false);
          }}
        />
      )}
      <Carte
        title="Documents du dossier"
        padding="none"
        actionLabel={data.canAct ? '+ Nouveau courrier' : undefined}
        actionSoon={soonAt('/documents/rediger')}
        actionHref="/documents/rediger"
      >
        {/* One bar above the list (20/12/2026, « Améliorer Documents du dossier »): the categories, then the file for the creditor. */}
        <div ref={list}>
          {(all > 0 || (data.canAct && !preparing)) && (
            <div className={css.bar}>
              {all > 0 ? (
                <div className={css.filters}>
                  <Onglets
                    label="Catégorie de documents"
                    items={[
                      { label: 'Tous', count: all, selected: category === 'all', pick: () => choose('all') },
                      ...counts
                        .filter(([key, count]) => count > 0 || key === category)
                        .map(([key, count]) => ({ label: DOCUMENT_CATEGORIES[key], count, selected: key === category, pick: () => choose(key) })),
                    ]}
                  />
                </div>
              ) : (
                <span />
              )}
              {/* « Dossier remis au créancier » (question 485): on a closed case too, its account being final. */}
              {data.canAct && !preparing && (
                <Bouton variant="secondary" size="sm" icon="file" label="Préparer le dossier pour le créancier" onPress={() => setPreparing(true)} />
              )}
            </div>
          )}
          <DocumentList
            inCase
            view="list"
            items={items}
            current={current}
            onPick={(id) => setSelected(id === selected ? null : id)}
            state={listState({
              pending: isPending,
              error,
              count: items.length,
              query: '',
              empty: 'Aucun document',
              emptyText: 'Les courriers envoyés, les pièces reçues et les quittances de ce dossier apparaîtront ici.',
              onRetry: () => void refetch(),
            })}
          />
          {found && found.found > size && (
            <Pagination total={found.found} page={found.page} size={size} unit="documents" label="Pagination des documents" onPage={setPage} onSize={setSize} />
          )}
        </div>
        {/* The files to add, under the documents already there (20/12/2026). */}
        {data.canAct && open && <CaseDrop data={data} />}
      </Carte>
      {current && <DocumentDetail under ref={detail} key={current.id} item={current} onBack={close} />}
    </>
  );
}

/** Why the API refused a file dropped in the case, as its line says it; anything else may be tried again. */
const REFUSALS: Partial<Record<number, string>> = {
  403: 'vous n’agissez pas sur ce dossier',
  404: 'dossier introuvable',
  409: 'le dossier est clos',
  413: 'fichier trop lourd',
  415: 'format non accepté',
  422: 'fichier vide ou trop lourd',
};
/** Where a file stands once sent; `again`: failed on the way (network, server), « Déposer » sends it again. */
interface Outcome {
  state: EtatFichier;
  again?: boolean;
}

/**
 * « Déposez des fichiers dans ce dossier » (13/12/2026): PDF and images, 10 Mo each, several at once, sent one after the
 * other once a confirmation sums them up. The API files each one in this case alone (an invoice of the case when it names
 * exactly one of them, evidence otherwise) and checks again that one acts on the case and that it is open.
 */
function CaseDrop({ data }: { data: CaseDetail }) {
  const confirm = useConfirm();
  const toast = useToast();
  const client = useQueryClient();
  const zone = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  // By the file itself: the list may change meanwhile.
  const [outcomes, setOutcomes] = useState(() => new Map<File, Outcome>());
  const [sending, setSending] = useState(false);
  const ended = useRef(false);
  const toSend = files.filter((file) => outcomes.get(file)?.again ?? !outcomes.has(file));
  const deposited = !sending && files.some((file) => outcomes.get(file)?.state.locked);
  const mark = (file: File, outcome: Outcome) => setOutcomes((before) => new Map(before).set(file, outcome));
  // Once every file is deposited, the button that sent them is gone: the focus stays in the zone, not at the top of the page.
  useEffect(() => {
    if (sending || !ended.current) return;
    ended.current = false;
    if (document.activeElement === document.body) zone.current?.querySelector<HTMLElement>('button')?.focus();
  }, [sending]);

  const send = async (batch: File[]) => {
    setSending(true);
    let done = 0;
    // One after the other: a refused file never stops the others, and one deposited is never sent twice.
    for (const file of batch) {
      mark(file, { state: { label: 'Envoi en cours…', tone: 'info', locked: true } });
      try {
        await upload(importedDocument, `/documents/import?${new URLSearchParams({ caseId: data.id })}`, file);
        done += 1;
        mark(file, { state: { label: 'Déposé', tone: 'success', locked: true } });
      } catch (error) {
        const reason = error instanceof ApiError ? REFUSALS[error.status] : undefined;
        mark(
          file,
          reason ? { state: { label: `Refusé : ${reason}`, tone: 'danger' } } : { state: { label: 'Échec : réessayez', tone: 'danger' }, again: true },
        );
      }
    }
    // The documents of the case and their count, read again before it is said.
    if (done > 0) await client.invalidateQueries();
    ended.current = true;
    setSending(false);
    const missed = batch.length - done;
    const sent = `${counted(done, 'fichier')} ${done > 1 ? 'déposés' : 'déposé'}`;
    toast(
      missed === 0
        ? { message: `${sent} dans le dossier.` }
        : {
            tone: done === 0 ? 'danger' : 'info',
            message: `${done > 0 ? `${sent}, ` : ''}${counted(missed, done > 0 ? 'autre' : 'fichier')} non ${missed > 1 ? 'déposés' : 'déposé'} : la raison est indiquée dans la liste.`,
          },
    );
  };

  const drop = () => {
    const batch = toSend;
    confirm({
      title: `Déposer ${counted(batch.length, 'fichier')} dans ce dossier ?`,
      body: `Chaque fichier va dans ce dossier seulement ; il s’ouvre une fois analysé par l’antivirus. S’il cite une seule facture du dossier, il est classé dans « ${DOCUMENT_CATEGORIES.INVOICE} » et le débiteur peut le télécharger dans son espace ; sinon, dans « ${DOCUMENT_CATEGORIES.EVIDENCE} ».`,
      confirmLabel: 'Déposer',
      details: [
        { k: 'Dossier', v: `${data.name} · ${data.reference}` },
        ...batch.map((file, index) => ({ k: batch.length > 1 ? `Fichier ${index + 1}` : 'Fichier', v: `${file.name} · ${tailleFichier(file.size)}` })),
        ...(batch.length > 1 ? [{ k: 'Total', v: tailleFichier(batch.reduce((sum, file) => sum + file.size, 0)) }] : []),
      ],
      // The confirmation closes at once: each file then says where it stands.
      onConfirm: () => void send(batch),
    });
  };

  return (
    <div ref={zone} className={css.drop}>
      <DepotFichiers
        label="Déposez des fichiers dans ce dossier"
        hint="PDF ou images · 10 Mo max par fichier. Rangés dans ce dossier uniquement."
        accept=".pdf,.png,.jpg,.jpeg"
        maxMb={10}
        multiple
        files={files}
        onChange={setFiles}
        states={files.map((file) => outcomes.get(file)?.state)}
        busy={sending}
      />
      {(sending || toSend.length > 0 || deposited) && (
        <div className={layout.inline}>
          {(sending || toSend.length > 0) && (
            <Bouton icon="upload" loading={sending} label={sending ? 'Dépôt en cours…' : `Déposer (${toSend.length})`} onPress={drop} />
          )}
          {deposited && (
            <Bouton
              variant="link"
              size="sm"
              label="Effacer les fichiers déposés"
              onPress={() => setFiles(files.filter((file) => !outcomes.get(file)?.state.locked))}
            />
          )}
        </div>
      )}
    </div>
  );
}
