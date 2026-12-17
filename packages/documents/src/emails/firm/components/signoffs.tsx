import { sirenText } from '@legarec/contracts';
import type { ReactNode } from 'react';
import type { FirmConfig } from '../config';
import { colors, font, margin } from '../theme';
import { A, P, Small } from './text';
import { has } from './utils';

const signatureStyle = { ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 15, lineHeight: 1.6, color: colors.ink } as const;

/** Formule de politesse et signature des e-mails aux débiteurs. */
export function DebtorSignature({ team = 'Le service recouvrement', firmName }: { team?: string; firmName: ReactNode }) {
  return (
    <>
      <P mb={20}>Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.</P>
      <p style={signatureStyle}>
        <strong>{team}</strong>
        <br />
        <span style={{ color: colors.muted }}>{firmName}</span>
      </p>
    </>
  );
}

/** « Cordialement, L'équipe … » : e-mails aux créanciers et aux collaborateurs. */
export function TeamSignature({ firmName }: { firmName: string }) {
  return (
    <>
      <P mb={12}>Cordialement,</P>
      <p style={signatureStyle}>
        <strong>L'équipe {firmName}</strong>
      </p>
    </>
  );
}

/** Signature de l'alerte d'exploitation. */
export function OpsSignature({ firmName }: { firmName: string }) {
  return (
    <p style={{ ...signatureStyle, lineHeight: 1.65, color: colors.text }}>
      <strong>Supervision</strong>
      <br />
      <span style={{ color: colors.muted }}>{firmName}</span>
    </p>
  );
}

/** « Pour toute question, contactez-nous au … ou consultez votre dossier sur … » */
export function DebtorContactLine({ config }: { config: FirmConfig }) {
  return (
    <P>
      Pour toute question, contactez-nous au{' '}
      <A href={`tel:${config.phone_href ?? ''}`} variant="phone">
        {config.phone}
      </A>{' '}
      ou consultez votre dossier sur{' '}
      <A href={config.portal_url} variant="bold">
        {config.portal_label}
      </A>
      .
    </P>
  );
}

/** « Pour toute question, écrivez-nous à … » */
export function SupportContactLine({ config }: { config: FirmConfig }) {
  return (
    <P>
      Pour toute question, écrivez-nous à <A href={`mailto:${config.support_email}`}>{config.support_email}</A>.
    </P>
  );
}

/** Lien de secours sous un bouton. */
export function LinkFallback({ url }: { url: string }) {
  return (
    <Small>
      Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :
      <br />
      <A href={url} variant="url">
        {url}
      </A>
    </Small>
  );
}

/** « Ce lien est valable … », si la durée est connue. */
export function ExpiresNote({ expiresIn }: { expiresIn?: string | null }) {
  return has(expiresIn) ? <Small center>Ce lien est valable {expiresIn}.</Small> : null;
}

const footerText = (mb: number) =>
  ({ ...margin(0, 0, mb, 0), fontFamily: font, fontSize: 12, lineHeight: 1.65, color: colors.footerText, textAlign: 'center' }) as const;

/** Dernière ligne du pied de page : nom, SIREN (groupé « 512 384 920 », 17/12/2026) et téléphone. */
export function FooterIdentity({ name, siren, phone }: { name: string; siren?: string | null; phone?: string | null }) {
  return (
    <p style={footerText(0)}>
      {name}
      {has(siren) ? ` | SIREN ${sirenText(siren)}` : null}
      {has(phone) ? ` | Tél. ${phone}` : null}
    </p>
  );
}

/** Pied de page des 22 e-mails de l'application (expéditeur sans réponse). */
export function AppFooter({ config }: { config: FirmConfig }) {
  return (
    <>
      <p style={footerText(8)}>Ce message vous est envoyé automatiquement : merci de ne pas y répondre.</p>
      <FooterIdentity name={config.firm_name} siren={config.firm_siren} phone={config.phone} />
    </>
  );
}

/**
 * Mentions légales des relances (ancien bloc imposé `mentions_recouvrement`).
 * Ce contenu par défaut ne reprend que le rappel de l'article L. 111-8 du CPCE, comme le
 * substitut d'aperçu d'origine. Passez le bloc complet avec la prop `mentions` des relances.
 */
export function MentionsRecouvrement() {
  return (
    <p
      style={{
        ...margin(0, 0, 12, 0),
        fontFamily: font,
        fontSize: 11,
        lineHeight: 1.65,
        color: colors.footerText,
        textAlign: 'center',
      }}
    >
      Rappel légal (article L111-8 du Code des procédures civiles d'exécution) : « Les frais de recouvrement entrepris sans titre
      exécutoire restent à la charge du créancier, sauf s'ils concernent un acte dont l'accomplissement est prescrit par la loi au
      créancier. Toute clause contraire est réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut
      demander au juge de l'exécution de mettre à la charge du débiteur de mauvaise foi tout ou partie des frais directement causés
      par l'acte de recouvrement. »
    </p>
  );
}

/** Pied de page des relances : mentions, invitation à répondre, identité du cabinet. */
export function RecoveryFooter({
  mentions,
  reference,
  name,
  siren,
  phone,
}: {
  mentions?: ReactNode;
  reference: string;
  name: string;
  siren?: string | null;
  phone?: string | null;
}) {
  return (
    <>
      {mentions ?? <MentionsRecouvrement />}
      <p style={footerText(8)}>
        Message de service relatif au dossier de recouvrement n° {reference}. Vous pouvez répondre directement à ce message.
      </p>
      <FooterIdentity name={name} siren={siren} phone={phone} />
    </>
  );
}
