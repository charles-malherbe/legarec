import pageWidth from './packages/tokens/src/postcss-page-width.mjs';

// Width thresholds of the portals in em of the text, on the page (DECISIONS.md, 04/12/2026), then the Mantine preset.
export default { plugins: [pageWidth(), (await import('postcss-preset-mantine')).default()] };
