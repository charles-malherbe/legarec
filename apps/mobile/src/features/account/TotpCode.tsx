import { readTotp, totpCode, totpGrouped, totpLeft, type TotpKey } from '@legarec/contracts';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import '../../lib/random';
import { useInFront } from '../../lib/useInFront';
import { Button, css, Txt } from '../../ui/kit';

/** The code of this moment, renewed by itself, with the time it has left: worked out on the phone, the key goes nowhere. */
export function TotpCode({ typed, label, onCopy }: { typed: string; label: string; onCopy: (code: string) => void }) {
  const key = useMemo(() => readTotp(typed), [typed]);
  return key && <Running code={key} label={label} onCopy={onCopy} />;
}

function Running({ code: key, label, onCopy }: { code: TotpKey; label: string; onCopy: (code: string) => void }) {
  // Another application in front: neither the code nor the clock.
  const front = useInFront();
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState<{ key: TotpKey; step: number; code: string } | null>(null);
  const step = Math.floor(now / 1000 / key.period);
  useEffect(() => {
    if (!front) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [front]);
  useEffect(() => {
    let gone = false;
    void totpCode(key, step * key.period * 1000).then((code) => {
      if (!gone) setShown({ key, step, code });
    });
    return () => {
      gone = true;
    };
  }, [key, step]);
  const code = front && shown && shown.key === key && shown.step === step ? shown.code : '';
  return (
    <View style={css.field}>
      <Txt kind="label" color="text-2">
        {label}
      </Txt>
      <Txt kind="strong">{code ? totpGrouped(code) : '••• •••'}</Txt>
      <Txt kind="small">Nouveau code dans {totpLeft(key, now)} s</Txt>
      <Button look="secondary" label="Copier le code 2FA" disabled={!code} onPress={() => onCopy(code)} />
    </View>
  );
}
