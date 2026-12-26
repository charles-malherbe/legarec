import css from './Initiale.module.css';

/** « L. », the mark of the firm written as text, never a picture: that of the bars of the desktop application (26/12/2026). */
export function Initiale({ size = 'md', label = 'Legarec' }: { size?: 'md' | 'lg'; label?: string }) {
  return (
    <span className={css.root} data-size={size} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      L<span>.</span>
    </span>
  );
}
