import {
  AUTOMATIC_SENDER,
  TRANSACTIONAL_EMAIL_GROUP_LABELS,
  TRANSACTIONAL_EMAIL_GROUPS,
  transactionalEmailPreview,
  transactionalEmailsData,
  type TransactionalEmail,
  type TransactionalEmailGroup,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, EtatListe, Icone, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useApi } from '../../app/data';
import css from '../settings/Settings.module.css';
import templates from './Templates.module.css';

const ICONS: Record<TransactionalEmailGroup, IconName> = { DEBTOR: 'users', CREDITOR: 'building', STAFF: 'team', SEVERAL: 'mail' };
const counted = (count: number) => `${count} e-mail${count > 1 ? 's' : ''}`;
/**
 * The e-mail in a frame with neither script nor origin of its own (`sandbox=""`), and its own policy first: its images from
 * the media of the firm only, nothing else fetched; its links open nothing. The doctype stays first.
 */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https://media.legarec.fr"><base target="_blank">`;
const framed = (html: string) => (/<head[^>]*>/iu.test(html) ? html.replace(/<head[^>]*>/iu, (head) => `${head}${POLICY}`) : `${POLICY}${html}`);
/** A value of Paramètres › Cabinet missing or unreadable: no e-mail can be rendered, as none could leave. */
const firmIncomplete = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && (error.body as { code?: unknown } | null)?.code === 'FIRM_INCOMPLETE';
const FIRM = (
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
 * whom it reaches, read only (the texts of the kit). Its preview is rendered by the API with the demonstration and the
 * values of the firm, never the data of a case. The reminders by e-mail are templates of « Recouvrement »: said, not repeated.
 */
export function TransactionalEmails({ onReminders }: { onReminders: () => void }) {
  const { data, error, refetch } = useApi(transactionalEmailsData, '/transactional-emails');
  const [shown, setShown] = useState<string | null>(null);
  if (!data)
    return firmIncomplete(error) ? <div className={css.pad}>{FIRM}</div> : <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />;
  return (
    <>
      <div className={css.pad}>
        <Alerte tone="info" title="En lecture seule">
          {/* The address is one long word: it may wrap, rather than leave the card (320 px, large text). */}
          <span>
            Les e-mails que Legarec envoie seul, avec les textes validés du kit d’e-mails : ils ne se modifient pas ici. Sauf mention contraire, ils partent de
            « <span className={templates.wraps}>{AUTOMATIC_SENDER}</span> » et n’acceptent pas de réponse. « Aperçu » montre chacun tel qu’il part, avec un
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
                    </span>
                    <span className={layout.hint}>{item.trigger}</span>
                    {item.from !== AUTOMATIC_SENDER && <span className={layout.hint}>De : {item.from}</span>}
                    <span className={layout.hint}>Objet : {item.subject}</span>
                  </span>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="eye"
                    label="Aperçu"
                    ariaLabel={`Aperçu : ${item.name}`}
                    expanded={shown === item.id}
                    controls={`apercu-e-mail-${item.id}`}
                    onPress={() => setShown(shown === item.id ? null : item.id)}
                  />
                  {shown === item.id && <Apercu item={item} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** The e-mail as it leaves: who sends it, to whom, its subject, then its body in a sandboxed frame. */
function Apercu({ item }: { item: TransactionalEmail }) {
  const { data, error, refetch } = useApi(transactionalEmailPreview, `/transactional-emails/${encodeURIComponent(item.id)}/preview`);
  return (
    <section id={`apercu-e-mail-${item.id}`} aria-label={`Aperçu : ${item.name}`} className={`${layout.stack} ${templates.apercu}`}>
      <dl className={templates.headers}>
        <dt>De</dt>
        <dd>{item.from}</dd>
        <dt>À</dt>
        <dd>{item.to}</dd>
        <dt>Objet</dt>
        <dd>{data?.subject ?? item.subject}</dd>
        <dt>Réponses</dt>
        <dd>{item.replies}</dd>
        {item.attachment && (
          <>
            <dt>Pièce jointe</dt>
            <dd>{item.attachment}</dd>
          </>
        )}
      </dl>
      {data ? (
        <iframe title={`E-mail « ${item.name} », avec les données de démonstration`} sandbox="" className={templates.mail} srcDoc={framed(data.html)} />
      ) : firmIncomplete(error) ? (
        FIRM
      ) : (
        <EtatListe kind={error ? 'error' : 'loading'} compact count={2} onAction={() => void refetch()} />
      )}
    </section>
  );
}
