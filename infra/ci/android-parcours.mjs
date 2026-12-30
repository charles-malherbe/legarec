// Walks through the application on the emulator, as a finger would, and keeps a picture of each step. Usage: node infra/ci/android-parcours.mjs demo|real <directory>
import { writeFileSync } from 'node:fs';
import { markOnCards, sameMark } from './android-marque.mjs';
import { adb, look, see, shell, tap, wait } from './android-ecran.mjs';

const [, , kind, screens] = process.argv;
const app = kind === 'demo' ? 'fr.legarec.espace.demo' : 'fr.legarec.espace';
const shows = (...wanted) => {
  const seen = look();
  return wanted.every((words) => seen.some(({ text }) => text.includes(words)));
};
/** Back to the pages of the bar at the bottom, from whatever page is open. */
const tabs = async () => {
  for (let tries = 0; tries < 5 && !shows('Débiteurs', 'Messages', 'Menu'); tries += 1) {
    back();
    await wait(800);
  }
};
/** An entry of the menu, or a tab of the bar, from whatever page is open: back to the menu, to its top, then down a little at a time. */
const choose = async (wanted) => {
  await tabs();
  await tap('Menu');
  // The first card of the menu: one gesture does not always go all the way up.
  for (let tries = 0; tries < 6 && !shows('Mon compte'); tries += 1) {
    shell('input', 'swipe', '500', '600', '500', '1900');
    await wait(800);
  }
  for (let tries = 0; tries < 8 && !shows(wanted); tries += 1) {
    shell('input', 'swipe', '500', '1500', '500', '1000', '400');
    await wait(800);
  }
  await tap(wanted);
};
/** The lines of the list open now, all as high as each other: the first and the last may be cut by the edge of the screen. */
const evenLines = async (name, wanted) => {
  for (let tries = 0; tries === 0 || (wanted && tries < 12 && !shows(wanted)); tries += 1) {
    shell('input', 'swipe', '500', '1700', '500', '800', '500');
    await wait(1500);
  }
  picture(`lignes-${name}`);
  // A line is pressed whole, and read as one: « Bâtiplus SAS, 48 200 €, En retard ».
  // The bar at the bottom reads « Menu, des actions vous attendent », « Relances, 6 relances aujourd’hui »: it is no line.
  const lines = look().filter(({ text, pressed, height }) => pressed && height > 150 && text.includes(', ') && !/^(?:Menu|Relances|Messages), /u.test(text));
  const highest = Math.max(...lines.map(({ height }) => height));
  const uneven = lines.filter(({ height }, index) => highest - height > 2 && index > 0 && index < lines.length - 1);
  if (lines.length < 3 || uneven.length > 0)
    throw new Error(`Uneven lines, ${name}: ${JSON.stringify(lines.map(({ text, height }) => [text.slice(0, 40), height]))}`);
};
/** A choice of a row that slides sideways, pulled until it shows. */
const swipeTo = async (wanted) => {
  for (let tries = 0; tries < 6 && !shows(wanted); tries += 1) {
    const { y } = await see('Profil');
    shell('input', 'swipe', '900', String(Math.round(y)), '300', String(Math.round(y)), '400');
    await wait(800);
  }
  await tap(wanted);
};
/** Scrolls down until it shows well above the bottom of the screen: at the very edge, a finger would touch the bar of the phone. */
const reveal = async (wanted) => {
  for (let tries = 0; tries < 10; tries += 1) {
    if (look().some(({ text, y }) => text.includes(wanted) && y < 2000)) return;
    shell('input', 'swipe', '500', '1500', '500', '900', '400');
    await wait(800);
  }
  await see(wanted);
};
/** The home screen of the phone, on its first page or the next one. */
const home = async (wanted) => {
  for (let tries = 0; tries < 3 && !shows(wanted); tries += 1) {
    shell('input', 'swipe', '900', '1000', '150', '1000', '200');
    await wait(1500);
  }
  await see(wanted);
};
const type = (text) => shell('input', 'text', text);
const back = () => shell('input', 'keyevent', '4');
const picture = (name) => writeFileSync(`${screens}/${kind}-${name}.png`, adb('exec-out', 'screencap', '-p'));
const start = () => shell('am', 'start', '-W', '-n', `${app}/${kind === 'demo' ? 'fr.legarec.espace.demo' : 'fr.legarec.espace'}.MainActivity`);

