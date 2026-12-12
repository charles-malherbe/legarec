import { formatCents, formatDate, PLAN_CONSENT, planSignatureCodeSent, type DebtorCase } from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import { useState } from 'react';
import { Alerte, Badge, Bouton, Champ, EtatListe, Tableau, useConfirm, useToast, type Tone } from '@legarec/ui';
import { useNavigate } from 'react-router';
import css from '../app/Debtor.module.css';
import { useChange } from '../app/data';
import { useDownload } from '../app/download';
import { Voir } from '../app/Voir';
import { useCase } from '../app/Space';

const STATUS: Record<string, [string, Tone]> = {
  PAID: ['Payée', 'success'],
  DUE: ['À payer', 'warning'],
  UPCOMING: ['À venir', 'neutral'],
  LATE: ['En retard', 'danger'],
};
const euros = (value: number) => formatCents(value, { decimals: 'always' });
type Plan = NonNullable<DebtorCase['plan']>;

/** Downloads a file of the API under the neutral name it gives; a failure is said, never silent. */
export function PlanPage() {
  const item = useCase();
  const navigate = useNavigate();
  const save = useDownload();
  return (
    <div className={css.columns}>
      <section aria-labelledby="plan-titre" className={css.panel}>
        <h2 id="plan-titre">{item.plan && !item.plan.acceptedOn ? 'Échéancier proposé' : 'Mes mensualités'}</h2>
        {!item.plan ? (
          <EtatListe
            kind="empty"
            title="Aucun échéancier"
            text="Vous pouvez proposer un paiement en plusieurs fois."
            actionLabel="Proposer un échéancier"
            onAction={() => void navigate('/espace/demandes')}
          />
        ) : item.plan.acceptedOn ? (
          <>
            <p role="status">
              {item.plan.signedAt
                ? `Échéancier signé le ${signedText(item.plan.signedAt)} par ${item.plan.signer ?? ''}.`
                : `Échéancier accepté le ${formatDate(item.plan.acceptedOn)}.`}{' '}
              Les relances sont suspendues tant que les mensualités sont réglées.
            </p>
            <Installments plan={item.plan} withStatus />
            <div className={css.inline}>
              <Bouton label="Voir les moyens de paiement" href="/espace/payer" />
              <Voir path={`/debtor/cases/${item.id}/plan/file`} label="l’échéancier" disabled={!item.plan.fingerprint}>
                <Bouton
                  variant="secondary"
                  label="Télécharger l’échéancier (PDF)"
                  disabled={!item.plan.fingerprint}
                  title={item.plan.fingerprint ? undefined : 'Document indisponible'}
                  onPress={() => void save(`/debtor/cases/${item.id}/plan/file`)}
                />
              </Voir>
              {item.plan.signedAt && (
                <Voir path={`/debtor/cases/${item.id}/plan/signed-file`} label="l’échéancier signé" disabled={!item.plan.signedFile}>
                  <Bouton
                    variant="secondary"
                    label="Télécharger l’échéancier signé (PDF)"
                    disabled={!item.plan.signedFile}
                    title={item.plan.signedFile ? undefined : 'Document en préparation'}
                    onPress={() => void save(`/debtor/cases/${item.id}/plan/signed-file`)}
                  />
                </Voir>
              )}
            </div>
          </>
        ) : (
          <Proposed item={item} plan={item.plan} onDownload={() => void save(`/debtor/cases/${item.id}/plan/file`)} />
        )}
      </section>
      <aside className={css.stack}>
        <section aria-labelledby="hist-titre" className={css.panel}>
          <h2 id="hist-titre">Mes paiements</h2>
          {item.payments.length === 0 ? (
            <p>Aucun paiement reçu.</p>
          ) : (
            <ul className={css.list}>
              {item.payments.map((payment) => (
                <li key={payment.id} style={{ flexWrap: 'wrap' }}>
                  <span className={css.text}>
                    {euros(payment.amount)}
                    <small>
                      {formatDate(payment.date)} · {payment.method === 'TRANSFER' ? 'Virement' : 'Chèque'}
                    </small>
                  </span>
                  {payment.receiptId ? (
                    <Voir
                      path={`/debtor/cases/${item.id}/receipts/${payment.receiptId}/file`}
                      label={`la quittance de ${euros(payment.amount)}`}
                      disabled={!payment.receiptFile}
                    >
                      <Bouton
                        variant="link"
                        size="sm"
                        label="Quittance"
                        ariaLabel={`Quittance de ${euros(payment.amount)}`}
                        disabled={!payment.receiptFile}
                        title={payment.receiptFile ? undefined : 'Quittance en préparation'}
                        onPress={() => void save(`/debtor/cases/${item.id}/receipts/${payment.receiptId}/file`)}
                      />
                    </Voir>
                  ) : (
                    <Badge label="En attente" tone="neutral" />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function Installments({ plan, withStatus = false }: { plan: Plan; withStatus?: boolean }) {
  return (
    <Tableau
      caption="Mensualités"
      hideCaption
      rows={plan.installments}
      rowId={(row) => String(row.number)}
      columns={[
        { key: 'number', label: 'N°', render: (row) => `${row.number}/${plan.installments.length}` },
        { key: 'due', label: 'Échéance', render: (row) => formatDate(row.dueOn) },
        { key: 'amount', label: 'Montant', align: 'right', render: (row) => euros(row.amount) },
        ...(withStatus
          ? [
              {
                key: 'status',
                label: 'Statut',
                render: (row: Plan['installments'][number]) => <Badge label={STATUS[row.status]?.[0] ?? ''} tone={STATUS[row.status]?.[1] ?? 'neutral'} />,
              },
            ]
          : []),
      ]}
    />
  );
}

/** « 12/12/2026 à 10:42 », at Paris: when the plan was signed. */
const signedText = (iso: string) => {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' }).format(at);
  return `${formatDate(iso.slice(0, 10))} à ${time}`;
};
const ERRORS: Record<string, string> = {
  CODE_CLOSED: 'Ce code est désactivé après 5 essais. Demandez un nouveau code.',
  NO_CODE: 'Ce code a expiré ou a déjà servi. Demandez un nouveau code.',
  NO_CONTACT: 'Aucune coordonnée ne permet de vous envoyer un code par ce moyen.',
  TOO_MANY: 'Trop de codes demandés : réessayez dans une heure ou appelez le cabinet.',
};
const failureOf = (error: unknown) => {
  if (!(error instanceof ApiError)) return 'Le service est indisponible. Réessayez dans quelques instants.';
  const body = (error.body ?? {}) as { code?: string; attemptsLeft?: number };
  if (body.code === 'WRONG_CODE') return `Code incorrect. Il vous reste ${body.attemptsLeft ?? 0} essai${(body.attemptsLeft ?? 0) > 1 ? 's' : ''}.`;
  if (error.status === 409 && !body.code) return 'L’échéancier a changé depuis votre lecture : rechargez la page.';
  return ERRORS[body.code ?? ''] ?? 'La signature n’a pas pu être enregistrée. Réessayez dans quelques instants.';
};

/**
 * « Signer l'échéancier » (question 449): the debtor receives a one-time code by SMS or e-mail at a contact the case
 * knows, types it with its name, and signs the very PDF it can read, as it was shown. Before: « Accepter cet échéancier ».
 */
function Proposed({ item, plan, onDownload }: { item: DebtorCase; plan: Plan; onDownload: () => void }) {
  const confirm = useConfirm();
  const change = useChange();
  const toast = useToast();
  const first = plan.installments[0];
  const ready = plan.fingerprint !== null;
  const [channel, setChannel] = useState(plan.destinations[0]?.channel ?? 'SMS');
  const [sent, setSent] = useState<{ destination: string; minutes: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<{ name?: string; code?: string; ask?: string }>({});
  const chosen = plan.destinations.find((row) => row.channel === channel) ?? plan.destinations[0];
  const ask = async () => {
    if (!chosen) return;
    setAsking(true);
    setErrors({});
    try {
      setSent(await change(`/debtor/cases/${item.id}/plan/signature-code`, { body: { channel: chosen.channel }, schema: planSignatureCodeSent }));
      setCode('');
    } catch (error) {
      setErrors({ ask: failureOf(error) });
    } finally {
      setAsking(false);
    }
  };
  const sign = () => {
    const found: typeof errors = {};
    if (name.trim().length < 2) found.name = 'Saisissez le nom et le prénom du signataire.';
    if (!/^\d{6}$/u.test(code)) found.code = 'Saisissez les 6 chiffres du code reçu.';
    setErrors(found);
    if (found.name || found.code) return;
    confirm({
      title: 'Signer l’échéancier ?',
      body: 'Vous vous engagez à régler chaque mensualité à sa date. Votre nom, la date et l’heure de la signature, le code reçu et l’empreinte du document sont conservés.',
      details: [
        { k: 'Dossier', v: item.reference },
        { k: 'Signataire', v: name.trim() },
        { k: 'Montant total', v: euros(plan.total) },
        { k: 'Mensualités', v: String(plan.installments.length) },
        ...(first ? [{ k: 'Première échéance', v: `${formatDate(first.dueOn)} · ${euros(first.amount)}` }] : []),
        { k: 'Moyen de paiement', v: plan.method === 'TRANSFER' ? 'Virement' : 'Chèque' },
        { k: 'Code reçu', v: `${sent?.destination ?? ''}` },
        { k: 'Empreinte du document', v: `${plan.fingerprint?.slice(0, 16) ?? ''}…` },
      ],
      check: { label: PLAN_CONSENT.text, required: true },
      confirmLabel: 'Signer l’échéancier',
      onConfirm: async () => {
        try {
          await change(`/debtor/cases/${item.id}/plan/signature`, {
            body: { code, signerName: name.trim(), fingerprint: plan.fingerprint, total: plan.total, months: plan.installments.length },
          });
          toast({ message: 'Échéancier signé. Vous recevrez sa copie signée par e-mail si le cabinet connaît votre adresse.' });
        } catch (error) {
          setErrors({ code: failureOf(error) });
        }
      },
    });
  };
  return (
    <>
      <Alerte
        tone="info"
        text={`Legarec vous propose de régler ${euros(plan.total)} en ${plan.installments.length} mensualités. L’échéancier prend effet lorsque vous le signez avec un code reçu par SMS ou par e-mail.`}
      />
      <Installments plan={plan} />
      {!ready && <p role="status">Le document de l’échéancier est en préparation : revenez dans quelques minutes pour le signer.</p>}
      <div className={css.inline}>
        <Voir path={`/debtor/cases/${item.id}/plan/file`} label="l’échéancier" disabled={!ready}>
          <Bouton variant="secondary" label="Télécharger l’échéancier (PDF)" disabled={!ready} onPress={onDownload} />
        </Voir>
      </div>
      {ready && (
        <section aria-labelledby="signature-titre" className={css.stack}>
          <h3 id="signature-titre">Signer l’échéancier</h3>
          {plan.destinations.length === 0 ? (
            <Alerte
              tone="warning"
              text="Le cabinet ne connaît ni mobile ni adresse e-mail pour vous envoyer un code de signature. Écrivez-nous depuis l’onglet Messages ou appelez le cabinet."
            />
          ) : (
            <>
              <p>1. Recevez un code à usage unique, valable 10 minutes.</p>
              <div className={css.inline}>
                {plan.destinations.length > 1 ? (
                  <Champ
                    label="Recevoir le code"
                    type="select"
                    value={channel}
                    options={plan.destinations.map((row) => ({
                      value: row.channel,
                      label: `${row.channel === 'SMS' ? 'Par SMS' : 'Par e-mail'} au ${row.destination}`,
                    }))}
                    onChange={(value) => setChannel(value as 'SMS' | 'EMAIL')}
                  />
                ) : (
                  <p>
                    Code envoyé {chosen?.channel === 'SMS' ? 'par SMS' : 'par e-mail'} au {chosen?.destination}
                  </p>
                )}
                <Bouton
                  variant={sent ? 'secondary' : 'primary'}
                  label={sent ? 'Recevoir un nouveau code' : 'Recevoir un code'}
                  loading={asking}
                  onPress={() => void ask()}
                />
              </div>
              {errors.ask && <Alerte tone="danger" text={errors.ask} />}
              {sent && (
                <p role="status">
                  Code envoyé au {sent.destination}. Il est valable {sent.minutes} minutes.
                </p>
              )}
              <p>2. Saisissez votre nom et le code reçu, puis signez.</p>
              <Champ label="Nom et prénom du signataire" value={name} autocomplete="name" maxLength={120} required error={errors.name} onChange={setName} />
              <Champ
                label="Code reçu"
                value={code}
                inputMode="numeric"
                autocomplete="one-time-code"
                maxLength={6}
                mono
                required
                disabled={!sent}
                help="6 chiffres"
                error={errors.code}
                onChange={(value) => setCode(value.replace(/\D/gu, ''))}
              />
              <div className={css.inline}>
                <Bouton label="Signer l’échéancier" disabled={!sent} onPress={sign} />
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
