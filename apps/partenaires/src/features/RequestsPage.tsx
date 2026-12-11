import {
  ANSWER_FILES_MAX,
  CREDITOR_REQUEST_TOPICS,
  formatDate,
  portalRequestAnswer,
  portalRequests,
  uploadedFile,
  type PortalRequest,
} from '@legarec/contracts';
import { ApiError, upload } from '@legarec/platform';
import { Alerte, Bouton, Champ, DepotFichiers, EtatListe, useConfirm, useToast, usePages } from '@legarec/ui';
import { useState } from 'react';
import css from '../app/Portal.module.css';
import { useApi, useChange } from '../app/data';

/** Why the answer was not recorded, in the words of the screen; null for any other failure. */
const REFUSALS: Record<string, string> = {
  CASE_CLOSED: 'Le dossier a été clos entre-temps : cette demande ne peut plus recevoir de réponse.',
  CHANGED: 'Cette demande a changé entre-temps : elle a déjà reçu une réponse, ou le cabinet l’a retirée. La liste est à jour.',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? (REFUSALS[code] ?? null) : null;
};
const filesText = (count: number) => (count > 1 ? `${count} pièces jointes` : '1 pièce jointe');

/**
 * « Demandes » (07/12/2026, question 261): what the firm asks the creditor about one of its cases (a missing attachment, an
 * agreement on a plan, another question) and the answers given. Each new request is told by an e-mail that says nothing of
 * the case. Not a free messaging (question 162): the creditor answers the requests of the firm, nothing else.
 */
export function RequestsPage() {
  const { data, error, refetch } = useApi(portalRequests, '/portal/requests');
  const waiting = data?.items.filter((item) => item.state === 'OPEN') ?? [];
  const answered = data?.items.filter((item) => item.state === 'ANSWERED') ?? [];
  // The answered requests by pages, as everywhere else (11/12/2026).
  const past = usePages(answered, 'demandes', 'Pagination des demandes répondues');
  return (
    <>
      <div className={css.heading}>
        <div>
          <h1>Demandes</h1>
          <p>Ce que le cabinet vous demande sur vos dossiers : une pièce, un accord, une précision. Vous lui répondez ici, pièces jointes comprises.</p>
        </div>
      </div>
      {!data ? (
        <div className={css.panel}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <section aria-labelledby="attente-titre" className={css.panel}>
            <h2 id="attente-titre">En attente de votre réponse</h2>
            {waiting.length === 0 ? (
              <EtatListe compact kind="empty" title="Aucune demande en attente" text="Le cabinet vous prévient par e-mail de chaque nouvelle demande." />
            ) : (
              <ul className={css.requests}>
                {waiting.map((item) => (
                  <Waiting key={item.id} item={item} onRefused={() => void refetch()} />
                ))}
              </ul>
            )}
          </section>
          {answered.length > 0 && (
            <section aria-labelledby="repondues-titre" className={css.panel}>
              <h2 id="repondues-titre">Demandes répondues</h2>
              <ul className={css.requests}>
                {past.shown.map((item) => (
                  <li key={item.id} className={css.request}>
                    <Asked item={item} />
                    {item.answer && (
                      <div className={css.quote} data-answer>
                        <strong>Votre réponse du {formatDate(item.answer.on)}</strong>
                        <p>{item.answer.text}</p>
                        {item.answer.files > 0 && <small className={css.hint}>{filesText(item.answer.files)}</small>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {past.bar}
            </section>
          )}
        </>
      )}
    </>
  );
}

/** The request as the firm wrote it: its topic, its case, its day and its text. */
function Asked({ item }: { item: PortalRequest }) {
  return (
    <>
      <h3>{CREDITOR_REQUEST_TOPICS[item.topic]}</h3>
      <p className={css.hint}>
        {item.debtor} · Dossier {item.reference} · demandée le {formatDate(item.askedOn)}
      </p>
      <p className={css.quote}>{item.text}</p>
    </>
  );
}

/** A request waiting for its answer: a text, attachments if need be, and a confirmation with its summary. */
function Waiting({ item, onRefused }: { item: PortalRequest; onRefused: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [tooMany, setTooMany] = useState(false);
  const topic = CREDITOR_REQUEST_TOPICS[item.topic];
  const send = () => {
    const parsed = portalRequestAnswer.shape.text.safeParse(text);
    setError(parsed.success ? undefined : parsed.error.issues[0]?.message);
    setTooMany(files.length > ANSWER_FILES_MAX);
    if (!parsed.success || files.length > ANSWER_FILES_MAX) return;
    confirm({
      title: 'Envoyer votre réponse au cabinet ?',
      body: 'Votre gestionnaire en est prévenu. Les pièces jointes rejoignent le dossier une fois analysées ; la réponse ne se modifie plus ensuite.',
      details: [
        { k: 'Dossier', v: `${item.debtor} · ${item.reference}` },
        { k: 'Demande', v: topic },
        { k: 'Réponse', v: parsed.data.slice(0, 120) },
        { k: 'Pièces jointes', v: files.length === 0 ? 'Aucune' : filesText(files.length) },
      ],
      confirmLabel: 'Envoyer la réponse',
      onConfirm: async () => {
        const attachments: string[] = [];
        for (const file of files) attachments.push((await upload(uploadedFile, '/portal/attachments', file)).id);
        try {
          await change(`/portal/requests/${item.id}/answer`, { body: { text: parsed.data, attachments } });
        } catch (failure) {
          const reason = refusalOf(failure);
          if (!reason) throw failure;
          toast({ message: reason, tone: 'danger' });
          onRefused();
          return;
        }
        toast({ message: 'Réponse envoyée au cabinet.' });
      },
    });
  };
  return (
    <li className={css.request}>
      <Asked item={item} />
      {item.closed ? (
        <Alerte tone="info" compact text="Ce dossier est clos : cette demande ne peut plus recevoir de réponse." />
      ) : (
        <form
          aria-label={`Répondre : ${topic} · ${item.reference}`}
          className={css.thread}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <Champ label="Votre réponse" type="textarea" rows={4} required value={text} error={error} onChange={setText} />
          <DepotFichiers
            label="Pièces jointes (facultatif)"
            hint={`PDF ou image, ${ANSWER_FILES_MAX} fichiers au plus · analysés avant de rejoindre le dossier`}
            accept=".pdf,.png,.jpg,.jpeg"
            multiple
            files={files}
            onChange={(next) => {
              setFiles(next);
              setTooMany(next.length > ANSWER_FILES_MAX);
            }}
          />
          {tooMany && <Alerte tone="danger" compact text={`${ANSWER_FILES_MAX} pièces jointes au plus : retirez-en ${files.length - ANSWER_FILES_MAX}.`} />}
          <div className={css.end}>
            <Bouton type="submit" label="Envoyer la réponse" icon="send" ariaLabel={`Envoyer la réponse : ${topic} · ${item.reference}`} />
          </div>
        </form>
      )}
    </li>
  );
}
