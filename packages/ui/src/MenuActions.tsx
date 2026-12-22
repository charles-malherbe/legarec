import { DropdownMenu } from 'radix-ui';
import { useNavigate } from 'react-router';
import boutons from './Bouton.module.css';
import { Icone } from './Icone';
import type { IconName } from './icons';
import css from './MenuActions.module.css';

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
export function MenuActions({ label, items, size = 'md', variant = 'secondary', loading }: MenuActionsProps) {
  const navigate = useNavigate();
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className={boutons.root} data-variant={variant} data-size={size} disabled={loading} aria-busy={loading || undefined}>
        <span>{label}</span>
        <Icone icon="chevron-down" size={16} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content className={css.dropdown} align="end" sideOffset={4} collisionPadding={8} style={{ zIndex: 300 }}>
        {items.map((item) => (
          <DropdownMenu.Item key={item.label} className={css.item} onSelect={() => (item.href ? void navigate(item.href) : item.onPress?.())}>
            {item.icon && <Icone icon={item.icon} size={16} />}
            <span>{item.label}</span>
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
