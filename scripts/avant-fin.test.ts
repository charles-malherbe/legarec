import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

/** The check at the end of a turn of Claude Code, run for real in two working copies of a small repository, with a false pnpm. */
const HOOK = resolve('.claude/hooks/avant-fin.mjs');
const OTHER = Number(process.versions.node.split('.')[0]) + 1;
const LINUX = process.platform === 'linux';
let base: string;
let main: string;
let copy: string;
let home: string;

const git = (cwd: string, ...args: string[]) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], { cwd, encoding: 'utf8' });
  expect(done.status, done.stderr).toBe(0);
};
const program = (path: string, text: string) => {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
};
/** What the false pnpm saw: where, with which first folder of the PATH, and how gently. */
const seen = () =>
  existsSync(join(base, 'seen'))
    ? readFileSync(join(base, 'seen'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split('|'))
    : [];
const pnpm = (end: string) =>
  program(join(base, 'bin', 'pnpm'), `#!/bin/sh\necho "$PWD|$1 $2|$TURBO_CONCURRENCY|$VITEST_MAX_WORKERS|\${PATH%%:*}" >> "${base}/seen"\n${end}\n`);
const start = (input: object) => {
  const child = spawn(process.execPath, [HOOK], {
    cwd: main,
    env: { HOME: home, PATH: `${join(base, 'bin')}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: main },
  });
  const said = { out: '', err: '' };
  child.stdout.on('data', (chunk) => (said.out += String(chunk)));
  child.stderr.on('data', (chunk) => (said.err += String(chunk)));
  child.stdin.end(JSON.stringify(input));
  return { child, done: new Promise<{ status: number | null; out: string; err: string }>((end) => child.on('close', (status) => end({ status, ...said }))) };
};
const run = (input: object) => start(input).done;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'avant-fin-')));
  [main, copy, home] = [join(base, 'main'), join(base, 'copy'), join(base, 'home')];
  for (const dir of [main, home, join(base, 'bin')]) mkdirSync(dir);
  writeFileSync(join(main, 'package.json'), JSON.stringify({ scripts: { verifier: 'x' } }));
  writeFileSync(join(main, '.nvmrc'), `${OTHER - 1}\n`);
  git(main, 'init', '-q');
  git(main, 'add', '.');
  git(main, 'commit', '-q', '-m', 'start');
  git(main, 'worktree', 'add', '-q', copy);
  pnpm('exit 0');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

test.runIf(LINUX)('checks the copy the session works in, not the main folder', async () => {
  writeFileSync(join(main, 'left.txt'), 'x');
  // The copy is clean: what waits in the main folder is not looked at.
  expect((await run({ cwd: copy })).status).toBe(0);
  expect(seen()).toEqual([]);
  mkdirSync(join(copy, 'apps'));
  writeFileSync(join(copy, 'apps', 'new.txt'), 'x');
  expect((await run({ cwd: join(copy, 'apps') })).status).toBe(0);
  expect(seen().map((line) => line.slice(0, 4))).toEqual([[copy, '-s verifier', '1', '2']]);
});

test.runIf(LINUX)('stays in the project when the session is elsewhere', async () => {
  writeFileSync(join(main, 'left.txt'), 'x');
  const elsewhere = join(base, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, 'package.json'), JSON.stringify({ scripts: { verifier: 'x' } }));
  git(elsewhere, 'init', '-q');
  await run({ cwd: elsewhere });
  await run({});
  expect(seen().map(([dir]) => dir)).toEqual([main, main]);
});

test.runIf(LINUX)('gives the report of a failure once', async () => {
  writeFileSync(join(copy, 'new.txt'), 'x');
  // The first failure is far above the end of the text: the list still names it, once.
  pnpm('echo " FAIL  a.test.ts > one"; seq 1 200; echo " FAIL  b.test.ts > two"; echo " FAIL  b.test.ts > two"; exit 1');
  const failed = await run({ cwd: copy });
  expect(failed).toMatchObject({ status: 2, err: expect.stringContaining('2 en échec :\nFAIL  a.test.ts > one\nFAIL  b.test.ts > two\n') });
  expect(failed.err).toContain(copy);
  expect((await run({ cwd: copy, stop_hook_active: true })).status).toBe(0);
  expect(seen()).toHaveLength(1);
});

test.runIf(LINUX)('takes the newest Node of .nvmrc, and says so when there is none', async () => {
  writeFileSync(join(copy, '.nvmrc'), `${OTHER}\n`);
  const without = await run({ cwd: copy });
  expect(without.status).toBe(0);
  expect((JSON.parse(without.out) as { systemMessage: string }).systemMessage).toContain(`Node ${OTHER}`);
  expect(seen()).toEqual([]);
  const versions = join(home, '.nvm', 'versions', 'node');
  for (const name of [`v${OTHER}.9.0`, `v${OTHER}.10.0`]) {
    mkdirSync(join(versions, name, 'bin'), { recursive: true });
    program(join(versions, name, 'bin', 'node'), '#!/bin/sh\n');
  }
  await run({ cwd: copy });
  expect(seen().map((line) => line[4])).toEqual([join(versions, `v${OTHER}.10.0`, 'bin')]);
});

test.runIf(LINUX)('waits for the shared lock, and gives it back when it is stopped', async () => {
  writeFileSync(join(copy, 'new.txt'), 'x');
  const lock = join(home, '.legarec-tests.lock');
  const holder = spawn('flock', [lock, 'sh', '-c', 'echo held; read end'], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise((held) => holder.stdout.once('data', held));
  const waiting = run({ cwd: copy });
  await new Promise((later) => setTimeout(later, 700));
  expect(seen()).toEqual([]);
  holder.stdin.end('\n');
  expect((await waiting).status).toBe(0);
  expect(seen()).toHaveLength(1);

  pnpm('sleep 30 & wait');
  const { child, done } = start({ cwd: copy });
  await expect.poll(() => seen().length, { timeout: 5_000 }).toBe(2);
  expect(spawnSync('flock', ['-n', lock, 'true']).status).toBe(1);
  child.kill('SIGTERM');
  await done;
  await expect.poll(() => spawnSync('flock', ['-n', lock, 'true']).status, { timeout: 5_000 }).toBe(0);
});
