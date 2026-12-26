import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * The blue bar of a page is drawn by Android, that of the four tabs by the application, 8 points higher when left alone:
 * « L. » moved from one page to the next. These are Android's own heights (`actionBarSize`): a tablet, a phone laid flat, a phone.
 */
export const barOf = (width: number, height: number) => (Math.min(width, height) >= 600 ? 64 : width > height ? 48 : 56);
/** With the bar of the phone above it; on iOS, both are already of the same height. */
export function useBarHeight() {
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return Platform.OS === 'android' ? top + barOf(width, height) : undefined;
}
