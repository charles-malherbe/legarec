// Walks through the application on the emulator, as a finger would: what is on the screen is read from Android itself
// (uiautomator), and a picture is kept of each step. Usage: node infra/ci/android-parcours.mjs demo|real <directory>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [, , kind, screens] = process.argv;
const app = kind === 'demo' ? 'fr.legarec.espace.demo' : 'fr.legarec.espace';
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const shell = (...args) => adb('shell', ...args).toString();
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const decode = (text) =>
  text
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&');

/** Everything written on the screen, or said by a screen reader, with its place. */
function look() {
  let xml;
  try {
    xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString();
  } catch {
    return [];
  }
  return [...xml.matchAll(/<node [^>]*>/gu)].flatMap(([node]) => {
    const of = (name) => decode(new RegExp(` ${name}="([^"]*)"`, 'u').exec(node)?.[1] ?? '');
    const text = [of('text'), of('content-desc')].filter(Boolean).join(' | ');
    const [x1, y1, x2, y2] = (of('bounds').match(/\d+/gu) ?? []).map(Number);
    return text ? [{ text, x: (x1 + x2) / 2, y: (y1 + y2) / 2 }] : [];
  });
}
async function see(wanted, seconds = 25) {
  const end = Date.now() + seconds * 1000;
  let seen = [];
  while (Date.now() < end) {
    seen = look();
    const found = seen.find(({ text }) => text.includes(wanted));
    if (found) return found;
    await wait(700);
  }
  throw new Error(
    `« ${wanted} » is not on the screen. Seen: ${seen
      .map(({ text }) => text)
      .join(' / ')
      .slice(0, 1500)}`,
  );
}
const tap = async (wanted) => {
  const { x, y } = await see(wanted);
  shell('input', 'tap', String(Math.round(x)), String(Math.round(y)));
  await wait(600);
};
/** An entry of the menu, wherever it was scrolled: from the top, then down a little at a time. */
const choose = async (wanted) => {
  shell('input', 'swipe', '500', '600', '500', '1900');
  await see('Recouvrement');
  for (let tries = 0; tries < 6 && !look().some(({ text }) => text.includes(wanted)); tries += 1) {
    shell('input', 'swipe', '500', '1500', '500', '1000', '400');
    await wait(800);
  }
  await tap(wanted);
};
const type = (text) => shell('input', 'text', text);
const back = () => shell('input', 'keyevent', '4');
const picture = (name) => writeFileSync(`${screens}/${kind}-${name}.png`, adb('exec-out', 'screencap', '-p'));
const start = () => shell('am', 'start', '-W', '-n', `${app}/${kind === 'demo' ? 'fr.legarec.espace.demo' : 'fr.legarec.espace'}.MainActivity`);

