import { setNativeHost, type NativeHost } from '@legarec/platform';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VisionneuseMoteur from './VisionneuseMoteur';

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pages = () => document.querySelectorAll('body > [data-print] img');

describe('« Imprimer »', () => {
  beforeEach(() => {
    HTMLImageElement.prototype.decode = async () => undefined;
  });
  afterEach(() => setNativeHost(null));

  it('is not there in a browser, which has its own', () => {
    render(<VisionneuseMoteur url={PICTURE} name="Accusé" />);
    expect(screen.queryByRole('button', { name: 'Imprimer' })).toBeNull();
  });
  it('gives the system the document alone, and forgets it with the viewer', async () => {
    const print = vi.fn(async () => expect(pages()).toHaveLength(1));
    setNativeHost({ print } as unknown as NativeHost);
    render(<VisionneuseMoteur url={PICTURE} name="Accusé" />);
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    await userEvent.keyboard('{Control>}p{/Control}');
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    expect(pages()).toHaveLength(1);
    cleanup();
    expect(pages()).toHaveLength(0);
  });
  it('says so when the system refuses', async () => {
    setNativeHost({ print: () => Promise.reject(new Error('FAILED')) } as unknown as NativeHost);
    render(<VisionneuseMoteur url={PICTURE} name="Accusé" />);
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('L’impression n’a pas pu être préparée');
  });
});
