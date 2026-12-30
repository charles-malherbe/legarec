import { useNavigate } from 'react-router';
import boutons from './Bouton.module.css';
import { Icone } from './Icone';
import type { IconName } from './icons';
import css from './MenuActions.module.css';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './shadcn/dropdown-menu';

export interface ActionDuMenu {
  label: string;
  icon?: IconName;
  /** A page of the application: the menu leads there. */
  href?: string;
  onPress?: () => void;
}

export interface MenuActionsProps {
  /** « Plus d'actions »: the button that opens the menu. */
  label: string;
  /** Its icon alone beside the arrow, named by the label (29/12/2026). */
  icon?: IconName;
  items: ActionDuMenu[];
  size?: 'sm' | 'md';
  /** `dark`: in the dark bar of the group actions. */
  variant?: 'secondary' | 'dark';
  /** The action chosen is under way: the button says so and takes no other. */
  loading?: boolean;
}

/**
 * The actions that do not fit beside the main ones (17/12/2026): a secondary button opens a menu (DropdownMenu of Radix
 * since 19/12/2026: arrows, Entrée, Échap, focus back on the button), drawn with the tokens of the theme.
 */
export function MenuActions({ label, icon, items, size = 'md', variant = 'secondary', loading }: MenuActionsProps) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={boutons.root}
        data-variant={variant}
        data-size={size}
        aria-label={icon && label}
        title={icon && label}
        disabled={loading}
        aria-busy={loading || undefined}
      >
        {icon ? <Icone icon={icon} size={16} /> : <span>{label}</span>}
        {icon && (
          <span aria-hidden data-icon-label>
            {label}
          </span>
        )}
        <Icone icon="chevron-down" size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className={css.dropdown} align="end">
        {items.map((item) => (
          <DropdownMenuItem key={item.label} className={css.item} onSelect={() => (item.href ? void navigate(item.href) : item.onPress?.())}>
            {item.icon && <Icone icon={item.icon} size={16} />}
            <span>{item.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
