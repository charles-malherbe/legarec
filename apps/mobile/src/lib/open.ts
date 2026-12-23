import { router, type Href } from 'expo-router';
import { Alert, Linking } from 'react-native';
import { routeOf } from './cases';

const PORTAL = 'https://espace.legarec.fr';
/** Opens a page of the server's: here when the application has it, else on the web portal, once asked. */
export function open(href: string) {
  const route = routeOf(href);
  if (route) return router.push(route as Href);
  Alert.alert('Page de l’espace web', 'Cette page n’est pas encore dans l’application. L’ouvrir dans le navigateur ?', [
    { text: 'Annuler', style: 'cancel' },
    { text: 'Ouvrir', onPress: () => void Linking.openURL(PORTAL + href) },
  ]);
}
