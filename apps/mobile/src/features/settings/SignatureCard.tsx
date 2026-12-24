import { FIRM_SIGNATURE_MAX_BYTES, firmSignature, formatDate } from '@legarec/contracts';
import { useState } from 'react';
import { z } from 'zod';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { pickFiles, weight } from '../../lib/files';
import { RefusedError } from '../../lib/refusals';
import { Select } from '../../ui/forms';
import { useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, Loading, Notice, Problem, Txt } from '../../ui/kit';

const PATH = '/firm-signature';
/** One's own image, newer than the one in use, and why it is not used (yet). */
const LATEST = {
  PENDING: 'Nouvelle image en cours d’analyse antivirus : elle sera posée sur les courriers dès qu’elle sera jugée saine.',
  INFECTED: 'La dernière image déposée a été bloquée par l’antivirus : elle n’est pas utilisée. Déposez une autre image.',
  FAILED: 'La dernière image déposée n’a pas pu être analysée : elle n’est pas utilisée. Déposez-la de nouveau.',
} as const;

/**
 * « Signature des courriers » (questions 308 and 378): a Director chooses who signs among the Directors in office, and puts
 * the one image of the signature, read by the antivirus before it is used. The others read who signs.
 */
export function SignatureCard() {
  const [waiting, setWaiting] = useState(false);
  // Read again while the antivirus works: the image is used as soon as it is clean.
  const { data, error, refetch } = useApi(firmSignature, PATH, { refetchInterval: waiting ? 5000 : undefined });
  const pending = data?.own?.latest?.status === 'PENDING';
  if (pending !== waiting) setWaiting(pending);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [picked, setPicked] = useState('');
  const [problem, setProblem] = useState('');
  if (!data)
    return (
      <Card title="Signature des courriers">{error ? <Notice tone="danger" text="La signature des courriers n’a pas pu être chargée." /> : <Loading />}</Card>
    );
  const { signer, own } = data;
  const wanted = picked || signer?.id || '';
  const next = data.directors.find((item) => item.id === wanted);
  const choose = () => {
    if (!next || next.id === signer?.id) return;
    confirm({
      title: 'Changer le Directeur signataire ?',
      body: 'Les devis, les factures et les courriers suivants seront signés au nom de ce Directeur, avec l’image de la signature du cabinet si elle est déposée.',
      confirmLabel: 'Changer le signataire',
      details: [
        { k: 'Signataire actuel', v: signer?.name ?? '—' },
        { k: 'Nouveau signataire', v: next.name },
        { k: 'Image de signature', v: next.image ? 'Déposée' : 'Aucune : courriers signés « Service recouvrement »' },
      ],
      onConfirm: async () => {
        try {
          await change(`${PATH}/signer`, { method: 'PUT', body: { directorId: next.id, current: signer?.id ?? null } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          throw new RefusedError('Le Directeur signataire vient d’être changé par quelqu’un d’autre : la carte est à jour.');
        }
        setPicked('');
        toast({ message: `${next.name} signe désormais pour le cabinet.` });
      },
    });
  };
  const put = async () => {
    setProblem('');
    const [file] = await pickFiles(['image/png', 'image/jpeg']);
    if (!file) return;
    if (file.size > FIRM_SIGNATURE_MAX_BYTES) return setProblem('Cette image dépasse 2 Mo.');
    const replaces = own?.shown;
    confirm({
      title: replaces ? 'Remplacer la signature du cabinet ?' : 'Déposer la signature du cabinet ?',
      body: 'L’image est analysée par l’antivirus, puis posée sur les courriers du cabinet, quel que soit le Directeur signataire. Une seule signature vaut pour tous les Directeurs.',
      confirmLabel: replaces ? 'Remplacer' : 'Déposer',
      details: [
        { k: 'Fichier', v: `${file.name} · ${weight(file.size)}` },
        ...(replaces ? [{ k: 'Remplace', v: `l’image déposée le ${formatDate(replaces.on)}` }] : []),
      ],
      onConfirm: async () => {
        try {
          await api(z.undefined(), `${PATH}/image`, { method: 'POST', file: await file.read() });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 415) throw failure;
          throw new RefusedError('Format refusé : PNG ou JPEG, 4 000 pixels de côté au plus');
        }
        toast({ message: 'Image déposée : elle sera utilisée après l’analyse antivirus.' });
        await refetch();
      },
    });
  };
  const withdraw = () =>
    confirm({
      title: 'Retirer la signature du cabinet ?',
      tone: 'danger',
      body: 'Les courriers suivants ne porteront plus cette image, pour aucun Directeur. Le fichier est effacé.',
      confirmLabel: 'Retirer l’image',
      onConfirm: async () => {
        await change(`${PATH}/image`, { method: 'DELETE' });
        toast({ message: 'Signature du cabinet retirée.' });
      },
    });
  const byDefault = 'Par défaut : le premier Directeur en fonction.';
  return (
    <Card title="Signature des courriers">
      <Txt kind="small">
        Le Directeur signataire signe les devis, les factures et les courriers. Une seule image de signature vaut pour tous les Directeurs ; sans elle, les
        courriers sont signés « Service recouvrement ».
      </Txt>
      {!signer ? (
        <Txt color="text-2">Aucun Directeur en fonction.</Txt>
      ) : data.canChoose ? (
        <>
          <Select
            label="Directeur signataire"
            help={signer.chosen ? undefined : byDefault}
            value={wanted}
            options={data.directors.map((item) => ({ value: item.id, label: item.name }))}
            onChange={setPicked}
          />
          {next && next.id !== signer.id && <Button label="Enregistrer" spoken="Enregistrer le Directeur signataire" onPress={choose} />}
        </>
      ) : (
        <>
          <Txt kind="strong">Directeur signataire : {signer.name}</Txt>
          <Txt kind="small">{signer.chosen ? 'Choisi par la direction.' : byDefault}</Txt>
        </>
      )}
      {signer && (
        <Txt kind="small">
          {signer.image ? 'Signature du cabinet posée sur les courriers.' : 'Aucune signature du cabinet : courriers signés « Service recouvrement ».'}
        </Txt>
      )}
      {own && (
        <>
          {own.shown ? (
            <>
              <Txt kind="strong">Signature du cabinet</Txt>
              <Txt kind="small">
                Image · {own.shown.size} · déposée le {formatDate(own.shown.on)}
              </Txt>
            </>
          ) : (
            <Txt color="text-2">Aucune signature du cabinet déposée.</Txt>
          )}
          {own.latest && <Notice tone={own.latest.status === 'PENDING' ? 'info' : 'warning'} text={LATEST[own.latest.status]} />}
          <Txt kind="small">PNG ou JPEG · 2 Mo max. Signature sur fond blanc, bien cadrée. Une seule pour tous les Directeurs.</Txt>
          {!!problem && <Problem text={problem} />}
          <Button look="secondary" icon="upload" label={own.shown ? 'Remplacer l’image' : 'Déposer l’image'} onPress={() => void put()} />
          {own.shown && <Button look="link" icon="trash" label="Retirer" spoken="Retirer la signature du cabinet" onPress={withdraw} />}
        </>
      )}
    </Card>
  );
}
