import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HtmlTagDescriptor } from 'vite';
import { describe, expect, it } from 'vitest';
import { FAVICON_SIZES, ICONS, manifest, siteIcons } from './vite-icons';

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
      expect(href).toMatch(/^\/[a-z0-9.-]+\?v=6$/u);
      expect(served.has(href.slice(1, href.indexOf('?')))).toBe(true);
    }
  });

  it('give the favicon of the emblem of the logo (19/12/2026), each of its images a PNG of the size its link says', () => {
    const bytes = readFileSync(join(MARQUE, 'favicon.ico'));
    const count = bytes.readUInt16LE(4);
    const images = Array.from({ length: count }, (_, index) => {
      const entry = 6 + 16 * index;
      const offset = bytes.readUInt32LE(entry + 12);
      return { size: bytes[entry] || 256, png: KINDS.png!(bytes.subarray(offset, offset + 8)) };
    });
    expect(images).toEqual(FAVICON_SIZES.map((size) => ({ size, png: true })));
    const tags = (siteIcons('Legarec · Espace').transformIndexHtml as unknown as () => HtmlTagDescriptor[])();
    expect(tags.find((tag) => tag.attrs?.rel === 'icon')?.attrs?.sizes).toBe('16x16 32x32 48x48');
  });
});
