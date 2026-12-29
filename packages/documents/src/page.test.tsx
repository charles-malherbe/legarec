// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Charte, charteCss, renderPage } from './index';

const assets = {
  logo: 'data:image/png;base64,AA==',
  poppins400: 'data:font/woff2;base64,AQ==',
  poppins500: 'data:font/woff2;base64,Ag==',
  poppins700: 'data:font/woff;base64,Aw==',
  roboto700: 'data:font/woff;base64,BA==',
};

describe('the pages of the firm', () => {
  it('render as static HTML with their doctype, every value escaped', () => {
    const html = renderPage(
      <html lang="fr">
        <head>
          <Charte assets={assets} />
        </head>
        <body>
          <p>{'<script>alert(1)</script> & {{dossier.reference}}'}</p>
        </body>
      </html>,
    );
    expect(html.startsWith('<!doctype html><html lang="fr">')).toBe(true);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; {{dossier.reference}}');
    expect(html).not.toContain('<script');
  });

  it('carry the charte: its fonts inside the page, the colours of the firm, gold for rules only', () => {
    const css = charteCss(assets);
    expect(css).toContain("src: url('data:font/woff2;base64,AQ==') format('woff2')");
    expect(css).toContain("src: url('data:font/woff;base64,Aw==') format('woff')");
    expect(css).toContain('--navy: #002B74');
    expect(css).not.toMatch(/https?:/u);
    expect(css).not.toContain('{{');
    // The gold of the brand is never the colour of a text.
    expect(css).not.toMatch(/(?<![-\w])color:\s*var\(--gold\)/u);
  });
});
