import { daysLater, formatDate, todayInParis } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});
/** The line « Prochaine action » of the sheet, as it reads. */
const nextAction = () => screen.getByText('Prochaine action :').parentElement?.textContent ?? '';
const pick = async (label: string, code: string) => {
  const outcomes = within(screen.getByRole('group', { name: /^2\. Résultat de l'appel/u }));
  await userEvent.click(outcomes.getByRole('button', { name: new RegExp(label, 'u') }));
  expect(await screen.findByText(`Code 3CX : ${code}`)).toBeVisible();
};
/** What the mock-up promised after the saving, and that no lot does (question 306). */
const PROMISED = /automatique|nouvel essai (demain|dans)|tentatives|transmis|sous 8 jours|sous 48 h|demandé par e-mail|3CX|recherche de coordonnées/u;
const NEW_TRY = 'nouvel essai à planifier vous-même : « + Planifier une relance » dans l’agenda des relances.';

describe('the next action of the call sheet', () => {
  it('says what the saving does, and otherwise what to do oneself and from where', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    expect(nextAction()).toBe('Prochaine action : choisissez un résultat (touches 1 à 8) pour afficher l’action suivante.');
    const lines: string[] = [];
    const read = () => {
      lines.push(nextAction());
      return lines.at(-1);
    };

    await pick('Promesse de paiement', 'PROMESSE');
    const due = formatDate(daysLater(todayInParis(), 7)).slice(0, 5);
    // The promise holds the reminders until its day included (question 218): the reminder is for the day after.
    expect(read()).toBe(
      `Prochaine action : relances suspendues jusqu’au ${due} inclus · contrôle du paiement le ${due}, à faire vous-même · s’il n’est pas reçu, « Envoyer une relance » depuis la fiche du dossier dès le lendemain.`,
    );

    await pick('Demande d’échéancier', 'ECHEANCIER');
    expect(read()).toBe('Prochaine action : proposition de 6 mensualités à envoyer vous-même : « Proposer un échéancier » depuis la fiche du dossier.');
    // Beyond the limit of the sheet, nothing more is promised: the screen of the plan asks for what the agreement requires.
    await userEvent.selectOptions(screen.getByLabelText('Mensualités souhaitées'), '12');
    expect(read()).toBe('Prochaine action : proposition de 12 mensualités à envoyer vous-même : « Proposer un échéancier » depuis la fiche du dossier.');

    await pick('Rappel demandé', 'RAPPEL');
    expect(read()).toBe('Prochaine action : rappel demain à 10:00, ajouté à votre file d’appels et à l’agenda.');
    await userEvent.click(screen.getByRole('button', { name: 'Dans 1 h' }));
    expect(read()).toBe('Prochaine action : rappel dans 1 h, ajouté à votre file d’appels et à l’agenda.');
    expect(screen.getByText(/^Rappel prévu :/u).textContent).toBe("Rappel prévu : dans 1 h · ajouté à votre file et à l'agenda");
    // « Autre date » plans nothing: the date is chosen in the agenda.
    await userEvent.click(screen.getByRole('button', { name: 'Autre date…' }));
    expect(read()).toBe('Prochaine action : rappel à planifier vous-même : « + Planifier une relance » dans l’agenda des relances.');
    expect(screen.getByText(/^Rappel prévu :/u).textContent).toBe('Rappel prévu : date à choisir dans l’agenda');

    await pick('Litige', 'LITIGE');
    // The request to the creditor leaves with the sheet once its box is ticked, as it is by default (07/12/2026).
    expect(read()).toBe('Prochaine action : relances suspendues · avis de Matériaux Delta demandé dans son espace, onglet « Demandes ».');
    await userEvent.click(screen.getByRole('checkbox', { name: "Demander l'avis du créancier dans son espace" }));
    expect(read()).toBe(
      'Prochaine action : relances suspendues · avis de Matériaux Delta à demander vous-même : « Demander au créancier » depuis la fiche du dossier.',
    );

    await pick('Déjà payé', 'DEJA_PAYE');
    expect(read()).toBe(
      'Prochaine action : paiement à vérifier et justificatif à demander vous-même, depuis la fiche du dossier : « Enregistrer un paiement », « Écrire un e-mail ».',
    );

    await pick('Absent', 'ABSENT');
    expect(read()).toBe(`Prochaine action : ${NEW_TRY}`);
    // The SMS leaves only when its box is ticked, after the confirmation.
    await userEvent.click(screen.getByRole('checkbox', { name: /^Envoyer un SMS avec le lien/u }));
    expect(read()).toBe(`Prochaine action : SMS avec le lien de l’espace débiteur envoyé au mobile · ${NEW_TRY}`);

    await pick('Pas de réponse', 'NON_REPONSE');
    expect(read()).toBe(`Prochaine action : ${NEW_TRY}`);

    await pick('Mauvais numéro', 'FAUX_NUMERO');
    expect(read()).toBe('Prochaine action : appeler un autre numéro du débiteur, ou en trouver un vous-même et l’ajouter avec « Saisir le bon numéro ».');
    expect(screen.getByRole('button', { name: 'Saisir le bon numéro' })).toBeVisible();

    expect(lines.filter((line) => PROMISED.test(line ?? ''))).toEqual([]);
  });

  it('names buttons that exist where it says: the case page and the agenda', async () => {
    const view = openAs('cl', '/debiteurs/demo?onglet=echanges');
    for (const name of ['Envoyer une relance', 'Proposer un échéancier', 'Enregistrer un paiement', 'Demander au créancier', 'Écrire un e-mail'])
      expect(await screen.findByRole(name === 'Proposer un échéancier' ? 'link' : 'button', { name })).toBeVisible();
    view.unmount();
    openAs('cl', '/relances');
    expect(await screen.findByRole('button', { name: /^\+ Planifier une relance/u })).toBeVisible();
  });
});
