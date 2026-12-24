import { daysLater } from '@legarec/contracts';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export interface Week {
  /** Monday first; null before the first day. */
  days: (string | null)[];
  /** Named above the first week that starts in it. */
  month: string;
}
/** A column a week from Monday, as the web portal draws them. */
export function weeksOf(from: string, to: string): Week[] {
  const monday = daysLater(from, -((new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7));
  const weeks: Week[] = [];
  let last = '';
  for (let start = monday; start <= to; start = daysLater(start, 7)) {
    const days = Array.from({ length: 7 }, (_, index) => daysLater(start, index)).map((day) => (day < from || day > to ? null : day));
    const month = days.find(Boolean)?.slice(5, 7) ?? '';
    weeks.push({ days, month: month && month !== last ? MONTHS[Number(month) - 1]! : '' });
    last = month;
  }
  return weeks;
}
/** 0 for a day without anything, then 1 to 4: the darker, the more was done. */
export const levelOf = (value: number, highest: number) => (value <= 0 || highest === 0 ? 0 : Math.min(4, Math.floor((value / highest) * 4 - 1e-9) + 1));
