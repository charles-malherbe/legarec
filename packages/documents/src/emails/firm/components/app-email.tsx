import type { ReactNode } from 'react';
import type { FirmConfig } from '../config';
import { PaymentMethods } from './blocks';
import { FirmHeader } from './header';
import { EmailLayout } from './layout';
import { AppFooter } from './signoffs';
import { has } from './utils';

/**
 * Gabarit des 22 e-mails de l'application : en-tête du cabinet (logo ou texte),
 * pied de page « merci de ne pas répondre », logo négatif en mode sombre si configuré.
 */
export function AppEmail({
  config,
  subject,
  preview,
  barColor,
  children,
}: {
  config: FirmConfig;
  subject: string;
  preview: string;
  barColor: string;
  children: ReactNode;
}) {
  return (
    <EmailLayout
      subject={subject}
      preview={preview}
      barColor={barColor}
      header={<FirmHeader config={config} />}
      footer={<AppFooter config={config} />}
      darkLogo={has(config.logo_dark_url)}
    >
      {children}
    </EmailLayout>
  );
}

/** « Moyens de paiement » avec les coordonnées bancaires de la configuration du cabinet. */
export function FirmPaymentMethods({ config, reference }: { config: FirmConfig; reference: string }) {
  return (
    <PaymentMethods
      holder={config.account_holder}
      bankName={config.bank_name}
      iban={config.iban}
      bic={config.bic}
      reference={reference}
      payee={config.cheque_payee}
      address={config.cheque_address}
    />
  );
}
