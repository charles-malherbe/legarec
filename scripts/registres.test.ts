import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A register of the kit, from the root of the repository, where the tests run. */
const lines = (file: string) => readFileSync(join(process.cwd(), file), 'utf8').split('\n');
/** The cells of a row of a table, an escaped `\|` staying inside its cell. */
const cells = (row: string) =>
  row
    .replace(/^\|/u, '')
    .replace(/\|\s*$/u, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim());
const repeated = (values: readonly string[]) => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

/**
 * DECISIONS.md and QUESTIONS.md are merged by union (`.gitattributes`, 07/12/2026): the rows of both branches are kept.
 * What union cannot see is checked here.
 */
describe('the registers of the kit (07/12/2026)', () => {
  const questions = lines('QUESTIONS.md').filter((line) => /^\|\s*\d+\s*\|/u.test(line));
  const decisions = lines('DECISIONS.md').filter((line) => /^\|\s*\d{2}\/\d{2}\/\d{4}\s*\|/u.test(line));

  it('give each open question its own number: the lot merged last renumbers its own', () => {
    // The register may be empty once every question is answered (07/12/2026): its table must still be there.
    expect(lines('QUESTIONS.md').some((line) => line.startsWith('| # |'))).toBe(true);
    expect(repeated(questions.map((row) => cells(row)[0]!))).toEqual([]);
  });

  it('give each open question its question and the option kept meanwhile', () => {
    const header = lines('QUESTIONS.md').find((line) => line.startsWith('| # |'));
    expect(header).toBeDefined();
    const width = cells(header!).length;
    const broken = questions.filter((row) => {
      const [, question, option] = cells(row);
      return cells(row).length !== width || !question || !option;
    });
    expect(broken.map((row) => cells(row)[0])).toEqual([]);
  });

  it('write each decision once, though both branches brought it', () => {
    expect(decisions.length).toBeGreaterThan(0);
    expect(repeated(decisions).map((row) => row.slice(0, 80))).toEqual([]);
  });
});
