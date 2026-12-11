declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}

/** The address of a file of the site itself (Vite). */
declare module '*?url' {
  const url: string;
  export default url;
}
