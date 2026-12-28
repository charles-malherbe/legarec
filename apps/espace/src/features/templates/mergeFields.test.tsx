import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeFieldsText, WRITTEN_FIELDS } from './mergeFieldsText';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';

mockApi();
let saved: { name: string; type: string; text: Promise<string> }[] = [];
beforeEach(() => {
  saved = [];
  let blob: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => ((blob = value as Blob), 'blob:champs'));
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, type: blob!.type, text: blob!.text() });
  });
});
afterEach(() => vi.restoreAllMocks());

describe('Champs de fusion as a text file (14/12/2026)', () => {
  it('holds every field the firm writes and how a template is written, one per paragraph, with Windows line ends', () => {
    const text = mergeFieldsText();
    expect(text.startsWith('Legarec · Champs de fusion des modèles\r\n')).toBe(true);
    for (const field of WRITTEN_FIELDS) expect(text).toContain(`\r\n{{${field.code}}}\r\n    ${field.label}\r\n`);
    // No condition, no loop, no block since the end of Handlebars (15/12/2026); a list is printed by Legarec.
    expect(text).toContain('== Écriture des modèles ==');
    expect(text).not.toMatch(/\{\{[#>/]/u);
    expect(text).not.toContain('{{lignes}}');
    expect(text.replace(/\r\n/gu, '')).not.toContain('\n');
  });

  it('is downloaded whole from the page, which has no search field of its own (28/12/2026)', async () => {
    openAs('cl', '/parametres/champs-de-fusion');
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger la liste (.txt)' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(saved.map(({ name, type }) => ({ name, type }))).toEqual([{ name: 'champs-de-fusion.txt', type: 'text/plain;charset=utf-8' }]);
    const text = await saved[0]!.text;
    expect(text).toContain('{{debiteur.raison_sociale}}');
    expect(text).toContain('{{creance.principal}}');
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
