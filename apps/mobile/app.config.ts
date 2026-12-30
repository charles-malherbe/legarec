import { AndroidConfig, withAndroidManifest, withDangerousMod, withMainActivity, withMainApplication, type ConfigPlugin } from 'expo/config-plugins';
import type { ExpoConfig } from 'expo/config';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The demonstration: another application, beside the real one, with invented data and no server. */
const demo = process.env.EXPO_PUBLIC_DEMO === '1';
const NIGHT = '#001B4D';
/** The Firebase project of the firm, once it exists: without it the application is built all the same, and no phone is told. */
const firebase = !demo && existsSync(join(__dirname, 'google-services.json'));

/** No debtor on the thumbnail of the recent applications (Android 13 and later). A screenshot stays possible. */
const withPrivateRecents: ConfigPlugin = (config) =>
  withMainActivity(config, (activity) => {
    const anchor = /super\.onCreate\([^)]*\)/u;
    if (!anchor.test(activity.modResults.contents)) throw new Error('MainActivity has no onCreate to complete.');
    activity.modResults.contents = activity.modResults.contents.replace(
      anchor,
      (call) => `${call}\n    if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)`,
    );
    return activity;
  });

/**
 * The connections of the phone. React Native waits forever for a server that does not answer, and tries its IPv6 address
 * first: behind a network whose IPv6 leads nowhere, nothing would ever be read. IPv4 first, then the other after five
 * seconds; and no cache on the phone, whatever an answer says.
 */
const withConnections: ConfigPlugin = (config) =>
  withMainApplication(config, (application) => {
    const anchor = /super\.onCreate\(\)/u;
    if (!anchor.test(application.modResults.contents)) throw new Error('MainApplication has no onCreate to complete.');
    application.modResults.contents = application.modResults.contents.replace(
      anchor,
      (call) => `${call}
    com.facebook.react.modules.network.OkHttpClientProvider.setOkHttpClientFactory(object : com.facebook.react.modules.network.OkHttpClientFactory {
      override fun createNewNetworkModuleClient(): okhttp3.OkHttpClient =
        com.facebook.react.modules.network.OkHttpClientProvider.createClientBuilder()
          .connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
          .dns(object : okhttp3.Dns {
            override fun lookup(hostname: String) = okhttp3.Dns.SYSTEM.lookup(hostname).sortedBy { it is java.net.Inet6Address }
          })
          .build()
    })`,
    );
    return application;
  });

/**
 * A long press on the icon of the application: the pages opened most often, for every role. Icons of Tabler, as everywhere.
 * They open like a link (`+native-intent.ts`), behind the same sign-in and the same lock.
 */
const SHORTCUTS = [
  { id: 'rechercher', label: 'Rechercher', page: 'recherche', icon: ['M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M21 21l-6 -6'] },
  {
    id: 'relances',
    label: 'Relances',
    page: 'relances',
    icon: ['M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12', 'M16 3v4', 'M8 3v4', 'M4 11h16'],
  },
  {
    id: 'appels',
    label: 'Appels',
    page: 'appels',
    icon: ['M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2'],
  },
  {
    id: 'document',
    label: 'Ajouter un document',
    page: 'documents/ajouter',
    icon: [
      'M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2',
      'M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    ],
  },
];
const ANDROID = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const withShortcuts: ConfigPlugin = (config) => {
  const written = withDangerousMod(config, [
    'android',
    (mod) => {
      const { scheme, android } = mod;
      const write = (folder: string, name: string, xml: string) => {
        const to = join(mod.modRequest.platformProjectRoot, 'app/src/main/res', folder);
        mkdirSync(to, { recursive: true });
        writeFileSync(join(to, name), `<?xml version="1.0" encoding="utf-8"?>\n${xml}\n`);
      };
      const strings = SHORTCUTS.map(({ id, label }) => `<string name="shortcut_${id}">${label}</string>`).join('');
      write('values', 'shortcuts.xml', `<resources>${strings}<color name="shortcut">${NIGHT}</color></resources>`);
      for (const { id, icon } of SHORTCUTS) {
        const paths = icon.map(
          (d) =>
            `<path android:pathData="${d}" android:strokeColor="#FFFFFF" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round"/>`,
        );
        write(
          'drawable',
          `shortcut_${id}.xml`,
          `<vector ${ANDROID} android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><group android:translateX="33" android:translateY="33" android:scaleX="1.75" android:scaleY="1.75">${paths.join('')}</group></vector>`,
        );
        write(
          'mipmap-anydpi-v26',
          `shortcut_${id}.xml`,
          `<adaptive-icon ${ANDROID}><background android:drawable="@color/shortcut"/><foreground android:drawable="@drawable/shortcut_${id}"/></adaptive-icon>`,
        );
      }
      const items = SHORTCUTS.map(
        ({ id, page }) =>
          `<shortcut android:shortcutId="${id}" android:enabled="true" android:icon="@mipmap/shortcut_${id}" android:shortcutShortLabel="@string/shortcut_${id}"><intent android:action="android.intent.action.VIEW" android:targetPackage="${android!.package}" android:targetClass="${android!.package}.MainActivity" android:data="${String(scheme)}://${page}"/></shortcut>`,
      );
      write('xml', 'shortcuts.xml', `<shortcuts ${ANDROID}>${items.join('')}</shortcuts>`);
      return mod;
    },
  ]);
  return withAndroidManifest(written, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults) as AndroidConfig.Manifest.ManifestActivity & { 'meta-data'?: object[] };
    activity['meta-data'] = [...(activity['meta-data'] ?? []), { $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } }];
    // Firebase gives no address to a phone before the person asks for notifications.
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, 'firebase_messaging_auto_init_enabled', 'false');
    // The camera photographs a page; a tablet without one still gets the application from Google Play.
    mod.modResults.manifest['uses-feature'] = [
      ...(mod.modResults.manifest['uses-feature'] ?? []),
      ...['android.hardware.camera', 'android.hardware.camera.autofocus'].map((name) => ({
        $: { 'android:name': name, 'android:required': 'false' as const },
      })),
    ];
    return mod;
  });
};
/**
 * The optimised build drops the resources nobody names in the code. expo-sharing looks its own up by name (the scheme it
 * calls the application with): without it, a file shared while the application is on the screen would arrive unannounced.
 */
