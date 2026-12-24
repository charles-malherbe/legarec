import type { Session } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { canOpen, screensFor } from './access';

const as = (role: Session['role'], activeDelegations: Session['activeDelegations'] = []) => ({ userId: 'u1', role, activeDelegations }) as unknown as Session;
const opened = (user: Session) => ['/facturation', '/tresorerie', '/enrichissement', '/equipe', '/rapports'].filter((path) => canOpen(path, user));

describe('pages that steer the firm', () => {
  it('opens each to the roles of the web portal', () => {
    expect(opened(as('CLAIMS_OFFICER'))).toEqual(['/rapports']);
    expect(opened(as('COLLECTION_MANAGER'))).toEqual(['/enrichissement', '/equipe', '/rapports']);
    expect(opened(as('COLLECTION_MANAGER', ['ADMINISTRATIVE']))).toHaveLength(5);
    expect(opened(as('DIRECTOR'))).toHaveLength(5);
  });
  it('finds a page by its name, only when it opens', () => {
    expect(screensFor(as('DIRECTOR'), 'treso').map(({ path }) => path)).toEqual(['/tresorerie']);
    expect(screensFor(as('CLAIMS_OFFICER'), 'equipe')).toEqual([]);
    expect(screensFor(as('DIRECTOR'), '')).toEqual([]);
  });
});
