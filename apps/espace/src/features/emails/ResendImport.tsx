import {
  canAccessTechnicalSettings,
  EMAIL_IMPORT_FIRST_DAY,
  emailImports,
  formatDate,
  importsLetters,
  todayInParis,
  type EmailImportRun,
} from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { counted } from '../../shared/groupAction';

const PATH = '/emails/imports';
const PANEL = 'importer-resend';
const FOLLOW_EVERY_MS = 5_000;
const going = (run: EmailImportRun | null | undefined) => run?.state === 'ASKED' || run?.state === 'RUNNING';
const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`.replace(/-02-29$/u, '-02-28');

/** « Importer depuis Resend » (request of the user, 30/12/2026): the e-mails sent by Resend join the history of the debtors. */
export function ResendImport() {
  const user = useCurrentUser();
  return importsLetters(user) ? <Import technical={canAccessTechnicalSettings(user)} /> : null;
}

function Import({ technical }: { technical: boolean }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data } = useApi(emailImports, PATH, { refetchInterval: (query) => (going(query.state.data?.run) ? FOLLOW_EVERY_MS : false) });
  const [open, setOpen] = useState(false);
  const today = todayInParis();
  const [since, setSince] = useState(() => yearBefore(today));
  const running = going(data?.run);
  const error = !since
    ? 'Choisissez une date.'
    : since > today
      ? 'Choisissez une date passée.'
      : since < EMAIL_IMPORT_FIRST_DAY
        ? `Choisissez une date à partir du ${formatDate(EMAIL_IMPORT_FIRST_DAY)}.`
        : undefined;
  const ask = () =>
    confirm({
      title: 'Importer les e-mails de Resend ?',
      body: 'Chaque e-mail rejoint l’historique et les échanges du dossier dont le destinataire est un contact, à sa date d’envoi. Aucun e-mail n’est renvoyé.',
      confirmLabel: 'Importer',
      details: [
        { k: 'Depuis le', v: formatDate(since) },
        { k: 'Repris', v: 'Objet, date et état ; jamais le texte du message' },
        { k: 'Déjà dans Legarec', v: 'Jamais ajoutés deux fois' },
      ],
      onConfirm: async () => {
        await change(PATH, { body: { since } });
        setOpen(false);
        toast({ message: 'Import demandé : cette page dit où il en est.' });
      },
    });
  return (
    <div className={layout.stack}>
      {data?.run && <ImportStatus run={data.run} technical={technical} />}
      {!open && (
        <div className={layout.end}>
          <Bouton
            variant="secondary"
            size="sm"
            label="Importer depuis Resend"
            expanded={false}
            controls={PANEL}
            disabled={!data || running}
            onPress={() => setOpen(true)}
          />
        </div>
      )}
      <div id={PANEL}>
        {open && (
          <Carte
            title="Importer depuis Resend"
            info="Les e-mails envoyés par le compte Resend du cabinet, ajoutés à l’historique des débiteurs qui les ont reçus."
          >
            <div className={layout.stack}>
              <div className={layout.form}>
                <Champ label="Depuis le" type="date" required value={since} error={error} help="E-mails envoyés à partir de ce jour." onChange={setSince} />
              </div>
              <div className={layout.end}>
                <Bouton variant="secondary" label="Fermer" onPress={() => setOpen(false)} />
                <Bouton label="Importer…" disabled={!!error || running} onPress={ask} />
              </div>
            </div>
          </Carte>
        )}
      </div>
    </div>
  );
}

/** Why an import failed: what to do next, never what Resend answered. */
const FAILURES: Record<string, string> = {
  NO_PROVIDER_KEY: 'La clé Resend n’est pas saisie : le Directeur ou le Développeur l’ajoute dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_KEY_RESTRICTED:
    'La clé Resend permet seulement d’envoyer. Créez chez Resend une clé avec l’accès complet (« Full access »), enregistrez-la dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_KEY_REFUSED: 'Resend a refusé la clé : le Directeur ou le Développeur la vérifie dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_BUSY: 'Resend reçoit trop de demandes : relancez l’import dans quelques minutes.',
};
const KEY_FAILURES = new Set(['NO_PROVIDER_KEY', 'PROVIDER_KEY_RESTRICTED', 'PROVIDER_KEY_REFUSED']);

function ImportStatus({ run, technical }: { run: EmailImportRun; technical: boolean }) {
  if (run.state === 'ASKED' || run.state === 'RUNNING')
    return <Alerte tone="info" title="Import en cours" text={`E-mails envoyés depuis le ${run.since} : ${counted(run.read, 'e-mail')} pour l’instant.`} />;
  if (run.state === 'STALLED')
    return <Alerte tone="warning" title="L’import ne s’est pas terminé" text={`Demandé le ${run.askedAt}, il s’est arrêté en route : relancez-le.`} />;
  if (run.state === 'FAILED')
    return (
      <Alerte
        tone="danger"
        title={`L’import du ${run.askedAt} n’a pas abouti`}
        text={FAILURES[run.failure ?? ''] ?? 'Resend n’a pas répondu comme prévu : relancez l’import plus tard. Les e-mails déjà ajoutés restent.'}
        {...(technical && KEY_FAILURES.has(run.failure ?? '') ? { actionLabel: 'Ouvrir Secrets et clés', actionHref: '/parametres/techniques/secrets' } : {})}
      />
    );
  const others = run.read - run.added - run.known - run.several;
  const parts = [
    `${run.added} ajouté${run.added > 1 ? 's' : ''} à l’historique des débiteurs`,
    run.known ? `${run.known} déjà dans Legarec` : null,
    run.several ? `${run.several} laissé${run.several > 1 ? 's' : ''} de côté, car l’adresse sert à plusieurs dossiers` : null,
    others ? `${others} sans débiteur correspondant` : null,
  ].filter(Boolean);
  return (
    <Alerte
      compact
      tone="success"
      title="Dernier import de Resend"
      text={`Le ${run.finishedAt ?? run.askedAt} : ${counted(run.read, 'e-mail')} depuis le ${run.since}${run.read ? `, dont ${parts.join(', ')}` : ''}.`}
    />
  );
}
