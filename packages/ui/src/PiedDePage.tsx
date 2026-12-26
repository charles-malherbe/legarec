import { companyName } from '@legarec/contracts';
import { toTelHref } from '@legarec/platform';
import { Link } from 'react-router';
import css from './PiedDePage.module.css';

/** `mandant` must only be given once the debtor's access code has been verified. */
export interface PiedDePageProps {
  variant?: 'barre' | 'integre';
  mandant?: string;
  note?: string;
  helpHref?: string;
  maxWidth?: string;
}

/** The year given by the user (26/12/2026); the ones after it follow by themselves. */
const SINCE = 2027;

export function PiedDePage({ variant = 'barre', mandant, note, helpHref, maxWidth = '1080px' }: PiedDePageProps) {
  return (
    <footer className={css.root} data-variant={variant}>
      <div className={css.inner} style={variant === 'barre' ? { maxWidth } : undefined}>
        {note && <span>{note}</span>}
        <div className={css.row}>
          <span>
            Legarec · Cabinet de recouvrement amiable, Paris{mandant ? `, agissant pour le compte de ${companyName(mandant)}` : ''} ·{' '}
            <a href={toTelHref('01 87 88 02 98')} aria-label="Appeler Legarec au 01 87 88 02 98" className={css.phone}>
              01 87 88 02 98
            </a>
          </span>
          <nav aria-label="Informations légales" className={css.links}>
            <Link to="/mentions-legales">Mentions légales</Link>
            <Link to="/confidentialite">{mandant ? 'Vos données et vos droits (RGPD)' : 'Confidentialité (RGPD)'}</Link>
            <Link to="/cookies">Cookies</Link>
            {helpHref && <Link to={helpHref}>Aide</Link>}
          </nav>
        </div>
        {/* Who made the site (26/12/2026, request of the user). */}
        <span className={css.last}>
          © {Math.max(SINCE, new Date().getFullYear())} Tous droits réservés | Site réalisé par{' '}
          <a
            href="https://charles-malherbe.com"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Charles MALHERBE, dans un nouvel onglet"
            className={css.credit}
          >
            Charles MALHERBE
          </a>
        </span>
      </div>
    </footer>
  );
}
