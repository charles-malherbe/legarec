import { z } from 'zod';
import { atMost, EMAIL_MAX } from './limits';
import { role, session } from './roles';

/** Beyond, the hash would cost more than the password protects. */
export const PASSWORD_MAX = 200;
export const loginRequest = z.object({
  email: z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX)),
  password: z.string().min(1, { error: 'Saisissez votre mot de passe.' }).max(PASSWORD_MAX, atMost(PASSWORD_MAX)),
  portal: z.enum(['espace', 'partenaires']),
});
/**
 * Sign-in identifier of a collaborator, « prénom.nom » (user request of 19/12/2026): lower case, without accents, a hyphen
 * for a space or an apostrophe, `[a-z0-9.-]` only; a figure after it for a homonym (`jean.dupont2`). Drawn by PostgreSQL
 * when the account is created (`app.free_login`), changed in « Équipe ». Never for a creditor, who signs in with their address.
 */
export const STAFF_LOGIN_MAX = 60;
export const STAFF_LOGIN_SHAPE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;
const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ı: 'i' };
/**
 * What was typed in « Identifiant », as it is compared: an address stays an address (trimmed, lower case); anything else is
 * written as an identifier is, whatever its accents, capitals, spaces or apostrophes (« Jérôme D'Arc » → `jerome.d-arc`).
 */
