import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Alerte } from './Alerte';
import { Bouton } from './Bouton';
import { Bulle } from './Bulle';
import { Carte } from './Carte';
import { Case } from './Case';
import { Champ } from './Champ';
import { ChampChoix } from './ChampChoix';
import { useConfirm } from './Confirm';
import { FenetreModale } from './FenetreModale';
import { Identifiant, TexteIdentifiants } from './Identifiant';
import { Sidebar } from './Sidebar';
import { SuggestionIA } from './SuggestionIA';
import { Tableau } from './Tableau';
import { TicketMontants } from './TicketMontants';
import { axeViolations, clickToCallNumbers, renderUi } from './testing';

const noop = () => {};
/** The digits of what the extension would link: no SIREN, SIRET or VAT number may be among them. */
const dialled = (node: Element) => clickToCallNumbers(node).map((number) => number.replace(/\D/gu, ''));

describe('the click-to-call extension of the firm (3CX Click2Call)', () => {
  it('links a SIREN, a SIRET and a VAT number left as text, as it links a phone number', () => {
    const { container } = renderUi(
      <>
        <p>SIRET 512 384 920 00027</p>
        <p>SIREN 512 384 920</p>
        <p>TVA FR 76 512 384 920</p>
        <p>Tél. 01 87 88 02 98</p>
      </>,
    );
    expect(clickToCallNumbers(container).sort()).toEqual(['01 87 88 02 98', '512 384 920', '512 384 920 00027', '76 512 384 920']);
  });
});

