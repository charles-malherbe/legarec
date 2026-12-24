import { useLocalSearchParams } from 'expo-router';
import { SectionPage } from '../../features/settings/Hub';

export default function FirmSection() {
  const { section } = useLocalSearchParams<{ section: string }>();
  return <SectionPage key={section} scope="firm" id={section} />;
}
