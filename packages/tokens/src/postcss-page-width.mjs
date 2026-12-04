/**
 * Layouts that hold at large sizes of text (docs/propositions/malvoyants.md, 3.3; DECISIONS.md, 04/12/2026).
 *
 * Each width threshold of the portals (`@media (max-width: 1023px)`…) becomes a query on the page itself, in em of the
 * text: `@container page (max-width: 63.9375em)`. At 100 % nothing changes, 1 em being 16 px; at 150 %, a screen of
 * 1440 px is laid out as one of 960 px: menu in a drawer, figures on two columns, tables as cards. The page is the
 * container (`:root { container: page / inline-size }`, styles.css), whose em is the size of the text chosen in the
 * panel « Affichage », added to that of the browser.
 *
 * Only the queries made of widths in px are rewritten; one that also asks for something else (`pointer: coarse`), or a
 * rule that styles the page itself (`:root`, `html`), which a query on the page cannot reach, stays as it was.
 */
const WIDTH = /^\(\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)$/u;

function containerParams(params) {
  const parts = params.split(/\s+and\s+/u).map((part) => part.trim());
  const converted = parts.map((part) => {
    const match = WIDTH.exec(part);
    return match ? `(${match[1]}-width: ${Number(match[2]) / 16}em)` : null;
  });
  return converted.every(Boolean) ? converted.join(' and ') : null;
}

/** `:root`, `html[data-theme='dark']`…: the page itself, not something in it. */
const PAGE = /^(?::root|html)(?:\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?)*$/u;
const stylesThePage = (rule) => (rule.selectors ?? []).some((selector) => PAGE.test(selector.trim()));

/** @type {import('postcss').PluginCreator<void>} */
export default function pageWidth() {
  return {
    postcssPlugin: 'legarec-page-width',
    AtRule: {
      media(atRule) {
        const params = containerParams(atRule.params);
        if (!params) return;
        let reachesThePage = false;
        atRule.walkRules((rule) => {
          if (stylesThePage(rule)) reachesThePage = true;
        });
        if (reachesThePage) return;
        atRule.name = 'container';
        atRule.params = `page ${params}`;
      },
    },
  };
}
pageWidth.postcss = true;
