import {
  administersOffice,
  AUTOMATIC_SENDER,
  TRANSACTIONAL_EMAIL_GROUP_LABELS,
  TRANSACTIONAL_EMAIL_GROUPS,
  transactionalEmailPreview,
  isSecurityEmail,
  transactionalEmailsData,
  type TransactionalEmail,
  type TransactionalEmailGroup,
  directs,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, EtatListe, FenetreModale, Icone, type IconName, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import css from '../settings/Settings.module.css';
import templates from './Templates.module.css';

const ICONS: Record<TransactionalEmailGroup, IconName> = { DEBTOR: 'user', CREDITOR: 'building', STAFF: 'users', SEVERAL: 'mail' };
const counted = (count: number) => `${count} e-mail${count > 1 ? 's' : ''}`;
/** Where the next version of an e-mail stands, beside its name (lot H3). */
const STATES: Partial<Record<TransactionalEmail['status'], { label: string; tone: 'warning' | 'info' }>> = {
  IMPORTED: { label: 'Version importée, à soumettre', tone: 'warning' },
  RESTORED: { label: 'Version restaurée, à soumettre', tone: 'warning' },
  WAITING: { label: 'En attente de validation', tone: 'info' },
};
/**
 * The e-mail in a frame with neither script nor origin of its own (`sandbox=""`), and its own policy first: its images from
 * the media of the firm only, nothing else fetched; its links open nothing. The doctype stays first.
 */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https://media.legarec.fr"><base target="_blank">`;
export const framedEmail = (html: string) => (/<head[^>]*>/iu.test(html) ? html.replace(/<head[^>]*>/iu, (head) => `${head}${POLICY}`) : `${POLICY}${html}`);
/** A value of Paramètres › Cabinet missing or unreadable: no e-mail can be rendered, as none could leave. */
export const firmIncomplete = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && (error.body as { code?: unknown } | null)?.code === 'FIRM_INCOMPLETE';
export const FIRM_INCOMPLETE = (
  <Alerte
    tone="warning"
    title="Valeurs du cabinet à compléter"
    text="Une valeur de Paramètres › Cabinet manque ou n’est pas valide : les e-mails ne peuvent pas être montrés."
    actionLabel="Ouvrir Paramètres › Cabinet"
    actionHref="/parametres/cabinet"
  />
);

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): every e-mail Legarec sends on its own, once each, by
 * whom it reaches. Its preview is rendered by the API with the demonstration and the values of the firm, never the data of
 * a case. Since lot H3 (request of the user, 13/12/2026), each one but those of security opens its page, where the firm
 * changes it as a template of « Recouvrement ». The reminders by e-mail are templates of « Recouvrement »: said, not repeated.
 */
