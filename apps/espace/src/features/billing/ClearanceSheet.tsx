import {
  companyName,
  COMPOSE_CHANNELS,
  composeData,
  formatDate,
  LETTER_TEMPLATES,
  sendingOutcome,
  SENDING_REFUSALS,
  todayInParis,
  type ComposeChannel,
  type LetterRecipient,
  type SendingRefusal,
} from '@legarec/contracts';
import {
  Alerte,
  Bouton,
  Carte,
  Champ,
  ChampChoix,
  EtatListe,
  Feuille,
  filtrerChoix,
  Identifiant,
  Logo,
  TexteIdentifiants,
  useConfirm,
  useDebouncedValue,
  useToast,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { refusalText, useLetter } from '../documents/LetterPreview';
import { debtorName, useRecipients } from '../documents/RecipientPicker';
import { letterWords } from './letterWords';
import css from './Sheet.module.css';
import { DocumentButton, Parties, PartyLines, SheetSide, type TypedDocument } from './SheetParts';

const { label: NAME, slug: SLUG } = LETTER_TEMPLATES.CLEARANCE;
/** How a certificate leaves (question 210): never registered, it proves nothing that needs a receipt. */
const CHANNELS = ['EMAIL_PDF', 'LETTER', 'DOWNLOAD'] as const satisfies readonly ComposeChannel[];
type Channel = (typeof CHANNELS)[number];
const CHANNEL_HINTS: Record<Channel, string> = {
  EMAIL_PDF: 'Part tout de suite, le PDF en pièce jointe.',
  LETTER: 'Imprimé et posté le jour ouvré suivant.',
  DOWNLOAD: 'Rien ne part : le PDF est seulement généré.',
};
/** Asked by the API for any letter; a certificate prints no delay. */
const DELAY = 8;
/** The same list as « Rédiger un courrier », so that it is read once for both. */
const COMPOSE_PATH = '/documents/compose?creditor=all&age=31-60';
const choiceOf = (item: LetterRecipient) => ({ value: item.caseId, label: debtorName(item), hint: `${companyName(item.creditor)} · ${item.reference}` });

/**
 * « Attestation de solde » on its own sheet (28/12/2026, « la vraie feuille d’attestation dans Facturation »). Nothing of
 * it is typed: the debtor, the invoices and the payments are those of the case. One chooses the settled case where the
 * letter prints its debtor, and how it leaves; every other word is read from the very letter the API writes, with the
 * rules and the sending of « Rédiger un courrier ».
 */
export function ClearanceSheet() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, refetch } = useApi(composeData, COMPOSE_PATH);
  const [picked, setPicked] = useState<LetterRecipient | null>(null);
  const [query, setQuery] = useState('');
  const [asked] = useDebouncedValue(query.trim(), 200);
  const searched = useRecipients(asked.length >= 2 ? { query: asked } : null);
  const [channel, setChannel] = useState<Channel>('EMAIL_PDF');
  const [done, setDone] = useState<string | null>(null);
  // A certificate is for a case paid in full: no other one is offered.
  const recent = useMemo(() => (data?.recipients ?? []).filter((item) => item.settled), [data]);
  const chosen = picked ?? recent[0] ?? null;
  const typing = query.trim().length >= 2;
  const waiting = typing && (asked !== query.trim() || searched.isFetching);
  const found = typing && !waiting ? (searched.data?.items ?? []).filter((item) => item.settled && !recent.some((one) => one.caseId === item.caseId)) : [];
  const options = [...filtrerChoix(recent.map(choiceOf), query), ...found.map(choiceOf)];
  const letter = useLetter(chosen ? { template: 'CLEARANCE', caseId: chosen.caseId, channel, delay: DELAY, highlight: false } : null);
  const fresh = letter.error || letter.isPlaceholderData ? undefined : letter.data;
  const html = chosen && !letter.error ? (letter.data?.html ?? undefined) : undefined;
  const words = useMemo(() => (html ? letterWords(html) : undefined), [html]);
  const document: TypedDocument = {
    words: undefined,
    html,
    missing: [],
    waiting: chosen !== null && !letter.error && !fresh,
    failed: Boolean(letter.error),
    retry: () => void letter.refetch(),
  };
  if (!data)
    return (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  if (data.recipients.length === 0)
    return (
      <Carte padding="none">
        <EtatListe kind="empty" title="Aucun dossier à traiter" text="L’attestation de solde s’écrit depuis les dossiers qui vous sont attribués." />
      </Carte>
    );
  const refusal = fresh?.refusal ?? null;
  const downloadOnly = channel === 'DOWNLOAD';
  const paid = words?.figures[0]?.[1];
  const reason = !chosen ? 'Choisissez un dossier soldé.' : refusal ? 'Cette attestation ne peut pas partir.' : undefined;
  const blocked = !chosen || Boolean(refusal) || !fresh;
  const title = `${NAME} ${chosen?.reference ?? ''}`.trim();
  const leave = (target: Channel) => {
    if (!chosen) return;
    const file = target === 'DOWNLOAD';
    confirm({
      title: file ? 'Générer ce document ?' : `Envoyer ce document à ${debtorName(chosen)} ?`,
      body: `${file ? 'Rien n’est envoyé : le document est généré pour téléchargement.' : 'L’envoi part immédiatement.'} Chaque document est ajouté à l’historique du dossier et visible par le créancier.`,
      confirmLabel: file ? 'Générer' : 'Envoyer',
      details: [
        { k: 'Modèle', v: NAME },
        { k: 'Destinataire', v: debtorName(chosen) },
        { k: 'Dossier', v: chosen.reference },
        ...(file ? [] : [{ k: 'Envoi', v: COMPOSE_CHANNELS[target] }]),
        ...(paid ? [{ k: 'Montant total réglé', v: paid }] : []),
      ],
      onConfirm: async () => {
        try {
          await change('/documents/compose', {
            body: {
              template: 'CLEARANCE',
              caseIds: [chosen.caseId],
              filters: null,
              expected: 1,
              channel: target,
              delay: DELAY,
              // Read by nobody; a server not yet updated still asks for them.
              options: { table: true, pay: true, indemnity: true },
            },
            schema: sendingOutcome,
          });
        } catch (problem) {
          const code = problem instanceof ApiError ? (problem.body as { code?: string } | null)?.code : undefined;
          if (code === 'TEMPLATE_HIDDEN') toast({ message: 'Ce modèle est masqué dans Paramètres › Modèles : rien n’a été fait.', tone: 'danger' });
          else if (code && code in SENDING_REFUSALS)
            toast({ message: `Cette attestation ne peut pas partir : ${SENDING_REFUSALS[code as SendingRefusal]}.`, tone: 'danger' });
          else throw problem;
          return;
        }
        setDone(file ? 'Document généré, sans envoi.' : `Document généré et envoyé à ${debtorName(chosen)}.`);
      },
    });
  };
  return (
    <>
      {done && (
        <Alerte tone="success" title={done} text="Le document est classé dans le dossier et dans la bibliothèque.">
          <Link to="/documents" className={layout.link}>
            Voir dans la bibliothèque
          </Link>
        </Alerte>
      )}
      {document.failed && (
        <Alerte
          tone="warning"
          title="Attestation indisponible"
          text="Le courrier n’a pas pu être écrit. Rien n’est parti."
          actionLabel="Réessayer"
          onAction={document.retry}
        />
      )}
      {refusal && <Alerte tone="danger" compact text={refusalText(refusal)} />}
      {recent.length === 0 && !picked && (
        <Alerte
          tone="info"
          compact
          dismissible={false}
          text="Aucun dossier soldé parmi vos dossiers récents. Cherchez-le par le nom du débiteur, le créancier ou la référence."
        />
      )}
      <div className={css.workspace}>
        <Feuille label={`${NAME} à remplir`}>
          <div className={css.content}>
            <header className={css.head}>
              <Logo size="lg" label="" />
              <div className={css.kind}>
                <h2>{NAME}</h2>
                <span>{words?.sub || 'Recouvrement amiable'}</span>
              </div>
            </header>
            <dl className={css.meta}>
              <div>
                <dt>Dossier</dt>
                <dd>{chosen ? <Identifiant value={chosen.reference} /> : 'À choisir'}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatDate(todayInParis())}</dd>
              </div>
              {chosen && (
                <div>
                  <dt>Créancier</dt>
                  <dd>{companyName(chosen.creditor)}</dd>
                </div>
              )}
            </dl>
            <Parties names={['Cabinet', 'Débiteur']} issuer={[data.firm.name, data.firm.address, data.firm.phone]}>
              {/* Found by typing, among the cases one acts on: the recent ones at once, any other asked of the API. */}
              <ChampChoix
                label="Choisir le dossier soldé"
                hideLabel
                required
                value={chosen?.caseId ?? ''}
                selectedLabel={chosen ? debtorName(chosen) : undefined}
                placeholder="Choisir le dossier soldé"
                options={options}
                loading={waiting}
                emptyText="Aucun dossier soldé ne correspond."
                onSearch={setQuery}
                onChange={(caseId) => {
                  const next = [...recent, ...(searched.data?.items ?? [])].find((item) => item.caseId === caseId);
                  if (!next) return;
                  setPicked(next);
                  setDone(null);
                }}
              />
              {chosen && <PartyLines lines={[chosen.contact, ...chosen.address].filter(Boolean)} />}
            </Parties>
            {words ? (
              <>
                <div className={css.words} aria-busy={document.waiting}>
                  <h3>
                    <TexteIdentifiants text={words.subject} />
                  </h3>
                  {words.opening.map((text, index) => (
                    <p key={index}>
                      <TexteIdentifiants text={text} />
                    </p>
                  ))}
                </div>
                {words.figures.length > 0 && (
                  <dl className={css.meta} aria-label="Règlement du dossier">
                    {words.figures.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {words.table && (
                  <table className={css.payments}>
                    <caption>{words.table.caption}</caption>
                    <thead>
                      <tr>
                        {words.table.head.map((name, index) => (
                          <th key={index} scope="col">
                            {name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {words.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.map((cell, position) => (
                            <td key={position}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className={css.words} aria-busy={document.waiting}>
                  {words.closing.map((text, index) => (
                    <p key={index}>
                      <TexteIdentifiants text={text} />
                    </p>
                  ))}
                  {words.signature.length > 0 && <p>{words.signature.join('\n')}</p>}
                </div>
              </>
            ) : (
              <p className={layout.hint} role="status">
                {!chosen
                  ? 'Choisissez un dossier soldé : l’attestation s’écrit avec ses factures et ses règlements.'
                  : document.waiting
                    ? 'Chargement du texte…'
                    : 'Le texte de l’attestation n’est pas affiché.'}
              </p>
            )}
          </div>
        </Feuille>
        <SheetSide
          total={paid ? { label: 'Montant total réglé', value: paid } : undefined}
          reason={reason}
          draft={downloadOnly ? null : <Bouton variant="secondary" label="Générer" disabled={blocked} onPress={() => leave('DOWNLOAD')} />}
          issue={<Bouton label={downloadOnly ? 'Générer' : 'Générer et envoyer'} disabled={blocked} onPress={() => leave(channel)} />}
        >
          <DocumentButton title={title} document={document} />
          <Champ
            label="Envoi"
            type="select"
            value={channel}
            help={CHANNEL_HINTS[channel]}
            options={CHANNELS.map((id) => ({ value: id, label: COMPOSE_CHANNELS[id] }))}
            onChange={(next) => {
              const code = CHANNELS.find((id) => id === next);
              if (code) setChannel(code);
            }}
          />
          <Bouton
            variant="link"
            size="sm"
            label="Ouvrir dans « Rédiger un courrier »"
            href={`/documents/rediger?modele=${SLUG}${chosen ? `&dossier=${chosen.caseId}` : ''}`}
          />
        </SheetSide>
      </div>
    </>
  );
}
