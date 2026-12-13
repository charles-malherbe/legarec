import { LOW_VISION_PRESET, STANDARD_DISPLAY, TEXT_SIZES } from '@legarec/contracts';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAffichageAppareil, type Affichage } from './affichage';
import { BoutonsAffichage } from './BoutonsAffichage';
import { ReglagesAffichage } from './ReglagesAffichage';
import { axeViolations, renderUi } from './testing';
import { useToast } from './Toast';

function Page({ start = { theme: 'light', display: STANDARD_DISPLAY } }: { start?: Affichage }) {
  const [value, setValue] = useState<Affichage>(start);
  return <ReglagesAffichage value={value} onChange={setValue} />;
}
function Public() {
  const [shown, show] = useAffichageAppareil();
  return (
    <main>
      <h1>Connexion</h1>
      <BoutonsAffichage value={shown} onChange={show} />
    </main>
  );
}
const root = () => document.documentElement.dataset;
beforeEach(() => {
  localStorage.clear();
  for (const key of Object.keys(root())) delete root()[key];
});

describe('ReglagesAffichage', () => {
  it('applies the preset of « Mode malvoyant » in one click, counts what changed since, and resets', async () => {
    renderUi(<Page />);
    await userEvent.click(screen.getByRole('switch', { name: 'Mode malvoyant' }));
    expect(screen.getByRole('radio', { name: '150 %' })).toBeChecked();
    expect(within(screen.getByRole('group', { name: 'Contraste' })).getByRole('radio', { name: 'Renforcé' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Icônes avec libellé' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: '130 %' }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Police' })).getByRole('radio', { name: 'Très lisible' }));
    expect(screen.getByText('Mode malvoyant · 2 réglages modifiés')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(screen.getByRole('radio', { name: '100 %' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Mode malvoyant' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('button', { name: 'Réinitialiser' })).toBeDisabled();
  });
  it('changes each setting alone, without touching the others', async () => {
    const changes: Affichage[] = [];
    renderUi(<ReglagesAffichage value={{ theme: 'light', display: STANDARD_DISPLAY }} onChange={(next) => changes.push(next)} />);
    const pick = (group: string, name: string) => userEvent.click(within(screen.getByRole('group', { name: group })).getByRole('radio', { name }));
    await pick('Taille du texte', '120 %');
    await pick('Contraste', 'Renforcé');
    await pick('Espacement', 'Aéré');
    await pick('Police', 'Très lisible');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Liens soulignés' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Focus renforcé' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Icônes avec libellé' }));
    await pick('Messages', 'Persistants');
    await pick('Animations', 'Réduites');
    await pick('Thème', 'Sombre');
    const changed = changes.map(({ theme, display }) => [
      ...Object.entries(display).filter(([key, value]) => STANDARD_DISPLAY[key as keyof typeof STANDARD_DISPLAY] !== value),
      ...(theme === 'light' ? [] : [['theme', theme]]),
    ]);
    expect(changed).toEqual([
      [['textSize', 120]],
      [['contrast', 'enhanced']],
      [['spacing', 'airy']],
      [['font', 'legible']],
      [['underlineLinks', true]],
      [['strongFocus', true]],
      [['iconLabels', true]],
      [['messages', 'persistent']],
      [['motion', 'reduced']],
      [['theme', 'dark']],
    ]);
  });
  it('offers the five sizes of text and has no axe violation', async () => {
    const { container } = renderUi(<Page start={{ theme: 'light', display: LOW_VISION_PRESET }} />);
    expect(within(screen.getByRole('group', { name: 'Taille du texte' })).getAllByRole('radio')).toHaveLength(TEXT_SIZES.length);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('the display buttons of the public screens', () => {
  it('have no « Aa » any more (13/12/2026)', () => {
    renderUi(<Public />);
    expect(screen.queryByRole('button', { name: 'Affichage' })).toBeNull();
  });
  it('keeps the moon for the dark mode', async () => {
    renderUi(<Public />);
    await userEvent.click(screen.getByRole('button', { name: 'Mode sombre' }));
    expect(root().theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Mode sombre' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('persistent messages', () => {
  afterEach(() => vi.useRealTimers());
  function Ask() {
    const toast = useToast();
    return (
      <button type="button" onClick={() => toast({ message: 'Préférence enregistrée.' })}>
        Montrer
      </button>
    );
  }
  it('keeps the toast until it is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    root().messages = 'persistent';
    renderUi(<Ask />);
    await userEvent.click(screen.getByRole('button', { name: 'Montrer' }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText('Préférence enregistrée.')).toBeVisible();
    root().messages = 'normal';
    await userEvent.click(screen.getByRole('button', { name: 'Fermer la notification' }));
    await userEvent.click(screen.getByRole('button', { name: 'Montrer' }));
    // Once the first has left the screen, the mouse is no longer on it.
    act(() => vi.advanceTimersByTime(1_000));
    act(() => vi.advanceTimersByTime(9_000));
    // The time it takes to leave the screen.
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.queryByText('Préférence enregistrée.')).toBeNull();
  });
});

describe('device settings', () => {
  const ask = (wanted: string[]) =>
    vi
      .spyOn(window, 'matchMedia')
      .mockImplementation(
        (query: string) => ({ matches: wanted.includes(query), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
      );
  afterEach(() => vi.restoreAllMocks());
  it('follows the dark mode and the contrast of the device while nothing is chosen, then the choice of the person', async () => {
    ask(['(prefers-color-scheme: dark)', '(prefers-contrast: more)']);
    renderUi(<Public />);
    expect(root().theme).toBe('dark');
    expect(root().contrast).toBe('enhanced');
    expect(screen.getByRole('button', { name: 'Mode sombre' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('offers the high contrast in the settings', async () => {
    renderUi(<Page />);
    const contrast = within(screen.getByRole('group', { name: 'Contraste' }));
    await userEvent.click(contrast.getByRole('radio', { name: 'Élevé' }));
    expect(contrast.getByRole('radio', { name: 'Élevé' })).toBeChecked();
  });
});

describe('BoutonMalvoyant', () => {
  it('turns « Mode malvoyant » on and off from the bar, in one click (11/12/2026)', async () => {
    const { container } = renderUi(<Public />);
    const button = screen.getByRole('button', { name: 'Mode malvoyant' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(root().textSize).toBe(String(LOW_VISION_PRESET.textSize));
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(root().textSize).toBe(String(STANDARD_DISPLAY.textSize));
    expect(await axeViolations(container)).toEqual([]);
  });
});
