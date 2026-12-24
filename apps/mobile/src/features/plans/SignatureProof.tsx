import { formatDate, planSignatureProof, type PaymentPlan } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { Button, Loading, Notice, Txt } from '../../ui/kit';

/** « 28/09/2026 à 10:42:17 », at Paris. */
const signedText = (iso: string) =>
  `${formatDate(iso)} à ${new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso))}`;

/** Who signed, when and by which code; the API computes the proof again when it is asked for. */
export function Signature({ planId, signature }: { planId: string; signature: NonNullable<PaymentPlan['signature']> }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="small">
        Signé le {signedText(signature.signedAt)} par {signature.signer} · code par {signature.channel === 'SMS' ? 'SMS' : 'e-mail'}
      </Txt>
      {open ? <Proof planId={planId} /> : <Button look="secondary" icon="shield" label="Vérifier la signature" onPress={() => setOpen(true)} />}
    </View>
  );
}

function Proof({ planId }: { planId: string }) {
  const { data, isPending } = useApi(planSignatureProof, `/payment-plans/${encodeURIComponent(planId)}/signature`);
  if (isPending) return <Loading />;
  if (!data) return <Notice tone="danger" text="La preuve de signature n’a pas pu être lue. Réessayez dans quelques instants." />;
  const valid = data.sealValid && data.documentValid;
  return (
    <>
      <Notice
        tone={valid ? 'success' : 'danger'}
        text={
          valid
            ? 'Signature vérifiée : le sceau correspond aux informations conservées et le PDF signé est intact.'
            : `Signature à contrôler : ${data.sealValid ? '' : 'le sceau ne correspond plus aux informations conservées. '}${data.documentValid ? '' : 'Le PDF lu ne correspond plus à son empreinte.'}`.trim()
        }
      />
      {[
        ['Signataire', data.signer],
        ['Date et heure', signedText(data.signedAt)],
        ['Code reçu', `${data.channel === 'SMS' ? 'Par SMS' : 'Par e-mail'} au ${data.destination}`],
        ['Adresse IP', data.ip ?? 'Non relevée'],
        ['Navigateur', data.userAgent || 'Non relevé'],
        ['Engagement coché', `« ${data.consentText} » (version du ${formatDate(data.consentVersion)})`],
        ['Empreinte du PDF lu', data.documentSha256],
        ['Sceau', data.seal],
      ].map(([label, value]) => (
        <View key={label} accessible>
          <Txt kind="small">{label}</Txt>
          <Txt selectable>{value}</Txt>
        </View>
      ))}
    </>
  );
}
