import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  installed: true,
  takes: true,
  broken: false,
  dialler: true,
  kept: new Map<string, string>(),
  done: [] as string[],
  asked: [] as string[],
  answer: 'cancel' as 'cancel' | 'tcx' | 'phone',
}));
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    hasTcx: () => phone.installed,
    dialWithTcx: (number: string) => {
      if (phone.broken) throw new Error('No activity');
      if (phone.installed && phone.takes) phone.done.push(`3cx ${number}`);
      return phone.installed && phone.takes;
    },
    openTcx: () => {
      if (phone.installed) phone.done.push('3cx open');
      return phone.installed;
    },
  }),
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => Promise.resolve(phone.kept.get(key) ?? null),
  setItemAsync: (key: string, value: string) => Promise.resolve(void phone.kept.set(key, value)),
}));
vi.mock('react-native', () => ({
  Linking: {
    openURL: (url: string) => {
      if (url.startsWith('tel:') && !phone.dialler) return Promise.reject(new Error('No dialler'));
      phone.done.push(url);
      return Promise.resolve();
    },
  },
  Alert: {
    alert: (title: string) => void phone.asked.push(title),
  },
}));
const { askWith, call, callsWith, chooseCallsWith } = await import('./links');

describe('a call', () => {
  beforeEach(() => {
    Object.assign(phone, { installed: true, takes: true, broken: false, dialler: true, done: [], asked: [], answer: 'cancel' });
    phone.kept.clear();
    askWith((installed) => {
      phone.asked.push(installed ? 'refused' : 'absent');
      return Promise.resolve(phone.answer);
    });
  });
  it('leaves from 3CX, without a question', async () => {
    expect(await call('06 12 34 56 78')).toBe(true);
    expect([phone.done, phone.asked]).toEqual([['3cx +33612345678'], []]);
  });
  it('never leaves from the line of the colleague before they say so', async () => {
    phone.installed = false;
    expect(await call('06 12 34 56 78')).toBe(false);
    expect([phone.done, phone.asked]).toEqual([[], ['absent']]);
    phone.answer = 'phone';
    expect(await call('06 12 34 56 78')).toBe(true);
    expect(phone.done).toEqual(['tel:+33612345678']);
  });
  it('is given up when nobody can be asked', async () => {
    phone.installed = false;
    askWith(() => Promise.resolve('phone'))();
    expect(await call('06 12 34 56 78')).toBe(false);
    expect(phone.done).toEqual([]);
  });
  it('proposes to install 3CX, or opens it when it did not take the number', async () => {
    phone.installed = false;
    phone.answer = 'tcx';
    expect(await call('0612345678')).toBe(false);
    expect(phone.done).toEqual(['market://details?id=com.tcx.sipphone14']);
    Object.assign(phone, { installed: true, broken: true, done: [], asked: [], answer: 'tcx' });
    expect(await call('0612345678')).toBe(false);
    expect([phone.done, phone.asked]).toEqual([['3cx open'], ['refused']]);
  });
  it('leaves from the phone when it was chosen, and says when it cannot', async () => {
    expect(await callsWith()).toBe('tcx');
    await chooseCallsWith('phone');
    expect(await call('+32 2 555 12 12')).toBe(true);
    expect([phone.done, phone.asked]).toEqual([['tel:+3225551212'], []]);
    phone.dialler = false;
    expect(await call('0612345678')).toBe(false);
    expect(phone.asked).toEqual(['Appel impossible']);
  });
});
