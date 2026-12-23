import { UNLOCK_CODE_LENGTH, type LockedSession } from '@legarec/contracts';
import { useState } from 'react';
import { ApiError } from '../lib/client';
import { useAuth } from '../lib/session';
import { Button, Field, Txt } from '../ui/kit';
import { Entrance, refusal } from './SignIn';

export function LockScreen({ locked }: { locked: LockedSession }) {
  const auth = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (refused) {
      setCode('');
      // Opened or closed meanwhile: the server says which.
      if (refused instanceof ApiError && ['NOT_LOCKED', 'UNAUTHORIZED', 'LOCKED'].includes(refused.code ?? '')) await auth.refresh();
      else setError(refusal(refused));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Entrance>
      <Txt kind="heading">Bonjour {locked.firstName}</Txt>
      <Txt color="text-2">Votre session est verrouillée. Saisissez votre code à {UNLOCK_CODE_LENGTH} chiffres.</Txt>
      <Field
        label="Code de verrouillage"
        value={code}
        error={error}
        onChangeText={(value) => {
          setCode(value);
          if (new RegExp(`^\\d{${UNLOCK_CODE_LENGTH}}$`, 'u').test(value)) void run(() => auth.unlock(value));
        }}
        autoFocus
        editable={!busy}
        secureTextEntry
        keyboardType="number-pad"
        autoComplete="off"
        maxLength={UNLOCK_CODE_LENGTH}
      />
      <Button look="link" label="Code oublié ? Se déconnecter" busy={busy} onPress={() => void run(auth.signOut)} />
    </Entrance>
  );
}
