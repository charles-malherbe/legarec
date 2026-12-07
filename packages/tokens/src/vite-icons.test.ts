import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HtmlTagDescriptor } from 'vite';
import { describe, expect, it } from 'vitest';
import { ICONS, manifest, siteIcons } from './vite-icons';

// From the root of the repository, where the tests run (the URL of a test file is not a file one under jsdom).
const MARQUE = join(process.cwd(), 'packages/ui/src/marque');
const KINDS: Record<string, (bytes: Buffer) => boolean> = {
  png: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ico: (bytes) => bytes.readUInt32LE(0) === 0x00010000,
};

describe('the icons of the portals (07/12/2026)', () => {
  it('are the files of the emblem on night blue, each one of its kind, without SVG', () => {
    expect(ICONS.some((file) => file.endsWith('.svg'))).toBe(false);
    for (const file of ICONS) expect(KINDS[file.split('.').pop() ?? '']?.(readFileSync(join(MARQUE, file))), file).toBe(true);
  });

  it('are linked from each page and from the manifest under the names the plugin serves, with their version', () => {
    const tags = (siteIcons('Legarec · Espace').transformIndexHtml as unknown as () => HtmlTagDescriptor[])();
    const linked = tags.flatMap((tag) => (typeof tag.attrs?.href === 'string' ? [tag.attrs.href] : []));
    const listed = (JSON.parse(manifest('Legarec · Espace', 'Legarec')) as { icons: { src: string }[] }).icons.map((icon) => icon.src);
    const served = new Set<string>([...ICONS, 'site.webmanifest']);
    expect(linked).toHaveLength(3);
    for (const href of [...linked, ...listed]) {
      expect(href).toMatch(/^\/[a-z0-9.-]+\?v=3$/u);
      expect(served.has(href.slice(1, href.indexOf('?')))).toBe(true);
    }
  });
});
