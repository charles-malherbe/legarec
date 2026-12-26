import type { NotificationItem } from '@legarec/contracts';
import { expect, it } from 'vitest';
import { noticeChoices, noticeDays } from './notices';

const item = (id: string, kind: NotificationItem['kind'], day: NotificationItem['day']): NotificationItem => ({
  id,
  kind,
  day,
  unread: false,
  time: '11:38',
  text: id,
  meta: '',
  href: '/debiteurs',
  cta: '',
});
const items = [item('a', 'PAYMENT', 'TODAY'), item('b', 'LITIGATION', 'EARLIER'), item('c', 'PAYMENT', 'EARLIER')];

it('offers the subjects there are, and nothing to choose with one alone', () => {
  expect(noticeChoices(items).map(({ label }) => label)).toEqual(['Toutes · 3', 'Paiements · 2', 'Contentieux · 1']);
  expect(noticeChoices([items[0]!, items[2]!])).toEqual([]);
});
it('groups them by day, without an empty one', () => {
  const read = (choice: Parameters<typeof noticeDays>[1]) => noticeDays(items, choice).map((group) => [group.title, group.items.map(({ id }) => id)]);
  expect(read('all')).toEqual([
    ['Aujourd’hui', ['a']],
    ['Plus tôt', ['b', 'c']],
  ]);
  expect(read('LITIGATION')).toEqual([['Plus tôt', ['b']]]);
});
