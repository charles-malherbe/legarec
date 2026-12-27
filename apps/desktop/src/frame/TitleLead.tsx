import { BoutonLibre, Icone, Initiale } from '@legarec/ui';
import { useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import css from './Frame.module.css';

/** Where the window is among the pages it opened: what « Page précédente » and « Page suivante » can reach. */
function usePlace() {
  const { key } = useLocation();
  const type = useNavigationType();
  const at = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  const [seen, setSeen] = useState({ key, last: at });
  if (seen.key !== key) setSeen({ key, last: type === 'PUSH' ? at : Math.max(seen.last, at) });
  return { back: at > 0, forward: at < seen.last };
}

/** The left of the title bar (26/12/2026): the mark, the button of the menu, the page before and the page after. */
export function TitleLead({ mac, folded, onMenu }: { mac: boolean; folded: boolean; onMenu: () => void }) {
  const navigate = useNavigate();
  const { back, forward } = usePlace();
  const menu = folded ? 'Agrandir le menu' : 'Réduire le menu';
  return (
    <div data-dark className={css.lead} data-mac={mac || undefined}>
      <span className={css.brand}>
        <Initiale size="lg" />
      </span>
      <BoutonLibre
        className={css.move}
        data-menu-button
        aria-label={menu}
        aria-expanded={!folded}
        title={`${menu} (${mac ? '⌘ B' : 'Ctrl + B'})`}
        onClick={onMenu}
      >
        <Icone icon={folded ? 'sidebar-expand' : 'sidebar-collapse'} size={18} />
      </BoutonLibre>
      <BoutonLibre
        className={css.move}
        disabled={!back}
        aria-label="Page précédente"
        title={`Page précédente${mac ? '' : ' (Alt + ←)'}`}
        onClick={() => void navigate(-1)}
      >
        <Icone icon="arrow-left" size={18} />
      </BoutonLibre>
      <BoutonLibre
        className={css.move}
        disabled={!forward}
        aria-label="Page suivante"
        title={`Page suivante${mac ? '' : ' (Alt + →)'}`}
        onClick={() => void navigate(1)}
      >
        <Icone icon="arrow-right" size={18} />
      </BoutonLibre>
    </div>
  );
}
