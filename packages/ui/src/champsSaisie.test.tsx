import { setCentsSeparator } from '@legarec/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Champ, ChampCode, ChampNombre, ChampTelephone, codeOf, masked, numericText, phoneRaw, phoneValue, type MasqueChamp } from './index';
import { axeViolations, renderUi } from './testing';

function Code(props: { length?: number; accept?: 'digits' | 'letters'; mask?: boolean; onComplete?: (value: string) => void; error?: string }) {
  const [value, setValue] = useState('');
  return (
    <>
      <ChampCode
        label="Code reçu"
        help="6 chiffres"
        length={props.length ?? 6}
        accept={props.accept}
        mask={props.mask}
        value={value}
        onChange={setValue}
        onComplete={props.onComplete}
        error={props.error}
      />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('ChampCode', () => {
  it('centres its label, boxes and help only when asked', () => {
    const { unmount } = renderUi(<ChampCode label="Code d’accès" length={4} accept="letters" value="" onChange={() => {}} centered />);
    expect(screen.getByText('Code d’accès').parentElement).toHaveAttribute('data-centered');
    unmount();
    renderUi(<Code />);
    expect(screen.getByText('Code reçu').parentElement).not.toHaveAttribute('data-centered');
  });
  it('labels the group and each box, links the help, and fills a box per digit', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderUi(<Code onComplete={done} />);
    const group = screen.getByRole('group', { name: 'Code reçu' });
    expect(group).toHaveAccessibleDescription('6 chiffres');
    const first = screen.getByRole('textbox', { name: 'Chiffre 1 sur 6' });
    expect(first).toHaveAccessibleDescription('6 chiffres');
    expect(screen.getAllByRole('textbox')).toHaveLength(6);
    await user.click(first);
    await user.keyboard('12a3');
    expect(screen.getByTestId('value')).toHaveTextContent(/^123$/u);
    expect(screen.getByRole('textbox', { name: 'Chiffre 4 sur 6' })).toHaveFocus();
    await user.keyboard('456');
    expect(done).toHaveBeenCalledExactlyOnceWith('123456');
    // Retour arrière empties the box and goes back.
    await user.keyboard('{Backspace}');
    expect(screen.getByTestId('value')).toHaveTextContent(/^12345$/u);
  });

  it('fills every box from a paste with spaces or dashes', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderUi(<Code onComplete={done} />);
    await user.click(screen.getByRole('textbox', { name: 'Chiffre 1 sur 6' }));
    await user.paste('123 456');
    expect(screen.getByTestId('value')).toHaveTextContent(/^123456$/u);
    expect(done).toHaveBeenCalledWith('123456');
    expect(screen.getByRole('textbox', { name: 'Chiffre 6 sur 6' })).toHaveFocus();
  });

  it('puts letters in capitals and leaves I and O out', async () => {
    const user = userEvent.setup();
    renderUi(<Code length={4} accept="letters" />);
    await user.click(screen.getByRole('textbox', { name: 'Lettre 1 sur 4' }));
    await user.paste('k-x-p-m');
    expect(screen.getByTestId('value')).toHaveTextContent(/^KXPM$/u);
    expect(codeOf('kiox pm', 'letters')).toBe('KXPM');
  });

  it('masks the digits, says the error and has no axe violation', async () => {
    const { container } = renderUi(<Code length={4} mask error="Ce code est trop simple." />);
    const box = container.querySelector('input:not([type="hidden"])');
    expect(box).toHaveAttribute('type', 'password');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('group', { name: 'Code reçu' })).toHaveAccessibleDescription(/Ce code est trop simple/u);
    expect(await axeViolations(container)).toEqual([]);
  });
});

