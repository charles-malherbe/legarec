import { fullName } from '@legarec/contracts';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { actsUnderDelegation, canOpen } from '../lib/access';
import { ApiError } from '../lib/client';
import { useUser } from '../lib/session';
import { css, Failure, Icon, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

/** Said on every page that is opened with the delegation of the Director, in the words of the web portal. */
export function ForDirector() {
  const user = useUser();
  const colors = useColors();
  if (!actsUnderDelegation(user)) return null;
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

/** A page that is read from top to bottom, pulled to be asked again. `head` goes from one edge to the other. */
export function Page(props: { children: ReactNode; head?: ReactNode; director?: boolean; refreshing: boolean; onRefresh: () => void }) {
  const { children, head, director = false, refreshing, onRefresh } = props;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingVertical: 16, gap: 16 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {director && (
        <View style={{ paddingHorizontal: 16 }}>
          <ForDirector />
        </View>
      )}
      {head}
      <View style={{ paddingHorizontal: 16, gap: 16 }}>{children}</View>
    </ScrollView>
  );
}

const DENIED = new ApiError(403, null);
/** A page the role cannot open says so, without asking the API anything. */
export function Allowed({ path, children }: { path: string; children: ReactNode }) {
  const user = useUser();
  return canOpen(path, user) ? children : <Failure error={DENIED} onRetry={() => undefined} />;
}
