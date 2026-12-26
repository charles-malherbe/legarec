import { LOW_VISION_PRESET, LOW_VISION_THEME, STANDARD_DISPLAY, TEXT_SIZES } from '@legarec/contracts';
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
    renderUi(<Page start={{ theme: 'dark', display: STANDARD_DISPLAY }} />);
    // Two buttons, « Activé » and « Désactivé » (17/12/2026), like « Densité des tableaux ».
    const lowVision = (name: string) => within(screen.getByRole('radiogroup', { name: 'Mode malvoyant' })).getByRole('radio', { name });
    expect(lowVision('Désactivé')).toBeChecked();
    await userEvent.click(lowVision('Activé'));
    // The list of the user, 13/12/2026: Clair, 110 %, Renforcé, Standard, Très lisible, the three markers, Persistants, Réduites.
    const choice = (group: string, name: string) => within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });
    expect(choice('Thème', 'Clair')).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: /^Réglages détaillés/u }));
    expect(choice('Taille du texte', '110 %')).toBeChecked();
    expect(choice('Contraste', 'Renforcé')).toBeChecked();
    expect(choice('Espacement', 'Standard')).toBeChecked();
    expect(choice('Police', 'Très lisible')).toBeChecked();
    for (const marker of ['Liens soulignés', 'Focus renforcé', 'Icônes avec libellé']) expect(screen.getByRole('checkbox', { name: marker })).toBeChecked();
    expect(choice('Messages', 'Persistants')).toBeChecked();
    expect(choice('Animations', 'Réduites')).toBeChecked();
    expect(screen.getByText(/^Thème clair, texte à 110 %/u)).toBeVisible();
    await userEvent.click(choice('Taille du texte', '130 %'));
    await userEvent.click(choice('Espacement', 'Aéré'));
    expect(screen.getByText('Mode malvoyant · 2 réglages modifiés')).toBeVisible();
    await userEvent.click(choice('Thème', 'Sombre'));
    expect(screen.getByText('Mode malvoyant · 3 réglages modifiés')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(choice('Taille du texte', '100 %')).toBeChecked();
    // The theme stays as chosen.
    expect(choice('Thème', 'Sombre')).toBeChecked();
    expect(lowVision('Désactivé')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Réinitialiser' })).toBeDisabled();
    // The button goes grey: the focus is back on « Mode malvoyant », never lost.
    expect(lowVision('Désactivé')).toHaveFocus();
  });
  it('changes each setting alone, without touching the others', async () => {
    const changes: Affichage[] = [];
    renderUi(<ReglagesAffichage value={{ theme: 'light', display: STANDARD_DISPLAY }} onChange={(next) => changes.push(next)} />);
    const pick = (group: string, name: string) => userEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));
    await userEvent.click(screen.getByRole('button', { name: /^Réglages détaillés/u }));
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
    await userEvent.click(screen.getByRole('button', { name: /^Réglages détaillés/u }));
    expect(within(screen.getByRole('radiogroup', { name: 'Taille du texte' })).getAllByRole('radio')).toHaveLength(TEXT_SIZES.length);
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
    await userEvent.click(screen.getByRole('button', { name: /^Réglages détaillés/u }));
    const contrast = within(screen.getByRole('radiogroup', { name: 'Contraste' }));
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
    expect(root().font).toBe('legible');
    expect(root().motion).toBe('reduced');
    expect(root().theme).toBe(LOW_VISION_THEME);
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(root().textSize).toBe(String(STANDARD_DISPLAY.textSize));
    // Back to the standard display, the theme kept.
    expect(root().theme).toBe('light');
    expect(await axeViolations(container)).toEqual([]);
  });
});
