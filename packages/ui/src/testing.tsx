import '@testing-library/jest-dom/vitest';
import { cssVariablesResolver, espaceTheme } from '@legarec/tokens';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { ConfirmProvider } from './Confirm';
import { ToastProvider } from './Toast';

export function renderUi(element: ReactElement, path = '/') {
  return render(
    <MantineProvider theme={espaceTheme} cssVariablesResolver={cssVariablesResolver} env="test">
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <ConfirmProvider>{element}</ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>
    </MantineProvider>,
  );
}

/** Colour contrast needs a real browser: it is covered by the Playwright runs. */
export async function axeViolations(node: Element) {
  const result = await axe.run(node, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
  return result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((item) => item.html).join(' | ')}`);
}

/** A figure whose unit is written apart (`Chiffre`): finds the element that holds the whole of it, `48 200 €` or `12 %`. */
export function figureText(text: string | RegExp) {
  const flat = (value: string | null | undefined) => (value ?? '').replace(/\s+/gu, ' ').trim();
  const same = (value: string) => (typeof text === 'string' ? value === text : text.test(value));
  return (_content: string, element: Element | null) =>
    element !== null && same(flat(element.textContent)) && ![...element.children].some((child) => same(flat(child.textContent)));
}
/** A text split among elements, such as a SIRET shown by `Identifiant`: finds the element that holds the whole of it. */
export const wholeText = figureText;

/** The elements whose text the click-to-call extension of the firm never reads (3CX Click2Call 5.0.0.171, `content.js`). */
const NOT_READ_BY_CLICK_TO_CALL = new Set([
  'A',
  'SCRIPT',
  'IMG',
  'TCXSPAN',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'TCXTEMP',
  'TCXPHONE',
  'PRE',
  'CODE',
  'STYLE',
  'CANVAS',
]);
/** Its pattern of a phone number, as it ships, matched in one text node at a time. */
const CLICK_TO_CALL_NUMBER =
  /(^|\s)([(])?([+]?)[-.()]*[ ]?([0-9]{1,4})([)])?[-. ()]*([0-9]{1,4})[-. ()/]*([0-9]{1,4})[-. ]*([0-9]{0,4})[-. ]*([0-9]{0,4})[-. ]*([0-9]{0,4})[-. ]*([0-9]{0,4})($|\s|[;,])/gu;

/**
 * What the click-to-call extension of the firm would turn into call links in `node` (13/12/2026), done as it does: it goes
 * down the HTML elements but those it never reads and those being edited, reads each text node on its own (no-break
 * spaces as spaces), takes the last match of its pattern again and again, and links the matches of 7 to 15 digits. What it
 * hides first (web addresses, IP addresses, dates) is not hidden here: such a match is reported too.
 */
export function clickToCallNumbers(node: Element): string[] {
  const linked: string[] = [];
  const read = (text: string) => {
    let rest = text.replace(/\u00a0/gu, ' ');
    for (;;) {
      const last = [...rest.matchAll(CLICK_TO_CALL_NUMBER)].at(-1)?.[0];
      if (last === undefined) return;
      const digits = last.replace(/[^0-9+]/gu, '');
      if (digits.length >= 7 && digits.length <= 15) linked.push(last.trim());
      // Each match read is set aside, as the extension does: the loop ends when none is left.
      rest = rest.replace(last, '\u0000');
    }
  };
  const walk = (element: Element) => {
    for (const child of element.childNodes)
      if (child instanceof HTMLElement && !NOT_READ_BY_CLICK_TO_CALL.has(child.tagName) && !child.isContentEditable) walk(child);
    for (const child of element.childNodes) if (child instanceof Text) read(child.data);
  };
  walk(node);
  return linked;
}

/** The SIREN, SIRET and VAT numbers (three groups of three digits) the click-to-call extension would link in `node`. */
export const linkedIdentifiers = (node: Element) => clickToCallNumbers(node).filter((number) => /\d{3} \d{3} \d{3}/u.test(number));

/**
 * Types a code into the boxes of a `ChampCode` (« Code à 6 chiffres… »), found by its label or given: a paste from the first
 * box, which replaces what was there and completes the code at once.
 */
export async function enterCode(field: string | RegExp | HTMLElement, code: string) {
  const group = field instanceof HTMLElement ? field : await screen.findByRole('group', { name: field });
  const first = group.querySelector('input');
  if (!first) throw new Error('No box in this code field.');
  await userEvent.click(first);
  await userEvent.paste(code);
}
