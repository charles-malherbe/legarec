import { UNLOCK_CODE_LENGTH, type LockedSession } from '@legarec/contracts';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import type { TextInput } from 'react-native';
import * as biometrics from '../lib/biometrics';
import { ApiError } from '../lib/client';
import { useAuth } from '../lib/session';
import { Toggle } from '../ui/forms';
import { Button, Field, Txt } from '../ui/kit';
import { Entrance, refusal } from './SignIn';

export function LockScreen({ locked }: { locked: LockedSession }) {
  const auth = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Null while the phone is asked.
  const [finger, setFinger] = useState<boolean | null>(null);
  const [wanted, setWanted] = useState(false);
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
  const byCode = (value: string) =>
    run(async () => {
      // Sealed before the page opens: the finger is asked here, and giving up only leaves the code to type.
      await auth.unlock(value, async () => {
        if (wanted) await biometrics.keep(value);
      });
    });
  const byFinger = async () => {
    const kept = await biometrics.read();
    if (kept === null) return setFinger(await biometrics.enabled());
    await run(async () => {
      try {
        await auth.unlock(kept);
      } catch (refused) {
        // The code has changed since: tried once, never again, as five wrong codes close the session.
        if (refused instanceof ApiError && refused.code === 'INVALID_CODE') {
          await biometrics.forget();
          setFinger(false);
        }
        throw refused;
      }
    });
  };
  const start = useEffectEvent((kept: boolean) => {
    setFinger(kept);
    if (kept) void byFinger();
    else input.current?.focus();
  });
  useEffect(() => void biometrics.enabled().then((kept) => start(kept)), []);
  return (
    <Entrance>
      <Txt kind="heading">Bonjour {locked.firstName}</Txt>
      <Txt color="text-2">Votre session est verrouillée. Saisissez votre code à {UNLOCK_CODE_LENGTH} chiffres.</Txt>
      <Field
        ref={input}
        label="Code de verrouillage"
        value={code}
        error={error}
        onChangeText={(value) => {
          setCode(value);
          if (new RegExp(`^\\d{${UNLOCK_CODE_LENGTH}}$`, 'u').test(value)) void byCode(value);
        }}
        editable={!busy}
        secureTextEntry
        keyboardType="number-pad"
        autoComplete="off"
        maxLength={UNLOCK_CODE_LENGTH}
      />
      {finger && <Button look="secondary" icon="finger" label="Empreinte ou visage" busy={busy} onPress={() => void byFinger()} />}
      {finger === false && biometrics.available() && (
        <Toggle label="Utiliser l’empreinte ou le visage la prochaine fois" value={wanted} onChange={setWanted} disabled={busy} />
      )}
      <Button look="link" label="Code oublié ? Se déconnecter" busy={busy} onPress={() => void run(auth.signOut)} />
    </Entrance>
  );
}
