import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_CLAIM_AGES,
  CONTACT_COMPANY_MAX,
  CONTACT_DEBTOR_KINDS,
  CONTACT_MESSAGE_MAX,
  CONTACT_REASONS,
  EMAIL_MAX,
  NAME_MAX,
  NUMBER_MAX,
} from '../packages/contracts/src/index';

/** apps/site: the page is plain HTML, without a build: what it repeats of the contracts is compared here. */
const page = readFileSync(fileURLToPath(new URL('../apps/site/index.html', import.meta.url)), 'utf8');
const optionsOf = (id: string) => {
  const list = new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`, 'u').exec(page)?.[1] ?? '';
  return Object.fromEntries([...list.matchAll(/<option value="([A-Z0-9_]+)">([^<]+)<\/option>/gu)].map(([, code, label]) => [code, label]));
};

describe('the page of www.legarec.fr', () => {
  it.each([
    ['anciennete', CONTACT_CLAIM_AGES],
    ['debiteur', CONTACT_DEBTOR_KINDS],
    ['motif', CONTACT_REASONS],
  ])('offers the choices of the contract: %s', (id, labels) => {
    expect(optionsOf(id)).toEqual(labels);
  });
  it.each([
    ['nom', NAME_MAX],
    ['societe', CONTACT_COMPANY_MAX],
    ['email', EMAIL_MAX],
    ['phone', NUMBER_MAX],
    ['ref', NAME_MAX],
    ['msg', CONTACT_MESSAGE_MAX],
  ])('stops the typing at the ceiling of the contract: %s', (id, max) => {
    expect(page).toMatch(new RegExp(`id="${id}"[^>]*maxlength="${max}"`, 'u'));
  });
  it('holds no key', () => {
    expect(page).not.toMatch(/\bre_[A-Za-z0-9]{8,}|Bearer |api[_-]?key/iu);
  });

  it('announces no payment by card, and asks nothing of a third party (26/12/2026)', () => {
    expect(page).not.toMatch(/carte bancaire|googleapis|gstatic/iu);
    expect(page).not.toMatch(/Modèle à adapter/u);
  });

  it('holds every file it names: images, fonts, and what the search engines read', () => {
    const named = [...page.matchAll(/(?:src|href)="([\w/.-]+\.(?:png|woff2?))"|url\(([\w/.-]+)\)/gu)].map((match) => match[1] ?? match[2]!);
    expect(named).toContain('polices/roboto-latin-wght-normal.woff2');
    for (const file of [...named, 'partage.png', 'robots.txt', 'sitemap.xml'])
      expect(existsSync(new URL(`../apps/site/${file}`, import.meta.url)), file).toBe(true);
  });

  it('runs with the scripts Caddy allows, by their fingerprints: after a change, copy these in infra/caddy/Caddyfile', () => {
    const fingerprints = [...page.matchAll(/<script>(.*?)<\/script>/gsu)].map(
      ([, script]) => `'sha256-${createHash('sha256').update(script!).digest('base64')}'`,
    );
    const caddy = readFileSync(fileURLToPath(new URL('../infra/caddy/Caddyfile', import.meta.url)), 'utf8');
    expect(/script-src ('sha256-[^;]+);/u.exec(caddy)?.[1]).toBe(fingerprints.join(' '));
    expect(page).not.toMatch(/\son\w+="|<script [^>]*>/u);
  });
});
