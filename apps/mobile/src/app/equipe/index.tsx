import { Allowed } from '../../features/Page';
import { ReportsScreen } from '../../features/reports/ReportsScreen';

/** As on the web portal, the team is a section of « Rapports »: this address opens it. */
export default function Team() {
  return (
    <Allowed path="/equipe">
      <ReportsScreen first="team" />
    </Allowed>
  );
}
