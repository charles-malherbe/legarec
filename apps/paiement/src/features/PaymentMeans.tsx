import { bicText, formatCents, ibanText, isPlaceholder, transferQrText, type PaymentInfo } from '@legarec/contracts';
import { ApiError, download } from '@legarec/platform';
import { Bouton, Faits, Onglets, useToast, useApercuPdf } from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import css from '../app/Debtor.module.css';

/** A value still in brackets (« [IBAN DU COMPTE DÉDIÉ] ») is shown as configured, never regrouped. */
const shown = (value: string, format: (value: string) => string) => (isPlaceholder(value) ? value : format(value));

/**
 * The transfer QR code (07/12/2026): the details above, the amount still owed and the reference of the case, as a banking
 * app reads them (EPC « BCD »); drawn here, never sent anywhere. Nothing while a value is between brackets.
 */
function TransferQrCode({ text, label }: { text: string; label: string }) {
  const { data } = useQuery({
    queryKey: ['transfer-qr', text],
    queryFn: async () => {
      const { toString } = await import('qrcode');
      return toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
    },
    staleTime: Infinity,
  });
  if (!data) return null;
  return (
    <figure className={css.qr}>
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(data)}`} alt={label} />
      <figcaption className={css.hint}>
        Scannez ce code avec l’application de votre banque : bénéficiaire, IBAN, montant et référence sont déjà remplis. Vérifiez-les avant de valider.
      </figcaption>
    </figure>
  );
}

/** Transfer or cheque only: no online payment form anywhere. `cents`: what is still owed, for the transfer QR code. */
export function PaymentMeans({ payment, cents }: { payment: PaymentInfo; cents?: number }) {
  const [means, setMeans] = useState<'transfer' | 'cheque'>('transfer');
  const toast = useToast();
  const copy = async (value: string, message: string) => {
    await navigator.clipboard.writeText(value);
    toast({ message });
  };
  const reference = payment.reference ?? 'Référence imprimée sur votre courrier';
  const qr =
    cents === undefined ? null : transferQrText({ holder: payment.beneficiary, iban: payment.iban, bic: payment.bic, cents, reference: payment.reference });
  // The RIB of the dedicated account, the same for everyone (question 273): nothing while a value is between brackets.
  const ribReady = ![payment.beneficiary, payment.iban, payment.bic].some(isPlaceholder);
  const [fetching, setFetching] = useState(false);
  const show = useApercuPdf();
  const fetchRib = async () => {
    setFetching(true);
    try {
      const { blob, name } = await download('/debtor/limited/rib/file');
      show({ blob, name, title: 'RIB du compte dédié' });
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined;
      toast({
        message:
          code === 'NOT_READY'
            ? 'Le RIB est en cours de préparation. Réessayez dans quelques minutes, ou recopiez les coordonnées ci-dessus.'
            : 'Le RIB n’a pas pu être téléchargé. Recopiez les coordonnées ci-dessus, ou réessayez dans un instant.',
        tone: 'danger',
      });
    } finally {
      setFetching(false);
    }
  };
  return (
    <>
      <Onglets
        label="Moyen de paiement"
        items={[
          { label: 'Virement', selected: means === 'transfer', pick: () => setMeans('transfer') },
          { label: 'Chèque', selected: means === 'cheque', pick: () => setMeans('cheque') },
        ]}
        layout={{ alignSelf: 'flex-start' }}
      />
      {means === 'transfer' ? (
        <>
          <Faits
            items={[
              ['Bénéficiaire', payment.beneficiary],
              ['IBAN', shown(payment.iban, ibanText)],
              ['BIC', shown(payment.bic, bicText)],
              ['Référence à indiquer (obligatoire)', reference],
            ]}
          />
          <div className={css.inline}>
            {/* Nothing to copy while the IBAN is still between brackets (28/12/2026). */}
            <Bouton
              variant="secondary"
              size="sm"
              icon="copy"
              label="Copier l’IBAN"
              disabled={isPlaceholder(payment.iban)}
              onPress={() => void copy(payment.iban, 'IBAN copié.')}
            />
            {payment.reference && (
              <Bouton variant="secondary" size="sm" icon="copy" label="Copier la référence" onPress={() => void copy(reference, 'Référence copiée.')} />
            )}
            <Bouton
              variant="secondary"
              size="sm"
              icon="download"
              label="Télécharger le RIB (PDF)"
              disabled={!ribReady}
              loading={fetching}
              onPress={() => void fetchRib()}
            />
          </div>
          {qr && cents !== undefined && (
            <TransferQrCode
              text={qr}
              label={`QR code de virement : ${formatCents(cents, { decimals: 'always' })} à ${payment.beneficiary}, référence ${reference}`}
            />
          )}
          <p className={css.hint}>Le dossier est mis à jour dès réception du virement (1 à 2 jours ouvrés).</p>
        </>
      ) : (
        <>
          <Faits
            items={[
              ['À l’ordre de', payment.chequeOrder],
              ['À envoyer à', payment.chequeAddress],
              ['Au dos du chèque (obligatoire)', reference],
            ]}
          />
          <p className={css.hint}>Le dossier est mis à jour après l’encaissement du chèque.</p>
        </>
      )}
    </>
  );
}
