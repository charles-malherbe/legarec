const LA_POSTE = '356000000';

/** Luhn: every second digit from the right doubled, its own digits added, the total a multiple of ten. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const digit = Number(digits.at(-1 - index));
    const value = index % 2 ? digit * 2 : digit;
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

/** Nine digits whose key is right. */
export function isSiren(digits: string): boolean {
  return /^\d{9}$/u.test(digits) && digits !== '000000000' && luhn(digits);
}

/**
 * Fourteen digits whose key is right, and whose SIREN is one. La Poste has more establishments than the key allows: theirs
 * follow another rule, the plain sum of the fourteen digits is a multiple of five (its head office follows Luhn).
 */
export function isSiret(digits: string): boolean {
  if (!/^\d{14}$/u.test(digits) || !isSiren(digits.slice(0, 9))) return false;
  if (luhn(digits)) return true;
  return digits.startsWith(LA_POSTE) && [...digits].reduce((sum, digit) => sum + Number(digit), 0) % 5 === 0;
}
