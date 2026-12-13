import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EcranVerrouillage, type ReponseDeverrouillage } from './EcranVerrouillage';
import { axeViolations, renderUi } from './testing';

/** 14 h 05 in Paris. */
const LOCKED_AT = '2026-12-13T13:05:00.000Z';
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
    // The brand of the media kit, its name set in the text of the page.
    expect(screen.getByText('Legarec')).toBeVisible();
    expect(digits()[0]).toHaveFocus();
    // Typed digits are never shown.
    expect(digits()[0]).toHaveAttribute('type', 'password');
    await userEvent.keyboard('2580');
    expect(onUnlock).toHaveBeenCalledWith('2580');
  });

  it('says when the espace was locked, in Paris time', () => {
    show([]);
    const when = screen.getByText(/^Verrouillé le/u);
    expect(when).toHaveTextContent('Verrouillé le 13/12/2026 à 14 h 05');
    expect(when.querySelector('time')).toHaveAttribute('datetime', LOCKED_AT);
  });

  it('takes the moment it appears when the time of the lock is not given', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T07:42:00.000Z'));
    show([], null);
    expect(screen.getByText(/^Verrouillé le/u)).toHaveTextContent('Verrouillé le 13/12/2026 à 08 h 42');
  });

  it('leaves nothing of the former page in the title of the tab', () => {
    document.title = 'Bâtiplus SAS · Débiteurs · Legarec';
    show([]);
    expect(document.title).toBe('Espace verrouillé · Legarec');
  });

  it('names the four boxes with their visible label, and tells what to type in them', () => {
    show([]);
    expect(screen.getByText('Code de verrouillage')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Code de verrouillage' })).toHaveAccessibleDescription(
      'Bonjour Camille. Saisissez votre code de verrouillage à 4 chiffres pour reprendre là où vous en étiez. Après 5 codes incorrects, la session se ferme.',
    );
  });

  it('announces a wrong code with the attempts left, marks the boxes and empties them', async () => {
    show([{ ok: false, attemptsLeft: 3 }]);
    await userEvent.keyboard('1470');
    expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect. 3 essais restants avant la déconnexion.');
    expect(screen.getByRole('group', { name: 'Code de verrouillage' })).toHaveAccessibleDescription('Code incorrect. 3 essais restants avant la déconnexion.');
    for (const input of digits()) {
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('aria-invalid', 'true');
    }
    expect(digits()[0]).toHaveFocus();
  });

  it('asks for the four digits when fewer are sent, and goes back to the first empty box', async () => {
    const { onUnlock } = show([]);
    await userEvent.keyboard('25');
    await userEvent.click(screen.getByRole('button', { name: 'Déverrouiller' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Reconnectez-vous avec votre mot de passe' }));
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
