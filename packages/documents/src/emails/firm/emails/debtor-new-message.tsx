import { exampleConfig, type FirmConfig } from '../config';
import { A, AppEmail, Block, Button, DebtorContactLine, DebtorSignature, H1, has, P } from '../components';
import { colors } from '../theme';

/** Nouveau message du cabinet. Destinataire : débiteur. */
export interface DebtorNewMessageProps {
  config: FirmConfig;
  case: { reference: string };
  /** Créancier mandant. */
  creditor?: { name?: string | null } | null;
  message?: {
    /** Objet du message. */
    subject?: string | null;
    /** Date du message. */
    sent_at?: string | null;
  } | null;
  /** Lien du bouton ; à défaut, l'espace débiteur. */
  action_url?: string | null;
}

export const subject = (p: DebtorNewMessageProps) => `Nouveau message concernant votre dossier ${p.case.reference}`;

export default function DebtorNewMessage(props: DebtorNewMessageProps) {
  const { config, case: dossier, creditor, message, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Un nouveau message vous attend dans votre espace, dossier ${dossier.reference}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Nouveau message concernant votre dossier</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Un nouveau message de nos services concernant le dossier n° <strong>{dossier.reference}</strong>
          {has(creditor?.name) ? ` (créancier : ${creditor.name})` : null} est disponible dans votre espace en ligne
          {has(message?.sent_at) ? ` depuis le ${message.sent_at}` : null}.
        </P>
        {has(message?.subject) ? (
          <P>
            Objet : <strong>{message.subject}</strong>
          </P>
        ) : null}
        <P>
          Pour des raisons de confidentialité, son contenu n'est consultable qu'après identification sur{' '}
          <A href={config.portal_url} variant="bold">
            {config.portal_label}
          </A>
          , avec votre SIREN et votre code de paiement.
        </P>
      </Block>
      <Block top={8} bottom={8}>
        <Button href={action_url || config.portal_url}>Lire le message</Button>
      </Block>
      <Block top={24} bottom={36}>
        <DebtorContactLine config={config} />
        <DebtorSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

DebtorNewMessage.PreviewProps = {
  config: exampleConfig,
  case: { reference: '533 591 210 00026' },
  creditor: { name: 'OMNES EDUCATION' },
  message: { subject: "Votre proposition d'échéancier", sent_at: '24/11/2026' },
  action_url: 'https://paiement.legarec.fr/messages',
} satisfies DebtorNewMessageProps;