const STEPS = {
  demo: [
    [
      'connexion',
      async () => {
        start();
        await see('Démonstration', 60);
      },
    ],
    [
      'accueil',
      async () => {
        await tap('Responsable du recouvrement');
        await see('Bonjour Camille');
        await see('Encours');
      },
    ],
    [
      'recherche',
      async () => {
        await tap('Rechercher un débiteur');
        await see('Que cherchez-vous');
        type('batiplus');
        await see('SIRET 512');
      },
    ],
    [
      'fiche',
      async () => {
        await tap('SIRET 512');
        await see('Reste à payer');
        await see('Appeler le');
      },
    ],
    [
      'factures',
      async () => {
        await tap('Factures ·');
        await see('Émise le');
      },
    ],
    [
      'echanges',
      async () => {
        await tap('Échanges ·');
        await see('E-mail');
      },
    ],
    [
      'note',
      async () => {
        shell('input', 'swipe', '500', '600', '500', '1900');
        await tap('Autres actions');
        await see('Envoyer une relance');
        await tap('Ajouter une note');
        await see('Visible aussi du créancier');
        type('Rappeler%slundi');
        back();
        await tap('Ajouter la note');
        await see('Note ajoutée');
      },
    ],
    [
      'paiement',
      async () => {
        await tap('Enregistrer un paiement');
        await see('Moyen de paiement');
      },
    ],
    [
      'echeancier',
      async () => {
        back();
        await tap('Autres actions');
        await tap('Proposer un échéancier');
        await see('Solde à étaler');
      },
    ],
    [
      'enrichissement',
      async () => {
        back();
        await see('Autres actions');
        back();
        await see('SIRET 512');
        back();
        await see('Bonjour Camille');
        // In no menu, as on the web portal: found by its name.
        await tap('Rechercher un débiteur');
        type('enrichissement');
        await tap('Enrichissement');
        await see('Compléter un fichier');
      },
    ],
    [
      'debiteurs',
      async () => {
        back();
        await see('Pages');
        back();
        await see('Bonjour Camille');
        await tap('Débiteurs');
        await see('encours du portefeuille');
      },
    ],
    [
      'creanciers',
      async () => {
        await tap('Créanciers');
        await see('Matériaux Delta');
      },
    ],
    [
      'creancier',
      async () => {
        await tap('Matériaux Delta');
        await see('Portefeuille');
        await tap('Reversements');
        await see('Prochain reversement');
      },
    ],
    [
      'relances',
      async () => {
        back();
        await tap('Menu');
        await see('Recouvrement');
        picture('menu');
        await tap('Relances');
        await see('Planifier une relance');
      },
    ],
    [
      'appels',
      async () => {
        back();
        await see('Recouvrement');
        await tap('Appels');
        await see('Objectif du jour');
      },
    ],
    [
      'contentieux',
      async () => {
        back();
        await see('Recouvrement');
        await tap('Contentieux');
        await see('Montant en contentieux');
      },
    ],
    [
      'e-mails',
      async () => {
        back();
        await see('Recouvrement');
        await tap('E-mails');
        await see('Relever');
      },
    ],
    [
      'sms',
      async () => {
        back();
        await see('Recouvrement');
        await tap('Conversations SMS');
        await see('Taux de réponse');
      },
    ],
    [
      'documents',
      async () => {
        back();
        await see('Recouvrement');
        await tap('Tous les documents');
        await see('Filtres');
      },
    ],
    [
      'courrier',
      async () => {
        back();
        await see('Recouvrement');
        shell('input', 'swipe', '500', '1700', '500', '500');
        await tap('Courrier');
        await see('Destinataire');
      },
    ],
    [
      'rapports',
      async () => {
        back();
        await choose('Rapports');
        await see('Performances');
      },
    ],
    [
      'equipe',
      async () => {
        await tap('Activité de l’équipe');
        await see('7 jours');
      },
    ],
    [
      'facturation',
      async () => {
        back();
        // Seen by the manager of the demonstration, who holds the delegation of the Director.
        await choose('Facturation');
        await see('Pour le compte du Directeur');
        await see('Période précédente');
      },
    ],
    [
      'tresorerie',
      async () => {
        back();
        await choose('Trésorerie');
        await see('À verser aux créanciers');
      },
    ],
    [
      'banque',
      async () => {
        await tap('Banque ·');
        await see('Connexion à la banque');
      },
    ],
    [
      'compte',
      async () => {
        back();
        shell('input', 'swipe', '500', '500', '500', '1700');
        await tap('Mon compte');
        await see('Activité');
        await tap('Sécurité et connexion');
        await see('Mot de passe');
      },
    ],
    [
      'aide',
      async () => {
        back();
        shell('input', 'swipe', '500', '1700', '500', '500');
        await tap('Aide');
        await see('Comment pouvons-nous vous aider');
        await tap('Mise en demeure');
        await see('Mise en demeure');
      },
    ],
    [
      'parametres',
      async () => {
        back();
        await tap('Paramètres');
        await see('Choisissez un réglage à modifier');
      },
    ],
    [
      'roles',
      async () => {
        await tap('Rechercher : SMS');
        type('permissions');
        await tap('Rôles et permissions');
        await see('Les rôles');
      },
    ],
    [
      'modeles',
      async () => {
        back();
        await tap('Effacer la recherche');
        await tap('Rechercher : SMS');
        type('modeles');
        await tap('Modèles de documents');
        await see('Ajouter un modèle');
      },
    ],
    [
      'verrou',
      async () => {
        back();
        await see('Choisissez un réglage à modifier');
        back();
        await see('Verrouiller', 3).catch(() => shell('input', 'swipe', '500', '1700', '500', '300'));
        await tap('Verrouiller');
        await see('Votre session est verrouillée');
      },
    ],
    [
      'deverrouille',
      async () => {
        type('2580');
        await see('Bonjour Camille');
        await see('Encours');
      },
    ],
    [
      // As a link of an e-mail does.
      'lien',
      async () => {
        shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'legarec-demo:///relances', app);
        await see('Planifier une relance');
        back();
        await see('Bonjour Camille');
      },
    ],
    [
      'sortie',
      async () => {
        await tap('Menu');
        shell('input', 'swipe', '500', '1700', '500', '300');
        await tap('Se déconnecter');
        await see('Démonstration');
      },
    ],
  ],
  real: [
    // Only the public page is read: nobody signs in, nothing is sent but « who is there? ».
    [
      'connexion',
      async () => {
        start();
        await see('Mot de passe oublié', 60);
      },
    ],
    [
      'champs-vides',
      async () => {
        await tap('Se connecter');
        await see('Saisissez votre mot de passe');
      },
    ],
    [
      'sans-reseau',
      async () => {
        shell('am', 'force-stop', app);
        shell('cmd', 'connectivity', 'airplane-mode', 'enable');
        await wait(5000);
        start();
        await see('Connexion impossible', 60);
      },
    ],
    [
      'reseau-revenu',
      async () => {
        shell('cmd', 'connectivity', 'airplane-mode', 'disable');
        // By itself: nobody presses « Réessayer ».
        await see('Mot de passe oublié', 60);
      },
    ],
  ],
};
let failed = false;
for (const [name, step] of STEPS[kind]) {
  try {
    await step();
    console.log(`ok      ${name}`);
  } catch (error) {
    failed = true;
    console.log(`failed  ${name}: ${error.message}`);
  }
  await wait(500);
  picture(name);
  // What follows starts from here.
  if (failed) break;
}
process.exit(failed ? 1 : 0);
