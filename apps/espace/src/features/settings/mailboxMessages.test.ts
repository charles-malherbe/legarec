import { describe, expect, it } from 'vitest';
import { ApiError } from '../../app/api';
import { problemText, refusalText } from './mailboxMessages';

const refused = (status: number, body: unknown) => new ApiError(status, body);

describe('the messages of the mailboxes (10/12/2026)', () => {
  it('say each refusal of the API in French', () => {
    expect(refusalText(refused(409, { code: 'ADDRESS_TAKEN' }))).toBe('Cette adresse existe déjà : choisissez-en une autre.');
    expect(refusalText(refused(409, { code: 'HOLDER_HAS_MAILBOX' }))).toMatch(/déjà une boîte/);
    expect(refusalText(refused(409, { code: 'HOLDER_ACTIVE' }))).toMatch(/désactivez d’abord son compte/);
    expect(refusalText(refused(409, { code: 'INCONNU' }))).toMatch(/a changé entre-temps/);
    expect(refusalText(refused(422, { code: 'INVALID', fields: ['address'] }))).toMatch(/ne correspond pas/);
    expect(refusalText(refused(403, { code: 'PROOF_REQUIRED' }))).toMatch(/identité/);
    expect(refusalText(refused(403, { code: 'FORBIDDEN' }))).toMatch(/Votre rôle/);
    expect(refusalText(refused(404, {}))).toMatch(/n’existe plus/);
    expect(refusalText(refused(429, {}))).toMatch(/Trop de demandes/);
    expect(refusalText(refused(503, {}))).toMatch(/rien n’a été enregistré/);
    expect(refusalText(new TypeError('Failed to fetch'))).toMatch(/ne répond pas/);
  });
  it('say why OVH refused, and what to do', () => {
    expect(problemText('RIGHTS', false)).toMatch(/Secrets.*Supprimez cette ligne/s);
    expect(problemText('UNREACHABLE', true)).toMatch(/Relancez la suppression/);
    expect(problemText('ADDRESS_EXISTS', false)).toMatch(/changez alors son mot de passe/);
  });
});
