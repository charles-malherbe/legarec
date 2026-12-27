import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EcranVerrouillage, type ReponseDeverrouillage } from './EcranVerrouillage';
import { axeViolations, renderUi } from './testing';

/** 14 h 05 in Paris. */
const LOCKED_AT = '2026-12-13T13:05:00.000Z';
const GROUP = 'Bonjour Camille, tapez votre code à 4 chiffres.';
const digits = () => [1, 2, 3, 4].map((index) => screen.getByLabelText(`Chiffre ${index} du code de verrouillage`));
/** `lockedAt`: null when the screen is not told the time of the lock. */
const show = (answers: ReponseDeverrouillage[], lockedAt: string | null = LOCKED_AT) => {
  const onUnlock = vi.fn(async () => answers.shift() ?? { ok: true as const });
  const onSignOut = vi.fn();
  renderUi(<EcranVerrouillage firstName="Camille" initials="CL" lockedAt={lockedAt ?? undefined} onUnlock={onUnlock} onSignOut={onSignOut} />);
  return { onUnlock, onSignOut };
};
afterEach(() => vi.useRealTimers());

describe('EcranVerrouillage', () => {
  it('greets the person, and sends the four digits as soon as they are typed, from the keyboard alone', async () => {
    const { onUnlock } = show([{ ok: true }]);
    expect(screen.getByRole('heading', { level: 1, name: 'Espace verrouillé' })).toBeVisible();
    expect(screen.getByText(/Bonjour Camille/u)).toBeVisible();
    expect(screen.getByRole('img', { name: 'Camille' })).toHaveTextContent('CL');
    // The logo of the media kit, as the file (17/12/2026).
    expect(screen.getByRole('img', { name: 'Legarec, cabinet de recouvrement' })).toBeVisible();
    expect(digits()[0]).toHaveFocus();
    // Typed digits are never shown.
    expect(digits()[0]).toHaveAttribute('type', 'password');
    await userEvent.keyboard('2580');
    expect(onUnlock).toHaveBeenCalledWith('2580');
  });

  it('says when the espace was locked, in Paris time', () => {
    show([]);
    const when = screen.getByText(/^Verrouillé/u);
    expect(when).toHaveTextContent('Verrouillé le 13/12/2026 à 14 h 05');
    expect(when.querySelector('time')).toHaveAttribute('datetime', LOCKED_AT);
  });

  it('takes the moment it appears when the time of the lock is not given', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T07:42:00.000Z'));
    show([], null);
    // Locked today: the date is already over the card.
    expect(screen.getByText(/^Verrouillé/u)).toHaveTextContent('Verrouillé à 08 h 42');
  });

  it('leaves nothing of the former page in the title of the tab', () => {
    document.title = 'Bâtiplus SAS · Débiteurs · Legarec';
    show([]);
    expect(document.title).toBe('Espace verrouillé · Legarec');
  });

  it('names the four boxes with their visible label, and tells what to type in them', () => {
    show([]);
    expect(screen.getByText(/^Bonjour Camille/u)).toBeVisible();
    expect(screen.getByRole('group', { name: GROUP })).toHaveAccessibleDescription('Après 5 codes incorrects, la session se ferme.');
  });

  it('announces a wrong code with the attempts left, marks the boxes and empties them', async () => {
    show([{ ok: false, attemptsLeft: 3 }]);
    await userEvent.keyboard('1470');
    expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect. 3 essais restants avant la déconnexion.');
    expect(screen.getByRole('group', { name: GROUP })).toHaveAccessibleDescription('Code incorrect. 3 essais restants avant la déconnexion.');
    for (const input of digits()) {
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('aria-invalid', 'true');
    }
    expect(digits()[0]).toHaveFocus();
  });

  it('asks for the four digits when fewer are sent, and goes back to the first empty box', async () => {
    const { onUnlock } = show([]);
    await userEvent.keyboard('25{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez les 4 chiffres de votre code.');
    expect(digits()[2]).toHaveFocus();
    expect(onUnlock).not.toHaveBeenCalled();
    await userEvent.keyboard('80');
    expect(onUnlock).toHaveBeenCalledWith('2580');
  });

  it('says that the session is closed after the fifth wrong code', async () => {
    show([
      { ok: false, attemptsLeft: 1 },
      { ok: false, closed: true },
    ]);
    await userEvent.keyboard('1470');
    expect(await screen.findByText('Code incorrect. 1 essai restant avant la déconnexion.')).toBeVisible();
    await userEvent.keyboard('1470');
    expect(await screen.findByText('Trop de codes incorrects : votre session est fermée. Reconnectez-vous.')).toBeVisible();
  });

  it('signs out, for someone else or for the person who forgot the code', async () => {
    const { onSignOut, onUnlock } = show([]);
    expect(screen.getByText(/^Code oublié \?/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser le mot de passe' }));
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(onSignOut).toHaveBeenCalledTimes(2);
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it('keeps the focus in the card, from the code to « Se déconnecter » and back', async () => {
    show([]);
    expect(digits()[0]).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toHaveFocus();
    await userEvent.tab();
    expect(digits()[0]).toHaveFocus();
  });

  it('tells the attempts before the first refusal, and no longer once a refusal says how many are left', async () => {
    show([{ ok: false, attemptsLeft: 4 }]);
    expect(screen.getByText('Après 5 codes incorrects, la session se ferme.')).toBeVisible();
    await userEvent.keyboard('1470');
    expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect. 4 essais restants avant la déconnexion.');
    expect(screen.queryByText('Après 5 codes incorrects, la session se ferme.')).toBeNull();
  });

  it('moves to the next box at each digit, and back with Retour arrière, which takes the last digit away', async () => {
    const { onUnlock } = show([]);
    await userEvent.keyboard('2');
    expect(digits()[1]).toHaveFocus();
    await userEvent.keyboard('5');
    expect(digits()[2]).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    expect(digits()[1]).toHaveFocus();
    expect(digits()[1]).toHaveValue('');
    expect(digits()[0]).toHaveValue('2');
    await userEvent.keyboard('{Backspace}{Backspace}');
    expect(digits()[0]).toHaveFocus();
    expect(digits()[0]).toHaveValue('');
    // What is not a digit is left out.
    await userEvent.keyboard('2a5 8-0');
    expect(onUnlock).toHaveBeenCalledExactlyOnceWith('2580');
  });

  it('takes the top row of a French keyboard without Maj, and the keypad without Verr. Num.', async () => {
    const { onUnlock } = show([]);
    const press = (key: string, code: string, more = {}) => fireEvent.keyDown(document.activeElement!, { key, code, ...more });
    press('é', 'Digit2');
    press('(', 'Digit5');
    // A key held down, or a shortcut, is no digit.
    press('(', 'Digit5', { repeat: true });
    press('8', 'Digit8', { ctrlKey: true });
    press('ArrowUp', 'Numpad8');
    expect(onUnlock).not.toHaveBeenCalled();
    press('Insert', 'Numpad0');
    expect(onUnlock).toHaveBeenCalledExactlyOnceWith('2580');
  });

  it('takes the digits typed after a click beside the boxes, and the focus when the window is found again', async () => {
    const { onUnlock } = show([]);
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.body).toHaveFocus();
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(digits()[0]).toHaveFocus();
    act(() => (document.activeElement as HTMLElement).blur());
    await userEvent.keyboard('2580');
    expect(onUnlock).toHaveBeenCalledExactlyOnceWith('2580');
  });

  it('sends a code pasted at once, its digits only, wherever it is pasted', async () => {
    const { onUnlock } = show([]);
    await userEvent.click(digits()[2]!);
    // A box chosen out of turn: the first empty one takes the digits.
    expect(digits()[0]).toHaveFocus();
    await userEvent.paste('Code : 25 80');
    expect(onUnlock).toHaveBeenCalledExactlyOnceWith('2580');
    expect(digits()[3]).toHaveFocus();
  });

  it('completes the digits already typed with a part pasted', async () => {
    const { onUnlock } = show([]);
    await userEvent.keyboard('2');
    await userEvent.paste('58');
    expect(digits()[3]).toHaveFocus();
    expect(onUnlock).not.toHaveBeenCalled();
    await userEvent.keyboard('0');
    expect(onUnlock).toHaveBeenCalledExactlyOnceWith('2580');
  });

  it('opens the keypad of the digits on a phone, and keeps nothing for the browser to fill in', () => {
    show([]);
    for (const input of digits()) {
      expect(input).toHaveAttribute('inputmode', 'numeric');
      expect(input).toHaveAttribute('autocomplete', 'off');
    }
  });

  it('is a single stop for Tab: from the code straight to the ways out', async () => {
    show([]);
    expect(digits().filter((input) => input.tabIndex === 0)).toEqual([digits()[0]]);
    await userEvent.keyboard('25');
    expect(digits().filter((input) => input.tabIndex === 0)).toEqual([digits()[2]]);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Utiliser le mot de passe' })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(digits()[2]).toHaveFocus();
  });

  it('keeps the focus on the boxes while the code is checked, says so, and sends it once', async () => {
    let answer: (value: ReponseDeverrouillage) => void = () => undefined;
    const onUnlock = vi.fn(() => new Promise<ReponseDeverrouillage>((resolve) => (answer = resolve)));
    renderUi(<EcranVerrouillage firstName="Camille" initials="CL" lockedAt={LOCKED_AT} onUnlock={onUnlock} onSignOut={() => undefined} />);
    await userEvent.keyboard('1470');
    expect(await screen.findByText('Vérification du code…')).toBeVisible();
    // Said in the region that stays under the boxes, not lost with a disabled field.
    expect(screen.getByText('Vérification du code…').closest('[aria-live="polite"]')).not.toBeNull();
    expect(digits()[3]).toHaveFocus();
    expect(digits()[3]).toHaveAttribute('readonly');
    expect(screen.getByRole('group', { name: GROUP })).toHaveAttribute('aria-busy', 'true');
    await userEvent.keyboard('{Enter}5');
    expect(onUnlock).toHaveBeenCalledOnce();
    await act(async () => answer({ ok: false, attemptsLeft: 3 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect. 3 essais restants avant la déconnexion.');
    expect(screen.queryByText('Vérification du code…')).toBeNull();
    expect(digits()[0]).toHaveFocus();
  });

  it('ties the refusal to the four boxes, under them, until the next try', async () => {
    show([{ ok: false, attemptsLeft: 2 }]);
    await userEvent.keyboard('1470');
    const alert = await screen.findByRole('alert');
    const group = screen.getByRole('group', { name: GROUP });
    expect(group.getAttribute('aria-describedby')).toBe(alert.id);
    // Right under the boxes.
    expect(group.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Typing again keeps the attempts left in sight.
    await userEvent.keyboard('25');
    expect(screen.getByRole('alert')).toHaveTextContent('Code incorrect. 2 essais restants avant la déconnexion.');
  });

  it('says that the code could not be checked when sending it fails', async () => {
    const onUnlock = vi.fn(() => Promise.reject(new Error('network')));
    renderUi(<EcranVerrouillage firstName="Camille" initials="CL" lockedAt={LOCKED_AT} onUnlock={onUnlock} onSignOut={() => undefined} />);
    await userEvent.keyboard('2580');
    expect(await screen.findByRole('alert')).toHaveTextContent('Le code n’a pas pu être vérifié. Réessayez.');
    expect(digits()[0]).toHaveFocus();
  });

  it('tells how long ago the espace was locked, and the time of day, as the clock moves', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    // 14 h 32 in Paris, 27 minutes after the lock.
    vi.setSystemTime(new Date('2026-12-13T13:32:00.000Z'));
    show([]);
    expect(screen.getByText(/^Verrouillé/u)).toHaveTextContent('Verrouillé à 14 h 05, il y a 27 min');
    expect(screen.getByText('14 h 32')).toBeVisible();
    expect(screen.getByText('Dimanche 13 décembre 2026')).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText(/^Verrouillé/u)).toHaveTextContent('il y a 28 min');
    expect(screen.getByText('14 h 33')).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(60 * 60_000);
    });
    expect(screen.getByText(/^Verrouillé/u)).toHaveTextContent('il y a 1 h 28');
  });

  it('says « il y a moins d’une minute » as the screen appears', () => {
    show([], null);
    expect(screen.getByText(/^Verrouillé/u)).toHaveTextContent('il y a moins d’une minute');
  });

  it('has no accessibility violation, a refused code included', async () => {
    const { container } = renderUi(
      <EcranVerrouillage
        firstName="Camille"
        initials="CL"
        lockedAt={LOCKED_AT}
        onUnlock={async () => ({ ok: false, attemptsLeft: 2 })}
        onSignOut={() => undefined}
      />,
    );
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.keyboard('1470');
    await screen.findByRole('alert');
    expect(await axeViolations(container)).toEqual([]);
  });
});
