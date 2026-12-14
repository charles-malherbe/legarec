import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { Differences } from './Differences';
import { EditeurCode, type EditeurCodeHandle } from './EditeurCode';
import { axeViolations, renderUi } from './testing';

const TEXT = '<p>Madame,</p>\n<p>{{dossier.reference}}</p>\n<p>Merci.</p>';
function Field({ wrap = false }: { wrap?: boolean }) {
  const [value, setValue] = useState(TEXT);
  const editor = useRef<EditeurCodeHandle>(null);
  return (
    <>
      <EditeurCode ref={editor} label="Fichier" help="Handlebars et HTML." value={value} onChange={setValue} marks={new Map([[2, 'error']])} wrap={wrap} />
      <button type="button" onClick={() => editor.current?.insert('{{date.jour}}')}>
        Insérer
      </button>
      <button type="button" onClick={() => editor.current?.goToLine(2, ['{{inconnu}}', '{{dossier.reference}}'])}>
        Aller
      </button>
      <output aria-label="Texte">{value}</output>
    </>
  );
}

it('is a labelled text box with the number of each line, the lines with a problem marked', async () => {
  const { container } = renderUi(<Field />);
  const box = screen.getByRole('textbox', { name: 'Fichier' });
  expect(box).toHaveAttribute('aria-describedby');
  expect(box).toHaveAttribute('wrap', 'off');
  expect(box).toHaveAttribute('spellcheck', 'false');
  const numbers = container.querySelectorAll('[aria-hidden="true"] span');
  expect([...numbers].map((item) => item.textContent)).toEqual(['1', '2', '3']);
  expect(numbers[1]).toHaveAttribute('data-mark', 'error');
  expect(await axeViolations(container)).toEqual([]);
});

it('leads to a line and selects what a check names there, then writes at the cursor', async () => {
  renderUi(<Field />);
  const box = screen.getByRole('textbox', { name: 'Fichier' }) as HTMLTextAreaElement;
  await userEvent.click(screen.getByRole('button', { name: 'Aller' }));
  await waitFor(() => expect(box).toHaveFocus());
  expect(TEXT.slice(box.selectionStart, box.selectionEnd)).toBe('{{dossier.reference}}');
  box.setSelectionRange(3, 3);
  await userEvent.click(screen.getByRole('button', { name: 'Insérer' }));
  expect(screen.getByRole('status', { name: 'Texte' }).textContent).toBe(`<p>{{date.jour}}${TEXT.slice(3)}`);
  fireEvent.change(box, { target: { value: 'a\nb' } });
  expect(screen.getByRole('status', { name: 'Texte' }).textContent).toBe('a\nb');
});

it('folds long lines on demand, without numbers', () => {
  const { container } = renderUi(<Field wrap />);
  expect(screen.getByRole('textbox', { name: 'Fichier' })).toHaveAttribute('wrap', 'soft');
  expect(container.querySelector('[aria-hidden="true"] span')).toBeNull();
});

it('shows the lines changed between two texts, or says there is none', async () => {
  const { container, unmount } = renderUi(<Differences label="Changements" previous={TEXT} current={TEXT.replace('Merci.', 'Merci beaucoup.')} />);
  expect(screen.getByRole('region', { name: 'Changements' })).toHaveTextContent('Merci beaucoup.');
  expect(await axeViolations(container)).toEqual([]);
  unmount();
  renderUi(<Differences label="Changements" previous={TEXT} current={TEXT} />);
  expect(screen.getByText('Aucun changement par rapport à la version en service.')).toBeVisible();
});
