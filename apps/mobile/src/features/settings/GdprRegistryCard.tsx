import { canAccessBilling, companyName, directs, formatDate, GDPR_LABELS, gdprErasure, gdprExport, gdprRegistry, type GdprRequest } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { shareFile } from '../../lib/files';
import { open } from '../../lib/open';
import { RefusedError } from '../../lib/refusals';
import { useUser } from '../../lib/session';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Failure, Loading, Notice, Row, Txt } from '../../ui/kit';
import { ERASED, ERASURE_BLOCKERS, KEPT, type Blocker } from './gdpr';

const STEP = 25;
/**
 * The requests of the people, one month to answer. Named debtors: Director, Developer or administrative delegate (question
 * 275); the erasure, never under a delegation (question 248).
 */
export function GdprRegistryCard() {
  const user = useUser();
  const allowed = canAccessBilling(user);
  const { data, error, refetch } = useApi(gdprRegistry, '/gdpr/requests', { enabled: allowed });
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [shown, setShown] = useState(STEP);
  const [reading, setReading] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ item: GdprRequest; blockers: Blocker[] } | null>(null);
  if (!allowed) return null;
  const answer = (item: GdprRequest, status: 'ANSWERED' | 'REFUSED') => {
    const done = status === 'ANSWERED';
    confirm({
      tone: done ? 'primary' : 'danger',
      title: done ? 'Marquer cette demande comme traitée ?' : 'Refuser cette demande ?',
      body: done ? 'La réponse doit avoir été envoyée au débiteur.' : 'Le refus doit être motivé auprès du débiteur.',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Demande', v: GDPR_LABELS[item.kind] },
        { k: 'Échéance', v: formatDate(item.dueOn) },
      ],
      reasonLabel: done ? 'Réponse apportée' : 'Motif du refus',
      confirmLabel: done ? 'Marquer comme traitée' : 'Refuser la demande',
      onConfirm: async (reason) => {
        await change(`/gdpr/requests/${item.id}`, { method: 'PUT', body: { status, reason } });
        toast({ message: 'Registre mis à jour.' });
      },
    });
  };
  const download = (item: GdprRequest) =>
    confirm({
      title: 'Exporter les données de ce débiteur ?',
      body: 'Le fichier contient des données personnelles. L’export est inscrit au journal d’audit.',
      details: [{ k: 'Débiteur', v: companyName(item.debtor) }],
      confirmLabel: 'Exporter les données',
      onConfirm: async () => {
        const file = await change(`/gdpr/requests/${item.id}/export`, { schema: gdprExport });
        await shareFile(file.fileName, 'application/json', JSON.stringify(file.content, null, 2));
      },
    });
  /** What it anonymizes and what stays is shown before anything is done. */
  const erase = async (item: GdprRequest) => {
    setReading(item.id);
    const path = `/gdpr/requests/${item.id}/erasure`;
    const preview = await api(gdprErasure, path).catch(() => null);
    setReading(null);
    if (!preview) return toast({ tone: 'danger', message: 'Le récapitulatif de l’effacement n’a pas pu être chargé. Réessayez.' });
    if (preview.blockers.length > 0) return setBlocked({ item, blockers: preview.blockers });
    const several = preview.cases > 1 ? 's' : '';
    const cases = `${preview.cases} dossier${several}`;
    confirm({
      tone: 'danger',
      title: 'Effacer les données de ce débiteur ?',
      body: 'L’effacement est définitif : ses dossiers sont anonymisés et la demande est marquée comme traitée. L’action est inscrite au journal d’audit.',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Dossiers anonymisés', v: cases },
        { k: 'Effacé', v: ERASED },
        { k: 'Conservé 10 ans (obligation légale)', v: KEPT },
        ...(preview.warning ? [{ k: 'Attention', v: preview.warning }] : []),
      ],
      check: { label: 'J’ai vérifié que la demande vient bien de ce débiteur', required: true },
      confirmLabel: 'Effacer les données',
      onConfirm: async () => {
        try {
          await change(path, { body: { expectedCases: preview.cases, expectedDigest: preview.digest } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          throw new RefusedError('La situation du débiteur a changé : rien n’a été effacé. Rouvrez l’effacement pour voir le nouveau récapitulatif.');
        }
        toast({ message: `Données effacées : ${cases} anonymisé${several}, demande traitée.` });
      },
    });
  };
  const items = data?.items ?? [];
  return (
    <Card title="Registre des demandes">
      {data && <Txt kind="small">{`${items.filter((item) => item.status === 'OPEN').length} demandes en cours · un mois pour répondre`}</Txt>}
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty title="Aucune demande" text="Les demandes enregistrées depuis les fiches débiteur apparaissent ici." />
      ) : (
        <View>
          {items.slice(0, shown).map((item, index) => {
            const name = companyName(item.debtor);
            return (
              <Row key={item.id} last={index === Math.min(shown, items.length) - 1}>
                <View style={[css.grow, { gap: 6 }]}>
                  <Txt kind="strong">{name}</Txt>
                  <Txt kind="small">{item.origin}</Txt>
                  <Txt>{GDPR_LABELS[item.kind]}</Txt>
                  <Txt kind="small">{`Reçue le ${formatDate(item.receivedOn)} · à traiter avant le ${formatDate(item.dueOn)}`}</Txt>
                  {item.status === 'OPEN' ? (
                    <>
                      <Badge label={`${item.daysLeft} jours`} tone={item.daysLeft <= 10 ? 'danger' : 'info'} />
                      <View style={css.wrap}>
                        <Button look="secondary" label="Traitée" spoken={`Traitée : ${name}`} onPress={() => answer(item, 'ANSWERED')} />
                        <Button look="secondary" label="Exporter" spoken={`Exporter les données : ${name}`} onPress={() => download(item)} />
                        <Button look="link" label="Refuser" spoken={`Refuser : ${name}`} onPress={() => answer(item, 'REFUSED')} />
                        {item.kind === 'ERASURE' && directs(user.role) && (
                          <Button
                            look="danger"
                            label="Effacer"
                            spoken={`Effacer les données : ${name}`}
                            busy={reading === item.id}
                            onPress={() => void erase(item)}
                          />
                        )}
                      </View>
                    </>
                  ) : (
                    <Badge label={item.status === 'ANSWERED' ? 'Traitée' : 'Refusée'} tone={item.status === 'ANSWERED' ? 'success' : 'neutral'} />
                  )}
                </View>
              </Row>
            );
          })}
          {items.length > shown && <Button look="secondary" label="Afficher plus de demandes" onPress={() => setShown(shown + STEP)} />}
        </View>
      )}
      {blocked && (
        <Sheet
          title="Effacement impossible pour l’instant"
          description={companyName(blocked.item.debtor)}
          onClose={() => setBlocked(null)}
          foot={
            <>
              <Button
                label="Ouvrir le dossier"
                onPress={() => {
                  setBlocked(null);
                  open(`/debiteurs/${blocked.item.caseId}`);
                }}
              />
              <Button look="secondary" label="Compris" onPress={() => setBlocked(null)} />
            </>
          }
        >
          {blocked.blockers.map((blocker) => (
            <Txt key={blocker}>{ERASURE_BLOCKERS[blocker]}</Txt>
          ))}
          {!blocked.blockers.includes('REQUEST_CLOSED') && (
            <Notice
              tone="info"
              text={`Répondez au débiteur avant le ${formatDate(blocked.item.dueOn)}. Tant que la créance est à recouvrer, ses données peuvent être conservées (article 17.3 du RGPD) : vous pouvez refuser la demande en le lui expliquant.`}
            />
          )}
        </Sheet>
      )}
    </Card>
  );
}
