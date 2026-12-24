import { describe, expect, it } from 'vitest';
import { isOutdatedDesktop } from './desktop';

describe('desktop application', () => {
  it.each([
    ['LegarecDesktop/1.0.0 (Windows)', '1.0.0', false],
    ['LegarecDesktop/1.9.0 (Mac OS X)', '1.10.0', true],
    ['LegarecDesktop/2.0.0 (Windows)', '1.10.5', false],
    ['LegarecApp/1.0.0 (Android 36)', '9.0.0', false],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', '9.0.0', false],
  ])('%s against %s', (agent, minimum, outdated) => expect(isOutdatedDesktop(agent, minimum)).toBe(outdated));
});
