import { proofError, proofNeeded, SENSITIVE_ACTIONS, sensitiveAction } from '@legarec/contracts';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, onProofRequired } from '../lib/api';
import { ApiError } from '../lib/client';
import { useAuth } from '../lib/session';
import { Sheet } from '../ui/feedback';
import { Button, Field, Notice, Txt } from '../ui/kit';

interface Request {
  action: string;
  password: boolean;
  /** Only a security key is registered: this application cannot read one. */
  keyOnly: boolean;
  answer: (given: boolean) => void;
}
const plural = (count: number) => `Il vous reste ${count} tentative${count > 1 ? 's' : ''}.`;

/** Asks for a proof of identity when the API does, before what matters most, then lets the action go on. */
export function ProofOfIdentity() {
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);
  useEffect(() => {
    /** Two actions at the same time: one window, one answer. */
    let waiting: Promise<boolean> | null = null;
    const ask = async (method: string, path: string) => {
      let methods: z.infer<typeof proofNeeded>['methods'];
      try {
        ({ methods } = await api(proofNeeded, '/auth/proof'));
      } catch {
        return false;
      }
      const key = sensitiveAction(method, path);
      return new Promise<boolean>((answer) => {
        const next = {
          action: key ? SENSITIVE_ACTIONS[key] : 'Action sensible',
          password: methods.includes('PASSWORD'),
          keyOnly: !methods.includes('PASSWORD') && !methods.includes('TOTP'),
          answer,
        };
        pending.current = next;
        setRequest(next);
      });
    };
    const stop = onProofRequired((method, path) => (waiting ??= ask(method, path).finally(() => (waiting = null))));
    return () => {
      stop();
      // Nothing goes on once the session it was asked for is gone.
      pending.current?.answer(false);
    };
  }, []);
  if (!request) return null;
  return (
    <Proof
      request={request}
      onEnd={(given) => {
        pending.current = null;
        setRequest(null);
        request.answer(given);
      }}
    />
  );
}

function Proof({ request, onEnd }: { request: Request; onEnd: (given: boolean) => void }) {
  const auth = useAuth();
  const { action, password, keyOnly } = request;
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const code = value.replace(/\s/gu, '');
  const give = async () => {
    setBusy(true);
    setError('');
    try {
      const body = password ? { method: 'PASSWORD', password: value } : { method: code.replace(/\D/gu, '').length === 8 ? 'BACKUP_CODE' : 'TOTP', code };
      await api(z.undefined(), '/auth/proof', { method: 'POST', body });
      onEnd(true);
    } catch (failure) {
      setValue('');
      setBusy(false);
      const status = failure instanceof ApiError ? failure.status : 0;
      const known = failure instanceof ApiError ? proofError.safeParse(failure.body).data : undefined;
      // Closed by the failures, or elsewhere: the server says where the session stands.
      if (status === 401 || (status === 423 && known?.closed)) {
        onEnd(false);
        return void auth.refresh();
      }
      setError(
        status === 423
          ? 'Trop de tentatives. Réessayez dans 15 minutes. Rien n’a été enregistré.'
          : status === 429
            ? 'Trop de demandes. Attendez une minute, puis réessayez.'
            : known?.code === 'INVALID_PROOF'
              ? `${password ? 'Mot de passe incorrect.' : 'Code incorrect.'} ${plural(known.attemptsLeft ?? 0)}`
              : status === 422
                ? 'Ce code ne convient pas.'
                : 'Le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.',
      );
    }
  };
  return (
    <Sheet
      title="Confirmez votre identité"
      description={action}
      busy={busy}
      onClose={() => onEnd(false)}
      foot={
        <>
          {!keyOnly && <Button label="Continuer" busy={busy} disabled={!value.trim()} onPress={() => void give()} />}
          <Button label="Annuler" look="secondary" disabled={busy} onPress={() => onEnd(false)} />
        </>
      }
    >
      {keyOnly ? (
        <Notice
          tone="info"
          title="Clé de sécurité demandée"
          text="Votre compte n’a qu’une clé de sécurité, que l’application ne lit pas. Faites cette action dans l’application web, ou ajoutez-y une application d’authentification."
        />
      ) : (
        <>
          <Txt color="text-2">Cette action est sensible : prouvez que c’est bien vous. Rien n’est enregistré avant.</Txt>
          {password ? (
            <Field
              label="Mot de passe"
              secret
              autoFocus
              value={value}
              error={error}
              onChangeText={setValue}
              autoCapitalize="none"
              autoComplete="current-password"
            />
          ) : (
            <Field
              label="Code à 6 chiffres"
              help="Celui de votre application d’authentification, ou un code de secours à 8 chiffres."
              autoFocus
              value={value}
              error={error}
              onChangeText={setValue}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={11}
            />
          )}
        </>
      )}
    </Sheet>
  );
}
