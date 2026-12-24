import { companyName, depositAccepted, depositRefusal, depositsData, emailText, formatDate, phoneText, type DepositItem } from '@legarec/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';
import { PagedList } from '../features/PagedList';
import { euros } from '../lib/cases';
import { ApiError } from '../lib/client';
import { useApi, useChange } from '../lib/data';
import { counted } from '../lib/groups';
import { useConfirm, useToast } from '../ui/feedback';
import { Button, Card, css, Txt } from '../ui/kit';

const list = (values: (string | false)[]) => values.filter(Boolean).join(' · ') || '—';
/** Claims deposited by creditors, waiting for the Director or the manager before they become cases (question 155). */
export default function Deposits() {
  const { data, isPending, isRefetching, error, refetch } = useApi(depositsData, '/deposits');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const details = (row: DepositItem) => [
    { k: 'Créancier', v: companyName(row.creditor) },
    { k: 'Débiteur (nom donné)', v: `${companyName(row.debtor)} · ${row.identifier}` },
    { k: 'Adresse', v: row.address || '—' },
    { k: 'Contacts (non vérifiés)', v: list([...[row.email, ...row.otherEmails].map(emailText), ...[row.phone, ...row.otherPhones].map(phoneText)]) },
    {
      k: 'Factures',
      v: `${row.invoices.map((line) => `${line.number} (${euros(line.amount)}, échue le ${formatDate(line.dueOn)})`).join(', ')} · ${euros(row.total)}`,
    },
    { k: 'Pièces', v: row.files ? counted(row.files, 'pièce') : 'Aucune' },
  ];
  const changed = (failure: unknown) => {
    if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
    toast({
      tone: 'danger',
      message:
        failure.code === 'CASE_EXISTS'
          ? 'Un dossier de ce créancier est déjà ouvert pour ce débiteur : refusez ce dépôt ou complétez le dossier.'
          : 'Ce dépôt vient de changer : vérifiez-le avant de décider.',
    });
  };
  const open = (row: DepositItem) =>
    confirm({
      title: 'Ouvrir le dossier ?',
      body: 'Le dossier s’ouvre sans gestionnaire, sous le mandat en vigueur du créancier. Le nom donné par le créancier reste à vérifier dans son historique.',
      details: details(row),
      confirmLabel: 'Ouvrir le dossier',
      onConfirm: async () => {
        try {
          const { caseId } = await change(`/deposits/${row.id}/accept`, { body: { expectedTotal: row.total }, schema: depositAccepted });
          toast({ message: 'Dossier ouvert.' });
          router.push({ pathname: '/debiteurs/[id]', params: { id: caseId } });
        } catch (failure) {
          changed(failure);
        }
      },
    });
  const refuse = (row: DepositItem) =>
    confirm({
      tone: 'danger',
      title: 'Refuser cette créance ?',
      body: 'Aucun dossier n’est ouvert. Le motif est gardé 30 jours avec le dépôt. Le créancier n’en est pas informé automatiquement : prévenez-le vous-même.',
      details: details(row),
      reasonLabel: 'Motif du refus',
      reasonHelp: 'Obligatoire, 5 caractères au moins · gardé 30 jours avec le dépôt, jamais dans le journal d’audit',
      reasonMinLength: 5,
      confirmLabel: 'Refuser la créance',
      onConfirm: async (reason) => {
        const parsed = depositRefusal.safeParse({ reason });
        if (!parsed.success) return toast({ tone: 'danger', message: parsed.error.issues[0]?.message ?? 'Motif invalide.' });
        try {
          await change(`/deposits/${row.id}/refuse`, { body: parsed.data });
          toast({ message: 'Créance refusée.' });
        } catch (failure) {
          changed(failure);
        }
      },
    });
  return (
    <PagedList
      items={data?.items ?? []}
      pending={isPending}
      error={error}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      header={<View style={{ height: 16 }} />}
      empty={{
        title: 'Aucune créance déposée à valider',
        text: 'Les créances déposées par les créanciers dans leur portail attendent ici avant de devenir des dossiers.',
      }}
      row={(row) => (
        <Card>
          <View style={css.between}>
            <Txt kind="strong" style={css.grow}>
              {companyName(row.debtor)}
            </Txt>
            <Txt kind="strong">{euros(row.total)}</Txt>
          </View>
          <Txt kind="small">
            {list([row.identifier, companyName(row.creditor)])}
            {'\n'}
            {list([counted(row.invoices.length, 'facture'), row.files > 0 && counted(row.files, 'pièce'), `déposée le ${formatDate(row.depositedOn)}`])}
          </Txt>
          <View style={css.wrap}>
            <Button label="Ouvrir le dossier" style={css.grow} onPress={() => open(row)} />
            <Button look="danger" label="Refuser" onPress={() => refuse(row)} />
          </View>
        </Card>
      )}
    />
  );
}
