import { withMainActivity, type ConfigPlugin } from 'expo/config-plugins';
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
    ['expo-splash-screen', { image: './assets/foreground.png', imageWidth: 200, backgroundColor: NIGHT }],
    ['expo-build-properties', { android: { minSdkVersion: 26, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } }],
  ],
};

export default withPrivateRecents(config);
