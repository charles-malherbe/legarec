import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics';
import { Platform } from 'react-native';

const FELT = { done: AndroidHaptics.Confirm, failed: AndroidHaptics.Reject, held: AndroidHaptics.Long_Press };
/** A short touch of the phone, when its owner lets it answer so: no permission is asked, and nothing is said by it alone. */
export function feel(what: keyof typeof FELT) {
  if (Platform.OS === 'android') performAndroidHapticsAsync(FELT[what]).catch(() => undefined);
}
