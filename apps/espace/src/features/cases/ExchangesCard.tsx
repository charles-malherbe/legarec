import { companyName, DELIVERY_LABELS, fullName, IMPORTED_LETTER_LABEL, PROVIDER_LABELS, type CaseDetail } from '@legarec/contracts';
import { Badge, Bouton, Carte, Champ, Onglets, useConfirm, useToast } from '@legarec/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useChange } from '../../app/data';
import { useTranscription } from '../calls/TranscriptionAppel';
import { useRecording } from '../calls/useRecording';
import { AcknowledgmentWindow, type Acknowledgment } from '../documents/AcknowledgmentWindow';
import { soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { CHANNEL, DELIVERY, THREAD_PAGES } from './exchangeBadges';
import { SendingProofs } from './SendingProofs';

const CHANNELS = [
  ['/appels', 'Appeler'],
  ['/e-mails', 'E-mail'],
  ['/sms', 'SMS'],
] as const;
const FILTERS = [
  ['all', 'Tous'],
  // What left by Resend, SMS Partner or MySendingBox (11/12/2026).
  ['automatic', 'Envois automatiques'],
  ['portal', 'Espace débiteur'],
  ['proof', 'Preuves d’envoi'],
] as const;

export function ExchangesCard({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [reply, setReply] = useState('');
  // « Écouter » a call whose recording is kept: the Director and the manager, as Équipe › Appels passés (question 385).
  const { playing, unheard, listen } = useRecording();
  // « Lire la transcription » of a call whose transcription is kept: the Director and the manager (question 396).
  const readTranscript = useTranscription();
  const navigate = useNavigate();
  const items = data.exchanges.filter((item) => filter === 'all' || (filter === 'portal' ? item.channel.startsWith('PORTAL') : item.provider !== undefined));
  const send = () =>
    confirm({
      title: 'Envoyer cette réponse au débiteur ?',
      body: 'Elle apparaît dans son espace débiteur ; un e-mail l’avertit sans reprendre le contenu.',
      confirmLabel: 'Envoyer la réponse',
      details: [
        { k: 'Débiteur', v: data.isIndividual ? fullName(data.name) : companyName(data.name) },
        { k: 'Message', v: reply.slice(0, 120) },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/portal-messages`, { body: { text: reply } });
        setReply('');
        toast({ message: 'Réponse envoyée dans l’espace débiteur.' });
      },
    });
  // The signed acknowledgment of a registered letter (question 316), shown once ClamAV found it clean: in a window (19/12/2026).
  const [acknowledgment, setAcknowledgment] = useState<Acknowledgment | null>(null);
  return (
    <Carte title="Échanges avec le débiteur" padding="none">
      <div style={{ padding: 'var(--sp-3) var(--sp-5)' }} className={layout.between}>
        <Onglets
          label="Filtrer les échanges"
          items={FILTERS.map(([id, label]) => ({
            label,
            count: id === 'proof' ? data.proofs.length : undefined,
            selected: id === filter,
            pick: () => setFilter(id),
          }))}
        />
        {data.canAct && (
          <span className={layout.inline}>
            {/* A channel not ready yet stays, greyed with « Bientôt » (DECISIONS.md, 28/11/2026). */}
            {CHANNELS.map(([href, label]) => (
              <Bouton key={href} variant="link" size="sm" label={label} href={href} soon={soonAt(href)} />
            ))}
          </span>
        )}
      </div>
      {filter === 'proof' && <SendingProofs proofs={data.proofs} />}
      <ul className={layout.list} hidden={filter === 'proof'}>
        {items.map((item) => (
          <li key={item.id}>
            <Badge label={CHANNEL[item.channel].label} tone={CHANNEL[item.channel].tone} />
            <span className={`${layout.text} ${layout.grow}`}>
              <strong className={layout.strong}>{item.title}</strong>
              <span className={layout.muted}>
                <TexteSuivi text={item.text} />
              </span>
              {item.author && <span className={layout.hint}>{item.channel.endsWith('_IN') ? `De ${item.author}` : `Par ${item.author}`}</span>}
              <span className={layout.inline}>
                {item.provider && <Badge label={PROVIDER_LABELS[item.provider]} tone="neutral" variant="outline" />}
                {item.imported && <Badge label={IMPORTED_LETTER_LABEL} tone="neutral" variant="outline" />}
                {!item.verified && <Badge label="non vérifié" tone="warning" />}
                {item.delivery && <Badge label={DELIVERY_LABELS[item.delivery]} tone={DELIVERY[item.delivery]} variant="outline" />}
                {item.recording && (
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon={playing === item.id ? 'pause' : 'play'}
                    label={playing === item.id ? 'Pause' : 'Écouter'}
                    ariaLabel={`${playing === item.id ? 'Pause' : 'Écouter'} : ${item.title.toLowerCase()}, ${item.when}`}
                    pressed={playing === item.id}
                    onPress={() => void listen(item.id)}
                  />
                )}
                {item.transcript && (
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="file"
                    label="Lire la transcription"
                    ariaLabel={`Lire la transcription : ${item.title.toLowerCase()}, ${item.when}`}
                    onPress={() => readTranscript(item.id, `${item.title}, ${item.when}`)}
                  />
                )}
                {unheard === item.id && (
                  <span className={layout.hint} role="status">
                    Enregistrement indisponible.
                  </span>
                )}
                {item.acknowledgmentId && (
                  <Bouton
                    variant="link"
                    size="sm"
                    label="Voir l’accusé de réception"
                    haspopup="dialog"
                    onPress={() => setAcknowledgment({ id: item.acknowledgmentId!, reference: data.reference, letter: `${item.title}, ${item.when}` })}
                  />
                )}
                {/* Its conversation in E-mails or SMS, opened there (10/12/2026): its number never in the address. */}
                {item.thread && !soonAt(THREAD_PAGES[item.thread.kind]) && (
                  <Bouton
                    variant="link"
                    size="sm"
                    label="Ouvrir la conversation"
                    onPress={() => void navigate(THREAD_PAGES[item.thread!.kind], { state: { conversation: item.thread!.id } })}
                  />
                )}
              </span>
            </span>
            <span className={layout.hint}>{item.when}</span>
          </li>
        ))}
        {items.length === 0 && (
          <li>
            <span className={layout.muted}>Aucun échange pour ce filtre.</span>
          </li>
        )}
      </ul>
      {data.canAct && (
        <div className={layout.stack} style={{ padding: 'var(--sp-4) var(--sp-5)', borderTop: '1px solid var(--surface-3)' }}>
          <Champ label="Répondre dans l’espace débiteur" type="textarea" rows={3} value={reply} onChange={setReply} />
          <div className={layout.end}>
            <Bouton label="Envoyer la réponse" icon="send" disabled={!reply.trim()} onPress={send} />
          </div>
        </div>
      )}
      <AcknowledgmentWindow shown={acknowledgment} onClose={() => setAcknowledgment(null)} />
    </Carte>
  );
}
