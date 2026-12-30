import { useConfirm } from '@legarec/ui';
import { useCallback, useEffect, type RefObject } from 'react';
import { useNavigate } from 'react-router';

/**
 * What is typed and not recorded is not lost by a click (30/12/2026): a link of the portal, the closing of the tab or a
 * reload asks first. What the function returned is given runs at once, or after that question.
 */
export function useUnsaved(dirty: boolean) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const leave = useCallback(
    (go: () => void) => {
      if (!dirty) return go();
      confirm({
        tone: 'danger',
        title: 'Quitter sans enregistrer ?',
        body: 'Vos modifications ne sont pas enregistrées : elles seront perdues.',
        confirmLabel: 'Quitter sans enregistrer',
        cancelLabel: 'Continuer la saisie',
        onConfirm: go,
      });
    },
    [confirm, dirty],
  );
  useEffect(() => {
    if (!dirty) return;
    const closing = (event: BeforeUnloadEvent) => event.preventDefault();
    const followed = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const to = new URL(link.href, location.href);
      if (to.origin !== location.origin || to.pathname === location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      leave(() => void navigate(`${to.pathname}${to.search}${to.hash}`));
    };
    window.addEventListener('beforeunload', closing);
    // Before the router reads the click.
    document.addEventListener('click', followed, true);
    return () => {
      window.removeEventListener('beforeunload', closing);
      document.removeEventListener('click', followed, true);
    };
  }, [dirty, leave, navigate]);
  return leave;
}

/** Straight to the first field to correct, once the errors are drawn. */
export const focusFirstError = (root: RefObject<HTMLElement | null>) =>
  void requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
