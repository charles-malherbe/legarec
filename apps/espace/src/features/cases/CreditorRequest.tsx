import {
  askedTopic,
  CREDITOR_REQUEST_NOTE_MAX,
  companyName,
  CREDITOR_REQUEST_STATES,
  CREDITOR_REQUEST_TOPICS,
  creditorRequestAsk,
  creditorRequestAsked,
  creditorRequestBody,
  creditorRequestSuggestion,
  formatDate,
  fullName,
  type AskedTopic,
  type CaseDetail,
  type CreditorRequestItem,
  caseLabel,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, FenetreModale, SuggestionIA, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

const TOPICS = askedTopic.options.map((value) => ({ value, label: CREDITOR_REQUEST_TOPICS[value] }));
/** Why nothing was asked, in the words of the screen; null for any other failure. */
const REFUSALS: Record<string, string> = {
  NO_CREDITOR_ACCOUNT: 'le créancier n’a plus aucun compte actif dans son espace',
  NO_CREDITOR_CONTACT: 'le créancier n’a ni compte actif dans son espace, ni contact principal avec une adresse e-mail',
  CHANGED: 'les comptes de l’espace créancier ou son contact principal ont changé : rouvrez le dossier',
  CASE_CLOSED: 'le dossier est clos',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? (REFUSALS[code] ?? null) : null;
};
const accountsText = (count: number) => `${count} compte${count > 1 ? 's' : ''} actif${count > 1 ? 's' : ''}`;

/**
 * « Demander au créancier » (lot T, then « Demandes », 07/12/2026): a missing attachment, an agreement on a plan, another
 * question. The request waits in the tab « Demandes » of the creditor's space, where the creditor answers it; each active
 * account of that space is told by an e-mail that says nothing of the case, and the history of the case notes it. Without
 * any active account, the request itself leaves by e-mail to the main contact of the creditor, without any link
 * (question 351).
 */
export function CreditorRequest({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [topic, setTopic] = useState<AskedTopic>('MISSING_ATTACHMENT');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const accounts = data.creditorAccounts;
  // Without any active account in the space: the main contact, by e-mail (question 351).
  const contact = accounts === 0 ? data.creditorContact : null;
  const possible = accounts > 0 || contact !== null;
  const recipient = contact ? `${contact.name} (${contact.email}), contact principal, par e-mail` : `Espace créancier · ${accountsText(accounts)}`;
  const post = async () => {
    try {
      await change(`/cases/${data.id}/creditor-requests`, {
        body: { topic, text, accounts, ...(contact ? { contact: contact.id } : {}), ...(draft ? { draft } : {}) },
      });
    } catch (failure) {
      const reason = refusalOf(failure);
      if (!reason) throw failure;
      setRefusal(reason);
      return;
    }
    toast({ message: contact ? 'Demande envoyée par e-mail au contact principal du créancier.' : 'Demande envoyée dans l’espace du créancier.' });
    onClose();
  };
  const send = () => {
    const parsed = creditorRequestBody.shape.text.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setRefusal(null);
    confirm({
      title: 'Envoyer cette demande au créancier ?',
      body: contact
        ? 'Le créancier n’a aucun compte actif dans son espace : la demande part par e-mail à son contact principal, avec le message et la référence du dossier, sans lien. Il vous répond par e-mail à l’adresse du recouvrement ou par téléphone ; l’envoi est ajouté à l’historique du dossier.'
        : 'Elle attend dans l’onglet « Demandes » de son espace, où il vous répond. Chaque compte actif de cet espace en est averti par e-mail, sans le contenu de la demande ; l’envoi est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer la demande',
      details: [
        { k: 'Créancier', v: companyName(data.creditor) },
        contact
          ? { k: 'Destinataire', v: `${contact.name} (${contact.email}), contact principal` }
          : { k: 'Espace créancier', v: `${accountsText(accounts)}, averti${accounts > 1 ? 's' : ''} par e-mail` },
        { k: 'Dossier', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}` },
        { k: 'Demande', v: CREDITOR_REQUEST_TOPICS[topic] },
        { k: 'Message', v: text.trim().slice(0, 120) },
      ],
      onConfirm: post,
    });
  };
  return (
    // In a window over the case (20/12/2026, « Demander au créancier dans un modal »): Escape or « Annuler » closes it.
    <FenetreModale
      open
      size="form"
      title="Demander au créancier"
      description={`${companyName(data.creditor)} · ${caseLabel(data.identifier, data.reference)}`}
      onClose={onClose}
    >
      <div className={layout.stack}>
        {possible ? (
          <>
            <div className={layout.form}>
              <Champ
                label="Demande"
                type="select"
                value={topic}
                options={TOPICS}
                onChange={(next) => setTopic(TOPICS.find((item) => item.value === next)?.value ?? 'OTHER')}
              />
              <Champ label="Destinataire" value={recipient} readOnly onChange={() => undefined} />
            </div>
            {contact && (
              <Alerte
                tone="info"
                compact
                text="Le créancier n’a aucun compte actif dans son espace : la demande part par e-mail à son contact principal, message compris, sans lien. N’y écrivez que le nécessaire sur le débiteur."
              />
            )}
            <Champ label="Message" type="textarea" rows={5} required value={text} error={error} onChange={setText} />
            <RequestAssistant data={data} topic={topic} text={text} onText={setText} onDraft={setDraft} />
            {topic === 'PLAN_AGREEMENT' && (
              <Alerte
                tone="info"
                compact
                text="L’accord formel sur un échéancier plus long que la durée « Échéancier sans accord » de son mandat se donne dans l’espace créancier, une fois l’échéancier proposé depuis Échéanciers."
              />
            )}
          </>
        ) : (
          <Alerte
            tone="warning"
            compact
            text="Le créancier n’a ni compte actif dans son espace, ni contact principal avec une adresse e-mail : personne ne pourrait lire la demande. Ajoutez son contact principal depuis sa fiche, invitez un compte depuis Équipe, ou appelez-le."
          />
        )}
        {refusal && <Alerte tone="danger" compact text={`La demande n’est pas partie : ${refusal}.`} />}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Envoyer la demande" icon="send" disabled={!possible} onPress={send} />
        </div>
      </div>
    </FenetreModale>
  );
}

/** The draft proposed for this request, and whether it is in « Message »: said to the API with the request. */
interface Draft {
  id: string;
  applied: boolean;
}
/** Beyond, the screen stops waiting for the draft. */
const WAIT_MS = 90_000;
const DRAFT_FAILURES = {
  SUGGESTED: 'L’IA n’a pas pu rédiger la demande. Reformulez votre note, ou écrivez le message vous-même.',
  FAILED: 'L’IA n’a pas pu rédiger la demande. Reformulez votre note, ou écrivez le message vous-même.',
  REFUSED_BY_GUARD: 'Le brouillon a été écarté par un garde-fou de l’IA. Reformulez votre note, ou écrivez le message vous-même.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : écrivez le message vous-même.',
} as const;

/**
 * « Rédiger avec l’IA » (22/12/2026): from what is typed in « Message » and the debt of the case, a draft shown as a
 * suggestion to check. « Appliquer » puts it in the field, « Annuler » puts back what was typed; nothing leaves without
 * « Envoyer la demande » and its confirmation.
 */
function RequestAssistant({
  data,
  topic,
  text,
  onText,
  onDraft,
}: {
  data: CaseDetail;
  topic: AskedTopic;
  text: string;
  onText: (text: string) => void;
  onDraft: (draft: Draft | null) => void;
}) {
  const change = useChange();
  const toast = useToast();
  const [asked, setAsked] = useState<{ id: string; expired: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<'proposed' | 'applied' | 'ignored'>('proposed');
  /** What was typed before « Appliquer ». */
  const [before, setBefore] = useState('');
  const path = asked ? `/cases/${data.id}/creditor-requests/ai-draft/${asked.id}` : '';
  const { data: found, isError } = useQuery({
    queryKey: [path],
    enabled: asked !== null,
    queryFn: () => api(creditorRequestSuggestion, path, { background: true }),
    refetchInterval: (query) => (asked && !asked.expired && query.state.data?.waiting !== false ? 2_000 : false),
  });
  const waiting = asked !== null && !asked.expired && !isError && found?.waiting !== false;
  const last = found?.last ?? null;

  const ask = async () => {
    const body = creditorRequestAsk.safeParse({ topic, note: text });
    if (!body.success) {
      toast({ tone: 'danger', message: body.error.issues[0]?.message ?? 'Votre note est trop longue.' });
      return;
    }
    setSending(true);
    try {
      const { id } = await change(`/cases/${data.id}/creditor-requests/ai-draft`, { body: body.data, schema: creditorRequestAsked });
      setStatus('proposed');
      setAsked({ id, expired: false });
      onDraft({ id, applied: false });
      window.setTimeout(() => setAsked((current) => (current?.id === id ? { id, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour les demandes au créancier : écrivez le message vous-même.'
            : code === 'CASE_CLOSED'
              ? 'Le dossier est clos : rouvrez la page.'
              : error instanceof ApiError && error.status === 429
                ? 'Trop de brouillons en une heure : réessayez plus tard.'
                : 'Le brouillon n’a pas pu être demandé. Réessayez dans un instant.',
      });
    } finally {
      setSending(false);
    }
  };
  const settle = (next: typeof status) => {
    setStatus(next);
    if (asked) onDraft({ id: asked.id, applied: next === 'applied' });
  };

  return (
    <>
      <div className={layout.tightStack}>
        <span>
          <Bouton
            variant="ai"
            size="sm"
            icon="sparkle"
            label={last ? 'Proposer un autre texte' : 'Rédiger avec l’IA'}
            disabled={!data.creditorRequestAi || text.length > CREDITOR_REQUEST_NOTE_MAX}
            loading={sending || waiting}
            onPress={() => void ask()}
          />
        </span>
        <span className={layout.muted}>
          {data.creditorRequestAi
            ? 'Notez l’essentiel dans « Message » : l’IA le met en forme, avec les montants du dossier. Les noms et coordonnées connus du dossier sont masqués avant l’envoi à l’IA.'
            : 'Aide à la rédaction désactivée : « Demandes au créancier » s’active dans Paramètres › Assistant IA.'}
        </span>
      </div>
      {waiting ? (
        <p role="status" className={layout.muted}>
          Brouillon en cours de préparation…
        </p>
      ) : last?.outcome === 'SUGGESTED' && last.text ? (
        <SuggestionIA
          title="Brouillon de la demande"
          status={status}
          note="Proposé par l’IA, à vérifier : relisez et complétez le message avant de l’envoyer."
          appliedText="Brouillon placé dans « Message »."
          ignoredText="Brouillon ignoré."
          onApply={() => {
            setBefore(text);
            onText(last.text!);
            settle('applied');
          }}
          onIgnore={() => settle('ignored')}
          onUndo={() => {
            if (status === 'applied') onText(before);
            settle('proposed');
          }}
        >
          {status === 'proposed' && last.text.split(/\n+/u).map((line, index) => <p key={index}>{line}</p>)}
        </SuggestionIA>
      ) : last ? (
        <p role="status" className={layout.muted}>
          {DRAFT_FAILURES[last.outcome]}
        </p>
      ) : asked && (asked.expired || isError) ? (
        <p role="status" className={layout.muted}>
          Aucun brouillon n’est arrivé. Réessayez, ou écrivez le message vous-même.
        </p>
      ) : null}
    </>
  );
}

/**
 * The requests of the case and the answers of the creditor (07/12/2026): open ones first. « Annuler la demande » takes an
 * open one out of the creditor's space, after a confirmation with its summary (question 353); the creditor is not told.
 */
export function CreditorRequests({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const items = data.creditorRequests;
  if (items.length === 0) return null;
  const withdraw = (item: CreditorRequestItem) =>
    confirm({
      title: 'Annuler cette demande ?',
      body:
        item.channel === 'EMAIL'
          ? 'Elle disparaît de la fiche du dossier ; l’e-mail déjà parti au contact du créancier n’est pas rappelé. Le créancier n’est pas prévenu.'
          : 'Elle disparaît de l’espace du créancier et de la fiche du dossier ; le créancier n’en est pas prévenu.',
      confirmLabel: 'Annuler la demande',
      cancelLabel: 'Garder la demande',
      tone: 'danger',
      details: [
        { k: 'Dossier', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}` },
        { k: 'Demande', v: CREDITOR_REQUEST_TOPICS[item.topic] },
        { k: 'Demandée le', v: formatDate(item.askedOn) },
        { k: 'Message', v: item.text.slice(0, 120) },
      ],
      onConfirm: async () => {
        try {
          await change(`/cases/${data.id}/creditor-requests/${item.id}/cancel`, { method: 'PUT', body: { cancelled: true } });
        } catch {
          toast({ message: 'La demande n’a pas pu être annulée : elle a peut-être reçu une réponse. Rouvrez le dossier.', tone: 'danger' });
          return;
        }
        toast({ message: 'Demande annulée : le créancier ne la voit plus.' });
      },
    });
  return (
    <Carte title="Demandes au créancier">
      <ul className={layout.list}>
        {items.map((item) => (
          <li key={item.id} className={layout.tightStack}>
            <span className={layout.between}>
              <strong className={layout.strong}>{CREDITOR_REQUEST_TOPICS[item.topic]}</strong>
              <Badge label={CREDITOR_REQUEST_STATES[item.state]} tone={item.state === 'OPEN' ? 'warning' : 'success'} />
            </span>
            <span className={layout.muted}>
              {item.author
                ? `Demandée le ${formatDate(item.askedOn)} par ${fullName(item.author)}`
                : `Demandée automatiquement le ${formatDate(item.askedOn)}, après un courrier revenu`}
              {item.channel === 'EMAIL' && ' · par e-mail au contact principal'}
            </span>
            <span className={layout.text}>{item.text}</span>
            {item.answer && (
              <span className={layout.text}>
                <strong className={layout.strong}>
                  Réponse du {formatDate(item.answer.on)}, {fullName(item.answer.author)}
                </strong>
                <span>{item.answer.text}</span>
                {item.answer.files > 0 && (
                  <Link to="/documents" className={layout.link}>
                    {item.answer.files > 1 ? `${item.answer.files} pièces jointes` : '1 pièce jointe'} (« Pièce déposée par le créancier »), dans Documents
                  </Link>
                )}
              </span>
            )}
            {item.state === 'OPEN' && data.canAct && (
              <span>
                <Bouton
                  variant="ghost"
                  size="sm"
                  label="Annuler la demande"
                  ariaLabel={`Annuler la demande : ${CREDITOR_REQUEST_TOPICS[item.topic]} du ${formatDate(item.askedOn)}`}
                  onPress={() => withdraw(item)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </Carte>
  );
}
