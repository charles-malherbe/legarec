/** « 2,15 » in hundredths of a point; null when it is not a rate. */
export function parseRate(text: string): number | null {
  const match = /^(\d{1,2})(?:[,.](\d{1,2}))?\s*%?$/u.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}
const decimals = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
/** « 2,15 », as it is typed. */
export const rateText = (bp: number) => (bp / 100).toLocaleString('fr-FR', decimals);
export const percent = (bp: number) => `${rateText(bp)} %`;
export const semesterLabel = (day: string) => `${day.slice(5, 7) === '01' ? '1er' : '2d'} semestre ${day.slice(0, 4)}`;
/** The semester before, the current one (chosen first) and the next two. */
export function semesters(today: string): string[] {
  const first = Number(today.slice(0, 4)) * 2 + (Number(today.slice(5, 7)) <= 6 ? 0 : 1);
  return [-1, 0, 1, 2].map((step) => `${Math.floor((first + step) / 2)}-${(first + step) % 2 === 0 ? '01' : '07'}-01`);
}
