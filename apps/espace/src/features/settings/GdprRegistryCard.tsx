import { canAccessBilling, companyName, formatDate, GDPR_LABELS, gdprErasure, gdprExport, gdprRegistry, type GdprRequest, directs } from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, EtatListe, FenetreModale, Tableau, useConfirm, usePages, useToast } from '@legarec/ui';
import { useState } from 'react';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import css from './Settings.module.css';

type Blocker = z.infer<typeof gdprErasure>['blockers'][number];
/** Why an erasure must wait (article 17.3 of the RGPD), as the API says it. */
export const ERASURE_BLOCKERS: Record<Blocker, string> = {
  OPEN_CASE: 'Un dossier de ce débiteur est encore ouvert. L’effacement sera possible une fois tous ses dossiers clos : soldés ou irrécouvrables.',
  PAYMENT_PENDING: 'Un paiement de ce débiteur n’est pas encore encaissé. Attendez qu’il soit définitif.',
  NOT_REMITTED: 'Un paiement n’a pas encore été reversé au créancier. Faites d’abord le reversement.',
  REQUEST_CLOSED: 'La demande est déjà close.',
};
const ERASED = 'Nom, adresses, téléphones, e-mails, messages, pièces, relances prévues et historique des échanges';
const KEPT = 'Quittances, factures, paiements, reversements et échéanciers signés, avec leur seule trace dans l’historique, sans nom';

/**
 * Register of the people's requests; one month to answer. Named debtors: Director or administrative delegate only (the
 * Developer as the manager, question 275); the erasure, the Director alone (question 248).
 */
