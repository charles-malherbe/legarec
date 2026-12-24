import { useLocalSearchParams } from 'expo-router';
import { EmailPage } from '../../../../features/templates/EmailPage';

export default function TransactionalEmail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EmailPage key={id} id={id} />;
}
