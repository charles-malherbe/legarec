import { Menu, UnstyledButton } from '@mantine/core';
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
}

/**
 * The actions that do not fit beside the main ones (17/12/2026): a secondary button opens a menu, on the Menu of Mantine
 * (arrows, Entrée, Échap, focus back on the button), drawn with the tokens of the theme.
 */
export function MenuActions({ label, items, size = 'md' }: MenuActionsProps) {
  const navigate = useNavigate();
  return (
    <Menu position="bottom-end" offset={4} withinPortal={false} withInitialFocusPlaceholder={false} classNames={{ dropdown: css.dropdown, item: css.item }}>
      <Menu.Target>
        <UnstyledButton className={boutons.root} data-variant="secondary" data-size={size}>
          <span>{label}</span>
          <Icone icon="chevron-down" size={16} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {items.map((item) => (
          <Menu.Item
            key={item.label}
            leftSection={item.icon ? <Icone icon={item.icon} size={16} /> : undefined}
            onClick={() => (item.href ? void navigate(item.href) : item.onPress?.())}
          >
            {item.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
