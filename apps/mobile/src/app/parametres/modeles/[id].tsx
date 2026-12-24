import { useLocalSearchParams } from 'expo-router';
import { TemplatePage } from '../../../features/templates/TemplatePage';

export default function Template() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TemplatePage key={id} id={id} />;
}
