import { readTotp, totpCode, totpGrouped, totpLeft, type TotpKey } from '@legarec/contracts';
import { copySecret } from '@legarec/platform';
import { Bouton, Champ } from '@legarec/ui';
import { useEffect, useMemo, useState } from 'react';
import css from './Account.module.css';

export const TOTP_LABEL = 'Code de double authentification';

/** The code of this moment, renewed by itself, with the time it has left: worked out here, the key goes nowhere. */
export function TotpCode({ typed, label = TOTP_LABEL, onCopy }: { typed: string; label?: string; onCopy: (copied: Promise<void>, message: string) => void }) {
  const key = useMemo(() => readTotp(typed), [typed]);
  return key && <Running code={key} label={label} onCopy={onCopy} />;
}

function Running({ code: key, label, onCopy }: { code: TotpKey; label: string; onCopy: (copied: Promise<void>, message: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState<{ key: TotpKey; step: number; code: string } | null>(null);
  const step = Math.floor(now / 1000 / key.period);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let gone = false;
    void totpCode(key, step * key.period * 1000).then((code) => {
      if (!gone) setShown({ key, step, code });
    });
    return () => {
      gone = true;
    };
  }, [key, step]);
  // Never the code of the period before.
  const code = shown && shown.key === key && shown.step === step ? shown.code : '';
  return (
    <div className={css.copied}>
      <Champ label={label} mono value={code && totpGrouped(code)} readOnly autocomplete="off" suffix={`encore ${totpLeft(key, now)} s`} />
      <Bouton
        variant="secondary"
        icon="copy"
        label="Copier"
        ariaLabel={`Copier : ${label}`}
        disabled={!code}
        onPress={() => onCopy(copySecret(code), 'Code copié.')}
      />
    </div>
  );
}
