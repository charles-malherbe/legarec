import { BANK_CONNECTION_LABELS, BANK_INSTITUTIONS, bankImported, bankSynced, formatDate, todayInParis } from '@legarec/contracts';
import { useState } from 'react';
import { Linking } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { useExport } from '../../lib/useExport';
import type { PickedFile } from '../../lib/files';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { DateField, Select } from '../../ui/forms';
import { Badge, Button, Card, Notice, Txt } from '../../ui/kit';
import { FileCard } from '../FileCard';
import { useAct } from '../useAct';
import { CONNECTION_TONES, exportProblem, type Bank } from './treasury';

const bankName = (id: string) => BANK_INSTITUTIONS.find((item) => item.id === id)?.label ?? id;

/** The connection with the bank, read-only: connect, give the consent at the bank, read again, disconnect. */
export function Connection({ data }: { data: Bank }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  const [institution, setInstitution] = useState('');
  const current = data.connection;
  const live = current && (current.status === 'PENDING' || current.status === 'ACTIVE');
  const simulated = data.provider === 'SIMULATED';
  const connect = () =>
    confirm({
      title: 'Connecter le compte dédié ?',
      body: 'La banque demande au Directeur son accord, pour 90 jours, sur sa propre page. Legarec lit alors le compte dédié quatre fois par jour : date, montant, émetteur et libellé. Aucun paiement ne peut être lancé.',
      confirmLabel: 'Connecter la banque',
      details: [
        { k: 'Banque', v: bankName(institution) },
        { k: 'Lecture', v: simulated ? 'Simulée (Paramètres techniques › Banque)' : 'GoCardless Bank Account Data' },
        { k: 'Accord', v: '90 jours, à renouveler' },
      ],
      onConfirm: async () => {
        await change('/accounting/bank/connection', { body: { institution } });
        toast({ message: 'Connexion demandée : le lien vers la page de la banque arrive dans un instant.' });
      },
    });
  const disconnect = (id: string, bank: string) =>
    confirm({
      tone: 'danger',
      title: 'Déconnecter le compte dédié ?',
      body: 'Legarec ne lit plus le compte et retire l’accord donné à la banque. Les opérations déjà lues restent.',
      confirmLabel: 'Déconnecter',
      details: [{ k: 'Banque', v: bankName(bank) }],
      onConfirm: async () => {
        await change('/accounting/bank/disconnection', { body: { connectionId: id } });
        toast({ message: 'Compte dédié déconnecté.' });
      },
    });
  const sync = () =>
    act(async () => {
      const { queued } = await change('/accounting/bank/sync', { schema: bankSynced, body: {} });
      toast({
        message: queued ? 'Lecture du compte demandée : les nouveaux virements arrivent dans quelques minutes.' : 'Une lecture vient déjà d’être demandée.',
      });
    });
  return (
    <Card
      title="Connexion à la banque"
      action={
        <Badge label={current ? BANK_CONNECTION_LABELS[current.status] : 'Non connectée'} tone={current ? CONNECTION_TONES[current.status] : 'neutral'} />
      }
    >
      <Txt kind="small">
        {simulated
          ? 'Lecture simulée : aucune banque n’est appelée. Importez un relevé, ou passez la lecture en production dans Paramètres techniques › Banque.'
          : 'GoCardless Bank Account Data, en lecture seule.'}
      </Txt>
      {current?.status === 'PENDING' && current.link && (
        <>
          <Notice tone="info" title="Accord de la banque attendu" text="Le Directeur donne son accord sur la page de la banque, puis revient ici." />
          <Button look="secondary" icon="external" label="Ouvrir la page de la banque" onPress={() => void Linking.openURL(current.link!)} />
        </>
      )}
      {current?.status === 'ACTIVE' && (
        <Txt>
          {`Accord valable jusqu’au ${current.consentUntil ? formatDate(current.consentUntil) : '—'}`}
          {current.lastSyncedAt ? ` · dernière lecture le ${formatDate(current.lastSyncedAt.slice(0, 10))}` : ' · première lecture à venir'}
        </Txt>
      )}
      {current && (current.status === 'EXPIRED' || current.status === 'FAILED') && (
        <Notice tone="warning" text="La banque ne donne plus accès au compte : connectez-la de nouveau." />
      )}
      {live ? (
        <>
          {data.matching !== 'OFF' && current.status === 'ACTIVE' && (
            <Button look="secondary" icon="refresh" label="Synchroniser maintenant" busy={busy} onPress={() => void sync()} />
          )}
          <Button look="danger" label="Déconnecter" onPress={() => disconnect(current.id, current.institution)} />
        </>
      ) : (
        <>
          <Select
            label="Banque du compte dédié"
            value={institution}
            placeholder="Choisir la banque"
            options={BANK_INSTITUTIONS.map((item) => ({ value: item.id, label: item.label }))}
            onChange={setInstitution}
          />
          <Button label="Connecter la banque" disabled={!institution} onPress={connect} />
        </>
      )}
    </Card>
  );
}

