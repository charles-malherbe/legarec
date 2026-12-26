import { useEffect, useState } from 'react';
import css from './Ouverture.module.css';

/** An answer nearly always comes before: nothing flashes on the screen. */
const PATIENCE = 1000;

/** While the service says who is there: said once the wait shows, rather than a page left empty (26/12/2026). */
export function Ouverture() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const wait = setTimeout(() => setLong(true), PATIENCE);
    return () => clearTimeout(wait);
  }, []);
  return (
    <div role="status" className={css.root}>
      {long && 'Ouverture de votre espace…'}
    </div>
  );
}
