import { useState } from 'react';
import { View } from 'react-native';
import { useShell } from '../../lib/data';
import { css, Segments } from '../../ui/kit';
import Emails from '../e-mails/index';
import Sms from '../sms/index';

type Box = 'emails' | 'sms';
/** What is written to the firm, in one place of the bar (27/12/2026): the shared mailbox and the conversations by SMS, each as its own page shows it. */
export default function Messages() {
  const counts = useShell().data?.counts;
  const [box, setBox] = useState<Box>('emails');
  return (
    <View style={css.grow}>
      <Segments
        label="Messages"
        value={box}
        onChange={setBox}
        choices={[
          { value: 'emails', label: 'E-mails', count: counts?.unreadEmails || undefined },
          { value: 'sms', label: 'SMS', count: counts?.unreadSms || undefined },
        ]}
      />
      {box === 'emails' ? <Emails /> : <Sms />}
    </View>
  );
}
