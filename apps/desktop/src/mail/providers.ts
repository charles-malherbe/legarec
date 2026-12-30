/** Where the mailboxes of a provider are, and the password it wants from an application that is not its own (26/12/2026). */
export interface Provider {
  imap: string;
  smtp: string;
  help: string;
}
const APP_PASSWORD =
  'créez un « mot de passe d’application » dans les réglages de sécurité de votre compte, et collez-le ici. Votre mot de passe habituel est refusé.';
const known = (domains: string[], imap: string, smtp: string, help: string): [string, Provider][] => domains.map((domain) => [domain, { imap, smtp, help }]);
const PROVIDERS = new Map<string, Provider>([
  ...known(['gmail.com', 'googlemail.com'], 'imap.gmail.com', 'smtp.gmail.com', `Gmail : activez la validation en deux étapes, puis ${APP_PASSWORD}`),
  ...known(['icloud.com', 'me.com', 'mac.com'], 'imap.mail.me.com', 'smtp.mail.me.com', `iCloud : ${APP_PASSWORD}`),
  ...known(['yahoo.fr', 'yahoo.com', 'ymail.com'], 'imap.mail.yahoo.com', 'smtp.mail.yahoo.com', `Yahoo : ${APP_PASSWORD}`),
  ...known(
    ['orange.fr', 'wanadoo.fr'],
    'imap.orange.fr',
    'smtp.orange.fr',
    'Orange : si votre mot de passe est refusé, vérifiez dans votre espace client que l’accès aux logiciels de messagerie est autorisé.',
  ),
  ...known(['free.fr'], 'imap.free.fr', 'smtp.free.fr', 'Free : le mot de passe de votre messagerie.'),
  ...known(['laposte.net'], 'imap.laposte.net', 'smtp.laposte.net', 'La Poste : le mot de passe de votre messagerie.'),
  ...known(['sfr.fr', 'neuf.fr', 'cegetel.net'], 'imap.sfr.fr', 'smtp.sfr.fr', 'SFR : le mot de passe de votre messagerie.'),
]);
/** They only take the authorisation of an application registered at Microsoft, which Legarec is not. */
const MICROSOFT = /^(?:outlook|hotmail|live|msn)\.[a-z.]+$/u;

const domainOf = (address: string) => /^[^\s@]+@([^\s@]+\.[^\s@]{2,})$/u.exec(address.trim().toLowerCase())?.[1];
export const isMicrosoft = (address: string) => MICROSOFT.test(domainOf(address) ?? '');
/** The provider of an address; `known` false: its servers are guessed, and shown to be corrected. */
export function providerOf(address: string): (Provider & { known: boolean }) | null {
  const domain = domainOf(address);
  if (!domain) return null;
  const found = PROVIDERS.get(domain);
  return found
    ? { ...found, known: true }
    : {
        imap: `imap.${domain}`,
        smtp: `smtp.${domain}`,
        help: 'Les serveurs sont proposés d’après votre adresse. Corrigez-les si votre fournisseur en indique d’autres.',
        known: false,
      };
}

/** What the native side answers when it could not. */
export function troubleText(error: unknown): string {
  switch (error) {
    case 'REFUSED':
      return 'L’adresse ou le mot de passe est refusé par votre fournisseur.';
    case 'UNREACHABLE':
      return 'Le serveur de votre messagerie ne répond pas. Vérifiez votre connexion, puis réessayez.';
    case 'TOO_LARGE':
      return 'Ce message est trop volumineux pour être ouvert ici. Lisez-le sur le site de votre messagerie.';
    case 'INVALID':
      return 'Une information n’est pas valable. Vérifiez l’adresse, l’objet et le texte.';
    default:
      return 'Votre messagerie a donné une réponse inattendue. Réessayez dans un instant.';
  }
}
