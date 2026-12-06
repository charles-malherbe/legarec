import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_SENDING_REFUSALS,
  documentCategory,
  documentSendingRefusal,
  documentHistory,
  documentsData,
  formatDate,
  formatDateTime,
  importedDocument,
  type DocumentCategory,
  type DocumentItem,
} from '@legarec/contracts';
import { ApiError, download, saveFile, upload } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  DepotFichiers,
  EtatListe,
  PageHeader,
  Pagination,
  Tableau,
  Toolbar,
  useConfirm,
  useToast,
  type EtatFichier,
  type Tone,
} from '@legarec/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { soon, soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { counted, eachOf, isBigGroup, namesOf } from '../../shared/groupAction';
import { pageOf } from '../../shared/paging';
import { listState, matches } from '../../shared/listState';
import css from './Documents.module.css';

const TONE: Record<DocumentCategory, Tone> = {
  REMINDER_LETTER: 'info',
  FORMAL_NOTICE: 'warning',
  PAYMENT_PLAN: 'success',
  INVOICE: 'marine',
  EVIDENCE: 'neutral',
  COURT: 'danger',
  REMITTANCE: 'teal',
  RECEIPT: 'success',
};

export function DocumentsPage() {
  const scope = useCreditorScope();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(documentsData, '/documents');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<DocumentCategory | 'all'>('all');
  const [files, setFiles] = useState<File[]>([]);
  const [importProblem, setImportProblem] = useState('');
  // Where each file stands once sent, by the file itself: the list may change meanwhile.
  const [sent, setSent] = useState(() => new Map<File, EtatFichier>());
  const [sending, setSending] = useState(false);
  const toSend = files.filter((file) => !sent.get(file)?.locked);
  const mark = (file: File, state: EtatFichier) => setSent((before) => new Map(before).set(file, state));
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const groups = useCurrentUser().role === 'DIRECTOR';
  // Why « Envoyer » was refused (question 210), for the document it was asked for: nothing has left.
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const rows = (data?.items ?? []).filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      (scope.id === 'all' || item.creditorId === scope.id) &&
      matches(query, item.name, item.debtor, item.creditor),
  );
  const current = rows.find((item) => item.id === selected) ?? rows[0];
  const paged = pageOf(rows, page, size);
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun document',
    emptyText: 'Importez des fichiers ou générez un courrier : ils sont classés automatiquement par dossier.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  const importFiles = () => {
    setImportProblem('');
    const batch = toSend;
    confirm({
      title: `Importer ${batch.length} fichier${batch.length > 1 ? 's' : ''} ?`,
      body: 'Les fichiers sont rattachés automatiquement à leur dossier par numéro de facture. Les fichiers non reconnus restent à classer.',
      confirmLabel: 'Importer',
      details: batch.map((file) => ({ k: 'Fichier', v: file.name })),
      onConfirm: async () => {
        // Each file is received on its own and says where it stands: one that fails never stops the others, and the
        // ones already sent are never sent twice (03/12/2026).
        setSending(true);
        let attached = 0;
        let filed = 0;
        let failed = 0;
        for (const file of batch) {
          mark(file, { label: 'Envoi…', tone: 'info', locked: true });
          try {
            const { status } = await upload(importedDocument, '/documents/import', file);
            if (status === 'ATTACHED') attached += 1;
            else filed += 1;
            mark(
              file,
              status === 'ATTACHED' ? { label: 'Rattaché au dossier', tone: 'success', locked: true } : { label: 'À classer', tone: 'warning', locked: true },
            );
          } catch (problem) {
            failed += 1;
            mark(file, { label: problem instanceof ApiError && problem.status === 415 ? 'Format refusé' : 'Échec', tone: 'danger' });
          }
        }
        setSending(false);
        if (attached + filed > 0) toast({ message: `Fichiers importés : ${attached} rattaché${attached > 1 ? 's' : ''}, ${filed} à classer.` });
        if (failed > 0)
          setImportProblem(
            `${failed} fichier${failed > 1 ? 's' : ''} en échec, ${failed > 1 ? 'restés' : 'resté'} dans la liste : réessayez pour ${failed > 1 ? 'ceux-là' : 'celui-là'} seulement, ou retirez-${failed > 1 ? 'les' : 'le'}.`,
          );
        await refetch();
      },
    });
  };
  // Read once ClamAV found it clean: until then, the API says so.
  const fetchFile = async (item: DocumentItem) => {
    try {
      const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/file`);
      saveFile(blob, name);
    } catch (error) {
      toast({
        message:
          error instanceof ApiError && error.status === 409
            ? 'Ce document n’est pas encore disponible : l’analyse antivirus est en cours.'
            : 'Le document n’a pas pu être téléchargé. Réessayez dans un instant.',
      });
    }
  };
  // Group actions (06/12/2026): downloading asks first from BIG_GROUP files; sharing always does, it shows them to someone else.
  const picked = (data?.items ?? []).filter((item) => chosen.includes(item.id));
  const downloadAll = async (items: DocumentItem[]) => {
    const { done, failed } = await eachOf(items, async (item) => {
      const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/file`);
      saveFile(blob, name);
    });
    setChosen(failed.map((item) => item.id));
    toast({
      message: failed.length
        ? `${counted(done.length, 'document')} téléchargé${done.length > 1 ? 's' : ''} ; ${counted(failed.length, 'document')} pas encore disponible (analyse antivirus en cours, ou erreur) : ${failed.length > 1 ? 'ils restent sélectionnés' : 'il reste sélectionné'}.`
        : `${counted(done.length, 'document')} téléchargé${done.length > 1 ? 's' : ''}.`,
      tone: failed.length ? 'danger' : undefined,
    });
  };
  const fetchMany = () => {
    const items = picked;
    if (!isBigGroup(items.length)) return void downloadAll(items);
    confirm({
      title: `Télécharger ${counted(items.length, 'document')} ?`,
      body: 'Chaque fichier est enregistré à part sur cet ordinateur. Votre navigateur peut demander d’autoriser plusieurs téléchargements.',
      confirmLabel: 'Télécharger',
      details: [{ k: 'Documents', v: namesOf(items.map((item) => item.name)) }],
      onConfirm: () => downloadAll(items),
    });
  };
  const shareMany = () => {
    const items = picked;
    confirm({
      title: `Partager ${counted(items.length, 'document')} au créancier ?`,
      body: 'Les documents deviennent visibles dans l’espace de leur créancier. Vérifiez qu’aucun ne contient le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.',
      confirmLabel: 'Partager',
      details: [
        { k: 'Documents', v: namesOf(items.map((item) => item.name)) },
        { k: 'Créanciers', v: namesOf([...new Set(items.map((item) => item.creditor))]) },
      ],
      onConfirm: async () => {
        const { done, failed } = await eachOf(items, (item) => change(`/documents/${item.id}/share`));
        setChosen(failed.map((item) => item.id));
        toast({
          message: failed.length
            ? `${counted(done.length, 'document')} partagé${done.length > 1 ? 's' : ''} ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné.`
            : `${counted(done.length, 'document')} partagé${done.length > 1 ? 's' : ''} au créancier.`,
          tone: failed.length ? 'danger' : undefined,
        });
      },
    });
  };
  // The original that left with the access code (question 118): the Director alone, each reading noted in the audit.
  const fetchOriginal = (item: DocumentItem) =>
    confirm({
      title: 'Télécharger l’original avec le code d’accès ?',
      body: 'C’est le courrier tel qu’il est parti, avec le code d’accès du débiteur. Votre consultation est inscrite au journal d’audit. Ne le transmettez pas : la copie du dossier n’a pas de code.',
      confirmLabel: 'Télécharger l’original',
      details: [{ k: 'Document', v: item.name }],
      onConfirm: async () => {
        try {
          const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/original`);
          saveFile(blob, name);
        } catch {
          toast({ message: 'L’original n’a pas pu être téléchargé. Réessayez dans un instant.' });
        }
      },
    });
  const share = (item: DocumentItem) =>
    confirm({
      title: 'Partager ce document au créancier ?',
      body: 'Le document devient visible dans l’espace créancier. Vérifiez qu’il ne contient pas le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.',
      confirmLabel: 'Partager',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Créancier', v: item.creditor },
      ],
      onConfirm: async () => {
        await change(`/documents/${item.id}/share`);
        toast({ message: 'Document partagé au créancier.' });
      },
    });
  const send = (item: DocumentItem) =>
    confirm({
      title: 'Envoyer ce document ?',
      body: 'L’envoi part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Destinataire', v: item.debtor },
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change(`/documents/${item.id}/send`);
        } catch (error) {
          const reason = refusalOf(error);
          if (!reason) throw error;
          setRefusal({ id: item.id, text: reason });
          return;
        }
        toast({ message: 'Document envoyé.' });
      },
    });
  const category_ = (id: DocumentCategory | 'all', label: string, count: number | undefined) => (
    <button key={id} type="button" className={css.category} aria-pressed={category === id} onClick={() => setCategory(id)}>
      <span>{label}</span>
      <span className={layout.num}>{count?.toLocaleString('fr-FR')}</span>
    </button>
  );
  return (
    <>
      <PageHeader
        title="Documents"
        loading={isPending}
        description={data ? `${data.total.toLocaleString('fr-FR')} documents · ${data.size} · classés par créancier et par débiteur` : ' '}
        actions={[
          { label: 'Importer des fichiers', onPress: () => document.querySelector<HTMLElement>('#import-documents button')?.focus() },
          { label: '+ Nouveau courrier', primary: true, kbd: 'N', href: '/documents/rediger', soon: soonAt('/documents/rediger') },
        ]}
      />
      <div className={css.grid3}>
        <div className={layout.stack}>
          <nav aria-label="Catégories de documents" className={layout.card} style={{ padding: 'var(--sp-2)' }}>
            {category_('all', 'Tous les documents', data?.total)}
            {documentCategory.options.map((id) => category_(id, DOCUMENT_CATEGORIES[id], data?.counts[id]))}
          </nav>
          <div id="import-documents" className={layout.stack}>
            <DepotFichiers
              label="Déposez vos fichiers ici"
              hint="PDF, Word, images · 25 Mo max. Rattachement automatique au dossier par n° de facture."
              accept=".pdf,.docx,.png,.jpg,.jpeg"
              maxMb={25}
              multiple
              files={files}
              onChange={setFiles}
              states={files.map((file) => sent.get(file))}
              busy={sending}
            />
            {importProblem && <Alerte tone="danger" compact text={importProblem} />}
            {toSend.length > 0 && <Bouton full icon="upload" loading={sending} label={`Importer (${toSend.length})`} onPress={importFiles} />}
            {!sending && files.length > toSend.length && (
              <Bouton
                variant="link"
                size="sm"
                label="Effacer les fichiers importés"
                onPress={() => {
                  setFiles(toSend);
                  setImportProblem('');
                }}
              />
            )}
          </div>
        </div>
        <section aria-label="Liste des documents" className={layout.card}>
          <div style={{ padding: 'var(--sp-3) var(--sp-4)' }}>
            <Toolbar
              label="Filtrer les documents"
              placeholder="Nom, débiteur, n° de facture…"
              query={query}
              onQuery={setQuery}
              views={[
                { label: 'Liste', selected: view === 'list', pick: () => setView('list') },
                { label: 'Vignettes', selected: view === 'grid', pick: () => setView('grid') },
              ]}
            />
          </div>
          {view === 'grid' && !state ? (
            <div className={css.tiles}>
              {paged.shown.map((item) => (
                <button key={item.id} type="button" className={css.tile} aria-pressed={item.id === current?.id} onClick={() => setSelected(item.id)}>
                  <span aria-hidden className={css.thumb}>
                    <Badge label={item.kind} tone={TONE[item.category]} />
                  </span>
                  <strong>{item.name}</strong>
                  <span className={layout.hint}>
                    {item.debtor} · {formatDate(item.date)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <Tableau
              caption="Documents"
              hideCaption
              tight
              bordered={false}
              rows={paged.shown}
              rowId={(row) => row.id}
              rowLabel={(row) => row.name}
              selection={groups ? { selected: chosen, onChange: setChosen } : undefined}
              activeRowId={current?.id}
              state={state}
              columns={[
                {
                  key: 'name',
                  label: 'Document',
                  sortValue: (row) => row.name,
                  render: (row) => (
                    <button type="button" className={css.pick} aria-pressed={row.id === current?.id} onClick={() => setSelected(row.id)}>
                      <Badge label={row.kind} tone={TONE[row.category]} />
                      <span className={layout.text}>
                        <span className={layout.strong}>{row.name}</span>
                        <span className={layout.hint}>
                          {DOCUMENT_CATEGORIES[row.category]} · {row.size}
                        </span>
                      </span>
                    </button>
                  ),
                },
                { key: 'debtor', label: 'Débiteur · créancier', value: (row) => ({ text: row.debtor, sub: row.creditor }) },
                { key: 'status', label: 'Statut', render: (row) => <Badge label={row.status} tone={row.tone} /> },
                { key: 'date', label: 'Date', align: 'right', sortValue: (row) => row.date, value: (row) => formatDate(row.date) },
              ]}
            />
          )}
          {picked.length > 0 && (
            <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
              <span>
                {picked.length} sélectionné{picked.length > 1 ? 's' : ''}
              </span>
              <Bouton variant="dark" size="sm" label="Télécharger" onPress={fetchMany} />
              <Bouton variant="dark" size="sm" label="Partager au créancier" onPress={shareMany} />
              <Bouton variant="dark" size="sm" label="Tout désélectionner" onPress={() => setChosen([])} />
            </div>
          )}
          {!state && data && (
            <Pagination
              total={paged.total}
              page={paged.current}
              size={size}
              unit="documents"
              label="Pagination des documents"
              onPage={setPage}
              onSize={setSize}
            />
          )}
        </section>
        {current ? (
          <aside aria-label="Aperçu du document" className={`${layout.card} ${css.aside}`}>
            <div className={css.preview}>
              <span className={layout.between}>
                <strong>LEGAREC</strong>
                <span>{formatDate(current.date)}</span>
              </span>
              <span>{current.debtor}</span>
              <strong>{current.title}</strong>
              <span>Pour le compte de {current.creditor}</span>
            </div>
            <div className={`${layout.stack} ${css.details}`}>
              <div className={layout.text}>
                <h2 className={css.h2}>{current.name}</h2>
                <span className={layout.hint}>
                  {DOCUMENT_CATEGORIES[current.category]} · {current.kind} · {current.size}
                </span>
              </div>
              <dl className={layout.facts}>
                <div>
                  <dt>Dossier</dt>
                  <dd>
                    {current.caseId ? (
                      <Link to={`/debiteurs/${current.caseId}`} className={layout.link}>
                        {current.debtor}
                      </Link>
                    ) : (
                      current.debtor
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Créancier</dt>
                  <dd>{current.creditor}</dd>
                </div>
                <div>
                  <dt>Créé par</dt>
                  <dd>{current.author}</dd>
                </div>
                <div>
                  <dt>Statut</dt>
                  <dd>{current.status}</dd>
                </div>
                <div>
                  <dt>Suivi</dt>
                  <dd>{current.tracking}</dd>
                </div>
              </dl>
              <div className={layout.inline}>
                <Bouton label="Télécharger" onPress={() => void fetchFile(current)} />
                {current.sealedOriginal && <Bouton variant="secondary" label="Original avec code" onPress={() => fetchOriginal(current)} />}
                <Bouton variant="secondary" label="Partager au créancier" onPress={() => share(current)} />
                <Bouton variant="secondary" label="Envoyer" onPress={() => send(current)} soon={soon('document-sending')} />
                <HistoryButton key={current.id} id={current.id} />
              </div>
              {refusal?.id === current.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
            </div>
          </aside>
        ) : (
          <div className={layout.card}>
            <EtatListe kind={isPending ? 'loading' : 'empty'} title="Aucun document sélectionné" text="Choisissez un document pour voir son aperçu." compact />
          </div>
        )}
      </div>
    </>
  );
}

/** Why the API refused to post a document (409), in the words of the firm; null for any other failure. */
function refusalOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = documentSendingRefusal.safeParse((error.body as { code?: unknown } | null)?.code);
  return code.success ? DOCUMENT_SENDING_REFUSALS[code.data] : null;
}

/** « Historique » of a document: what the role may read of its life, shown under the actions when asked for. */
function HistoryButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, refetch } = useApi(documentHistory, `/documents/${id}/history`);
  const list = `historique-${id}`;
  return (
    <>
      <Bouton
        variant="secondary"
        label={data ? `Historique (${data.items.length})` : 'Historique'}
        expanded={open}
        controls={list}
        onPress={() => setOpen((value) => !value)}
      />
      {open && (
        <div id={list} className={layout.grow}>
          {!data ? (
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} compact />
          ) : (
            <ol className={layout.timeline} aria-label="Historique du document">
              {data.items.map((item, index) => (
                <li key={`${item.at}:${index}`}>
                  <span aria-hidden className={layout.dot} data-tone={item.tone === 'neutral' ? undefined : item.tone} />
                  <span className={layout.text}>
                    <strong className={layout.strong}>{item.title}</strong>
                    {item.detail && <span>{item.detail}</span>}
                    <span className={layout.hint}>
                      {formatDateTime(item.at)}
                      {item.who ? ` · ${item.who}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </>
  );
}