// Android knows a CAMT.053 as XML; an OFX has no type of its own: any file may be chosen, the API reads it or refuses it.
const STATEMENTS = ['*/*'];
/** « Importer un relevé »: CAMT.053 or OFX, CSV too with the pointing on; an operation is never added twice. */
export function StatementImport({ csv }: { csv: boolean }) {
  const change = useChange();
  const toast = useToast();
  const formats = csv ? 'CAMT.053, OFX ou CSV' : 'CAMT.053 ou OFX';
  const send = async (file: PickedFile) => {
    try {
      const { added, duplicates } = await change('/accounting/bank/imports', { file: await file.read(), schema: bankImported });
      toast({
        message: `Relevé importé : ${counted(added, 'opération')} nouvelle${added > 1 ? 's' : ''}, ${duplicates} déjà connue${duplicates > 1 ? 's' : ''}.`,
      });
      return null;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) return failureText(error);
      return error.code === 'STATEMENT_OTHER_ACCOUNT'
        ? 'Ce relevé n’est pas celui du compte dédié (Paramètres › Cabinet) : rien n’est importé.'
        : `Ce fichier n’est pas un relevé ${formats} lisible : rien n’est importé.`;
    }
  };
  return (
    <FileCard
      title="Importer un relevé"
      description={`Sans connexion, ou pour compléter : relevé du compte dédié au format ${csv ? 'CAMT.053 (XML), OFX ou CSV' : 'CAMT.053 (XML) ou OFX'}. Une opération déjà connue n’est jamais ajoutée deux fois.`}
      hint={`${formats}, 5 Mo au plus`}
      types={STATEMENTS}
      maxMb={5}
      sendLabel="Importer le relevé"
      onSend={send}
    />
  );
}

/** « Exporter le rapprochement » for the accountant: the operations of a period and their pointing, in CSV. */
export function ReconciliationExport() {
  const { exporting, exportFile } = useExport();
  const today = todayInParis();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const problem = from && to ? exportProblem(from, to) : undefined;
  return (
    <Card title="Exporter le rapprochement">
      <Txt kind="small">
        Pour l’expert-comptable : chaque opération de la période, son dossier, ses factures, la règle suivie, qui l’a pointée et quand. Fichier CSV, sans numéro
        de compte.
      </Txt>
      <DateField label="Du" value={from} onChange={setFrom} />
      <DateField label="Au" value={to} error={problem} onChange={setTo} />
      <Button
        look="secondary"
        icon="download"
        label="Exporter le rapprochement"
        disabled={!from || !to || !!problem}
        busy={exporting}
        onPress={() => void exportFile(`/accounting/bank/export?${new URLSearchParams({ from, to }).toString()}`)}
      />
    </Card>
  );
}
