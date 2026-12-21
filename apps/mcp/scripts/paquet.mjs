// Builds the server, then writes dist/legarec.mcpb: the Claude Desktop extension (MCPB), a zip holding manifest.json,
// a package.json that marks the server as an ES module, and server/index.js, the bundled server that runs alone.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));

if (manifest.version !== pkg.version) {
  console.error(`Versions différentes : manifest.json ${manifest.version}, package.json ${pkg.version}. Alignez-les.`);
  process.exit(1);
}

// Extra arguments go to `vite build` (for example `--config` of another configuration).
execFileSync('pnpm', ['exec', 'vite', 'build', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });

const stage = join(root, 'dist', 'mcpb');
const output = join(root, 'dist', 'legarec.mcpb');
rmSync(stage, { recursive: true, force: true });
rmSync(output, { force: true });
mkdirSync(join(stage, 'server'), { recursive: true });
copyFileSync(join(root, 'manifest.json'), join(stage, 'manifest.json'));
copyFileSync(join(root, 'dist', 'server.js'), join(stage, 'server', 'index.js'));
writeFileSync(join(stage, 'package.json'), `${JSON.stringify({ name: 'legarec', version: pkg.version, private: true, type: 'module' }, null, 2)}\n`);

// -X: no owner nor extra attributes of this machine in the archive.
execFileSync('zip', ['-q', '-X', '-r', output, 'manifest.json', 'package.json', 'server'], { cwd: stage, stdio: 'inherit' });
rmSync(stage, { recursive: true, force: true });
console.log(`Paquet écrit : dist/legarec.mcpb (${Math.round(statSync(output).size / 1024)} Kio)`);
