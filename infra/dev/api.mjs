#!/usr/bin/env node
// Starts the API and the worker for development: services, migrations, build on change, restart.
// With `account`, runs the command of the accounts instead: `pnpm --filter @legarec/api account lien cl@legarec.fr`.
// No `.env` is read (07/12/2026): the test keys of the firm are typed in Paramètres techniques › Secrets et clés of the
// development space, the modes of the services in Paramètres techniques; DEV_RECIPIENTS may come from the shell.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCUMENTS, MAILS, start, values } from './services.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const API = join(ROOT, 'apps', 'api');

await start();
const services = values();
const pick = (source, names) => Object.fromEntries(names.filter((name) => source[name] !== undefined).map((name) => [name, source[name]]));
const COMMON = ['VALKEY_URL', 'VAULT_MASTER_KEY', 'SESSION_SIGNING_KEY'];
/** Each program receives what it needs, and a single account of PostgreSQL: its own. */
const NEEDS = {
  migrate: ['MIGRATION_DATABASE_URL'],
  main: [...COMMON, 'DATABASE_URL'],
  worker: [...COMMON, 'JOBS_DATABASE_URL'],
  account: [...COMMON, 'JOBS_DATABASE_URL'],
  purge: [...COMMON, 'JOBS_DATABASE_URL'],
};
const envOf = (name) => ({
  ...pick(process.env, ['PATH', 'HOME', 'LANG', 'TZ', 'LOG_LEVEL', 'STAFF_PORTAL_URL', 'PARTNER_PORTAL_URL', 'DEBTOR_PORTAL_URL']),
  NODE_ENV: 'development',
  // The public site, served from the folder apps/site (its CLAUDE.md).
  ...(name === 'main' ? { SITE_URL: process.env.SITE_URL ?? 'http://localhost:8000' } : {}),
  PORT: process.env.PORT ?? '3000',
  // The addresses of the firm a test key of Resend may also write to (worker only); the services of this machine always win.
  ...(name === 'worker' ? pick(process.env, ['DEV_RECIPIENTS']) : {}),
  ...(name === 'worker' ? { DEV_MAIL_DIR: MAILS } : {}),
  ...(name === 'main' || name === 'worker' ? { DOCUMENTS_DIR: DOCUMENTS } : {}),
  ...pick(services, NEEDS[name]),
});
const run = (name, ...args) => spawn(process.execPath, ['--enable-source-maps', `dist/${name}.js`, ...args], { cwd: API, env: envOf(name), stdio: 'inherit' });
/** Already over, or to come. */
const wait = (child) =>
  new Promise((resolve) => (child.exitCode === null && child.signalCode === null ? child.once('exit', resolve) : resolve(child.exitCode)));

if (process.argv[2] === 'account') process.exit(await wait(run('account', ...process.argv.slice(3))));
if (process.argv[2] === 'purge') process.exit(await wait(run('purge')));

const { build } = await import(createRequire(join(API, 'package.json')).resolve('vite'));

let children = [];
async function restart() {
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(children.map(wait));
  children = [];
  if ((await wait(run('migrate'))) !== 0) return;
  children = ['main', 'worker'].map(run);
}
const watcher = await build({ root: API, configFile: join(API, 'vite.config.ts'), logLevel: 'warn', build: { watch: {} } });
watcher.on('event', (event) => {
  if (event.code === 'END') void restart();
  if (event.code === 'ERROR') console.error(event.error.message);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const child of children) child.kill('SIGTERM');
    void watcher.close().then(() => process.exit(0));
  });
}
