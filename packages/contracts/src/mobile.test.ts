import { describe, expect, it } from 'vitest';
import { isOutdatedApp } from './mobile';

describe('version of the phone application', () => {
  it.each([
    ['LegarecApp/1.2.3 (Android 36)', '1.2.3', false],
    ['LegarecApp/1.2.3 (Android 36)', '1.2.4', true],
    ['LegarecApp/1.10.0 (iPhone 26.1)', '1.9.9', false],
    ['LegarecApp/1.9.9 (Android 36)', '2.0.0', true],
    ['LegarecApp/2.0.0 (Android 36)', '1.9.9', false],
    ['Mozilla/5.0 (Linux; Android 16) Chrome/140.0.0.0', '9.0.0', false],
    ['LegarecApp/abc (Android 36)', '9.0.0', false],
    ['', '9.0.0', false],
  ])('%s against %s', (agent, minimum, outdated) => expect(isOutdatedApp(agent, minimum)).toBe(outdated));
});
