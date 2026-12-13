import { firmSignature, formatDate } from '@legarec/contracts';
import { ApiError, upload } from '@legarec/platform';
import { Alerte, Bouton, Carte, Champ, DepotFichiers, tailleFichier, useConfirm, useToast, type EtatFichier } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';

const PATH = '/firm-signature';
/** One's own image, newer than the one in use, and why it is not used (yet). */
const LATEST = {
  PENDING: 'Nouvelle image en cours d’analyse antivirus : elle sera posée sur les courriers dès qu’elle sera jugée saine.',
  INFECTED: 'La dernière image déposée a été bloquée par l’antivirus : elle n’est pas utilisée. Déposez une autre image.',
  FAILED: 'La dernière image déposée n’a pas pu être analysée : elle n’est pas utilisée. Déposez-la de nouveau.',
} as const;

/**
 * « Signature des courriers » (questions 308 and 378, 07/12/2026), in Paramètres › Cabinet. A Director chooses the
 * Directeur signataire among the Directors in office (by default the one created first) and puts the image of the
 * signature (PNG or JPEG, 2 Mo at most), read by the antivirus: one image for all the Directors (13/12/2026), carried by
 * the letters whoever signs. The others read who signs.
 */
export function SignatureCard() {
  const { data, error, refetch } = useApi(firmSignature, PATH);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [picked, setPicked] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [state, setState] = useState<EtatFichier | undefined>();
  const [sending, setSending] = useState(false);
  const pending = data?.own?.latest?.status === 'PENDING';
  // Read again while the antivirus works: the image is used as soon as it is clean.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void refetch(), 5_000);
    return () => window.clearInterval(timer);
  }, [pending, refetch]);
  if (!data)
    return (
      <Carte title="Signature des courriers">
        {error ? <Alerte tone="danger" compact text="La signature des courriers n’a pas pu être chargée." /> : <p className={layout.muted}>Chargement…</p>}
      </Carte>
    );
  const signer = data.signer;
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
          toast({ message: 'Le Directeur signataire vient d’être changé par quelqu’un d’autre : la carte est à jour.', tone: 'danger' });
          return;
        }
        setPicked('');
        toast({ message: `${next.name} signe désormais pour le cabinet.` });
      },
    });
  };
  const file = files[0];
  const put = () => {
    if (!file) return;
    const replaces = data.own?.shown;
    confirm({
      title: replaces ? 'Remplacer la signature du cabinet ?' : 'Déposer la signature du cabinet ?',
      body: 'L’image est analysée par l’antivirus, puis posée sur les courriers du cabinet, quel que soit le Directeur signataire. Une seule signature vaut pour tous les Directeurs.',
      confirmLabel: replaces ? 'Remplacer' : 'Déposer',
      details: [
        { k: 'Fichier', v: `${file.name} · ${tailleFichier(file.size)}` },
        ...(replaces ? [{ k: 'Remplace', v: `l’image déposée le ${formatDate(replaces.on)}` }] : []),
      ],
      onConfirm: async () => {
        setSending(true);
        setState({ label: 'Envoi…', tone: 'info', locked: true });
        try {
          await upload(z.undefined(), `${PATH}/image`, file);
          setFiles([]);
          setState(undefined);
          toast({ message: 'Image déposée : elle sera utilisée après l’analyse antivirus.' });
          await refetch();
        } catch (problem) {
          setState({
            label: problem instanceof ApiError && problem.status === 415 ? 'Format refusé : PNG ou JPEG, 4 000 pixels de côté au plus' : 'Échec',
            tone: 'danger',
          });
        } finally {
          setSending(false);
        }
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
  return (
    <Carte
      title="Signature des courriers"
      description="Le Directeur signataire signe les devis, les factures et les courriers. Une seule image de signature vaut pour tous les Directeurs ; sans elle, les courriers sont signés « Service recouvrement »."
    >
      <div className={layout.stack}>
        {!signer ? (
          <p className={layout.muted}>Aucun Directeur en fonction.</p>
        ) : data.canChoose ? (
          <div className={layout.inline}>
            <Champ
              type="select"
              label="Directeur signataire"
              help={signer.chosen ? undefined : 'Par défaut : le premier Directeur en fonction.'}
              value={wanted}
              options={data.directors.map((item) => ({ value: item.id, label: item.name }))}
              onChange={setPicked}
            />
            {next && next.id !== signer.id && <Bouton size="sm" label="Enregistrer" onPress={choose} />}
          </div>
        ) : (
          <p className={layout.text}>
            <strong>Directeur signataire : {signer.name}</strong>
            <span className={layout.hint}>{signer.chosen ? 'Choisi par la direction.' : 'Par défaut : le premier Directeur en fonction.'}</span>
          </p>
        )}
        {signer && (
          <span className={layout.hint}>
            {signer.image ? 'Signature du cabinet posée sur les courriers.' : 'Aucune signature du cabinet : courriers signés « Service recouvrement ».'}
          </span>
        )}
        {data.own && (
          <>
            {data.own.shown ? (
              <div className={layout.inline}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <strong>Signature du cabinet</strong>
                  <span className={layout.hint}>
                    Image · {data.own.shown.size} · déposée le {formatDate(data.own.shown.on)}
                  </span>
                </span>
                <Bouton variant="link" size="sm" label="Retirer" ariaLabel="Retirer la signature du cabinet" onPress={withdraw} />
              </div>
            ) : (
              <p className={layout.muted}>Aucune signature du cabinet déposée.</p>
            )}
            {data.own.latest && <Alerte tone={data.own.latest.status === 'PENDING' ? 'info' : 'warning'} compact text={LATEST[data.own.latest.status]} />}
            <DepotFichiers
              label={data.own.shown ? 'Remplacer par une nouvelle image' : 'Déposez l’image de la signature du cabinet'}
              hint="PNG ou JPEG · 2 Mo max. Signature sur fond blanc, bien cadrée. Une seule pour tous les Directeurs."
              accept=".png,.jpg,.jpeg"
              maxMb={2}
              files={files}
              onChange={(chosen) => {
                setFiles(chosen.slice(-1));
                setState(undefined);
              }}
              states={[state]}
              busy={sending}
            />
            {file && <Bouton full icon="upload" loading={sending} label={data.own.shown ? 'Remplacer l’image' : 'Déposer l’image'} onPress={put} />}
          </>
        )}
      </div>
    </Carte>
  );
}
