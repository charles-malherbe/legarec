import { readTotp, totpText, VAULT_ENTRIES_MAX, vaultEntryBody, type Session, type VaultEntryBody, type VaultKind } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';

type Info = { request: Request; params: Record<string, unknown> };
type Kept = VaultEntryBody & { id: string; kind: VaultKind; updatedOn: string };
const staff = (session: Session) => session.role !== 'CREDITOR';
/** Invented sites and values: never those of a real account. */
const seed = (): Kept[] => [
  {
    id: 'v1',
    kind: 'LOGIN',
    name: 'Annonces légales',
    site: 'https://annonces.exemple.fr',
    login: 'cabinet-legarec',
    password: 'exemple-fictif-1',
    note: '',
    updatedOn: '2026-11-12T09:00:00.000Z',
  },
  {
    id: 'v2',
    kind: 'LOGIN',
    name: 'Registre des sociétés',
    site: 'https://registre.exemple.fr/connexion',
    login: '7788990011',
    password: 'exemple-fictif-2',
    note: 'Compte du cabinet, facturé au trimestre.',
    totp: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    updatedOn: '2026-12-03T09:00:00.000Z',
  },
  {
    id: 'v3',
    kind: 'CODE',
    name: 'Wi-Fi de la salle de réunion',
    site: '',
    login: 'Salle-exemple',
    password: 'code-fictif-3',
    note: '',
    updatedOn: '2026-12-10T09:00:00.000Z',
  },
  {
    id: 'v4',
    kind: 'NOTE',
    name: 'Codes de secours',
    site: '',
    login: '',
    password: '',
    note: 'Texte fictif : à garder pour soi.',
    updatedOn: '2026-12-15T09:00:00.000Z',
  },
];
const vaults = new Map<string, Kept[]>();
let next = 5;
export const resetPersonalVaults = () => vaults.clear();
/** Each one their own, as the policies of the table say. */
const own = (session: Session) => {
  const items = vaults.get(session.userId) ?? seed();
  vaults.set(session.userId, items);
  return items;
};
const find = (session: Session, { params }: Info) => own(session).find((item) => item.id === params.id);
const invalid = (fields: string[]) => HttpResponse.json({ code: 'INVALID', fields }, { status: 422 });
const read = async (request: Request) => vaultEntryBody.safeParse(await request.json());
/** Kept as the API does: the key alone, for a site only. */
const sealed = (item: Kept) => {
  const key = item.kind === 'LOGIN' ? readTotp(item.totp ?? '') : null;
  return Object.assign(item, { totp: key ? totpText(key) : '' });
};

export const personalVaultHandlers = [
  http.get(
    '/api/account/vault',
    guarded(staff, (_info, session) =>
      HttpResponse.json({
        items: own(session)
          .map(({ id, kind, name, site, login, totp, updatedOn }) => ({ id, kind, name, site, login, twoFactor: !!totp, updatedOn }))
          .sort((one, other) => one.name.localeCompare(other.name, 'fr')),
      }),
    ),
  ),
  http.post(
    '/api/account/vault',
    guarded<Info>(staff, async ({ request }, session) => {
      const parsed = await read(request);
      if (!parsed.success) return invalid(parsed.error.issues.map((issue) => String(issue.path[0])));
      if (own(session).length >= VAULT_ENTRIES_MAX) return HttpResponse.json({ code: 'VAULT_FULL' }, { status: 409 });
      own(session).push(sealed({ kind: 'LOGIN', ...parsed.data, id: `v${next++}`, updatedOn: new Date().toISOString() }));
      audit(session, 'Élément ajouté à son coffre personnel');
      return done();
    }),
  ),
  http.put(
    '/api/account/vault/:id',
    guarded<Info>(staff, async (info, session) => {
      const parsed = await read(info.request);
      if (!parsed.success) return invalid(parsed.error.issues.map((issue) => String(issue.path[0])));
      const item = find(session, info);
      if (!item) return notFound();
      sealed(Object.assign(item, parsed.data, { updatedOn: new Date().toISOString() }));
      audit(session, 'Élément modifié dans son coffre personnel');
      return done();
    }),
  ),
  http.post(
    '/api/account/vault/:id/reveal',
    guarded<Info>(staff, (info, session) => {
      const item = find(session, info);
      if (!item) return notFound();
      audit(session, 'Élément ouvert dans son coffre personnel');
      return HttpResponse.json({ password: item.password, note: item.note, totp: item.totp ?? '' });
    }),
  ),
  http.delete(
    '/api/account/vault/:id',
    guarded<Info>(staff, (info, session) => {
      const item = find(session, info);
      if (!item) return notFound();
      vaults.set(
        session.userId,
        own(session).filter((kept) => kept !== item),
      );
      audit(session, 'Élément supprimé de son coffre personnel');
      return done();
    }),
  ),
];
