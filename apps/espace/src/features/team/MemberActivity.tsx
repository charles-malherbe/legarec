import { memberActivity } from '@legarec/contracts';
import { ActiviteCollaborateur, EtatListe } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';

/** The activity of a collaborator: one's own (`/account/activity`), or that of a sheet (`/members/:id/activity`). */
export function MemberActivity({ path }: { path: string }) {
  const { data, error, refetch } = useApi(memberActivity, path);
  return data ? (
    <ActiviteCollaborateur activity={data} />
  ) : (
    <div className={layout.card}>
      <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
    </div>
  );
}
