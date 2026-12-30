import { Bouton, BoutonLibre, Icone } from '@legarec/ui';
import tones from '@legarec/ui/tones.module.css';
import { native, type Notice, type NoticeAct } from '../native/bridge';
import { NOTICE_KINDS } from './kinds';
import css from './Notices.module.css';

/**
 * What has just come, said in the window that is looked at: the same words and the same choices as the banner of the system,
 * which does not show then. The native side does what is asked (notices.rs, `act`).
 */
export function NoticeCard({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const kind = NOTICE_KINDS[notice.kind];
  const act = (what: NoticeAct) => () => {
    native.noticeAct(notice.id, what);
    onClose();
  };
  return (
    <article className={`${tones.tone} ${css.card}`} data-tone={kind.tone} aria-label={`${kind.label} : ${notice.title}`}>
      <span aria-hidden className={`${tones.tone} ${css.mark}`} data-tone={kind.tone}>
        <Icone icon={kind.icon} size={18} />
      </span>
      <div className={css.words} role="status">
        <span className={css.subject}>{kind.label}</span>
        <strong className={css.title}>{notice.title}</strong>
        {notice.body && <span className={css.body}>{notice.body}</span>}
      </div>
      <BoutonLibre className={css.close} aria-label="Fermer" title="Fermer : elle reste non lue dans la cloche" onClick={onClose}>
        <Icone icon="x" size={16} />
      </BoutonLibre>
      <div className={css.actions}>
        <Bouton size="xs" label={notice.page?.startsWith('/debiteurs/') ? 'Ouvrir le dossier' : 'Ouvrir'} onPress={act('open')} />
        {notice.reads.length > 0 && <Bouton size="xs" variant="secondary" label="Marquer comme lue" onPress={act('read')} />}
        {notice.page && <Bouton size="xs" variant="secondary" label="Plus tard" onPress={act('later')} />}
      </div>
    </article>
  );
}
