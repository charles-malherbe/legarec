import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EcranVerrouillage, type ReponseDeverrouillage } from './EcranVerrouillage';
import { axeViolations, renderUi } from './testing';

const digits = () => [1, 2, 3, 4].map((index) => screen.getByLabelText(`Chiffre ${index} du code de verrouillage`));
const show = (answers: ReponseDeverrouillage[]) => {
  const onUnlock = vi.fn(async () => answers.shift() ?? { ok: true as const });
  const onSwitchUser = vi.fn();
  renderUi(<EcranVerrouillage firstName="Camille" initials="CL" onUnlock={onUnlock} onSwitchUser={onSwitchUser} />);
  return { onUnlock, onSwitchUser };
};

describe('EcranVerrouillage', () => {
  it('greets the person, and sends the four digits as soon as they are typed, from the keyboard alone', async () => {
    const { onUnlock } = show([{ ok: true }]);
    expect(screen.getByRole('heading', { level: 1, name: 'Espace verrouillé' })).toBeVisible();
    expect(screen.getByText(/Bonjour Camille/u)).toBeVisible();
    expect(screen.getByRole('img', { name: 'Camille' })).toHaveTextContent('CL');
    expect(digits()[0]).toHaveFocus();
    // Typed digits are never shown.
    expect(digits()[0]).toHaveAttribute('type', 'password');
    await userEvent.keyboard('2580');
    expect(onUnlock).toHaveBeenCalledWith('2580');
  });

  it('announces a wrong code with the attempts left, and empties the field', async () => {
    show([{ ok: false, attemptsLeft: 3 }]);
    await userEvent.keyboard('1470');
    expect(await screen.findByRole('status')).toHaveTextContent('Code incorrect. 3 essais restants avant la déconnexion.');
    for (const input of digits()) expect(input).toHaveValue('');
    expect(digits()[0]).toHaveFocus();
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

  it('lets someone else sign in instead', async () => {
    const { onSwitchUser, onUnlock } = show([]);
    await userEvent.click(screen.getByRole('button', { name: 'Changer d’utilisateur' }));
    expect(onSwitchUser).toHaveBeenCalledOnce();
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it('has no accessibility violation', async () => {
    const { container } = renderUi(
      <EcranVerrouillage firstName="Camille" initials="CL" onUnlock={async () => ({ ok: true })} onSwitchUser={() => undefined} />,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});
