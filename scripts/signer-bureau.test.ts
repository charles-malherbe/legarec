import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
// @ts-expect-error a script without types, run by Node on the computer of the firm
import { filesOf, manifest } from './signer-bureau.mjs';

test('each system finds its own signed file', () => {
  const names = [...new Set(Object.values(filesOf('1.0.2') as Record<string, string>))];
  const { version, platforms } = manifest('1.0.2', '2026-12-25T10:00:00.000Z', Object.fromEntries(names.map((name) => [name, `signature of ${name}`])));
  expect(version).toBe('1.0.2');
  expect(platforms['windows-aarch64']).toEqual({
    signature: 'signature of Legarec_1.0.2_arm64-setup.exe',
    url: 'https://github.com/charles-malherbe/legarec/releases/download/bureau-v1.0.2/Legarec_1.0.2_arm64-setup.exe',
  });
  expect(platforms['darwin-x86_64']).toEqual(platforms['darwin-aarch64']);
});

test('a version is never published half signed', () => {
  expect(() => manifest('1.0.2', '', { 'Legarec_1.0.2_x64-setup.exe': 'a' })).toThrow('Signature absente');
});

test('the signature names its version, and the application asks for it', () => {
  expect(readFileSync('scripts/signer-bureau.mjs', 'utf8')).toContain("'--app-version', version");
  const { plugins } = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8'));
  expect(plugins.updater.requireSignedVersion).toBe(true);
});

test('the key kept in this public repository is the public half, or nothing', () => {
  const key = readFileSync(new URL('../apps/desktop/src-tauri/update-key.pub', import.meta.url), 'utf8').trim();
  if (!key) return;
  const [comment, value] = Buffer.from(key, 'base64').toString('utf8').split('\n');
  expect(comment).toMatch(/^untrusted comment: minisign public key/);
  const bytes = Buffer.from(value ?? '', 'base64');
  expect([bytes.length, bytes.subarray(0, 2).toString()]).toEqual([42, 'Ed']);
});