function Telephone({ initial = '', countries }: { initial?: string; countries?: string[] }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ChampTelephone label="Téléphone" help="Mobile de préférence" value={value} onChange={setValue} countries={countries} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('ChampTelephone', () => {
  it('converts between the value of the contracts and the raw value of PhoneInput', () => {
    expect(phoneRaw('06 12 34 56 78')).toBe('+33612345678');
    expect(phoneRaw('+32 2 123 45 67')).toBe('+3221234567');
    expect(phoneRaw('061')).toBe('+3361');
    expect(phoneRaw('')).toBe('');
    expect(phoneValue('+33612345678')).toBe('06 12 34 56 78');
    expect(phoneValue('+3221234567')).toBe('+32 2 123 45 67');
    expect(phoneValue('+35')).toBe('+35');
  });

  it('starts in France, keeps a number typed the national way as the firm writes it', async () => {
    const user = userEvent.setup();
    renderUi(<Telephone />);
    const input = screen.getByRole('textbox', { name: 'Téléphone' });
    expect(input).toHaveAccessibleDescription('Mobile de préférence');
    expect(screen.getByRole('button', { name: 'France, +33' })).toBeInTheDocument();
    await user.type(input, '0612345678');
    expect(screen.getByTestId('value')).toHaveTextContent('06 12 34 56 78');
    // An indicative typed whole picks its country; one left alone empties the field.
    await user.clear(input);
    await user.type(input, '+35312345678');
    expect(screen.getByTestId('value')).toHaveTextContent('+353 1 234 5678');
    expect(screen.getByRole('button', { name: 'Irlande, +353' })).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '+3');
    await user.tab();
    expect(screen.getByTestId('value')).toBeEmptyDOMElement();
  });

  it('picks another country in a list searched in French', async () => {
    const user = userEvent.setup();
    renderUi(<Telephone />);
    await user.click(screen.getByRole('button', { name: 'France, +33' }));
    await user.type(screen.getByPlaceholderText('Rechercher un pays'), 'Belg');
    await user.click(await screen.findByRole('option', { name: /Belgique/u }));
    expect(screen.getByRole('button', { name: 'Belgique, +32' })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Téléphone' }), '21234567');
    await waitFor(() => expect(screen.getByTestId('value')).toHaveTextContent('+32 2 123 45 67'));
  });

  it('shows the flag, the indicative, then the number as it is said at home (24/12/2026)', async () => {
    const user = userEvent.setup();
    const { container } = renderUi(<Telephone initial="06 12 34 56 78" />);
    const input = screen.getByRole('textbox', { name: 'Téléphone' });
    expect(input).toHaveValue('06 12 34 56 78');
    expect(screen.getByRole('button', { name: 'France, +33' })).toHaveTextContent('+33');
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/u);
    // A number pasted with its indicative finds its country, and is shown without it.
    await user.clear(input);
    await user.click(input);
    await user.paste('+32 2 123 45 67');
    expect(screen.getByRole('button', { name: 'Belgique, +32' })).toBeInTheDocument();
    expect(input).toHaveValue('02 123 45 67');
    expect(screen.getByTestId('value')).toHaveTextContent('+32 2 123 45 67');
    // Another country: the digits typed follow it.
    await user.click(screen.getByRole('button', { name: 'Belgique, +32' }));
    await user.type(screen.getByPlaceholderText('Rechercher un pays'), 'France');
    await user.click(await screen.findByRole('option', { name: /^France\b/u }));
    expect(screen.getByTestId('value').textContent).toMatch(/^\+33|^0/u);
  });

  it('shows a number of abroad with its country and has no axe violation', async () => {
    const { container } = renderUi(<Telephone initial="+32 2 123 45 67" />);
    expect(screen.getByRole('button', { name: 'Belgique, +32' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

function Nombre({ kind, initial = '', suffix }: { kind?: 'amount' | 'number'; initial?: string; suffix?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ChampNombre label="Montant" help="TTC" kind={kind} suffix={suffix} min={0} value={value} onChange={setValue} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('ChampNombre', () => {
  afterEach(() => setCentsSeparator('point'));

  it('groups the thousands and keeps the point of the firm for an amount', async () => {
    const user = userEvent.setup();
    renderUi(<Nombre kind="amount" suffix="€" />);
    const input = screen.getByRole('textbox', { name: 'Montant' });
    expect(input).toHaveAccessibleDescription('TTC');
    await user.type(input, '1250,5');
    expect(input).toHaveValue('1 250.5');
    expect(screen.getByTestId('value')).toHaveTextContent(/^1250\.5$/u);
    expect(screen.getByText('€')).toBeInTheDocument();
    // Its cents written whole once the field is left.
    await user.tab();
    expect(input).toHaveValue('1\u202f250.50');
  });

  it('writes the comma when the firm chose it, and for a rate', async () => {
    setCentsSeparator('comma');
    const user = userEvent.setup();
    renderUi(<Nombre kind="amount" initial="13547.25" />);
    const input = screen.getByRole('textbox', { name: 'Montant' });
    expect(input).toHaveValue('13 547,25');
    await user.clear(input);
    await user.type(input, '12.5');
    expect(screen.getByTestId('value')).toHaveTextContent(/^12,5$/u);
    expect(numericText('1 250,50 €')).toBe('1250.50');
  });

  it('adds the step with the arrows and has no axe violation', async () => {
    const user = userEvent.setup();
    const { container } = renderUi(<Nombre initial="3" />);
    await user.click(screen.getByRole('textbox', { name: 'Montant' }));
    await user.keyboard('{ArrowUp}');
    expect(screen.getByTestId('value')).toHaveTextContent(/^4$/u);
    expect(await axeViolations(container)).toEqual([]);
  });
});

function Masque({ mask, initial = '' }: { mask: MasqueChamp; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <Champ label="Identifiant" mask={mask} value={value} onChange={setValue} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('Champ with a mask', () => {
  it('writes the groups of a SIRET while typing', async () => {
    const user = userEvent.setup();
    renderUi(<Masque mask="siret" />);
    const input = screen.getByRole('textbox', { name: 'Identifiant' });
    await user.type(input, '51238492000027');
    expect(input).toHaveValue('512 384 920 00027');
    expect(screen.getByTestId('value')).toHaveTextContent('512 384 920 00027');
  });

  it('takes a paste with or without its spaces', async () => {
    const user = userEvent.setup();
    renderUi(<Masque mask="iban" />);
    const input = screen.getByRole('textbox', { name: 'Identifiant' });
    await user.click(input);
    await user.paste('fr7630006000011234567890189');
    expect(input).toHaveValue('FR76 3000 6000 0112 3456 7890 189');
    expect(masked('512 384 920', 'siren')).toBe('512 384 920');
    expect(masked('75002', 'postalCode')).toBe('75002');
  });

  it('shows a value given from outside in its groups', () => {
    renderUi(<Masque mask="siret" initial="51238492000027" />);
    expect(screen.getByRole('textbox', { name: 'Identifiant' })).toHaveValue('512 384 920 00027');
  });

  it('draws again a value emptied from outside', () => {
    function Reset() {
      const [value, setValue] = useState('512 384 920');
      return (
        <>
          <Champ label="SIREN" mask="siren" value={value} onChange={setValue} />
          <button type="button" onClick={() => setValue('')}>
            Vider
          </button>
        </>
      );
    }
    renderUi(<Reset />);
    fireEvent.click(screen.getByRole('button', { name: 'Vider' }));
    expect(screen.getByRole('textbox', { name: 'SIREN' })).toHaveValue('');
  });
});
