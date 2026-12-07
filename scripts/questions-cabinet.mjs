// The page « Questions du cabinet » (proposal 26): every open question of QUESTIONS.md, with the option the application
// applies until the firm answers. The page is published as a claude.ai artifact: the firm keeps the default option or
// answers, each answer is kept by the page, and Claude Code carries it into DECISIONS.md (CLAUDE.md, « Méthode »).
//
//   node scripts/questions-cabinet.mjs <page.html> [QUESTIONS.md]
//
// The questions are written into the page; the answers stay with the artifact, keyed by number, across republishes.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [output, source = 'QUESTIONS.md'] = process.argv.slice(2);
if (!output) {
  console.error('Usage : node scripts/questions-cabinet.mjs <page.html> [QUESTIONS.md]');
  process.exit(1);
}

/** The status cell names who acts and how; the page groups the questions by it. */
const GROUPS = [
  ['trancher', /^À trancher/u],
  ['confirmer', /^À confirmer/u],
  ['valider', /^À valider/u],
  ['renseigner', /^À renseigner/u],
  ['ouverte', /^Ouverte/u],
];

const questions = [];
for (const line of readFileSync(source, 'utf8').split('\n')) {
  if (!/^\| *\d+ *\|/u.test(line)) continue;
  const cells = line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  if (cells.length !== 4) throw new Error(`QUESTIONS.md : ligne mal formée (${cells.length} cases) : ${line.slice(0, 60)}`);
  const [number, question, standing, status] = cells;
  const group = GROUPS.find(([, pattern]) => pattern.test(status))?.[0] ?? 'autre';
  // An answer given to an older wording of the question is shown as such.
  const rev = createHash('sha256').update(`${question}\n${standing}`).digest('hex').slice(0, 12);
  questions.push({ number: Number(number), question, standing, status, group, rev });
}
if (new Set(questions.map((q) => q.number)).size !== questions.length) throw new Error('QUESTIONS.md : numéro en double');
questions.sort((a, b) => a.number - b.number);

const template = readFileSync(new URL('./questions-cabinet.html', import.meta.url), 'utf8');
const day = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
// JSON inside <script>: every < is written as the JSON escape of its code (u003c), so no text of a question can close the script.
const data = JSON.stringify({ day, questions }).replaceAll('<', '\\u003c');
const slot = /\/\*DATA\*\/\s*null/u;
if (!slot.test(template)) throw new Error('questions-cabinet.html : emplacement des données absent');
writeFileSync(
  output,
  template.replace(slot, () => data),
);
console.log(`${questions.length} questions écrites dans ${output}`);
