import { useContext, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { PageConnexion, PORTAILS, PortailContext } from './PageConnexion';
import page from './PageConnexion.module.css';
import css from './PageInfo.module.css';
import { PiedDePage } from './PiedDePage';

/** A section: a paragraph, rows of a label and its value, a list or numbered steps; `text` comes after them. */
export type InfoSection = { heading: string; text?: string; rows?: [label: string, value: string][]; list?: string[]; steps?: string[] };

const LEGAL = [
  { href: '/mentions-legales', label: 'Mentions légales' },
  { href: '/confidentialite', label: 'Confidentialité' },
  { href: '/cookies', label: 'Cookies' },
];

const PHONE = '01 87 88 02 98';
const DPO = 'dpo@legarec.fr';
/** What the texts already name and a reader would want to reach: an address, the phone, the CNIL, the creditors' portal. */
const LINKS = /([a-z0-9.]+@legarec\.fr|01 87 88 02 98|partenaires\.legarec\.fr|cnil\.fr)/u;

function href(token: string): string {
  if (token.includes('@')) return `mailto:${token}`;
  if (token === PHONE) return 'tel:+33187880298';
  if (token === 'cnil.fr') return 'https://www.cnil.fr';
  return `https://${token}`;
}

/** The text as written, its addresses and numbers made clickable. */
function linked(text: string): ReactNode[] {
  return text.split(LINKS).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={href(part)}>
        {part}
      </a>
    ) : (
      part
    ),
  );
}

const slug = (heading: string) =>
  heading
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');

/**
 * A page to read before signing in: help and legal pages. `connexion`: inside the frame of the sign-in pages (espace,
 * partenaires); otherwise a page of its own (paiement). `help`: false on the sign-in help itself. `summary`: a long page
 * opens on the list of its sections. The pages of the set are linked to one another at the top.
 */
export function PageInfo({
  title,
  intro,
  sections,
  back,
  connexion = false,
  help = true,
  dpo = true,
  summary = false,
}: {
  title: string;
  intro: string;
  sections: InfoSection[];
  back: { href: string; label: string };
  connexion?: boolean;
  help?: boolean;
  /** The address for personal data, on the legal pages. */
  dpo?: boolean;
  summary?: boolean;
}) {
  const portal = PORTAILS[useContext(PortailContext)];
  const { pathname } = useLocation();
  // The help reachable without an account comes first; the payment portal has none.
  const pages = connexion ? [{ href: portal.help.href, label: 'Aide' }, ...LEGAL] : LEGAL;
  const content = (
    <div className={page.step}>
      <Bouton variant="link" size="sm" icon="arrow-left" label={back.label} href={back.href} layout={{ alignSelf: 'flex-start' }} />
      <nav aria-label="Informations" className={css.tabs}>
        {pages.map((item) => (
          <Link key={item.href} to={item.href} aria-current={item.href === pathname ? 'page' : undefined}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className={page.heading}>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      {summary && (
        <nav aria-label="Sur cette page" className={css.summary}>
          <span className={css.summaryTitle}>Sur cette page</span>
          <ol>
            {sections.map(({ heading }) => (
              <li key={heading}>
                <a href={`#${slug(heading)}`}>{heading}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {sections.map(({ heading, text, rows, list, steps }) => (
        <section key={heading} id={slug(heading)} aria-labelledby={`${slug(heading)}-titre`} className={css.section}>
          <h2 id={`${slug(heading)}-titre`}>{heading}</h2>
          {rows && (
            <dl className={css.rows}>
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{linked(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {list && (
            <ul className={css.list}>
              {list.map((item) => (
                <li key={item}>{linked(item)}</li>
              ))}
            </ul>
          )}
          {steps && (
            <ol className={css.list}>
              {steps.map((item) => (
                <li key={item}>{linked(item)}</li>
              ))}
            </ol>
          )}
          {text && <p>{linked(text)}</p>}
        </section>
      ))}
      <aside aria-label="Contacter le cabinet" className={css.contact}>
        <strong>Legarec, cabinet de recouvrement amiable, Paris</strong>
        <span className={css.contactLine}>
          <Icone icon="phone" size={14} />
          <a href={href(PHONE)}>{PHONE}</a>
        </span>
        {dpo && (
          <span className={css.contactLine}>
            <Icone icon="mail" size={14} />
            <a href={href(DPO)}>{DPO}</a>
          </span>
        )}
      </aside>
    </div>
  );
  if (connexion)
    return (
      <PageConnexion help={help} wide>
        {content}
      </PageConnexion>
    );
  return (
    <div data-brand className={css.root}>
      <main className={css.main}>{content}</main>
      <PiedDePage />
    </div>
  );
}
