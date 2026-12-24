import { withMainActivity, withMainApplication, type ConfigPlugin } from 'expo/config-plugins';
import type { ExpoConfig } from 'expo/config';

/** The demonstration: another application, beside the real one, with invented data and no server. */
const demo = process.env.EXPO_PUBLIC_DEMO === '1';
const NIGHT = '#001B4D';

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

const config: ExpoConfig = {
  name: demo ? 'Legarec démo' : 'Legarec',
  slug: 'legarec',
  scheme: demo ? 'legarec-demo' : 'legarec',
  version: '1.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  platforms: ['android', 'ios'],
  android: {
    // Never changes after the first sending to Google Play (question 530).
    package: demo ? 'fr.legarec.espace.demo' : 'fr.legarec.espace',
    versionCode: 1,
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
    adaptiveIcon: { foregroundImage: './assets/foreground.png', backgroundColor: NIGHT },
    permissions: ['android.permission.INTERNET'],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.VIBRATE',
    ],
  },
  ios: { bundleIdentifier: 'fr.legarec.espace', supportsTablet: true },
  plugins: [
    'expo-router',
    // No backup at all (`allowBackup`): nothing to exclude from it.
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: 'Pour déverrouiller Legarec avec votre visage.' }],
    ['expo-splash-screen', { image: './assets/foreground.png', imageWidth: 200, backgroundColor: NIGHT }],
    ['expo-build-properties', { android: { minSdkVersion: 26, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } }],
  ],
};

export default withConnections(withPrivateRecents(config));
