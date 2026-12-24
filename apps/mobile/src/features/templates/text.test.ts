import { describe, expect, it } from 'vitest';
import { renderRecovery, smsText } from '../../demo/documents';
import { changedZones, inserted, nextFileName, wordsOf } from './text';

describe('the words of a page', () => {
  it('keeps the paragraphs and the lines, and nothing of the head, the styles or the scripts', () => {
    const page = `<!doctype html><html><head><title>Titre</title><style>p{color:red}</style></head><body><!-- note --><p>Madame,
      <b>bonjour</b><br/>Ligne deux</p><table><tr><td>Total</td><td>48&#8239;200&nbsp;&euro;</td></tr></table><script>alert(1)</script></body></html>`;
    expect(wordsOf(page)).toBe('Madame, bonjour\nLigne deux\n\nTotal 48\u202f200\u00a0&euro;');
  });
  it('decodes once: an escaped reference stays as it was written', () => {
    expect(wordsOf('<p>&amp;lt; L&#x2019;avis &lt;b&gt;</p>')).toBe('&lt; L’avis <b>');
  });
});

describe('the text written on the phone', () => {
  it('writes a field at the cursor, or in place of the selection', () => {
    expect(inserted('Bonjour ,', { start: 8, end: 8 }, '{{nom}}')).toBe('Bonjour {{nom}},');
    expect(inserted('Bonjour X', { start: 8, end: 9 }, '{{nom}}')).toBe('Bonjour {{nom}}');
  });
  it('names the version that it becomes', () => expect(nextFileName({ fileName: 'relance-v3.txt', version: 3 })).toBe('relance-v4.txt'));
  it('shows the zones changed alone', () => {
    const zones = ['objet', 'corps'].map((name) => ({ name, label: name, max: 100, singleLine: false, text: '' }));
    expect(changedZones(zones, { objet: 'a', corps: 'b' }, { objet: 'a', corps: 'c' }).map((zone) => zone.name)).toEqual(['corps']);
  });
});

it('fills the previews of the demonstration of the phone', () => {
  const values = { 'debiteur.contact': 'Paul & fils' };
  const page = renderRecovery({ zones: { objet: 'Pour {{debiteur.contact}}', corps: 'Bonjour {{debiteur.contact}},\n\nMerci.' }, values });
  expect(page.subject).toBe('Pour Paul & fils');
  expect(wordsOf(page.html)).toBe('Bonjour Paul & fils,\n\nMerci.');
  expect(smsText({ texte: 'Bonjour {{inconnu}}' }, values)).toEqual({ text: 'Bonjour STOP : répondez STOP', missing: ['inconnu'] });
});