/** Another application has taken the screen. */
const gone = async () => {
  for (let tries = 0; tries < 20; tries += 1) {
    if (!/mCurrentFocus=.*fr\.legarec/u.test(shell('dumpsys', 'window'))) return;
    await wait(500);
  }
  throw new Error('No other application came in front.');
};

/**
 * Hands over the last picture of the gallery. What Android answers is written down: it says why when nothing arrives.
 * An application that shares gives the right to read the file along with it. `am` gives it only for the address in `-d`,
 * not for the one in the extras, which is the one that the application reads: hence both.
 */
const share = () => {
  const row = shell('content', 'query', '--uri', 'content://media/external/images/media', '--projection', '_id:_display_name');
  const id = /_id=(\d+), _display_name=courrier-recu\.png/u.exec(row)?.[1];
  if (!id) throw new Error(`The picture is not in the gallery: ${row.slice(0, 300)}`);
  const uri = `content://media/external/images/media/${id}`;
  const file = ['-d', uri, '-t', 'image/png', '--eu', 'android.intent.extra.STREAM', uri, '--grant-read-uri-permission'];
  console.log(shell('am', 'start', '-W', '-a', 'android.intent.action.SEND', ...file, app).trim());
};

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
        await see('Priorités');
      },
    ],
    [
      // Allowed beforehand: the question of Android is written in the language of the phone.
      'notifications',
      async () => {
        shell('pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
        await tap('Notifications');
        await see('Être prévenu sur ce téléphone');
        picture('notifications-proposees');
        await tap('Activer les notifications');
        await wait(3000);
        if (shows('Activer les notifications')) throw new Error('Still proposed once turned on.');
        back();
        await see('Bonjour Camille');
        shell('cmd', 'statusbar', 'expand-notifications');
        await see('Les notifications sont activées');
        picture('volet');
        // Touched, it opens the page, and the phone no longer shows it.
        await tap('Les notifications sont activées');
        await see('Aujourd’hui');
        await see('Toutes ·');
        await see('Non lue');
        picture('notifications-ouvertes');
        // One subject alone: « Messages » is written on its choice only, a line says « Message ».
        await tap('Messages ·');
        await wait(1500);
        if (shows('Nordis Logistique')) throw new Error('A payment is still there among the messages.');
        picture('notifications-messages');
        await wait(1500);
        shell('cmd', 'statusbar', 'expand-notifications');
        await wait(2000);
        if (shows('Les notifications sont activées')) throw new Error('Still shown by the phone once read.');
        shell('cmd', 'statusbar', 'collapse');
        await wait(1000);
        back();
        await see('Bonjour Camille');
      },
    ],
    [
      // The demonstration needs no network, but says as the real one that the phone has lost it.
      'hors-connexion',
      async () => {
        shell('cmd', 'connectivity', 'airplane-mode', 'enable');
        await see('Hors connexion', 40);
        picture('hors-connexion-bandeau');
        shell('cmd', 'connectivity', 'airplane-mode', 'disable');
        for (let tries = 0; tries < 40 && shows('Hors connexion'); tries += 1) await wait(1000);
        if (shows('Hors connexion')) throw new Error('Still « Hors connexion » once the network is back.');
        await see('Bonjour Camille');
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
      // Without 3CX, the line of the colleague is offered, never taken in silence.
      'sans-3cx',
      async () => {
        await tap('Appeler le');
        await see('3CX n’est pas installé');
        picture('3cx-absent');
        back();
        await see('Appeler le');
        await wait(1500);
        if (shows('Noter l’appel')) throw new Error('A call given up is not a call to note.');
      },
    ],
    [
      // The dialler opens with the number; back from it, the application offers to write what was said.
      'apres-appel',
      async () => {
        await tap('Appeler le');
        await tap('Utiliser le téléphone');
        await gone();
        start();
        await see('Noter l’appel');
        await see('Ajouter une note');
        picture('noter-appel');
        await tap('Rien à noter');
        await see('Reste à payer');
      },
    ],
    [
      // Once 3CX is there, it receives the number at once, whatever application the phone uses for its calls.
      'avec-3cx',
      async () => {
        adb('install', '/tmp/3cx.apk');
        await tap('Appeler le');
        // The « + » as it is: written %2B, an application that reads the address as a text would dial a wrong number.
        await see('reçu : tel:+33472184590');
        picture('3cx-numero');
        start();
        await see('Noter l’appel');
        await tap('Rien à noter');
        await see('Reste à payer');
      },
    ],
    [
      'factures',
      async () => {
        // Four sections, all on the screen: the amounts, the invoices, the payments and the plan are in one.
        await tap('Argent');
        await reveal('Émise le');
        picture('fiche-argent');
      },
    ],
    [
      'echanges',
      async () => {
        await tap('Fil');
        await see('Échanges ·');
        await see('E-mail');
        picture('fiche-fil');
      },
    ],
    [
      'note',
      async () => {
        // The bar of the case stays at the bottom: nothing to scroll back to.
        await see('Relancer : envoyer une relance');
        await tap('Plus d’actions');
        await see('Envoyer un lien de paiement');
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
        await tap('Paiement : enregistrer');
        await see('Moyen de paiement');
      },
    ],
    [
      'echeancier',
      async () => {
        back();
        await tap('Plus d’actions');
        await tap('Proposer un échéancier');
        await see('Solde à étaler');
      },
    ],
    [
      'enrichissement',
      async () => {
        back();
        await see('Plus d’actions');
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
      // What happened in a case opens it. After the search, which is read before any case was opened: a case opened is
      // listed there. Then back to the top, where the next steps read the page.
      'activite',
      async () => {
        back();
        await see('Pages');
        back();
        await see('Bonjour Camille');
        await reveal('Nordis Logistique a versé');
        picture('accueil-activite');
        await tap('Nordis Logistique a versé');
        await see('Reste à payer');
        back();
        await see('Activité récente');
        for (let tries = 0; tries < 5; tries += 1) {
          shell('input', 'swipe', '500', '900', '500', '1700', '300');
          await wait(700);
        }
        await see('Bonjour Camille');
        await see('Priorités');
      },
    ],
    [
      'debiteurs',
      async () => {
        await tap('Débiteurs');
        await see('encours du portefeuille');
      },
    ],
    [
      // Pulled to the left, a line shows « Appeler »: pulling alone calls nobody. Its case opens, then the dialler.
      'glisser-ligne',
      async () => {
        const { y } = await see('Bâtiplus SAS');
        const at = String(Math.round(y));
        shell('input', 'swipe', '850', at, '450', at, '300');
        await see('Appeler');
        picture('ligne-glissee');
        await tap('Appeler');
        await gone();
        start();
        await see('Noter l’appel');
        await tap('Rien à noter');
        await see('Reste à payer');
        back();
        await see('encours du portefeuille');
        picture('ligne-refermee');
        if (shows('Appeler')) throw new Error('The shortcut is still under the line once closed.');
        // Pulled to the right, the same line shows « Relancer »: its case opens on the window of a reminder, and nothing leaves by itself.
        shell('input', 'swipe', '250', at, '650', at, '300');
        await see('Relancer');
        picture('ligne-glissee-droite');
        await tap('Relancer');
        await see('Nouvelle relance');
        back();
        await see('Reste à payer');
        back();
        await see('encours du portefeuille');
      },
    ],
    [
      // The actions of the list, one line each, with its icon: the window opens, and closes without anything done.
      'actions-liste',
      async () => {
        await tap('Actions sur la liste');
        await see('Exporter en Excel');
        await see('Exporter en CSV');
        // Under another name than the step: the picture taken once a step ends would replace it.
        picture('actions-fenetre');
        back();
        await see('encours du portefeuille');
      },
    ],
    [
      // The title of a window pulled down: a little, it stays; further, it closes.
      'glisser-fenetre',
      async () => {
        await tap('Filtres');
        const { y } = await see('Filtrer les débiteurs');
        const pull = (by) => shell('input', 'swipe', '400', String(Math.round(y)), '400', String(Math.round(y + by)), '600');
        pull(120);
        await wait(1000);
        await see('Filtrer les débiteurs');
        picture('fenetre');
        pull(700);
        await wait(1500);
        if (shows('Filtrer les débiteurs')) throw new Error('The window is still there once pulled down.');
        await see('encours du portefeuille');
      },
    ],
    [
      // Opened far less often than the rest: in the menu, no longer in the bar.
      'creanciers',
      async () => {
        await choose('Créanciers');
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
        await tabs();
        await tap('Menu');
        await see('Recouvrement');
        picture('menu');
        await tap('Relances');
        await see('Planifier une relance');
      },
    ],
    [
      // « Envoyer » opens the window where the reminder really leaves, on its channel: the agenda sends nothing itself.
      'relance-envoi',
      async () => {
        await reveal('Envoyer : Fromagerie Durand');
        picture('relance-carte');
        // One button on the card; the others in a list, which sends nothing either.
        await tap('Autres actions : Fromagerie Durand');
        await see('Marquer comme faite');
        await see('Reporter au lendemain');
        picture('relance-boutons');
        back();
        await tap('Envoyer : Fromagerie Durand');
        await see('Nouvelle relance');
        await see('Par SMS, la relance part');
      },
    ],
    [
      'appels',
      async () => {
        await choose('Appels');
        await see('Objectif du jour');
        await see('Ouvrir 3CX');
      },
    ],
    [
      'contentieux',
      async () => {
        await choose('Contentieux');
        await see('Montant en contentieux');
      },
    ],
    [
      'e-mails',
      async () => {
        // Both boxes on one tab: the shared mailbox first.
        await tabs();
        await tap('Messages');
        await see('Relever');
      },
    ],
    [
      'sms',
      async () => {
        await tap('SMS');
        await see('Taux de réponse');
      },
    ],
    [
      'documents',
      async () => {
        await choose('Tous les documents');
        await see('Filtres');
      },
    ],
    [
      'courrier',
      async () => {
        await choose('Courrier');
        await see('Destinataire');
      },
    ],
    [
      'rapports',
      async () => {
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
        // Seen by the manager of the demonstration, who holds the delegation of the Director.
        await choose('Facturation');
        await see('Pour le compte du Directeur');
        await see('Période précédente');
      },
    ],
    [
      'tresorerie',
      async () => {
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
        await choose('Mon compte');
        await see('Activité');
        await tap('Sécurité et connexion');
        await see('Mot de passe');
      },
    ],
    [
      'coffre',
      async () => {
        // The sections go on to the right.
        const { y } = await see('Sécurité et connexion');
        for (let tries = 0; tries < 4 && !shows('Coffre'); tries += 1) {
          shell('input', 'swipe', '800', String(Math.round(y)), '300', String(Math.round(y)), '400');
          await wait(800);
        }
        await tap('Coffre');
        await tap('Annonces légales');
        await tap('Voir le mot de passe');
        await tap('Copier le mot de passe');
        await see('Mot de passe copié');
        await tap('Afficher le mot de passe');
        await see('exemple-fictif-1');
      },
    ],
    [
      'coffre-generateur',
      async () => {
        back();
        await tap('Ajouter au coffre');
        await tap('Générer un mot de passe');
        await tap('Afficher le mot de passe');
        await see('Masquer le mot de passe');
      },
    ],
    [
      'coffre-ajout',
      async () => {
        await tap('Impôts, Infogreffe');
        type('Essai');
        await tap('Enregistrer');
        await see('Ajouté au coffre');
        await see('Essai');
      },
    ],
    [
      'aide',
      async () => {
        await choose('Aide');
        await see('Comment pouvons-nous vous aider');
        await tap('Mise en demeure');
        await see('Mise en demeure');
      },
    ],
    [
      'parametres',
      async () => {
        await choose('Paramètres');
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
      // Every line of a list as high as the others (request of the user, 26/12/2026).
      'lignes',
      async () => {
        for (const [entry, name] of [
          ['Tous les documents', 'documents'],
          ['Contentieux', 'contentieux'],
          ['Appels', 'appels'],
          ['Messages', 'e-mails'],
        ]) {
          await choose(entry);
          await wait(1500);
          await evenLines(name);
        }
        await tabs();
        await tap('Débiteurs');
        await see('encours du portefeuille');
        await evenLines('debiteurs');
        // Its badge is on no other line.
        await evenLines('entreprise-cessee', 'Entreprise cessée');
        await see('Entreprise cessée');
        await choose('Créanciers');
        await see('Matériaux Delta');
        await evenLines('creanciers');
      },
    ],
    [
      'verrou',
      async () => {
        await choose('Verrouiller');
        await see('Votre session est verrouillée');
      },
    ],
    [
      'deverrouille',
      async () => {
        type('2580');
        await see('Bonjour Camille');
        await see('Priorités');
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
      // As a shortcut of the icon does: Android starts the task again, and the page waits behind the lock.
      'raccourci',
      async () => {
        const known = shell('dumpsys', 'shortcut', app);
        for (const id of ['rechercher', 'relances', 'appels', 'document'])
          if (!known.includes(`id=${id},`)) throw new Error(`Android does not know the shortcut « ${id} ».`);
        await choose('Verrouiller');
        await see('Votre session est verrouillée');
        shell('am', 'start', '-f', '0x1000c000', '-a', 'android.intent.action.VIEW', '-d', 'legarec-demo://relances', '-n', `${app}/${app}.MainActivity`);
        await wait(3000);
        await see('Votre session est verrouillée');
        type('2580');
        await see('Planifier une relance');
        back();
        await see('Bonjour Camille');
      },
    ],
    [
      // A picture handed over by another application, as « Partager » does in the gallery.
      'partage',
      async () => {
        shell('mkdir', '-p', '/sdcard/Pictures');
        shell('screencap', '-p', '/sdcard/Pictures/courrier-recu.png');
        shell('content', 'call', '--uri', 'content://media', '--method', 'scan_volume', '--arg', 'external_primary');
        shell('input', 'keyevent', '3');
        await gone();
        share();
        await see('Documents (1)');
        await see('courrier-recu.png');
      },
    ],
    [
      'depot',
      async () => {
        await tap('Débiteur, SIRET ou référence');
        type('batiplus');
        // The page brings the cases found above the keyboard: once it no longer moves, one of them can be touched.
        await see('Rattacher à');
        await wait(1500);
        picture('depot-recherche');
        await tap('Rattacher à');
        await see('Changer de dossier');
        picture('depot-dossier');
        if (/mInputShown=true/u.test(shell('dumpsys', 'input_method'))) back();
        await tap('Déposer dans le dossier');
        await see('Déposer 1 fichier dans ce dossier');
        picture('depot-confirmation');
        await tap('Annuler');
      },
    ],
    [
      // The camera of the phone, without its first questions.
      'photo',
      async () => {
        shell('pm', 'grant', app, 'android.permission.CAMERA');
        await tap('Photographier une autre page');
        await gone();
        await wait(4000);
        shell('input', 'keyevent', '27');
        await wait(4000);
        picture('appareil-photo');
        await tap('Done');
        await see('Documents (2)');
        await see('Photo de');
      },
    ],
    [
      // Two applications side by side: this one is already on the screen, and is told all the same.
      'partage-ouverte',
      async () => {
        share();
        await see('Documents (3)');
      },
    ],
    [
      // The launcher of the phone asks, in its own language, then puts it on the home screen.
      'widget',
      async () => {
        await choose('Mon compte');
        await swipeTo('Préférences');
        await reveal('Appeler avec');
        picture('3cx-preference');
        await reveal('Ajouter le widget');
        picture('widget-propose');
        await tap('Ajouter le widget');
        await tap('Add to home screen');
        await wait(2000);
        shell('input', 'keyevent', '3');
        await gone();
        await home('relances du jour');
        await see('dépôts à valider');
        await see('Lu à');
        for (const said of ['24 appels en file', '12 e-mails non lus', '3 SMS non lus', '2 accords de créancier attendus']) await see(said);
        picture('widget-accueil');
        // The phone in its dark theme, for the time of a picture.
        shell('cmd', 'uimode', 'night', 'yes');
        await wait(3000);
        await see('relances du jour');
        picture('widget-sombre');
        shell('cmd', 'uimode', 'night', 'no');
        await wait(3000);
        await tap('Rechercher un débiteur');
        await see('n° de facture');
        shell('input', 'keyevent', '3');
        await gone();
        await home('appels en file');
        await tap('appels en file');
        await see('Objectif du jour');
        shell('input', 'keyevent', '3');
        await gone();
        await home('relances du jour');
        await tap('relances du jour');
        await see('Planifier une relance');
        shell('input', 'keyevent', '3');
        await gone();
        await home('dépôts à valider');
        await tap('dépôts à valider');
        await see('Dépôts à valider');
      },
    ],
    [
      // The letters of the phone enlarged, as many people set them: nothing is cut on the pages read most.
      'grand-texte',
      async () => {
        shell('settings', 'put', 'system', 'font_scale', '1.3');
        try {
          await wait(2500);
          start();
          await tabs();
          await tap('Accueil');
          await see('Bonjour');
          picture('grand-texte-accueil');
          await tap('Débiteurs');
          await see('Bâtiplus SAS');
          picture('grand-texte-debiteurs');
          await tap('Bâtiplus SAS');
          await see('Paiement : enregistrer');
          picture('grand-texte-fiche');
        } finally {
          shell('settings', 'put', 'system', 'font_scale', '1.0');
          await wait(2500);
          start();
        }
      },
    ],
    [
      // The dark theme of the account, then the light one again.
      'sombre',
      async () => {
        const theme = async (from, to) => {
          await choose('Mon compte');
          await swipeTo('Préférences');
          await see('Préférences d’affichage');
          await tap(from);
          await tap(to);
          await see('Préférence enregistrée');
        };
        // An account that chose nothing follows its phone.
        await theme('Système', 'Sombre');
        picture('sombre-preferences');
        for (const [entry, sign] of [
          ['Relances', 'Planifier une relance'],
          ['Messages', 'Rédiger'],
          ['Rapports', 'Recouvrement'],
        ]) {
          await choose(entry);
          await see(sign);
          await wait(1500);
          picture(`sombre-${entry.toLowerCase()}`);
        }
        back();
        await tap('Accueil');
        await see('Bonjour');
        picture('sombre-accueil');
        await tap('Notifications');
        await see('Aujourd’hui');
        picture('sombre-notifications');
        back();
        await tap('Débiteurs');
        await see('Bâtiplus SAS');
        picture('sombre-debiteurs');
        await tap('Bâtiplus SAS');
        await see('Paiement : enregistrer');
        picture('sombre-fiche');
        await tap('Paiement : enregistrer');
        await see('Moyen de paiement');
        picture('sombre-fenetre');
        back();
        await theme('Sombre', 'Clair');
      },
    ],
    [
      // The very legible font of the account, then the standard one again. The emulator has Roboto for itself: only this
      // one and the name of the firm at the entrance show that the application draws with its own files.
      'police',
      async () => {
        const font = async (from, to) => {
          await choose('Mon compte');
          await swipeTo('Préférences');
          await see('Préférences d’affichage');
          await tap(from);
          await tap(to);
          await see('Préférence enregistrée');
        };
        await font('Standard', 'Très lisible');
        picture('police-tres-lisible');
        await tabs();
        await tap('Accueil');
        await see('Bonjour');
        picture('police-accueil');
        await font('Très lisible', 'Standard');
      },
    ],
    [
      'sortie',
      async () => {
        await choose('Se déconnecter');
        await see('Démonstration');
      },
    ],
    [
      // Signed out, the numbers leave the home screen too.
      'widget-vide',
      async () => {
        shell('input', 'keyevent', '3');
        await gone();
        await home('Ouvrez Legarec');
        if (shows('relances du jour')) throw new Error('The numbers are still there once signed out.');
      },
    ],
    [
      // The widget of the Director: without an amount, until they ask for them.
      'widget-cabinet',
      async () => {
        start();
        await tap('· Directeur');
        await see('Bonjour');
        await see('À traiter');
        await choose('Mon compte');
        await swipeTo('Préférences');
        await reveal('Ajouter le widget du cabinet');
        picture('widget-cabinet-propose');
        await tap('Ajouter le widget du cabinet');
        await tap('Add to home screen');
        await wait(2000);
        shell('input', 'keyevent', '3');
        await gone();
        await home('de l’objectif du mois');
        await see('86 dossiers en retard de plus de 30 jours');
        if (look().some(({ text }) => text.includes('€'))) throw new Error('An amount is on the home screen before it was asked for.');
        picture('widget-cabinet-masque');
        start();
        await tap('Montrer les montants');
        await wait(1500);
        shell('input', 'keyevent', '3');
        await gone();
        await home('recouvrés ce mois');
        await see('d’encours');
        picture('widget-cabinet-montants');
        await tap('recouvrés ce mois');
        await see('Rapports');
        await choose('Se déconnecter');
        await see('Démonstration');
      },
    ],
    [
      // The size of a 10-inch tablet, upright: 800 by 1280 points.
      'tablette',
      async () => {
        shell('am', 'force-stop', app);
        shell('wm', 'size', '1600x2560');
        shell('wm', 'density', '320');
        await wait(3000);
        start();
        await see('Démonstration', 60);
        await tap('Responsable du recouvrement');
        await see('Bonjour Camille');
        await see('Priorités');
      },
    ],
    [
      'tablette-debiteurs',
      async () => {
        await tap('Débiteurs');
        await see('Bâtiplus SAS');
      },
    ],
    [
      'tablette-fiche',
      async () => {
        await tap('Bâtiplus SAS');
        await see('Reste à payer');
      },
    ],
    [
      // Laid flat, the same page stays open.
      'tablette-couchee',
      async () => {
        shell('settings', 'put', 'system', 'accelerometer_rotation', '0');
        shell('settings', 'put', 'system', 'user_rotation', '1');
        await wait(4000);
        await see('Appeler le');
        picture('tablette-couchee-fiche');
        back();
        await see('248 débiteurs');
        await tap('Menu');
        await see('Mon compte');
      },
    ],
    [
      // « L. » at the same place on every page, on a phone and on a tablet (request of the user, 26/12/2026).
      'marque',
      () => {
        const pictures = (...names) => names.map((name) => `${screens}/${kind}-${name}.png`);
        const dark = ['accueil', 'debiteurs', 'relances', 'messages', 'rapports', 'fiche'].map((name) => `sombre-${name}`);
        const enlarged = ['accueil', 'debiteurs', 'fiche'].map((name) => `grand-texte-${name}`);
        sameMark(
          pictures('accueil', 'debiteurs', 'creanciers', 'menu', 'fiche', 'relances', 'documents', 'compte', 'parametres', 'aide', ...dark, ...enlarged),
        );
        sameMark(pictures('tablette', 'tablette-debiteurs', 'tablette-fiche'));
        sameMark(pictures('tablette-couchee', 'tablette-couchee-fiche'));
        // In line with the cards of a tablet, 2 pixels a point: 800 points wide, they end at 764; 1280 points wide, at 1004.
        markOnCards(...pictures('tablette'), 1528);
        markOnCards(...pictures('tablette-fiche'), 1528);
        markOnCards(...pictures('tablette-couchee'), 2008);
        markOnCards(...pictures('tablette-couchee-fiche'), 2008);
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
        // Said by Android itself: the network goes a few seconds after it was asked.
        for (let tries = 0; tries < 30 && !shell('dumpsys', 'connectivity').includes('Active default network: none'); tries += 1) await wait(1000);
        await wait(2000);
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
let failures = 0;
for (const [name, step] of STEPS[kind]) {
  try {
    await step();
    console.log(`ok      ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`failed  ${name}: ${error.message}`);
  }
  await wait(500);
  picture(name);
  // The pages of the menu are opened from anywhere: one that fails does not hide the others. Without the first screen, or
  // when nothing goes well, there is no point.
  if (failures > 0 && (kind === 'real' || name === 'connexion' || failures === 5)) break;
}
process.exit(failures > 0 ? 1 : 0);
