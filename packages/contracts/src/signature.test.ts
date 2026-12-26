import { expect, it } from 'vitest';
import { firmSignatureHtml, firmSignatureText } from './signature';

const who = {
  name: 'Camille LAURENT',
  jobTitle: 'Gestionnaire',
  phone: '01 87 88 02 98',
  phoneHref: '+33187880298',
  extension: '101',
  email: 'cl@legarec.fr',
  address: '42 rue Monge, 75005 Paris',
};

it('opens the site from the emblem, and never writes it out', () => {
  const html = firmSignatureHtml(who);
  for (const part of [
    /<a href="https:\/\/www\.legarec\.fr"[^>]*><img src="https:\/\/media\.legarec\.fr\/marque\/legarec-embleme-couleur\.png"/u,
    /Tél\. <a href="tel:\+33187880298,101"[^>]*>01 87 88 02 98, poste 101<\/a>/u,
    /<a href="mailto:cl@legarec\.fr"/u,
    /42 rue Monge, 75005 Paris/u,
  ])
    expect(html).toMatch(part);
  expect(html.replace(/<[^>]*>/gu, ' ')).not.toContain('www');
  expect(firmSignatureHtml(who, 'cid:logo@legarec')).toContain('src="cid:logo@legarec"');
});

it('says only what is known, and nothing typed becomes a tag', () => {
  expect(firmSignatureText({ name: 'Camille LAURENT', email: 'cl@legarec.fr' })).toMatch(/^Camille LAURENT\ncl@legarec\.fr\n\nCe message est confidentiel\./u);
  expect(firmSignatureText(who)).toContain('Tél. 01 87 88 02 98, poste 101\ncl@legarec.fr\n42 rue Monge');
  expect(firmSignatureHtml({ name: '<script>', email: 'cl@legarec.fr', extension: '1' })).not.toMatch(/<script|Tél|poste/u);
});
