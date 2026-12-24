// @ts-expect-error -- the file of one flag has no types of its own: a string, as in the whole set below.
import FRANCE from 'country-flag-icons/string/3x2/FR';
import { useEffect, useState } from 'react';
import css from './Drapeau.module.css';

type Flags = Record<string, string>;
/** France is in every phone field: read with the page, so that no other file is asked for it. */
let flags: Flags = { FR: FRANCE as string };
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
