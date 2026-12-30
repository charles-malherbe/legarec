import type { FailureProps } from '@legarec/espace/src/app/host';
import { Bouton, CadreMarine, Icone, LienEmail, referenceErreur, titreDePage } from '@legarec/ui';
import { use, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AboutContext } from '../frame/about';
import { appWindow } from '../native/bridge';
import { actionsFor, CONTENTS, detailsOf, failed, type Action, type Run } from './cases';
import css from './Failure.module.css';

const SUPPORT = 'support@legarec.fr';
const reload = () => window.location.reload();

/**
 * Every screen that says what went wrong, written for the window of the application (28/12/2026): nothing of a site, no
 * header, no footer, no legal links. With the frame around it (`framed`), the menu, the bars and the search stay, and the
 * screen takes the place of the page alone; without it, nobody is known to be signed in, and it stands on the navy of the
 * sign-in. `detached`: a case in its own window, which keeps to its case.
 */
export function Failure({ kind, error, reference, onRetry, text, framed = false, detached = false }: FailureProps & { detached?: boolean }) {
  const { version } = use(AboutContext);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { name, status } = failed(kind, error);
  const content = CONTENTS[name];
  const { actions, links } = actionsFor(content, { framed, detached });
  const number = reference ?? referenceErreur(error);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const [copied, setCopied] = useState(false);

  // The title is said at once; the focus is never taken from what was opened meanwhile (the search, a dialog).
  useEffect(() => {
    const active = document.activeElement;
    if (framed && active && active !== document.body && !heading.current?.closest('main')?.contains(active)) return;
    heading.current?.focus({ preventScroll: true });
  }, [framed, name]);
  // Inside the frame, the frame names the window.
  useEffect(() => {
    if (!framed) document.title = titreDePage(content.title);
  }, [framed, content.title]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const runs: Record<Run, () => void> = {
    retry: onRetry ?? reload,
    reload,
    // The search of the frame opens over this page, which stays.
    search: () => void navigate(`${pathname}${search}`, { replace: true, state: { search: true } }),
    close: () => void appWindow().close(),
  };
  const copy = () => {
    const details = detailsOf({ version, title: content.title, status, reference: number, at: new Date() });
    void navigator.clipboard.writeText(details).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  const button = (action: Action, at: number) => (
    <Bouton
      key={action.label}
      variant={at === 0 ? 'primary' : 'secondary'}
      label={action.label}
      icon={action.icon}
      href={action.href}
      onPress={action.run ? runs[action.run] : undefined}
    />
  );
  const subject = number ? `${content.title} · référence ${number}` : content.title;

  const block = (
    <section className={css.block} aria-labelledby={id} data-failure={name}>
      <span aria-hidden className={css.icon} data-tone={content.tone}>
        <Icone icon={content.icon} size={24} stroke={1.8} />
      </span>
      {status !== null && <p className={css.code}>Erreur {status}</p>}
      <h1 ref={heading} id={id} tabIndex={-1} className={css.title}>
        {content.title}
      </h1>
      <p className={css.text}>{text ?? content.text}</p>
      <div className={css.actions}>{actions.map(button)}</div>
      {links.length > 0 && (
        <div className={css.links}>
          {links.map((link) => (
            <Bouton key={link.label} variant="link" label={link.label} href={link.href} />
          ))}
        </div>
      )}
      <div className={css.foot}>
        {content.support && (
          <p>
            Le problème continue ? Écrivez au support : <LienEmail address={SUPPORT} subject={subject} />
          </p>
        )}
        <p className={css.details}>
          {number && (
            <span>
              Référence <code>{number}</code>
            </span>
          )}
          <Bouton variant="link" size="sm" icon={copied ? 'check' : 'copy'} label={copied ? 'Détails copiés' : 'Copier les détails'} onPress={copy} />
          <span role="status" className={css.said}>
            {copied ? 'Détails copiés dans le presse-papiers.' : ''}
          </span>
        </p>
      </div>
    </section>
  );

  if (framed)
    return (
      <div data-panes="any" className={css.pane}>
        {block}
      </div>
    );
  return (
    <CadreMarine>
      <main className={css.card}>{block}</main>
    </CadreMarine>
  );
}

/** In the window of a case. */
export function CaseFailure(props: FailureProps) {
  return <Failure {...props} detached />;
}