const withKeptScheme: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    'android',
    (mod) => {
      const to = join(mod.modRequest.platformProjectRoot, 'app/src/main/res/raw');
      mkdirSync(to, { recursive: true });
      writeFileSync(
        join(to, 'legarec_keep.xml'),
        '<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@string/share_into_scheme"/>\n',
      );
      return mod;
    },
  ]);
/** What another application may hand over (« Partager », then Legarec): the files a case accepts. */
const HANDED = ['application/pdf', 'image/jpeg', 'image/png'];

/**
 * The links of the e-mails to these pages open in the application (`assetlinks.json` on the web portal says it may, once
 * Google Play has signed it: lot 8). Never the ones that carry a token: activation, new password.
 */
const LINKED = [
  '/debiteurs',
  '/creanciers',
  '/relances',
  '/echeanciers',
  '/appels',
  '/e-mails',
  '/sms',
  '/contentieux',
  '/documents',
  '/notifications',
  '/rapports',
  '/facturation',
  '/tresorerie',
];

/**
 * The fonts of the web application, carried by this one (DECISIONS.md, 28/12/2026): without them a phone draws its own.
 * Their names are those of `src/ui/fonts.ts`; `src/ui/fonts.test.ts` holds the two together.
 */
const font = (name: string) => `./assets/fonts/${name}.ttf`;
const FONTS = [
  { fontFamily: 'Roboto', fontDefinitions: [400, 500, 600, 700, 900].map((weight) => ({ path: font(`roboto-${weight}`), weight })) },
  // Only the name of the firm under the emblem.
  { fontFamily: 'Poppins', fontDefinitions: [{ path: font('poppins-700'), weight: 700 }] },
  // « Très lisible » in the preferences. It has two weights: Android draws a 600 with the bold one.
  { fontFamily: 'Atkinson Hyperlegible', fontDefinitions: [400, 700].map((weight) => ({ path: font(`atkinson-hyperlegible-${weight}`), weight })) },
];

const config: ExpoConfig = {
  name: demo ? 'Legarec démo' : 'Legarec',
  slug: 'legarec',
  scheme: demo ? 'legarec-demo' : 'legarec',
  version: '1.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  platforms: ['android', 'ios'],
  // A screen draws again only what has changed, without a word in the code: the rules of ESLint keep it possible.
  experiments: { reactCompiler: true },
  android: {
    // Never changes after the first sending to Google Play (question 530).
    package: demo ? 'fr.legarec.espace.demo' : 'fr.legarec.espace',
    versionCode: 3,
    ...(firebase ? { googleServicesFile: './google-services.json' } : {}),
    allowBackup: false,
    intentFilters: demo
      ? []
      : [
          {
            action: 'VIEW',
            autoVerify: true,
            data: LINKED.map((pathPrefix) => ({ scheme: 'https', host: 'espace.legarec.fr', pathPrefix })),
            category: ['BROWSABLE', 'DEFAULT'],
          },
        ],
    // Drawn by scripts/icones-android.mjs. The monochrome one is tinted by Android 13 and later, when the person asks for themed icons.
    adaptiveIcon: { foregroundImage: './assets/foreground.png', monochromeImage: './assets/monochrome.png', backgroundColor: '#FFFFFF' },
    permissions: ['android.permission.INTERNET', 'android.permission.CAMERA'],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.VIBRATE',
      // Nothing is planned on the phone: the server decides when to tell it.
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.ACCESS_WIFI_STATE',
    ],
  },
  ios: { bundleIdentifier: 'fr.legarec.espace', supportsTablet: true },
  plugins: [
    'expo-router',
    // No backup at all (`allowBackup`): nothing to exclude from it.
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: 'Pour déverrouiller Legarec avec votre visage.' }],
    [
      'expo-image-picker',
      { cameraPermission: 'Pour photographier un document et l’ajouter à un dossier.', microphonePermission: false, photosPermission: false },
    ],
    ['expo-sharing', { ios: { enabled: false }, android: { enabled: true, singleShareMimeTypes: HANDED, multipleShareMimeTypes: HANDED } }],
    // An iPhone reads the name of a family in its files, and their weights with it.
    ['expo-font', { android: { fonts: FONTS }, ios: { fonts: FONTS.flatMap((family) => family.fontDefinitions.map((definition) => definition.path)) } }],
    ['expo-notifications', { icon: './assets/notification.png', color: NIGHT, defaultChannel: 'legarec' }],
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 200, backgroundColor: NIGHT }],
    ['expo-build-properties', { android: { minSdkVersion: 26, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } }],
  ],
};

export default withKeptScheme(withShortcuts(withConnections(withPrivateRecents(config))));
