import pageWidth from './packages/tokens/src/postcss-page-width.mjs';

// Width thresholds of the portals in em of the text, on the page (DECISIONS.md, 04/12/2026).
export default { plugins: [pageWidth()] };
