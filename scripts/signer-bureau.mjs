// Signs a version of the desktop application with the update key of the firm, on the computer that holds this key: never in
// GitHub Actions, never on the server. The files are those of the public release; the password is asked on the keyboard and
// written nowhere. It writes « latest.json », which holds nothing secret: published in the release « bureau », it is what
// every installed application reads. Needs Node only.
//   node signer-bureau.mjs 1.0.2 C:\Legarec\legarec-mises-a-jour.key
/* global fetch */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stdin, stdout } from 'node:process';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'charles-malherbe/legarec';
const CLI = '@tauri-apps/cli@2.13.1';

/** The file each system installs, by the names the application asks for (tauri-plugin-updater). */
export const filesOf = (version) => ({
  'windows-x86_64': `Legarec_${version}_x64-setup.exe`,
  'windows-aarch64': `Legarec_${version}_arm64-setup.exe`,
  'darwin-x86_64': `Legarec_${version}_universal.app.tar.gz`,
  'darwin-aarch64': `Legarec_${version}_universal.app.tar.gz`,
});

export function manifest(version, date, signatures) {
  const platforms = Object.fromEntries(
    Object.entries(filesOf(version)).map(([system, name]) => {
      if (!signatures[name]) throw new Error(`Signature absente : ${name}`);
      return [system, { signature: signatures[name], url: `https://github.com/${REPOSITORY}/releases/download/bureau-v${version}/${name}` }];
    }),
  );
  return { version, pub_date: date, platforms };
}

/** The name comes from `filesOf`, the paths by the environment: nothing typed by someone goes through the shell. */
export function sign(folder, name, version, key, password) {
  const run = spawnSync('npx', ['--yes', CLI, 'signer', 'sign', '--app-version', version, name], {
    cwd: folder,
    shell: process.platform === 'win32',
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password },
    encoding: 'utf8',
  });
  const signature = join(folder, `${name}.sig`);
  if (run.status !== 0 || !existsSync(signature)) throw new Error(`${name} n’a pas pu être signé : mot de passe ou clé à vérifier.\n${run.stderr ?? ''}`);
  return readFileSync(signature, 'utf8').trim();
}

async function download(version, folder) {
  const answer = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/tags/bureau-v${version}`);
  if (!answer.ok) throw new Error(`La version ${version} n’est pas publiée sur GitHub.`);
  const { assets } = await answer.json();
  const names = [...new Set(Object.values(filesOf(version)))];
  for (const name of names) {
    const asset = assets.find((item) => item.name === name);
    if (!asset?.digest) throw new Error(`Fichier absent de la version ${version} : ${name}`);
    console.log(`Téléchargement de ${name}…`);
    const file = await fetch(asset.browser_download_url);
    if (!file.ok) throw new Error(`${name} n’a pas pu être téléchargé.`);
    const content = Buffer.from(await file.arrayBuffer());
    if (`sha256:${createHash('sha256').update(content).digest('hex')}` !== asset.digest) throw new Error(`${name} est abîmé : recommencez.`);
    writeFileSync(join(folder, name), content);
  }
  return names;
}

/** Typed without being shown. */
function askPassword() {
  return new Promise((done, stop) => {
    if (!stdin.isTTY) return stop(new Error('Le mot de passe se tape au clavier : lancez la commande dans un terminal.'));
    stdout.write('Mot de passe de la clé : ');
    let typed = '';
    stdin.setRawMode(true).setEncoding('utf8').resume();
    stdin.on('data', function read(text) {
      for (const char of text) {
        if (char === '\r' || char === '\n' || char === '\u0003') {
          stdin.setRawMode(false).pause().off('data', read);
          stdout.write('\n');
          return char === '\u0003' ? stop(new Error('Arrêté.')) : done(typed);
        }
        typed = char === '\u007f' || char === '\b' ? typed.slice(0, -1) : typed + char;
      }
    });
  });
}

async function main([version, keyPath]) {
  if (!/^\d+\.\d+\.\d+$/u.test(version ?? '') || !keyPath) throw new Error('Usage : node signer-bureau.mjs <version> <fichier de la clé>');
  const key = resolve(keyPath);
  if (!existsSync(key)) throw new Error(`Clé introuvable : ${key}`);
  const password = await askPassword();
  const folder = mkdtempSync(join(tmpdir(), 'legarec-'));
  try {
    const signatures = {};
    for (const name of await download(version, folder)) {
      console.log(`Signature de ${name}…`);
      signatures[name] = sign(folder, name, version, key, password);
    }
    writeFileSync('latest.json', `${JSON.stringify(manifest(version, new Date().toISOString(), signatures), null, 2)}\n`);
    console.log(`Terminé : ${resolve('latest.json')}\nCe fichier ne contient aucun secret : il se publie dans la version « bureau ».`);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
