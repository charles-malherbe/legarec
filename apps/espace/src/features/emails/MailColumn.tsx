import { BoutonLibre, Icone, NonLus, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import css from './MailWindow.module.css';

export interface MailPlace {
  label: string;
  icon: IconName;
  /** What it holds, in grey. */
  count?: number;
  /** What has just come there, in a pill. */
  unread?: number;
  current?: boolean;
  onOpen: () => void;
}
export interface MailGroup {
  /** Above its places, when there are several groups to tell apart. */
  title?: string;
  places: MailPlace[];
}

/**
 * The mailboxes and their folders in one column of the desktop application (27/12/2026): the firm's and one's own, a click
 * apart. Under 58 rem, their icons alone.
 */
export function MailColumn({ label, groups }: { label: string; groups: MailGroup[] }) {
  return (
    <nav aria-label={label} className={`${layout.card} ${css.column}`}>
      {groups.map((group, at) => (
        <div key={group.title ?? at} role={group.title ? 'group' : undefined} aria-label={group.title} className={css.group}>
          {group.title && (
            <span aria-hidden className={css.groupTitle}>
              {group.title}
            </span>
          )}
          {group.places.map((place) => (
            <BoutonLibre key={place.label} className={css.place} aria-current={place.current ? 'true' : undefined} title={place.label} onClick={place.onOpen}>
              <Icone icon={place.icon} size={16} />
              <span className={css.placeName}>{place.label}</span>
              {!!place.count && <span className={css.placeCount}>{place.count}</span>}
              <NonLus count={place.unread} label={place.unread === 1 ? 'non lu' : 'non lus'} />
            </BoutonLibre>
          ))}
        </div>
      ))}
    </nav>
  );
}