export function GdprRegistryCard() {
  const user = useCurrentUser();
  const allowed = canAccessBilling(user);
  const erases = directs(user.role);
  /** The erasure that must wait: why, and what to do meanwhile (22/12/2026, a message that passed said neither). */
  const [blocked, setBlocked] = useState<{ item: GdprRequest; blockers: Blocker[] } | null>(null);
  const { data, error, refetch } = useApi(gdprRegistry, '/gdpr/requests', { enabled: allowed });
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  // By pages, as Débiteurs (11/12/2026).
  const pages = usePages(data?.items ?? [], 'demandes', 'Pagination du registre des demandes');
  if (!allowed) return null;
  const answer = (item: GdprRequest, status: 'ANSWERED' | 'REFUSED') =>
    confirm({
      tone: status === 'REFUSED' ? 'danger' : 'primary',
      title: status === 'ANSWERED' ? 'Marquer cette demande comme traitée ?' : 'Refuser cette demande ?',
      body: status === 'ANSWERED' ? 'La réponse doit avoir été envoyée au débiteur.' : 'Le refus doit être motivé auprès du débiteur.',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Demande', v: GDPR_LABELS[item.kind] },
        { k: 'Échéance', v: formatDate(item.dueOn) },
      ],
      reasonLabel: status === 'REFUSED' ? 'Motif du refus' : 'Réponse apportée',
      confirmLabel: status === 'ANSWERED' ? 'Marquer comme traitée' : 'Refuser la demande',
      onConfirm: async (reason) => {
        await change(`/gdpr/requests/${item.id}`, { method: 'PUT', body: { status, reason } });
        toast({ message: 'Registre mis à jour.' });
      },
    });
  const download = (item: GdprRequest) =>
    confirm({
      title: 'Exporter les données de ce débiteur ?',
      body: 'Le fichier contient des données personnelles. L’export est inscrit au journal d’audit.',
      details: [{ k: 'Débiteur', v: companyName(item.debtor) }],
      confirmLabel: 'Exporter les données',
      onConfirm: async () => {
        const file = await change(`/gdpr/requests/${item.id}/export`, { schema: gdprExport });
        saveFile(new Blob([JSON.stringify(file.content, null, 2)], { type: 'application/json' }), file.fileName);
      },
    });
  /** The erasure asked by a debtor: what it anonymizes and what stays is shown before anything is done. */
  const erase = async (item: GdprRequest) => {
    let preview: z.infer<typeof gdprErasure>;
    try {
      preview = await api(gdprErasure, `/gdpr/requests/${item.id}/erasure`);
    } catch {
      toast({ tone: 'danger', message: 'Le récapitulatif de l’effacement n’a pas pu être chargé. Réessayez.' });
      return;
    }
    if (preview.blockers.length > 0) {
      setBlocked({ item, blockers: preview.blockers });
      return;
    }
    const cases = `${preview.cases} dossier${preview.cases > 1 ? 's' : ''}`;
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
          await change(`/gdpr/requests/${item.id}/erasure`, { body: { expectedCases: preview.cases, expectedDigest: preview.digest } });
          toast({ message: `Données effacées : ${cases} anonymisé${preview.cases > 1 ? 's' : ''}, demande traitée.` });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          toast({
            tone: 'danger',
            message: 'La situation du débiteur a changé : rien n’a été effacé. Rouvrez l’effacement pour voir le nouveau récapitulatif.',
          });
        }
      },
    });
  };
  const open = data?.items.filter((item) => item.status === 'OPEN').length ?? 0;
  return (
    <Carte title="Registre des demandes" description={data ? `${open} demandes en cours · un mois pour répondre` : ''} padding="none">
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : data.items.length === 0 ? (
        <EtatListe kind="empty" title="Aucune demande" text="Les demandes enregistrées depuis les fiches débiteur apparaissent ici." />
      ) : (
        <Tableau
          caption="Registre des demandes"
          hideCaption
          bordered={false}
          // A short list: no inner scroll box, one card per row when narrow.
          sticky={false}
          narrowCards="wide"
          rows={pages.shown}
          rowId={(row) => row.id}
          columns={[
            {
              key: 'debtor',
              label: 'Débiteur',
              render: (row) => (
                <span className={layout.text}>
                  <span className={layout.strong}>{companyName(row.debtor)}</span>
                  <span className={layout.hint}>{row.origin}</span>
                </span>
              ),
            },
            { key: 'kind', label: 'Demande', render: (row) => GDPR_LABELS[row.kind] },
            { key: 'received', label: 'Reçue le', render: (row) => formatDate(row.receivedOn) },
            {
              key: 'due',
              label: 'À traiter avant le',
              render: (row) => (
                <span className={css.due}>
                  {formatDate(row.dueOn)}
                  {row.status === 'OPEN' ? (
                    <Badge label={`${row.daysLeft} jours`} tone={row.daysLeft <= 10 ? 'danger' : 'info'} />
                  ) : (
                    <Badge label={row.status === 'ANSWERED' ? 'Traitée' : 'Refusée'} tone={row.status === 'ANSWERED' ? 'success' : 'neutral'} />
                  )}
                </span>
              ),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (row) =>
                row.status === 'OPEN' ? (
                  <span className={css.actions}>
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Exporter"
                      ariaLabel={`Exporter les données : ${companyName(row.debtor)}`}
                      onPress={() => download(row)}
                    />
                    {row.kind === 'ERASURE' && erases && (
                      <Bouton
                        variant="danger-outline"
                        size="xs"
                        label="Effacer"
                        ariaLabel={`Effacer les données : ${companyName(row.debtor)}`}
                        onPress={() => void erase(row)}
                      />
                    )}
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Traitée"
                      ariaLabel={`Traitée : ${companyName(row.debtor)}`}
                      onPress={() => answer(row, 'ANSWERED')}
                    />
                    <Bouton
                      variant="ghost"
                      size="xs"
                      label="Refuser"
                      ariaLabel={`Refuser : ${companyName(row.debtor)}`}
                      onPress={() => answer(row, 'REFUSED')}
                    />
                  </span>
                ) : null,
            },
          ]}
        />
      )}
      {pages.bar}
      {blocked && (
        <FenetreModale
          open
          size="form"
          title="Effacement impossible pour l’instant"
          description={companyName(blocked.item.debtor)}
          onClose={() => setBlocked(null)}
        >
          <div className={layout.stack}>
            {blocked.blockers.map((blocker) => (
              <p key={blocker}>{ERASURE_BLOCKERS[blocker]}</p>
            ))}
            {!blocked.blockers.includes('REQUEST_CLOSED') && (
              <Alerte
                tone="info"
                compact
                text={`Répondez au débiteur avant le ${formatDate(blocked.item.dueOn)}. Tant que la créance est à recouvrer, ses données peuvent être conservées (article 17.3 du RGPD) : vous pouvez refuser la demande en le lui expliquant.`}
              />
            )}
            <div className={layout.end}>
              <Bouton variant="secondary" label="Compris" onPress={() => setBlocked(null)} />
              <Bouton label="Ouvrir le dossier" href={`/debiteurs/${blocked.item.caseId}`} />
            </div>
          </div>
        </FenetreModale>
      )}
    </Carte>
  );
}
