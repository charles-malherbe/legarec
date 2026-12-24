import { useState } from 'react';
import { useUser } from '../../lib/session';
import { Chips } from '../../ui/kit';
import { Members } from '../team/Members';
import { TeamActivity } from '../team/TeamActivity';
import { NO_CHOICE, Recovery } from './Recovery';

const SECTIONS = [
  { value: 'recovery' as const, label: 'Recouvrement' },
  { value: 'performance' as const, label: 'Performances' },
  { value: 'team' as const, label: 'Activité de l’équipe' },
  { value: 'members' as const, label: 'Collaborateurs' },
];
type Section = (typeof SECTIONS)[number]['value'];

/** « Rapports »: an officer, who reads no team, has no section and keeps « Vos résultats » under the figures. */
export function ReportsScreen({ first = 'recovery' }: { first?: Section }) {
  const team = useUser().role !== 'CLAIMS_OFFICER';
  const [asked, setSection] = useState<Section>(first);
  const [chosen, setChosen] = useState(NO_CHOICE);
  const section = team ? asked : 'recovery';
  const sections = team ? <Chips label="Sections des rapports" value={section} choices={SECTIONS} onChange={setSection} /> : undefined;
  if (section === 'team') return <TeamActivity sections={sections} />;
  if (section === 'members') return <Members sections={sections} />;
  return <Recovery sections={sections} performance={section === 'performance'} onTeam={() => setSection('team')} chosen={chosen} onChoose={setChosen} />;
}
