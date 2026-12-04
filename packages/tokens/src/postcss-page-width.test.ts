import postcss from 'postcss';
import { expect, it } from 'vitest';
import pageWidth from './postcss-page-width.mjs';

const run = async (css: string) => (await postcss([pageWidth()]).process(css, { from: undefined })).css;

it('turns the width thresholds into queries on the page, in em of the text', async () => {
  expect(await run('@media (max-width: 1023px) { .a { color: red } }')).toBe('@container page (max-width: 63.9375em) { .a { color: red } }');
  expect(await run('@media (min-width: 600px) and (max-width: 959px) { .a { color: red } }')).toBe(
    '@container page (min-width: 37.5em) and (max-width: 59.9375em) { .a { color: red } }',
  );
  // Inside the page, even when the rule names it as an ancestor.
  expect(await run(":root[data-theme='dark'] .a {} @media (max-width: 767px) { :root[data-theme='dark'] .a { color: red } }")).toContain(
    '@container page (max-width: 47.9375em)',
  );
});
it('leaves alone what a query on the page cannot express or reach', async () => {
  for (const css of [
    '@media (pointer: coarse), (max-width: 767px) { button { min-height: 44px } }',
    '@media (prefers-reduced-motion: reduce) { * { animation: none } }',
    '@media (max-width: 48em) { .a { color: red } }',
    "@media (max-width: 767px) { :root[data-theme='dark'] { --x: 1 } }",
    '@media (max-width: 767px) { html { font-size: 90% } }',
  ])
    expect(await run(css)).toBe(css);
});
