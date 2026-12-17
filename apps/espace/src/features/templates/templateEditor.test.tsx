import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetTemplates } from '../../mocks/routes/templates';
import { resetTransactionalEmails } from '../../mocks/routes/transactionalEmails';
import { call, mockApi, openAs } from '../../testing';

mockApi();
Element.prototype.scrollIntoView = vi.fn();
afterEach(() => {
  resetTemplates();
  resetTransactionalEmails();
});
const LATE = { timeout: 4_000 };
const editor = (name: string) => screen.getByRole('textbox', { name: `Fichier du modèle « ${name} »` }) as HTMLTextAreaElement;
const write = (field: HTMLTextAreaElement, text: string) => fireEvent.change(field, { target: { value: text } });
const lineOf = (text: string, part: string) => text.slice(0, text.indexOf(part)).split('\n').length;

describe('« Modifier dans l’espace » (14/12/2026)', () => {
  it('checks the text of an e-mail as one writes, leads to the line, and says how to read a field in a loop', async () => {
    const { container } = openAs('cl', '/parametres/modeles/e-mails/payment-plan-decision');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier dans l’espace' }));
    const field = editor('Décision sur un échéancier');
    const kit = field.value;
    expect(kit.startsWith('{{!-- Objet : ')).toBe(true);
    expect(await screen.findByText('Fichier conforme', {}, LATE)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enregistrer et contrôler' })).toBeDisabled();
    // A field of the e-mail inside the loop over the installments: the error says to write it with @root.
    const wrong = kit.replace('{{number}}', '{{number}} avant le {{case.deadline}}');
    write(field, wrong);
    expect(await screen.findByText('1 erreur à corriger', {}, LATE)).toBeVisible();
    expect(screen.getByText(/écrivez \{\{@root\.case\.deadline\}\}/u)).toBeVisible();
    const line = lineOf(wrong, '{{case.deadline}}');
    await userEvent.click(screen.getByRole('button', { name: `Aller à la ligne ${line} : Champ hors de la liste, ligne ${line}` }));
    await waitFor(() => expect(field).toHaveFocus());
    expect(wrong.slice(0, field.selectionStart).split('\n')).toHaveLength(line);
    // On its line, the field the check names is selected.
    expect(wrong.slice(field.selectionStart, field.selectionEnd)).toBe('{{case.deadline}}');
    expect(screen.getByText('L’aperçu revient dès que le fichier est conforme : corrigez les erreurs du contrôle.')).toBeVisible();
    // Inserted inside the loop, a field of the e-mail is written with @root.
    write(field, kit);
    const inLoop = kit.indexOf('{{number}}');
    field.setSelectionRange(inLoop, inLoop);
    const insert = screen.getByRole('combobox', { name: /^Insérer un champ de fusion/u });
    await userEvent.click(insert);
    await userEvent.keyboard('case.deadline');
    await userEvent.click(await screen.findByRole('option', { name: /\{\{case\.deadline\}\}/u }));
    await waitFor(() => expect(field.value).toContain('{{@root.case.deadline}}{{number}}'));
    expect(await screen.findByText('Fichier conforme', {}, LATE)).toBeVisible();
    // The changes against the version in service, then the preview.
    await userEvent.click(screen.getByRole('tab', { name: 'Changements' }));
    expect(screen.getByRole('region', { name: 'Changements par rapport à la version 1 en service' })).toBeVisible();
    // Read by axe without the frame of the preview, which jsdom does not run.
    expect(await axeViolations(container.querySelector<HTMLElement>('main') ?? container)).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'Aperçu' }));
    expect(await screen.findByTitle('Aperçu du texte en cours, avec les données de démonstration')).toHaveAttribute('sandbox', '');
    // Saved as an import: the same checks, then submitted as any file.
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer et contrôler' }));
    expect(await screen.findByText('Fichier conforme, prêt à être soumis', {}, LATE)).toBeVisible();
    expect(screen.getByText('payment-plan-decision-v2.hbs')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Soumettre pour validation' })).toBeEnabled();
  });

  it('edits a template zone by zone, opens a refused file at its first error, and asks before leaving what is not saved (15/12/2026)', async () => {
    const { container } = openAs('cl', '/parametres/modeles/amiable');
    expect(await screen.findByRole('heading', { level: 1 })).toBeVisible();
    const source = ((await (await call('cl', '/templates/amiable')).json()) as { source: string }).source;
    // Markup in the body of the letter: refused, the zone and the line named.
    const refused = source.replace('Madame, Monsieur,', '<p onclick="x()">Madame, Monsieur,');
    await userEvent.upload(screen.getByLabelText('Déposez le fichier .txt modifié ici'), new File([refused], 'amiable.txt'));
    expect(await screen.findByText('Import refusé : 1 erreur à corriger')).toBeVisible();
    expect(screen.getByText(/^HTML dans « Corps du courrier », ligne \d+$/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Corriger dans l’espace' }));
    const body = (await screen.findByRole('textbox', { name: 'Corps du courrier' })) as HTMLTextAreaElement;
    expect(screen.getByRole('textbox', { name: 'Objet du courrier' })).toBeVisible();
    expect(body.value).toContain('<p onclick="x()">');
    await waitFor(() => expect(body).toHaveFocus());
    expect(body.value.slice(0, body.selectionStart).split('\n')).toHaveLength(lineOf(body.value, '<p onclick'));
    // Corrected: checked as one writes, then a field inserted where the cursor is.
    write(body, body.value.replace('<p onclick="x()">', ''));
    expect(await screen.findByText('Texte conforme', {}, LATE)).toBeVisible();
    body.setSelectionRange(0, 0);
    fireEvent.focus(body);
    await userEvent.click(screen.getByRole('combobox', { name: /^Insérer un champ de fusion/u }));
    await userEvent.keyboard('creancier.nom');
    await userEvent.click(await screen.findByRole('option', { name: /\{\{creancier\.nom\}\}/u }));
    await waitFor(() => expect(body.value.startsWith('{{creancier.nom}}')).toBe(true));
    // A condition is refused, with its zone and its line.
    write(body, `${body.value}\n{{#if debiteur.siret}}SIRET{{/if}}`);
    expect(await screen.findByText('1 erreur à corriger', {}, LATE)).toBeVisible();
    expect(screen.getByText(/^Écriture non acceptée dans « Corps du courrier », ligne \d+$/u)).toBeVisible();
    expect(screen.getByText('L’aperçu revient dès que le texte est conforme : corrigez les erreurs du contrôle.')).toBeVisible();
    write(body, body.value.replace('\n{{#if debiteur.siret}}SIRET{{/if}}', ''));
    expect(await screen.findByText('Texte conforme', {}, LATE)).toBeVisible();
    // The changes zone by zone, against the version in service.
    await userEvent.click(screen.getByRole('tab', { name: 'Changements' }));
    expect(screen.getByRole('region', { name: '« Corps du courrier » : changements par rapport à la version 6' })).toBeVisible();
    expect(screen.queryByRole('region', { name: /« Objet du courrier »/u })).toBeNull();
    expect(await axeViolations(container.querySelector<HTMLElement>('main') ?? container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('Abandonner les modifications ?')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner' }));
    expect(await screen.findByText('Import refusé : 1 erreur à corriger')).toBeVisible();
  });

  it('is offered to whoever imports templates alone, and checks nothing for anyone else', async () => {
    openAs('hb', '/parametres/modeles/e-mails/payment-plan-decision');
    expect(await screen.findByRole('heading', { name: 'Décision sur un échéancier', level: 1 })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Modifier dans l’espace' })).toBeNull();
    expect((await call('hb', '/transactional-emails/payment-plan-decision/draft', { source: 'x' })).status).toBe(403);
    expect((await call('hb', '/templates/rappel/draft', { zones: { corps: 'x' }, sample: 'bp', highlight: false })).status).toBe(403);
    expect((await call('cl', '/transactional-emails/staff-password-reset/draft', { source: 'x' })).status).toBe(409);
  });
});
