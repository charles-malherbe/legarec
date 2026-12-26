import { describe, expect, it } from 'vitest';
import type { MailAccount } from '../native/bridge';
import { cardHtml, cardText, messageHtml, NEW_CARD, readsOnWhite, siteUrl } from './card';

/** The head of a PNG of 320 × 100: what its size is read from. */
const LOGO = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x01\x40\0\0\0\x64')}`;
const who = { firstName: 'Camille', lastName: 'LAURENT', address: 'moi@exemple.fr' };
const card = {
  ...NEW_CARD,
  role: 'Trésorière',
  phone: '+33 6 39 98 12 34',
  extension: '12',
  postal: '20 avenue de Segur, 75007 Paris',
  site: 'www.exemple.fr',
};
const words = 'Camille LAURENT\nTrésorière\nTél. 06 39 98 12 34, poste 12\nmoi@exemple.fr\n20 avenue de Segur, 75007 Paris\nwww.exemple.fr';
const account = (more: Partial<MailAccount> = {}): MailAccount => ({
  ...who,
  imap: 'imap.exemple.fr',
  smtp: 'smtp.exemple.fr',
  signature: words,
  signReplies: false,
  card,
  logo: LOGO,
  ...more,
});

describe('the signature with a logo and colours', () => {
  it('says the same in words, with only what was filled in', () => {
    expect(cardText(who, card)).toBe(words);
    expect(cardText(who, NEW_CARD)).toBe('Camille LAURENT\nmoi@exemple.fr');
    expect(cardText(who, { ...NEW_CARD, extension: '12' })).toBe('Camille LAURENT\nPoste 12\nmoi@exemple.fr');
  });

  it('shows the logo at half its size, the colours and the links', () => {
    const html = cardHtml(who, { ...card, main: '#112233', accent: '#AABBCC' }, LOGO);
    for (const part of [
      'width="160" height="50"',
      'color:#112233">Camille LAURENT',
      'border-left:3px solid #AABBCC',
      'Tél. <a href="tel:+33639981234" style="color:#112233;text-decoration:none">06 39 98 12 34</a>, poste 12',
      'href="mailto:moi@exemple.fr"',
      '<div style="">20 avenue de Segur, 75007 Paris</div>',
      'href="https://www.exemple.fr/"',
    ])
      expect(html).toContain(part);
    expect(cardHtml(who, NEW_CARD, null)).not.toContain('<img');
  });

  it('never lets what is typed become a tag, nor a link that is not a page', () => {
    const html = cardHtml({ ...who, lastName: '<img src=x>' }, { ...card, role: '"><script>', site: 'javascript:alert(1)' }, null);
    expect(html).not.toMatch(/<img|<script|javascript/u);
    expect(['www.exemple.fr', 'http://exemple.fr/a', 'javascript:alert(1)', 'exemple', 'a b.fr', 'moi@exemple.fr'].map(siteUrl)).toEqual([
      'https://www.exemple.fr/',
      'http://exemple.fr/a',
      null,
      null,
      null,
      null,
    ]);
  });

  it('is drawn in the message in place of its words, unless they were changed', () => {
    const html = messageHtml(`Bonjour <Paul>,\nà demain.\n\n${words}\n\n> hier`, account())!;
    expect(html).toContain('Bonjour &lt;Paul&gt;,<br>à demain.<br><br><table');
    expect(html).toContain('</table><br><br>&gt; hier');
    expect(html).toContain('src="cid:logo@legarec"');
    expect(html).not.toContain('data:image');
    expect(messageHtml(`Bonjour\n\n${words.replace('poste 12', 'poste 13')}`, account())).toBeNull();
    expect(messageHtml(`Bonjour\n\n${words}`, account({ card: null }))).toBeNull();
  });

  it('knows a colour too light for a text', () => {
    expect(['#002B74', '#767676', '#FCBE03', '#FFFFFF'].map(readsOnWhite)).toEqual([true, true, false, false]);
  });
});
