import { membersData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { Allowed, Page } from '../../features/Page';
import { MemberScreen } from '../../features/team/MemberScreen';
import { useApi } from '../../lib/data';
import { Empty, Failure, PageOutline } from '../../ui/kit';

export default function MemberPage() {
  return (
    <Allowed path="/equipe">
      <Account />
    </Allowed>
  );
}

function Account() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isRefetching, refetch } = useApi(membersData, '/members');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  const item = data.members.find((entry) => entry.id === id);
  return (
    <Page director refreshing={isRefetching} onRefresh={() => void refetch()}>
      {item ? <MemberScreen item={item} data={data} /> : <Empty title="Compte introuvable" text="Il a été supprimé, ou l’invitation annulée." />}
    </Page>
  );
}