describe('Identifiant', () => {
  it('shows the number as it is given, out of reach of the extension, without a role of its own', async () => {
    const { container } = renderUi(
      <p>
        SIRET <Identifiant value="512 384 920 00027" />
      </p>,
    );
    const number = screen.getByText('512 384 920 00027');
    expect(number.tagName).toBe('CODE');
    expect(number).toHaveAttribute('role', 'none');
    expect(number.childNodes).toHaveLength(1);
    expect(container.querySelector('p')?.textContent).toBe('SIRET 512 384 920 00027');
    expect(clickToCallNumbers(container)).toEqual([]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows nothing without a value', () => {
    const { container } = renderUi(<Identifiant value="" />);
    expect(container.querySelector('code')).toBeNull();
  });
});

describe('TexteIdentifiants', () => {
  it.each([
    ['SIRET 512 384 920 00027 · 3 débiteurs', ['512 384 920 00027']],
    ['SIREN 512 384 920 · TVA FR66 512 384 920', ['512 384 920', 'FR66 512 384 920']],
    ['TVA FR 76 512 384 920', ['FR 76 512 384 920']],
    ['TVA FR76512384920', ['FR76512384920']],
    ['SIRET 51238492000027', ['51238492000027']],
    ['SIRET 512\u00a0384\u00a0920\u00a000027', ['512\u00a0384\u00a0920\u00a000027']],
    ['Aucune entreprise trouvée pour le SIRET 512 384 920 00027 : vérifiez le numéro.', ['512 384 920 00027']],
  ])('keeps the numbers of « %s » from the extension', (text, numbers) => {
    const { container } = renderUi(
      <p>
        <TexteIdentifiants text={text} />
      </p>,
    );
    expect(container.querySelector('p')?.textContent).toBe(text);
    expect([...container.querySelectorAll('code')].map((code) => code.textContent)).toEqual(numbers);
    expect(clickToCallNumbers(container)).toEqual([]);
  });

  it.each([
    'Particulier',
    'SIRET à compléter',
    'Rappeler au 01 87 88 02 98',
    'Standard +33 1 87 88 02 98',
    'Portable +33 612 487 703',
    'Numéro vert 0 800 123 456',
    'Encours de 1 248 200,00 €',
    'Encours de 1\u202f248\u202f200\u202f000,00\u00a0€',
    'IBAN FR76 3000 6000 0112 3456 7890 189',
    'LGR-2026-00142',
    'Facture 12500.00 €',
    'Factures 01 87 88 02 98',
    'Échéance 2/4 payée le 05/11',
    'Du 2026-12-14 au 2026-12-31',
    'Rappeler au 01-87-88-02-98',
    'Saint-Étienne, 3 factures',
  ])('leaves « %s » as it is', (text) => {
    const { container } = renderUi(
      <p>
        <TexteIdentifiants text={text} />
      </p>,
    );
    const paragraph = container.querySelector('p');
    expect(paragraph?.childNodes).toHaveLength(1);
    expect(paragraph?.textContent).toBe(text);
  });

  it.each([
    ['Facture F-2026-0712 marquée réglée.', ['F-2026-0712']],
    ['Avoir AV-2026-0001 sur la facture FA-2026-0012', ['AV-2026-0001', 'FA-2026-0012']],
    ['2026-1184 (1 240,00 €, échue le 12/11/2026), MA-1077', ['2026-1184', 'MA-1077']],
    ['Devis Q-2026-00012 · contrat CT-2026-0002', ['Q-2026-00012', 'CT-2026-0002']],
    ['F-2026-0712.pdf', ['F-2026-0712']],
    // Digits alone after the word that names them (24/12/2026).
    ['Facture 4821097', ['4821097']],
    ['Relance : factures n° 4821097, 4821098 et 4821099', ['4821097', '4821098', '4821099']],
    ['Chèque 0004512', ['0004512']],
    ['LGR-2026-00142 · F-2026-0712 · SIRET 512 334 871 00088', ['F-2026-0712', '512 334 871 00088']],
  ])('keeps the invoice numbers of « %s » from the extension', (text, numbers) => {
    const { container } = renderUi(
      <p>
        <TexteIdentifiants text={text} />
      </p>,
    );
    expect(container.querySelector('p')?.textContent).toBe(text);
    expect([...container.querySelectorAll('code[role="none"]')].map((code) => code.textContent)).toEqual(numbers);
    expect(clickToCallNumbers(container)).toEqual([]);
  });

  it('keeps the numbers it is given from the extension, whatever their shape, each as a whole word', () => {
    const text = 'Factures 20261184, FA 2026 0412 et 201 · 1 248,00 €';
    const { container } = renderUi(
      <p>
        <TexteIdentifiants text={text} values={['20261184', 'FA 2026 0412', '20', '']} />
      </p>,
    );
    expect(clickToCallNumbers(container)).toEqual([]);
    expect(container.querySelector('p')?.textContent).toBe(text);
    expect([...container.querySelectorAll('code')].map((code) => code.textContent)).toEqual(['20261184', 'FA 2026 0412']);
  });

  it('leaves a phone number to the extension, beside a SIRET it no longer sees', () => {
    const { container } = renderUi(
      <p>
        <TexteIdentifiants text="SIRET 512 384 920 00027 · standard 04 72 18 45 90" />
      </p>,
    );
    expect(clickToCallNumbers(container)).toEqual(['04 72 18 45 90']);
  });
});

function Demander() {
  const ask = useConfirm();
  return (
    <Bouton
      label="Ouvrir"
      onPress={() =>
        ask({
          title: 'Créer le créancier ?',
          body: 'Texte',
          details: [
            { k: 'Créancier', v: 'Matériaux Delta · SIREN 401 228 975' },
            { k: 'Téléphone', v: '04 72 00 00 00' },
            { k: 'Factures', v: '20261184, F-2026-0712', identifiers: ['20261184'] },
          ],
          onConfirm: async () => undefined,
        })
      }
    />
  );
}

describe('the texts of the library', () => {
  it('keep a SIREN, a SIRET or a VAT number from the extension, and a phone number within its reach', async () => {
    const { container } = renderUi(
      <>
        <Alerte tone="warning" text="Le répertoire ne liste pas l’établissement du SIRET 512 334 871 00088 : vérifiez le numéro." />
        <Carte title="Garage Valmont" description="Mise en demeure depuis le 16/11/2026 · SIRET 607 529 179 00006">
          <p>Contenu</p>
        </Carte>
        <Champ label="Client" value="" help="SIREN 401 228 975 · TVA FR66 401 228 975" onChange={noop} />
        <Tableau
          caption="Factures"
          rowId={(row) => row.id}
          rows={[{ id: 'f1', client: 'Énergies Rhône', siren: 'SIREN 626 018 154' }]}
          columns={[{ key: 'client', label: 'Client', value: (row) => ({ text: row.client, sub: row.siren }) }]}
        />
        <SuggestionIA title="Résumé du dossier" facts={[{ k: 'Débiteur', v: 'Bâtiplus SAS, SIRET 512 334 871 00088' }]} />
        <Demander />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('401 228 975').tagName).toBe('CODE');
    expect(within(dialog).getByText('20261184').tagName).toBe('CODE');
    expect(within(dialog).getByText('F-2026-0712').tagName).toBe('CODE');
    expect(dialled(document.body)).toEqual(['0472000000']);
    expect(container).toHaveTextContent('Le répertoire ne liste pas l’établissement du SIRET 512 334 871 00088 : vérifiez le numéro.');
    expect(container).toHaveTextContent('SIREN 401 228 975 · TVA FR66 401 228 975');
  });

  it('keep the invoice numbers from the extension, digits alone included, as a screen reader still reads them', async () => {
    const { container } = renderUi(
      <>
        <Tableau
          caption="Factures du dossier"
          rowId={(row) => row.number}
          rows={[
            { number: '20261184', ref: '4821097', note: 'Avoir sur F-2026-0712' },
            { number: 'FA 2026 0412', ref: '', note: 'Facture 2026-1184' },
          ]}
          columns={[
            { key: 'number', label: 'N° facture', value: (row) => ({ text: row.number, strong: true, identifier: true }) },
            { key: 'ref', label: 'Réf. créancier', value: (row) => ({ text: row.ref, identifier: true }) },
            { key: 'note', label: 'Note', value: (row) => row.note },
          ]}
        />
        <Case checked={false} label="20261184 · échue le 12/11 · 1 240,00 €" identifiers={['20261184']} />
        <Alerte tone="info" title="Facture F-2026-0712 émise" text="Avoir AV-2026-0001 émis." />
      </>,
    );
    expect(clickToCallNumbers(container)).toEqual([]);
    for (const number of ['4821097', 'FA 2026 0412', 'F-2026-0712', '2026-1184', 'AV-2026-0001'])
      for (const code of within(container).getAllByText(number)) expect(code).toHaveAttribute('role', 'none');
    expect(
      within(container)
        .getAllByText('20261184')
        .map((code) => code.tagName),
    ).toEqual(['CODE', 'CODE']);
    expect(screen.getByRole('checkbox', { name: '20261184 · échue le 12/11 · 1 240,00 €' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Facture F-2026-0712 émise');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('keep the SIREN of the options of a choice from the extension', async () => {
    renderUi(
      <ChampChoix
        label="Dossier"
        value=""
        onChange={noop}
        options={[{ value: 'batiplus', label: 'Bâtiplus SAS', hint: 'LGR-2026-00142 · SIRET 512 334 871 00088' }]}
      />,
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Dossier' }));
    const option = await screen.findByRole('option', { name: /Bâtiplus SAS/u });
    expect(within(option).getByText('512 334 871 00088').tagName).toBe('CODE');
    expect(clickToCallNumbers(document.body)).toEqual([]);
  });

  it('keep the SIREN of the creditors of the menu from the extension: a click on it opens the list', async () => {
    renderUi(
      <Sidebar
        active="/"
        groups={[{ id: 'pil', label: 'Pilotage', items: [{ href: '/', label: 'Tableau de bord', icon: 'dashboard' }] }]}
        footer={[]}
        creditors={[
          { id: 'all', name: 'Tous les créanciers', initials: '∗', count: 248 },
          { id: 'md', name: 'Matériaux Delta', initials: 'MD', siren: '401228975', count: 64 },
          { id: 'er', name: 'Énergies Rhône', initials: 'ER', siren: '626018154', count: 71 },
        ]}
        creditorId="md"
        creditorsHref="/creanciers"
        onCreditor={noop}
      />,
    );
    const button = screen.getByRole('button', { name: /changer de créancier/u });
    expect(button).toHaveTextContent('SIREN 401 228 975');
    await userEvent.click(within(button).getByText('401 228 975'));
    expect(await screen.findByRole('listbox', { name: 'Créanciers' })).toBeVisible();
    expect(clickToCallNumbers(document.body)).toEqual([]);
  });
});

describe('the windows, bubbles and tickets about an invoice (24/12/2026)', () => {
  it('leaves the number of an invoice as plain text, digits alone included', async () => {
    renderUi(
      <FenetreModale open title="Facture 4821097" description="Facture n° 4821098" onClose={noop}>
        <TicketMontants caption="Montants de la facture 4821097" lines={[{ label: 'Principal', value: '100.00 €' }]} />
      </FenetreModale>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Facture 4821097' });
    expect(dialog).toHaveTextContent('Facture n° 4821098');
    expect(clickToCallNumbers(document.body)).toEqual([]);
  });

  it('does the same in a bubble and under the text of a cell', async () => {
    renderUi(
      <>
        <Bulle label="1 facture" title="Facture 4821097">
          Montant
        </Bulle>
        <Tableau
          columns={[{ key: 'way', label: 'Moyen', value: () => ({ text: 'Chèque', sub: '4581207 · Banque', subIdentifiers: ['4581207'] }) }]}
          rows={[{ id: 'a' }]}
          rowId={(row) => row.id}
        />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: '1 facture' }));
    expect(await screen.findByText('4821097')).toBeVisible();
    expect(clickToCallNumbers(document.body)).toEqual([]);
  });
});
