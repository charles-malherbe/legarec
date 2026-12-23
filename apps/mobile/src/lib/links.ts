import { formatPhone, phoneE164 } from '@legarec/contracts';
import { Alert, Linking } from 'react-native';

/** The dialler opens with the number: the person presses the call button. */
export async function call(phone: string) {
  const number = phoneE164(phone) ?? phone.replace(/[^\d+]/gu, '');
  try {
    await Linking.openURL(`tel:${number}`);
  } catch {
    Alert.alert('Appel impossible', `Cet appareil ne téléphone pas. Numéro : ${formatPhone(phone)}`);
  }
}
