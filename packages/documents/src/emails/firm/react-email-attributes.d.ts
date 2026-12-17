// Attributs HTML hérités, toujours utiles aux messageries (Outlook en particulier),
// absents des types de React. React les écrit tels quels dans le HTML.
import 'react';

// Legarec: the type parameters must be named as React names them, to merge with its declarations (lint of the repository).
/* eslint-disable @typescript-eslint/no-unused-vars */
declare module 'react' {
  interface TdHTMLAttributes<T> {
    bgcolor?: string | undefined;
  }
  interface ImgHTMLAttributes<T> {
    border?: string | number | undefined;
  }
  interface CSSProperties {
    /** Masque un élément dans Outlook pour Windows (rendu `mso-hide`). */
    msoHide?: 'all' | 'none' | undefined;
  }
}
/* eslint-enable @typescript-eslint/no-unused-vars */
