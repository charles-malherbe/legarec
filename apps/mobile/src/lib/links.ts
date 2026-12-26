import { formatPhone, phoneE164 } from '@legarec/contracts';
import { requireOptionalNativeModule } from 'expo';
import * as Vault from 'expo-secure-store';
import { Alert, Linking } from 'react-native';

/**
 * Calls leave from the 3CX application of the phone (26/12/2026, modules/legarec-phone): the debtor sees the number of the firm,
 * never the one of the colleague. It shows the number, and the person presses its call button. Without it, the calls of the
 * phone are offered, never taken in silence.
 */
type Native = {
  hasTcx: () => boolean;
  dialWithTcx: (number: string) => boolean;
  openTcx: () => boolean;
};
// Absent from the iPhone, for now: its own settings say which application calls.
const native = requireOptionalNativeModule<Native>('LegarecPhone');
const quietly = (action: () => boolean | undefined) => {
  try {
    return action() ?? false;
  } catch {
    return false;
  }
};
export const knowsTcx = native !== null;
export const hasTcx = () => quietly(() => native?.hasTcx());
export const openTcx = () => quietly(() => native?.openTcx());
export async function installTcx(): Promise<void> {
  try {
    await Linking.openURL('market://details?id=com.tcx.sipphone14');
  } catch {
    // A phone without the Play Store application.
    await Linking.openURL('https://play.google.com/store/apps/details?id=com.tcx.sipphone14').catch(() => undefined);
  }
}

/** « Appeler avec » (Mon compte › Préférences), for this phone. */
export type CallsWith = 'tcx' | 'phone';
const CHOICE = 'legarec.calls';
export const callsWith = async (): Promise<CallsWith> => ((await Vault.getItemAsync(CHOICE).catch(() => null)) === 'phone' ? 'phone' : 'tcx');
export const chooseCallsWith = (choice: CallsWith) => Vault.setItemAsync(CHOICE, choice);

const withoutTcx = () =>
  new Promise<'cancel' | 'tcx' | 'phone'>((answer) => {
    const installed = hasTcx();
    Alert.alert(
      installed ? '3CX n’a pas pris le numéro' : '3CX n’est pas installé',
      'Avec le téléphone, l’appel part de votre propre ligne : votre correspondant voit votre numéro, et 3CX ne garde aucune trace de l’appel.',
      [
        { text: 'Annuler', style: 'cancel', onPress: () => answer('cancel') },
        { text: installed ? 'Ouvrir 3CX' : 'Installer 3CX', onPress: () => answer('tcx') },
        { text: 'Utiliser le téléphone', onPress: () => answer('phone') },
      ],
      { cancelable: true, onDismiss: () => answer('cancel') },
    );
  });

/** Hands the number over, and says whether an application took it: the call itself is then up to the person. */
export async function call(phone: string): Promise<boolean> {
  const number = phoneE164(phone) ?? phone.replace(/[^\d+]/gu, '');
  if (knowsTcx && (await callsWith()) === 'tcx') {
    if (quietly(() => native?.dialWithTcx(number))) return true;
    const answer = await withoutTcx();
    if (answer === 'tcx' && !openTcx()) await installTcx();
    if (answer !== 'phone') return false;
  }
  try {
    await Linking.openURL(`tel:${number}`);
    return true;
  } catch {
    Alert.alert('Appel impossible', `Cet appareil ne téléphone pas. Numéro : ${formatPhone(phone)}`);
    return false;
  }
}
