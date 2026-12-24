import { useState } from 'react';
import { useUser } from '../../lib/session';
import { Chips } from '../../ui/kit';
import { NO_CHOICE, Recovery } from './Recovery';

const SECTIONS = [
  { value: 'recovery' as const, label: 'Recouvrement' },
  { value: 'performance' as const, label: 'Performances' },
];
type Section = (typeof SECTIONS)[number]['value'];

/** « Rapports »: an officer, who reads no team, has no section and keeps « Vos résultats » under the figures. */
export function ReportsScreen({ first = 'recovery' }: { first?: Section }) {
  const team = useUser().role !== 'CLAIMS_OFFICER';
  const [asked, setSection] = useState<Section>(first);
  const [chosen, setChosen] = useState(NO_CHOICE);
  const section = team ? asked : 'recovery';
  const sections = team ? <Chips label="Sections des rapports" value={section} choices={SECTIONS} onChange={setSection} /> : undefined;
  return <Recovery sections={sections} performance={section === 'performance'} onTeam={() => setSection('performance')} chosen={chosen} onChoose={setChosen} />;
}
