import { fullName } from '@legarec/contracts';
import { View } from 'react-native';
import { actsForDirector, useUser } from '../lib/session';
import { css, Icon, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

/** Said on every page that is opened with the delegation of the Director, in the words of the web portal. */
export function ForDirector() {
  const user = useUser();
  const colors = useColors();
  if (!actsForDirector(user)) return null;
  return (
    <View accessible style={[css.notice, { backgroundColor: colors['bleu-pale'] }]}>
      <Icon name="users" size={20} color="marine-text" />
      <View style={css.grow}>
        <Txt kind="strong" color="marine-text">
          Pour le compte du Directeur
        </Txt>
        <Txt kind="small" color="text-2">
          {fullName(user.directorName)} · délégation administrative. Vos deux noms sont notés dans l’historique.
        </Txt>
      </View>
    </View>
  );
}
