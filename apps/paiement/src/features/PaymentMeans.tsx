import { bicText, formatCents, ibanText, isPlaceholder, transferQrText, type PaymentInfo } from '@legarec/contracts';
import { ApiError, download, saveFile } from '@legarec/platform';
import { Bouton, Onglets, useToast } from '@legarec/ui';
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
  const fetchRib = async () => {
    setFetching(true);
    try {
      const { blob, name } = await download('/debtor/limited/rib/file');
      saveFile(blob, name);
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
          <dl className={css.facts}>
            <div>
              <dt>Bénéficiaire</dt>
              <dd>{payment.beneficiary}</dd>
            </div>
            <div>
              <dt>IBAN</dt>
              <dd>{shown(payment.iban, ibanText)}</dd>
            </div>
            <div>
              <dt>BIC</dt>
              <dd>{shown(payment.bic, bicText)}</dd>
            </div>
            <div>
              <dt>Référence à indiquer (obligatoire)</dt>
              <dd>{reference}</dd>
            </div>
          </dl>
          <div className={css.inline}>
            <Bouton variant="secondary" size="sm" icon="copy" label="Copier l’IBAN" onPress={() => void copy(payment.iban, 'IBAN copié.')} />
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
          <dl className={css.facts}>
            <div>
              <dt>À l’ordre de</dt>
              <dd>{payment.chequeOrder}</dd>
            </div>
            <div>
              <dt>À envoyer à</dt>
              <dd>{payment.chequeAddress}</dd>
            </div>
            <div>
              <dt>Au dos du chèque (obligatoire)</dt>
              <dd>{reference}</dd>
            </div>
          </dl>
          <p className={css.hint}>Le dossier est mis à jour après l’encaissement du chèque.</p>
        </>
      )}
    </>
  );
}
