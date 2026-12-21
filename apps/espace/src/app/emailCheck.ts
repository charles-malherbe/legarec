import { emailChecker } from '@legarec/ui';

/** Asks the API about an address a colleague has just typed (19/12/2026): `ChampEmail`. */
export const checkEmail = emailChecker('/email-check');
