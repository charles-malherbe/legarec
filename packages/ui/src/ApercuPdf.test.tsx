import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useApercuPdf } from './ApercuPdf';
import { axeViolations, renderUi } from './testing';

vi.mock('./VisionneuseMoteur', () => ({
  default: ({ name, onError }: { name: string; onError?: () => void }) => <button aria-label={name} onClick={onError} />,
}));
const saved: string[] = [];
afterEach(() => {
  saved.length = 0;
  vi.restoreAllMocks();
});
const Opener = () => {
  const show = useApercuPdf();
  return <button onClick={() => show({ blob: new Blob(['%PDF']), name: 'facture-FA-2026-0118.pdf', title: 'Facture FA-2026-0118' })}>Ouvrir</button>;
};
const open = async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:demo', revokeObjectURL: () => undefined }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  renderUi(<Opener />);
  await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
  return within(await screen.findByRole('dialog', { name: /Facture/u }));
};

it('shows the PDF first, and saves it under its name on « Télécharger » only', async () => {
  const preview = await open();
  await preview.findByRole('button', { name: 'Facture FA-2026-0118' });
  expect(saved).toEqual([]);
  expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
  await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
  expect(saved).toEqual(['facture-FA-2026-0118.pdf']);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('still gives the file when it cannot be drawn', async () => {
  const preview = await open();
  fireEvent.click(await preview.findByRole('button', { name: 'Facture FA-2026-0118' }));
  expect(preview.getByRole('alert')).toHaveTextContent('téléchargez-le');
  await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
  expect(saved).toEqual(['facture-FA-2026-0118.pdf']);
});
