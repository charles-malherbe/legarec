import { useLocalSearchParams } from 'expo-router';
import { SectionPage } from '../../../features/settings/Hub';

export default function TechnicalSection() {
  const { section } = useLocalSearchParams<{ section: string }>();
  return <SectionPage key={section} scope="techniques" id={section} />;
}
