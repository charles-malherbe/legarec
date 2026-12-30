import { router, type Href } from 'expo-router';
import { Alert, Linking } from 'react-native';
import { routeOf } from './cases';

const PORTAL = 'https://espace.legarec.fr';
/**
 * Opens a page of the server's: here when the application has it, else on the web portal, once asked. `onWeb`: for what only
 * the web portal does of a page that the application has too.
 */
export function open(href: string, { onWeb = false } = {}) {
  const route = onWeb ? null : routeOf(href);
  if (route) return router.push(route as Href);
  const why = onWeb ? 'Cette action se fait dans l’application web.' : 'Cette page n’est pas encore dans l’application.';
  Alert.alert('Page de l’application web', `${why} L’ouvrir dans le navigateur ?`, [
    { text: 'Annuler', style: 'cancel' },
    { text: 'Ouvrir', onPress: () => void Linking.openURL(PORTAL + href) },
  ]);
}
