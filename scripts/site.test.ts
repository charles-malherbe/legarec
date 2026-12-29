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
    // The only script with an attribute is the description read by the search engines: data, never run.
    expect(page).not.toMatch(/\son\w+="|<script (?!type="application\/ld\+json">)[^>]*>/u);
  });

  /** The values of the firm written in the page, used until the API answers, or when no script runs. */
  const fallback = Object.fromEntries(
    [.../(\w+):'([^']*)'/gu[Symbol.matchAll](/const SITE=\{(.*?)\};/su.exec(page)?.[1] ?? '')].map(([, key, value]) => [key, value]),
  );

  it('says the same without its scripts: every value of the firm is also written where it shows', () => {
    const shown = [...page.matchAll(/<(\w+)[^>]* data-c="(\w+)"[^>]*>((?:<span class="todo">[^<]*<\/span>|[^<])*)<\/\1>/gu)];
    expect(new Set(shown.map(([, , key]) => key))).toEqual(new Set(Object.keys(fallback)));
    for (const [, , key, text] of shown) expect(text, key).toBe(fallback[key!] || '<span class="todo">À compléter</span>');
  });

  it('describes the firm to the search engines with the same telephone, e-mail and address', () => {
    const described = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/su.exec(page)?.[1] ?? 'null') as {
      telephone: string;
      email: string;
      address: Record<string, string>;
    };
    expect(described.telephone).toBe(fallback.tel!.replace(/\s/gu, '').replace(/^0/u, '+33'));
    expect(described.email).toBe(fallback.mail);
    expect(`${described.address.streetAddress}, ${described.address.postalCode} ${described.address.addressLocality}`).toBe(fallback.adresse);
  });
  // 28/12/2026 (request of the user): the page follows the device, and digits that are no link are not drawn as one.
  it('follows the theme of the device, and draws no link on the RCS number or any other run of digits', () => {
    expect(page).toContain(':root{color-scheme:light dark;');
    expect(page).not.toMatch(/<html[^>]*data-theme/u);
    expect(page).toContain('<meta name="format-detection" content="telephone=no">');
    expect(page).toContain('tcxspan{color:inherit!important;text-decoration:none!important;cursor:inherit!important;pointer-events:none!important}');
    // The telephone of the firm stays a real link.
    expect(page).toContain('<a data-tel href="tel:+33187880298"');
  });
});