export function normalizeSignInId(value: string): string {
  const typed = value.trim().toLowerCase();
  if (typed.includes('@')) return typed;
  return typed
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[œæßøłđı]/gu, (letter) => LIGATURES[letter] ?? letter)
    .replace(/[\s'’ʼ_]+/gu, '-')
    .replace(/[^a-z0-9.-]/gu, '')
    .replace(/-{2,}/gu, '-')
    .replace(/(^|\.)-+|-+(?=\.|$)/gu, '$1');
}
/** « Identifiant » of the sign-in to the espace: the identifier, or the e-mail address, as before (19/12/2026). */
export const signInIdentifier = z.string().trim().min(1, { error: 'Saisissez votre identifiant ou votre adresse e-mail.' }).max(EMAIL_MAX, atMost(EMAIL_MAX));
export const staffLoginRequest = z.object({
  identifier: signInIdentifier,
  password: loginRequest.shape.password,
  portal: z.literal('espace'),
});
/** An identifier chosen in « Équipe »: typed as it may be, kept as it is compared. */
export const staffLogin = z
  .string()
  .max(STAFF_LOGIN_MAX * 2, atMost(STAFF_LOGIN_MAX * 2))
  .transform(normalizeSignInId)
  .pipe(
    z
      .string()
      .min(3, { error: 'Au moins 3 caractères.' })
      .max(STAFF_LOGIN_MAX, atMost(STAFF_LOGIN_MAX))
      .regex(STAFF_LOGIN_SHAPE, { error: 'Lettres sans accent, chiffres, points et traits d’union seulement (prénom.nom).' }),
  );
export const loginResponse = z.discriminatedUnion('status', [
  // `session` is only sent to the staff portal; the creditors' portal reads /auth/session.
  z.object({ status: z.literal('OK'), session: session.nullable() }),
  z.object({ status: z.literal('TWO_FACTOR'), methods: z.array(z.enum(['TOTP', 'WEBAUTHN'])) }),
  // Required of this account, which has none yet: set up before anything else.
  z.object({ status: z.literal('SETUP_REQUIRED') }),
  z.object({ status: z.literal('WRONG_PORTAL'), portal: z.enum(['espace', 'partenaires']), url: z.string() }),
]);
export const loginError = z.object({
  /** UNAUTHORIZED: too late, the password has to be given again. */
  code: z.enum(['INVALID_CREDENTIALS', 'LOCKED', 'INVALID_CODE', 'TOO_MANY', 'UNAUTHORIZED']),
  attemptsLeft: z.number().int().optional(),
});
export type LoginResponse = z.infer<typeof loginResponse>;
/** Eight codes, shown once; empty when the account still has some. */
export const backupCodes = z.object({ backupCodes: z.array(z.string()) });
export const setupDone = backupCodes.extend({ session: session.nullable() });

/**
 * Code of the lock screen (12/12/2026): four digits that open again a session locked after thirty minutes without activity,
 * or by « Verrouiller ». Never a proof of identity.
 */
export const UNLOCK_CODE_LENGTH = 4;
/** Too easy to guess: the same digit four times, or four digits that follow each other, up or down (0000, 1234, 9876…). */
export function weakUnlockCode(code: string): boolean {
  const digits = [...code].map(Number);
  const steps = new Set(digits.slice(1).map((digit, index) => digit - digits[index]!));
  return steps.size === 1 && [0, 1, -1].includes([...steps][0]!);
}
const FOUR_DIGITS = { error: 'Saisissez 4 chiffres.' };
export const unlockCodeBody = z.object({
  code: z
    .string()
    .regex(/^\d{4}$/u, FOUR_DIGITS)
    .refine((code) => !weakUnlockCode(code), { error: 'Ce code est trop simple : évitez 4 chiffres identiques ou qui se suivent.' }),
});
export const unlockCodeForm = unlockCodeBody
  .extend({ confirmation: z.string() })
  .refine((value) => value.code === value.confirmation, { path: ['confirmation'], error: 'Les deux codes ne sont pas identiques.' });
export const unlockBody = z.object({ code: z.string().regex(/^\d{4}$/u, FOUR_DIGITS) });
/** What the espace is told of a locked session: whom to greet, nothing else. */
export const lockedSession = z.object({ locked: z.literal(true), firstName: z.string(), initials: z.string() });
export type LockedSession = z.infer<typeof lockedSession>;
export const staffSessionAnswer = z.union([session, lockedSession]);
/** INVALID_CODE: `attemptsLeft`; LOCKED: `closed` when the fifth wrong code has closed the session. */
export const unlockError = z.object({
  code: z.enum(['INVALID_CODE', 'LOCKED', 'NOT_LOCKED', 'TOO_MANY', 'UNAUTHORIZED']),
  attemptsLeft: z.number().int().optional(),
  closed: z.boolean().optional(),
});

/** Asked again before what matters most, when the last proof is older than that (questions 122 and 134). */
export const PROOF_MINUTES = 10;
export const proofMethod = z.enum(['PASSWORD', 'TOTP', 'WEBAUTHN']);
export const proofNeeded = z.object({ methods: z.array(proofMethod).min(1) });
/** LOCKED: whether the session was closed with it. */
export const proofError = z.object({
  code: z.enum(['INVALID_PROOF', 'LOCKED', 'TOO_MANY', 'INVALID', 'UNAUTHORIZED']),
  attemptsLeft: z.number().int().optional(),
  closed: z.boolean().optional(),
});
/**
 * Actions that need a recent proof, as the window names them. Those that are not always sensitive are decided by the API:
 * a setting that identifies the firm, a second factor added to another one.
 */
export const SENSITIVE_ACTIONS = {
  'DELETE /account/two-factor': 'Retirer la double authentification',
  'PUT /account/unlock-code': 'Choisir un code de verrouillage',
  'PUT /account/role': 'Changer mon propre rôle',
  'DELETE /account/unlock-code': 'Retirer le code de verrouillage',
  'POST /account/vault/:id/reveal': 'Ouvrir un mot de passe du coffre',
  'POST /account/two-factor/totp': 'Ajouter une application d’authentification',
  'POST /account/two-factor/totp/verify': 'Ajouter une application d’authentification',
  'POST /account/two-factor/webauthn': 'Ajouter une clé de sécurité',
  'POST /account/two-factor/webauthn/verify': 'Ajouter une clé de sécurité',
  'POST /members/:id/reset-2fa': 'Réinitialiser la double authentification d’un collaborateur',
  'POST /members/:id/invitation-link': 'Tirer un lien d’activation à remettre',
  'PUT /members/:id/role': 'Changer le rôle d’un collaborateur',
  'POST /members/:id/erase': 'Supprimer un compte',
  'POST /mailboxes/:id/remove': 'Supprimer une boîte e-mail',
  'PUT /delegations/:holder/:kind': 'Donner ou retirer une délégation',
  'PUT /settings/:scope/:id': 'Modifier les identifiants du cabinet',
  'POST /creditors/:id/bank-accounts': 'Enregistrer le compte de reversement d’un créancier',
  'POST /creditors/:id/bank-accounts/:accountId/confirm': 'Confirmer le compte de reversement d’un créancier',
  'POST /secrets': 'Ajouter un secret',
  'POST /secrets/:id/rotate': 'Renouveler un secret',
  'POST /secrets/:id/revoke': 'Révoquer un secret',
  'POST /service-accounts': 'Créer un compte de service',
  'POST /api-keys': 'Créer une clé d’API',
  'POST /api-keys/:id/revoke': 'Révoquer une clé d’API',
  'POST /service-accounts/:id/renew': 'Renouveler le jeton d’un compte de service',
  'POST /service-accounts/:id/revoke': 'Révoquer un compte de service',
  // Comptabilité (17/12/2026): what changes where the money of the commission comes from, and who reads the account.
  'PUT /accounting/switch': 'Changer la date de bascule de la commission',
  'POST /accounting/bank/connection': 'Connecter le compte dédié',
} as const;
export type SensitiveAction = keyof typeof SENSITIVE_ACTIONS;
/** Model of a real path; null when it is not one of them. */
export function sensitiveAction(method: string, path: string): SensitiveAction | null {
  const parts = path.split('?')[0]!.split('/').filter(Boolean);
  const found = (Object.keys(SENSITIVE_ACTIONS) as SensitiveAction[]).find((key) => {
    const [verb, model = ''] = key.split(' ');
    const expected = model.split('/').filter(Boolean);
    return verb === method && expected.length === parts.length && expected.every((part, index) => part.startsWith(':') || part === parts[index]);
  });
  return found ?? null;
}

/** Holder of a link of reset or of invitation. */
export const linkInfo = z.object({
  email: z.email(),
  firstName: z.string(),
  invitedBy: z.string().optional(),
  role: role.optional(),
  twoFactorRequired: z.boolean(),
});
export type LinkInfo = z.infer<typeof linkInfo>;
/**
 * Why a link of reset or of invitation no longer works (13/12/2026): replaced by a later one (the last one drawn is the only
 * one that works), already used, an invitation whose password is chosen but whose second factor was not set within the
 * quarter of an hour, or past its time. Absent when the API tells nothing: a link unknown (never drawn, cancelled with its
 * invitation, purged two days after its end), an account disabled, a portal closed, the other portal.
 */
export const LINK_GONE_REASONS = ['REPLACED', 'USED', 'SETUP_EXPIRED', 'EXPIRED'] as const;
export type LinkGoneReason = (typeof LINK_GONE_REASONS)[number];
export const linkGone = z.object({ code: z.literal('EXPIRED'), reason: z.enum(LINK_GONE_REASONS).optional() });
export const totpKey = z.object({ totpKey: z.string() });

const TOO_SHORT = { error: 'Le mot de passe doit comporter au moins 12 caractères.' };
/** Spaces around it do not count. */
export const newPassword = z
  .string()
  .min(12, TOO_SHORT)
  .max(PASSWORD_MAX, atMost(PASSWORD_MAX))
  .refine((value) => value.trim().length >= 12, TOO_SHORT);