export function TransactionalEmails({ onReminders }: { onReminders: () => void }) {
  const { data, error, refetch } = useApi(transactionalEmailsData, '/transactional-emails');
  const user = useCurrentUser();
  // Who imports or validates a version reads « Modifier »; the others open the page to read it.
  const changes = directs(user.role) || user.role === 'COLLECTION_MANAGER' || administersOffice(user);
  const [shown, setShown] = useState<string | null>(null);
  if (!data)
    return firmIncomplete(error) ? (
      <div className={css.pad}>{FIRM_INCOMPLETE}</div>
    ) : (
      <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
    );
  return (
    <>
      <div className={css.pad}>
        <Alerte tone="info" title="Modifiables, sauf les e-mails de sécurité">
          {/* The address is one long word: it may wrap, rather than leave the card (320 px, large text). */}
          <span>
            Les e-mails que Legarec envoie seul. Chacun se modifie comme un courrier : sa page permet de télécharger le modèle, d’importer une version, de la
            faire valider par le Directeur puis de revenir au modèle du kit. Les e-mails de sécurité (mot de passe, invitations, vérification d’adresse, double
            authentification, nouvel appareil, code de signature) gardent le texte du kit. Sauf mention contraire, ils partent de «{' '}
            <span className={templates.wraps}>{AUTOMATIC_SENDER}</span> » et n’acceptent pas de réponse. « Aperçu » montre chacun tel qu’il part, avec un
            dossier, des personnes et des montants fictifs et les valeurs de Paramètres › Cabinet.
          </span>
        </Alerte>
      </div>
      {TRANSACTIONAL_EMAIL_GROUPS.map((group) => {
        const items = data.items.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`e-mails-${group}`} className={templates.group}>
            <div className={templates.groupHead}>
              <span className={templates.groupIcon}>
                <Icone icon={ICONS[group]} size={14} />
              </span>
              <h3 id={`e-mails-${group}`} className={templates.groupTitle}>
                {TRANSACTIONAL_EMAIL_GROUP_LABELS[group]}
              </h3>
              <span className={templates.groupCount}>{counted(items.length)}</span>
            </div>
            <ul className={layout.list}>
              {group === 'DEBTOR' && (
                <li className={`${templates.row} ${templates.mailRow}`}>
                  <span className={`${layout.text} ${layout.grow} ${templates.mailText}`}>
                    <span className={`${layout.strong} ${templates.wraps}`}>Relances par e-mail, niveaux 1 à 3</span>
                    <span className={layout.hint}>
                      Dans l’onglet « Recouvrement » : « Relance e-mail niveau 1 », « 2 » et « 3 ». Seuls e-mails automatiques qui acceptent une réponse, reçue
                      dans la boîte recouvrement@legarec.fr.
                    </span>
                  </span>
                  <Bouton variant="secondary" size="sm" label="Voir dans Recouvrement" onPress={onReminders} />
                </li>
              )}
              {items.map((item) => (
                <li key={item.id} className={`${templates.row} ${templates.mailRow}`}>
                  <span className={`${layout.text} ${layout.grow} ${templates.mailText}`}>
                    <span className={layout.inline}>
                      <span className={`${layout.strong} ${templates.wraps}`}>{item.name}</span>
                      {!item.sent && <Badge label="Pas encore envoyé" tone="neutral" />}
                      {!item.editable && <Badge label={isSecurityEmail(item.id) ? 'Sécurité : texte du kit' : 'Modèle du cabinet'} tone="neutral" />}
                      {item.version > 1 && <Badge label={`Version ${item.version} du cabinet`} tone="success" />}
                      {STATES[item.status] && <Badge label={STATES[item.status]!.label} tone={STATES[item.status]!.tone} />}
                    </span>
                    <span className={layout.hint}>
                      <TexteIdentifiants text={item.trigger} />
                    </span>
                    {item.from !== AUTOMATIC_SENDER && <span className={layout.hint}>De : {item.from}</span>}
                    <span className={layout.hint}>
                      Objet : <TexteIdentifiants text={item.subject} />
                    </span>
                  </span>
                  <Bouton variant="secondary" size="sm" icon="eye" label="Aperçu" ariaLabel={`Aperçu : ${item.name}`} onPress={() => setShown(item.id)} />
                  {item.editable && (
                    <Bouton
                      variant="secondary"
                      size="sm"
                      icon="edit"
                      label={changes ? 'Modifier' : 'Ouvrir'}
                      ariaLabel={`${changes ? 'Modifier' : 'Ouvrir'} : ${item.name}`}
                      href={`/parametres/modeles/e-mails/${item.id}`}
                    />
                  )}
                  <FenetreModale open={shown === item.id} title={`Aperçu : ${item.name}`} onClose={() => setShown(null)}>
                    <Apercu item={item} />
                  </FenetreModale>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/**
 * The e-mail as it leaves: who sends it, to whom, its subject, then its body in a sandboxed frame. `version`: the one in
 * service by default, the file waiting (`pending`), or an earlier one (lot H3); `label` names the region and the frame.
 */
export function Apercu({
  item,
  version = 'current',
  label = `Aperçu : ${item.name}`,
}: {
  item: TransactionalEmail;
  version?: 'current' | 'pending' | number;
  label?: string;
}) {
  const query = version === 'current' ? '' : `?version=${version}`;
  const { data, error, refetch } = useApi(transactionalEmailPreview, `/transactional-emails/${encodeURIComponent(item.id)}/preview${query}`);
  return (
    <section id={`apercu-e-mail-${item.id}${version === 'current' ? '' : `-${version}`}`} aria-label={label} className={`${layout.stack} ${templates.apercu}`}>
      <Entetes item={item} subject={data?.subject ?? (version === 'current' ? item.subject : '…')} />
      {data ? (
        <iframe title={`E-mail « ${item.name} », avec les données de démonstration`} sandbox="" className={templates.mail} srcDoc={framedEmail(data.html)} />
      ) : firmIncomplete(error) ? (
        FIRM_INCOMPLETE
      ) : error instanceof ApiError && error.status === 422 ? (
        <Alerte tone="danger" title="Aperçu impossible" text="Ce fichier ne se remplit pas avec les données de démonstration : un champ lui manque." />
      ) : (
        <EtatListe kind={error ? 'error' : 'loading'} compact count={2} onAction={() => void refetch()} />
      )}
    </section>
  );
}

/** Who sends the e-mail, to whom, its subject, how answers are read and what it carries. */
function Entetes({ item, subject }: { item: TransactionalEmail; subject: string }) {
  return (
    <dl className={templates.headers}>
      <dt>De</dt>
      <dd>{item.from}</dd>
      <dt>À</dt>
      <dd>{item.to}</dd>
      <dt>Objet</dt>
      <dd>{subject}</dd>
      <dt>Réponses</dt>
      <dd>{item.replies}</dd>
      {item.attachment && (
        <>
          <dt>Pièce jointe</dt>
          <dd>{item.attachment}</dd>
        </>
      )}
    </dl>
  );
}

/** The text of the editor of the espace (14/12/2026), rendered by the API with the demonstration, as it would leave. */
export function EmailRendu({ item, label, preview }: { item: TransactionalEmail; label: string; preview: { subject: string; html: string } }) {
  return (
    <section aria-label={label} className={`${layout.stack} ${templates.apercu}`}>
      <Entetes item={item} subject={preview.subject} />
      <iframe title={`${label}, avec les données de démonstration`} sandbox="" className={templates.mail} srcDoc={framedEmail(preview.html)} />
    </section>
  );
}
