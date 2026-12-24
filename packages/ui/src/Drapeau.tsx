import { useEffect, useState } from 'react';
import css from './Drapeau.module.css';

type Flags = Record<string, string>;
/** France is in every phone field: drawn here, so that no other file is read for it. */
const FRANCE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path fill="#fff" d="M0 0h3v2H0z"/><path fill="#00318a" d="M0 0h1v2H0z"/><path fill="#d80027" d="M2 0h1v2H2z"/></svg>';
let flags: Flags = { FR: FRANCE };
let loading: Promise<Flags> | undefined;
/** The flags of the other countries (24/12/2026): one file apart, read the first time a flag other than France is shown. */
const loadFlags = () => (loading ??= import('country-flag-icons/string/3x2').then((all) => (flags = { ...all })));

/**
 * The flag of a country, « fr » or « FR ». An image and not an emoji, which Windows writes as two letters. Decorative: the
 * name or the indicative of the country is always written beside it. Its room is kept while it loads, or when it is unknown.
 */
export function Drapeau({ country }: { country: string }) {
  const code = country.toUpperCase();
  const [, setLoaded] = useState(false);
  const svg = flags[code];
  useEffect(() => {
    if (svg || !code) return;
    let shown = true;
    loadFlags().then(
      () => shown && setLoaded(true),
      () => (loading = undefined),
    );
    return () => {
      shown = false;
    };
  }, [svg, code]);
  return svg ? <img className={css.flag} src={`data:image/svg+xml,${encodeURIComponent(svg)}`} alt="" /> : <span aria-hidden className={css.flag} />;
}
