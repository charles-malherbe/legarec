import { emailText, supportTicket, ticketSent } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, ElementListe, Faits, LienEmail, ListeElements, useConfirm } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import css from './Help.module.css';

// The same keys as the Topbar (Shell.tsx): « ? » lists them all.
const KEYS = [
  ['Rechercher', '/ ou Ctrl K'],
  ['Action principale de la page', 'N'],
  ['Aller au tableau de bord', 'G puis D'],
  ['Aller aux relances', 'G puis R'],
  ['Aller aux débiteurs', 'G puis B'],
  ['Liste des raccourcis', '?'],
] as const;
const MESSAGE_MAX = 5000;
const SUBJECTS = ['Question sur une fonctionnalité', 'Signaler un problème', 'Accès et compte', 'Facturation'];

export function Shortcuts() {
  return (
    <Carte title="Raccourcis clavier">
      <Faits
        items={KEYS.map(
          ([label, key]) =>
            [
              label,
              <kbd key={label} className={css.kbd}>
                {key}
              </kbd>,
            ] as const,
        )}
      />
    </Carte>
  );
}

export function News() {
  return (
    <Carte title="Nouveautés" padding="none">
      <ListeElements dense>
        {['Conversations SMS avec les débiteurs', 'Espace créancier et dépôt de créances en lot', 'Espace de paiement débiteur'].map((label) => (
          <ElementListe key={label} title={label} actions="Novembre 2026" />
        ))}
      </ListeElements>
    </Carte>
  );
}

export function Support({ message, setMessage }: { message: string; setMessage: (value: string) => void }) {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const [subject, setSubject] = useState(SUBJECTS[0] ?? '');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [limited, setLimited] = useState(false);
  const send = () => {
    const parsed = supportTicket.safeParse({ subject, message });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? '');
    setError('');
    setSent('');
    setLimited(false);
    const text = message.trim();
    confirm({
      title: 'Envoyer cette demande au support ?',
      body: 'Le support la reçoit avec votre nom et votre rôle, et vous répond à votre adresse e-mail.',
      details: [
        { k: 'Sujet', v: subject },
        { k: 'Message', v: text.length > 120 ? `${text.slice(0, 120)}…` : text },
        { k: 'Réponse à', v: emailText(user.email) },
      ],
      confirmLabel: 'Envoyer la demande',
      onConfirm: async () => {
        try {
          setSent((await change('/support-tickets', { body: parsed.data, schema: ticketSent })).number);
          setMessage('');
          setSubject(SUBJECTS[0] ?? '');
        } catch (failure) {
          // Ten requests an hour, each one an e-mail: said plainly, with the address that still works.
          if (failure instanceof ApiError && failure.status === 429) return setLimited(true);
          throw failure;
        }
      },
    });
  };
  const length = message.trim().length;
  return (
    <div id="contact">
      <Carte title="Contacter le support" description="Du lundi au vendredi, 9 h – 18 h · réponse sous un jour ouvré">
        <form
          className={layout.stack}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {sent && <Alerte tone="success" text={`Demande n° ${sent} envoyée. Vous recevrez la réponse par e-mail.`} />}
          {limited && (
            <Alerte tone="warning" text="Vous avez envoyé beaucoup de demandes cette heure-ci. Réessayez plus tard, ou écrivez à support@legarec.fr." />
          )}
          <Champ label="Sujet" type="select" value={subject} options={SUBJECTS} onChange={setSubject} />
          <Champ
            label="Message"
            type="textarea"
            value={message}
            rows={6}
            maxLength={MESSAGE_MAX}
            error={error}
            help={`${length.toLocaleString('fr-FR')} / ${MESSAGE_MAX.toLocaleString('fr-FR')} caractères · au moins 10. Votre nom et votre rôle sont joints.`}
            placeholder="Décrivez votre question, sans nom ni référence de dossier."
            onChange={(value) => {
              setMessage(value);
              if (error && supportTicket.safeParse({ subject, message: value }).success) setError('');
            }}
          />
          <Bouton type="submit" full label="Envoyer la demande" />
          <div className={layout.between}>
            <span className={layout.hint}>Ou directement</span>
            <LienEmail address="support@legarec.fr" className={layout.link} />
          </div>
        </form>
      </Carte>
    </div>
  );
}
