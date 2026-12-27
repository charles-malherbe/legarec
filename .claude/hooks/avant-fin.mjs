// Avant de rendre la main : lance `pnpm verifier` (types + lint + tests).
// En cas d'échec, Claude Code reçoit le rapport et continue pour corriger (une seule fois, pour éviter une boucle).
// Depuis le 27/12/2026 : dans la copie de travail de la session, avec le Node de `.nvmrc`, derrière le verrou commun
// de la machine (`~/.legarec-tests.lock`), car elle porte aussi la production et plusieurs sessions à la fois.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const LOCK_WAIT_S = 6000;
const LOCK_BUSY = 75;
/** Moins que le `timeout` de `.claude/settings.json` : le contrôle s'arrête lui-même, sans rien laisser tourner. */
const LIMIT_MS = 10_500_000;
const REPORT_LINES = 60;
const FAILURES_MAX = 50;

/** Le contrôle n'a pas pu avoir lieu : l'utilisateur le voit, la tâche n'est pas bloquée. */
const skip = (reason) => {
  process.stdout.write(JSON.stringify({ systemMessage: `« pnpm verifier » n’a pas été lancé en fin de tour : ${reason}` }));
  process.exit(0);
};
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
/** Le dossier .git commun à toutes les copies de travail d'un même dépôt. */
const repository = (cwd) => {
  const dir = git(cwd, 'rev-parse', '--git-common-dir');
  return dir === null ? null : realpathSync(resolve(cwd, dir));
};

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* entrée vide */ }
if (input.stop_hook_active) process.exit(0);

// La copie où la session travaille, si elle est bien une copie de ce dépôt ; sinon le dossier du projet.
const project = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const top = input.cwd && existsSync(input.cwd) ? git(input.cwd, 'rev-parse', '--show-toplevel') : null;
const root = top && repository(top) === repository(project) ? top : project;

const pkgPath = join(root, 'package.json');
if (!existsSync(pkgPath)) process.exit(0);
let pkg = {};
try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')); } catch { process.exit(0); }
if (!pkg.scripts || !pkg.scripts.verifier) process.exit(0);

// Rien n'a changé depuis le dernier commit : inutile de tout relancer.
if (git(root, 'status', '--porcelain') === '') process.exit(0);

// Le Node du projet : celui qui lance ce fichier s'il convient, sinon le plus récent de nvm pour cette version.
const env = { ...process.env, TURBO_CONCURRENCY: '1', VITEST_MAX_WORKERS: '2' };
const nvmrc = join(root, '.nvmrc');
const major = existsSync(nvmrc) ? readFileSync(nvmrc, 'utf8').trim().replace(/^v/, '').split('.')[0] : null;
if (major && process.versions.node.split('.')[0] !== major) {
  const versions = join(process.env.NVM_DIR || join(homedir(), '.nvm'), 'versions', 'node');
  const [newest] = (existsSync(versions) ? readdirSync(versions) : [])
    .filter((name) => name.startsWith(`v${major}.`) && existsSync(join(versions, name, 'bin', 'node')))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  if (!newest) skip(`Node ${major}, demandé par .nvmrc, est introuvable.`);
  env.PATH = join(versions, newest, 'bin') + delimiter + (env.PATH || '');
}

const verifier = ['pnpm', '-s', 'verifier'];
const hasFlock = spawnSync('flock', ['--version']).status === 0;
const [command, ...args] = hasFlock
  ? ['flock', '-w', String(LOCK_WAIT_S), '-E', String(LOCK_BUSY), join(homedir(), '.legarec-tests.lock'), ...verifier]
  : verifier;

// Un groupe à part : arrêté en entier, tests compris, si le délai passe ou si la session s'arrête. Le verrou est alors rendu.
const windows = process.platform === 'win32';
const child = spawn(command, args, { cwd: root, env, shell: windows, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
const keep = (chunk) => { output = (output + chunk).slice(-5_000_000); };
child.stdout.setEncoding('utf8').on('data', keep);
child.stderr.setEncoding('utf8').on('data', keep);
const stop = () => {
  try {
    if (windows) child.kill();
    else process.kill(-child.pid, 'SIGTERM');
  } catch { /* déjà terminé */ }
};
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { stop(); process.exit(1); });
setTimeout(() => { stop(); skip('il durait trop longtemps et a été arrêté.'); }, LIMIT_MS).unref();

child.on('error', () => skip('pnpm est introuvable.'));
child.on('close', (status) => {
  if (status === 0) process.exit(0);
  if (hasFlock && status === LOCK_BUSY) skip('une autre session a gardé le verrou des tests.');
  const lines = output.split('\n');
  // Tous les tests en échec d'abord : la fin du texte n'en montre que les derniers.
  const failures = [...new Set(lines.map((line) => stripVTControlCharacters(line).trim()).filter((line) => line.startsWith('FAIL ')))];
  const list = failures.length ? `${failures.length} en échec :\n${failures.slice(0, FAILURES_MAX).join('\n')}\n\n` : '';
  const report = list + lines.slice(-REPORT_LINES).join('\n');
  process.stderr.write(`« pnpm verifier » échoue dans ${root}. Corrige avant de terminer :\n${report}\n`, () => process.exit(2));
});
