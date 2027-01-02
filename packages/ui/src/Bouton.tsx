import { Button } from './shadcn/button';
import { Kbd } from './shadcn/kbd';
import { useId, type ComponentProps, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { useToastIfAny } from './Toast';
import css from './Bouton.module.css';
import type { LayoutProps } from './types';

/** What a « Bientôt » button says, on hover, to a screen reader and when it is pressed. */
export const soonText = (soon: true | string) => `Bientôt disponible${soon === true ? '.' : ` : ${soon}`}`;

export interface BoutonProps extends LayoutProps {
  label: string;
  /**
   * `ai`: asks the assistant for something, in its violet (24/12/2026); `ai-solid`: the main action of a window of the
   * assistant (« Appliquer »). Nothing else takes them: the violet says « l’IA » at a glance. `word`: a Microsoft Word file
   * to download, in the blue of Word (29/12/2026); nothing else takes it.
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline' | 'success' | 'dark' | 'link' | 'ai' | 'ai-solid' | 'word';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  iconOnly?: boolean;
  /** At the top of a page (29/12/2026): its icon alone on a phone; without `iconOnly`, the label stays on a wider screen. */
  phoneIcon?: boolean;
  /** An icon alone shows its label with « Icônes avec libellé » of the preferences. */
  labelled?: boolean;
  kbd?: string;
  count?: string | number;
  href?: string;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  haspopup?: 'menu' | 'listbox' | 'dialog';
  controls?: string;
  title?: string;
  ariaLabel?: string;
  type?: 'button' | 'submit';
  autoFocus?: boolean;
  onPress?: (event: MouseEvent<HTMLElement>) => void;
  /**
   * A part not finished yet (DECISIONS.md, 28/11/2026): greyed with « Bientôt », still reachable from the keyboard. A link
   * still leads to its page; a button says « Bientôt disponible » instead of acting. The text says what the part waits for.
   */
  soon?: boolean | string;
}
/** The variant of shadcn/ui under each of ours, which adds its colours (Bouton.module.css). */
const BASE = {
  primary: 'default',
  secondary: 'outline',
  ghost: 'ghost',
  danger: 'destructive',
  'danger-outline': 'outline',
  success: 'default',
  dark: 'default',
  link: 'link',
  ai: 'outline',
  'ai-solid': 'default',
  word: 'default',
} as const;
const ICON_SIZE = { xs: 14, sm: 16, md: 16, lg: 18 } as const;

export function Bouton(props: BoutonProps) {
  const { label, variant = 'primary', size = 'md', icon, iconRight, kbd, count, href, loading, full, onPress, layout } = props;
  const iconOnly = !!props.iconOnly && !!icon;
  // A button that shows only an icon is named by its label (aria-label): never without one (18/12/2026).
  if (props.iconOnly && (!icon || !(props.ariaLabel ?? label).trim())) throw new Error('Un bouton à icône seule demande une icône et un libellé (aria-label).');
  const describedBy = useId();
  const toast = useToastIfAny();
  const soon = props.soon ? soonText(props.soon) : undefined;
  // A part to come is never disabled: it can be reached, and says why it does not act yet.
  const disabled = props.disabled && !soon;
  const title = soon ?? props.title ?? (kbd ? `${label.replace(/^\+\s*/, '')} (raccourci : ${kbd})` : iconOnly ? label : undefined);
  const look = {
    className: css.root,
    style: layout,
    title,
    'aria-label': props.ariaLabel ?? (iconOnly ? label : undefined),
    'aria-describedby': soon ? describedBy : undefined,
    'data-variant': variant,
    'data-size': size,
    'data-full': full || undefined,
    'data-icon-only': iconOnly || undefined,
    'data-phone-icon': (!iconOnly && !!props.phoneIcon && !!icon) || undefined,
    'data-soon': soon ? true : undefined,
    'data-ph-key': kbd?.toUpperCase(),
  };
  const base = { variant: BASE[variant], size: iconOnly ? ('icon' as const) : size === 'md' ? ('default' as const) : size };
  const content: ReactNode = (
    <>
      {loading && <span aria-hidden className={css.spinner} />}
      {icon && !loading && <Icone icon={icon} size={ICON_SIZE[size]} />}
      {!iconOnly && <span className={css.label}>{label}</span>}
      {iconOnly && props.labelled && (
        <span aria-hidden data-icon-label>
          {label}
        </span>
      )}
      {count !== undefined && count !== '' && <span className={css.count}>{count}</span>}
      {/* The tag is seen; a screen reader hears the whole sentence, as the description of the button. */}
      {soon && !iconOnly && variant !== 'link' && size !== 'xs' && (
        <span aria-hidden className={css.soon}>
          Bientôt
        </span>
      )}
      {soon && (
        <span id={describedBy} hidden>
          {soon}
        </span>
      )}
      {kbd && !iconOnly && <Kbd className={css.kbd}>{kbd}</Kbd>}
      {iconRight && <Icone icon={iconRight} size={ICON_SIZE[size]} />}
    </>
  );
  // tokens.css recolours every link in dark mode; an inline colour keeps the button variant.
  const linkStyle = { ...layout, color: 'var(--c-fg)' };
  if (href && !disabled) {
    if (href.startsWith('/'))
      return (
        <Button asChild {...look} {...base} style={linkStyle}>
          <Link to={href} onClick={onPress}>
            {content}
          </Link>
        </Button>
      );
    return (
      <Button asChild {...look} {...base} style={linkStyle}>
        <a href={href} onClick={onPress}>
          {content}
        </a>
      </Button>
    );
  }
  return (
    <Button
      {...look}
      {...base}
      type={props.type ?? 'button'}
      disabled={disabled}
      data-autofocus={props.autoFocus || undefined}
      aria-busy={loading || undefined}
      aria-pressed={props.pressed}
      aria-expanded={props.expanded}
      aria-haspopup={props.haspopup}
      aria-controls={props.controls}
      onClick={(event: MouseEvent<HTMLElement>) => {
        if (soon) toast?.({ message: soon, tone: 'info' });
        else if (!loading) onPress?.(event);
        else event.preventDefault();
      }}
    >
      {content}
    </Button>
  );
}

/** A button whose look is the screen's own (a line of a list, a card, a pill): the button of shadcn/ui, without its colours nor its sizes. */
export function BoutonLibre(props: ComponentProps<'button'>) {
  return <Button variant="bare" {...props} />;
}
