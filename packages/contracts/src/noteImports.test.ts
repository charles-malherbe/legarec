import { describe, expect, it } from 'vitest';
import { dayOfFile, isDay, readNotes } from './noteImports';

describe('the notes of a file', () => {
  it('reads its columns by their names, its days, and leaves what is not « Proposé »', () => {
    const file =
      '\uFEFFÉtat;Date de la note;Numéro de facture;Note visible du créancier\r\nProposé;03/02/2026;F-1;"Règlement promis ; à suivre"\r\nÀ vérifier;04/02/2026;F-2;Autre\r\n;;;\r\n';
    expect(readNotes(file)).toEqual({ lines: [{ line: 2, invoice: 'F-1', on: '2026-02-03', text: 'Règlement promis ; à suivre' }], left: 1, error: null });
  });
  it('says what is missing', () => {
    expect(readNotes('Client;Montant\r\nA;1\r\n').error).toMatch(/^Le fichier doit avoir les colonnes/u);
    expect(readNotes('Facture;Date;Note\r\n').error).toBe('Le fichier ne contient aucune note à importer.');
  });
  it('knows the days of the calendar', () => {
    expect(dayOfFile('3/2/2026')).toBe('2026-02-03');
    expect([isDay('2026-02-28'), isDay('2026-02-30'), isDay('hier')]).toEqual([true, false, false]);
  });
});
