import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../scripts/ecrans.json', import.meta.url), 'utf8')) as Record<string, { app: string; route: string }> & {
  _bases: Record<string, string>;
};
const DONE = JSON.parse(readFileSync(new URL('./done.json', import.meta.url), 'utf8')) as string[];
/** Extra routes without a mockup capture. */
const EXTRA = JSON.parse(readFileSync(new URL('./extra.json', import.meta.url), 'utf8')) as Record<string, { app: string; route: string; account?: string }>;
const screens: Record<string, { app: string; route: string; account?: string }> = {
  ...Object.fromEntries(DONE.map((name) => [name, config[name]!])),
  ...EXTRA,
};

for (const [name, screen] of Object.entries(screens)) {
  test.describe(name, () => {
    const url = (config._bases as Record<string, string>)[screen.app] + screen.route;
    test.beforeEach(async ({ page }) => {
      if (screen.account) await page.addInitScript((id) => sessionStorage.setItem('msw-demo-account', id), screen.account);
    });
    for (const width of [390, 768, 1024, 1440]) {
      test(`fits ${width}px without horizontal scroll and passes axe`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(url, { waitUntil: 'networkidle' });
        await expect(page.locator('main').first()).toBeVisible();
        // A screen that redirects (« /equipe » → « Rapports ») loads its page after the network is idle: its title first.
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
        await expect(page.getByText('Chargement en cours…')).toHaveCount(0);
        for (const mode of width === 1440 ? ['normal', 'malvoyant', 'sombre'] : ['normal', 'malvoyant']) {
          await page.evaluate((value) => {
            const root = document.documentElement;
            root.dataset.theme = value === 'sombre' ? 'dark' : 'light';
            // The preset of « Mode malvoyant » (LOW_VISION_PRESET, 13/12/2026), one attribute per setting of the panel
            // « Affichage »; its theme, « Clair », is the one set above.
            const preset = {
              textSize: '110',
              contrast: 'enhanced',
              spacing: 'standard',
              font: 'legible',
              underlineLinks: 'true',
              strongFocus: 'true',
              iconLabels: 'true',
              messages: 'persistent',
              motion: 'reduced',
            };
            for (const [key, standard] of Object.entries({
              textSize: '100',
              contrast: 'standard',
              spacing: 'standard',
              font: 'roboto',
              underlineLinks: 'false',
              strongFocus: 'false',
              iconLabels: 'false',
              messages: 'normal',
              motion: 'device',
            }))
              root.dataset[key] = value === 'malvoyant' ? preset[key as keyof typeof preset] : standard;
          }, mode);
          // The colours once settled: a fade of 120 ms between two themes was read half-way. Ended, never waited for: a
          // slow machine may hold one back.
          await page.evaluate(() => {
            for (const one of document.getAnimations()) if (one instanceof CSSTransition) one.finish();
          });
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${mode}: horizontal scroll`).toBeLessThanOrEqual(0);
          // The preview of a template is a frame without any right (no script): axe cannot enter it and would wait for it until
          // the timeout. Its page is the document that leaves, rendered by the API (13/12/2026).
          const { violations, incomplete } = await new AxeBuilder({ page }).exclude('iframe').analyze();
          // axe only asks for a review when a text has the very colour of its background.
          const invisible = incomplete
            .filter((item) => item.id === 'color-contrast')
            .flatMap((item) => item.nodes)
            .filter((node) => node.any.some((check) => (check.data as { messageKey?: string } | null)?.messageKey === 'equalRatio'))
            .map((node) => node.target.join(' '));
          expect(invisible, `invisible text (${mode})`).toEqual([]);
          expect(
            violations.map(
              (item) =>
                `${mode} ${item.id}: ${item.nodes
                  .slice(0, 3)
                  .map((node) => `${node.target.join(' ')} ${node.any[0]?.message ?? ''}`)
                  .join(' | ')}`,
            ),
          ).toEqual([]);
        }
      });
    }
    test('draws only Tabler icons of the catalogue, each hidden or named (18/12/2026)', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(url, { waitUntil: 'networkidle' });
      await expect(page.locator('main').first()).toBeVisible();
      const wrong = await page.evaluate(() =>
        [...document.querySelectorAll('svg')].flatMap((svg) => {
          // The logo is the brand and a chart is drawn by Recharts: neither is an icon.
          if (svg.hasAttribute('data-logo') || svg.matches('.recharts-surface')) return [];
          const name = svg.getAttribute('data-icone') ?? '?';
          if (!svg.classList.contains('tabler-icon') || !svg.hasAttribute('data-icone'))
            return [`not an icon of the catalogue: ${svg.outerHTML.slice(0, 120)}`];
          const hidden = svg.getAttribute('aria-hidden') === 'true' && !svg.hasAttribute('role');
          const named = svg.getAttribute('role') === 'img' && !!svg.getAttribute('aria-label')?.trim() && !svg.hasAttribute('aria-hidden');
          return hidden || named ? [] : [`${name}: neither aria-hidden="true" nor role="img" with a label`];
        }),
      );
      expect(wrong).toEqual([]);
    });
    test('shows no forbidden text', async ({ page }) => {
      await page.goto(url, { waitUntil: 'networkidle' });
      // The screen itself, not what it shows while it loads: a banned word was missed that way (20/12/2026).
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
      await expect(page.getByText('Chargement en cours…')).toHaveCount(0);
      await expect(page.locator('main [role="status"][aria-busy="true"]')).toHaveCount(0);
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/PCI-DSS|carte bancaire|prélèvement SEPA|Dirigeant|Démonstration|Voir en tant que/i);
    });
  });
}
