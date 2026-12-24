import type { TemplateDetail, Zones } from '@legarec/contracts';
import { View } from 'react-native';
import { Notice, Txt } from '../../ui/kit';
import { changedZones } from './text';

/** Each zone changed, as it is in the version in service, then as it becomes. */
export function ZoneDifferences(props: { zones: TemplateDetail['zones']; previous: Zones; current: Zones; version: number }) {
  const { zones, previous, current, version } = props;
  const changed = changedZones(zones, previous, current);
  if (changed.length === 0) return <Notice tone="info" text={`Aucun changement par rapport à la version ${version} en service.`} />;
  return changed.map((zone) => (
    <View key={zone.name} style={{ gap: 6 }}>
      <Txt kind="strong" heading>
        {zone.label}
      </Txt>
      <Txt kind="label" color="text-2">{`Version ${version} en service`}</Txt>
      <Txt color="text-2">{previous[zone.name] || 'Vide'}</Txt>
      <Txt kind="label" color="text-2">
        Nouveau texte
      </Txt>
      <Txt>{current[zone.name] || 'Vide'}</Txt>
    </View>
  ));
}
