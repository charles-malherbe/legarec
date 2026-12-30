import { expect, it } from 'vitest';
import { firmSignatureHtml, firmSignatureText, signatureLines } from './signature';

const who = {
  name: 'Camille LAURENT',
  jobTitle: 'Gestionnaire',
  phone: '01 87 88 02 98',
  phoneHref: '+33187880298',
  extension: '101',
  email: 'cl@legarec.fr',
  address: '42 rue Monge, 75005 Paris',
};

it('says who writes, with links for the phone and the address, and shows neither picture nor site', () => {
  const html = firmSignatureHtml(who);
  for (const part of [
    /Tél\. <a href="tel:\+33187880298,101"[^>]*>01 87 88 02 98, poste 101<\/a>/u,
    /<a href="mailto:cl@legarec\.fr"/u,
    /42 rue Monge, 75005 Paris/u,
  ])
    expect(html).toMatch(part);
  expect(html).not.toMatch(/<img|www/u);
});

it('says only what is known, and nothing typed becomes a tag', () => {
  expect(firmSignatureText({ name: 'Camille LAURENT', email: 'cl@legarec.fr' })).toMatch(/^Camille LAURENT\ncl@legarec\.fr\n\nCe message est confidentiel\./u);
  expect(firmSignatureText(who)).toContain('Tél. 01 87 88 02 98, poste 101\ncl@legarec.fr\n42 rue Monge');
  expect(firmSignatureHtml({ name: '<script>', email: 'cl@legarec.fr', extension: '1' })).not.toMatch(/<script|Tél|poste/u);
});

it('keeps the name and the job together, then leaves some air before the contact details, the same height each (27/12/2026)', () => {
  const colours = { name: '#002B74', jobTitle: '#5D7087', text: '#16233B' };
  const cells = (html: string) =>
    [...html.matchAll(/padding:(\d+)px 0 0 0;[^"]*?font-size:(\d+)px;line-height:(\d+)px/gu)].map((cell) => cell.slice(1).join(' '));
  expect(cells(signatureLines({ name: 'Camille LAURENT', jobTitle: 'Gestionnaire', contact: ['Tél.', undefined, 'e-mail', ''], colours }))).toEqual([
    '0 16 20',
    '0 13 18',
    '8 13 18',
    '0 13 18',
  ]);
  // Nobody named above: no empty space at the top.
  expect(cells(signatureLines({ name: '', contact: ['e-mail'], colours }))).toEqual(['0 13 18']);
  // The last cell is the notice, under the signature.
  expect(cells(firmSignatureHtml(who)).slice(0, -1)).toEqual(['0 16 20', '0 13 18', '8 13 18', '0 13 18', '0 13 18']);
});
