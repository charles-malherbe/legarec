// Measures the demonstration on the emulator, beside the one built before the change when there is one: turn by turn, on the
// same machine, so that its own slowness weighs on both. The figures compare two versions; they say nothing of a real phone.
// Usage: node infra/ci/android-mesures.mjs <application.apk> [<the one before.apk>]
import { appendFileSync } from 'node:fs';
import { adb, look, see, shell, tap, wait } from './android-ecran.mjs';

const app = 'fr.legarec.espace.demo';
const ROUNDS = 5;
const TICK_MS = 10;
const versions = { nouvelle: process.argv[2], ...(process.argv[3] ? { avant: process.argv[3] } : {}) };

/** Milliseconds of processor spent since the start: by the whole application, and by the thread of its code alone. */
function spent() {
  const pid = shell('pidof', app).trim();
  const lines = shell(`cat /proc/${pid}/task/*/stat`).trim().split('\n');
  const threads = lines.map((line) => {
    const after = line.slice(line.lastIndexOf(')') + 2).split(' ');
    return { name: line.slice(line.indexOf('(') + 1, line.lastIndexOf(')')), ms: (Number(after[11]) + Number(after[12])) * TICK_MS };
  });
  const code = threads.filter(({ name }) => /^mqt_.*js/u.test(name));
  if (!code.length) throw new Error(`No thread for the code: ${threads.map(({ name }) => name).join(', ')}`);
  const sum = (list) => list.reduce((total, { ms }) => total + ms, 0);
  return { all: sum(threads), code: sum(code) };
}
/** From the first picture drawn after a touch to the last one: the screen no longer changes. */
function settled() {
  const rows = shell('dumpsys', 'gfxinfo', app, 'framestats')
    .split('\n')
    .map((line) => line.split(','));
  const head = rows.find((row) => row.includes('IntendedVsync'));
  const [from, to] = [head.indexOf('IntendedVsync'), head.indexOf('FrameCompleted')];
  const frames = rows.filter((row) => row.length === head.length && /^\d+$/u.test(row[from])).map((row) => [Number(row[from]), Number(row[to])]);
  if (!frames.length) throw new Error('Nothing was drawn.');
  return (Math.max(...frames.map(([, end]) => end)) - Math.min(...frames.map(([start]) => start))) / 1e6;
}
const drawn = (percent) => Number(new RegExp(`${percent}th percentile: (\\d+)ms`, 'u').exec(shell('dumpsys', 'gfxinfo', app))?.[1]);
const reset = () => shell('dumpsys', 'gfxinfo', app, 'reset');
const fling = (from, to) => shell('input', 'swipe', '500', String(from), '500', String(to), '120');

/**
 * The home page once its figures are read. The same trial runs on the build before: « Priorités » is at the top since the
 * redesign of 27/12/2026, where « Encours » was.
 */
async function either(...wanted) {
  for (let tries = 0; tries < 36; tries += 1) {
    if (look().some(({ text }) => wanted.some((one) => text.includes(one)))) return;
    await wait(700);
  }
  throw new Error(`None of « ${wanted.join(' », « ')} » is on the screen.`);
}

async function measure(apk) {
  adb('install', '-r', apk);
  shell('am', 'force-stop', app);
  const taken = {};
  const during = async (name, action) => {
    const before = spent();
    await action();
    const after = spent();
    taken[`${name} : code (ms)`] = after.code - before.code;
    taken[`${name} : processeur (ms)`] = after.all - before.all;
  };
  taken['Ouverture (ms)'] = Number(/TotalTime: (\d+)/u.exec(shell('am', 'start', '-W', '-n', `${app}/${app}.MainActivity`))[1]);
  await tap('Responsable du recouvrement');
  await either('Priorités', 'Encours');
  await tap('Débiteurs');
  const line = await see('Bâtiplus SAS');
  await wait(1500);

  reset();
  await during('Liste parcourue', async () => {
    for (let times = 0; times < 6; times += 1) fling(1800, 600);
    for (let times = 0; times < 7; times += 1) fling(700, 1900);
    await wait(1500);
  });
  taken['Liste parcourue : image, 90 % sous (ms)'] = drawn(90);

  await tap('Débiteur, SIRET');
  await during('Recherche tapée', async () => {
    shell('input', 'text', 'batiplus');
    await wait(2000);
  });
  await tap('Effacer la recherche');
  shell('input', 'keyevent', '4');
  await see('Bâtiplus SAS');
  await wait(1500);

  reset();
  await during('Fiche ouverte', async () => {
    shell('input', 'tap', String(Math.round(line.x)), String(Math.round(line.y)));
    await wait(3000);
  });
  taken['Fiche ouverte : écran complet (ms)'] = settled();
  await see('Appeler le');
  return taken;
}

const all = Object.fromEntries(Object.keys(versions).map((name) => [name, []]));
for (let round = 0; round < ROUNDS; round += 1) {
  // The first of a round is not always the same one.
  const order = round % 2 ? Object.entries(versions).reverse() : Object.entries(versions);
  for (const [name, apk] of order) {
    const taken = await measure(apk);
    all[name].push(taken);
    console.log(`${name} ${round + 1} ${JSON.stringify(taken)}`);
  }
}
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const spread = (values) => `${Math.round(median(values))} (${Math.round(Math.min(...values))} à ${Math.round(Math.max(...values))})`;
const names = Object.keys(versions).toReversed();
const table = [
  `| Médiane de ${ROUNDS} (du plus petit au plus grand) | ${names.join(' | ')} |`,
  `|---|${names.map(() => '---|').join('')}`,
  ...Object.keys(all.nouvelle[0]).map((what) => `| ${what} | ${names.map((name) => spread(all[name].map((taken) => taken[what]))).join(' | ')} |`),
].join('\n');
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
