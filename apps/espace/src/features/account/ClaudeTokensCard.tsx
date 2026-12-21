import {
  issuedPersonalToken,
  newPersonalToken,
  PERSONAL_TOKEN_DAYS,
  PERSONAL_TOKENS_MAX,
  personalTokensData,
  type PersonalTokenItem,
} from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, EtatListe, Tableau, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import css from './Account.module.css';

/**
 * « Claude (MCP) » (21/12/2026): the tokens with which Claude, on this member's computer, reads what they read in the Espace,
 * read only. Drawn by the API and shown once, never kept in a cache; the list never holds them.
 */
export function ClaudeTokensCard() {
  const { data, error, refetch } = useApi(personalTokensData, '/personal-tokens');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const [issued, setIssued] = useState<{ name: string; token: string; expires: string } | null>(null);
  if (!data)
    return (
      <Carte title="Claude (MCP)">
        <EtatListe kind={error ? 'error' : 'loading'} compact onAction={() => void refetch()} />
      </Carte>
    );
  const full = data.items.length >= PERSONAL_TOKENS_MAX;
  const submit = () => {
    const parsed = newPersonalToken.safeParse({ name: name ?? '' });
    if (!parsed.success) return setProblem(parsed.error.issues[0]?.message);
    setProblem(undefined);
    confirm({
      title: 'Créer un jeton pour Claude ?',
      body: `Claude pourra lire, depuis ce poste, ce que vous lisez dans l’Espace : débiteurs, dossiers, créanciers et tableau de bord, sans rien modifier. Ce qu’il lit part chez Anthropic, le fournisseur de Claude. Le jeton est affiché une seule fois et vaut ${PERSONAL_TOKEN_DAYS} jours.`,
      details: [
        { k: 'Nom', v: parsed.data.name },
        { k: 'Durée', v: `${PERSONAL_TOKEN_DAYS} jours` },
      ],
      confirmLabel: 'Créer le jeton',
      onConfirm: async () => {
        const answer = await change('/personal-tokens', { body: parsed.data, schema: issuedPersonalToken });
        setName(null);
        setIssued({ name: parsed.data.name, ...answer });
      },
    });
  };
  const revoke = (item: PersonalTokenItem) =>
    confirm({
      tone: 'danger',
      title: `Révoquer « ${item.name} » ?`,
      body: 'Claude ne lit plus rien avec ce jeton, immédiatement. Le journal d’audit garde la trace de la révocation.',
      details: [
        { k: 'Jeton', v: item.name },
        { k: 'Dernière utilisation', v: item.used },
      ],
      confirmLabel: 'Révoquer le jeton',
      onConfirm: async () => {
        await change(`/personal-tokens/${item.id}`, { method: 'DELETE' });
        toast({ message: `Jeton « ${item.name} » révoqué.` });
      },
    });
  return (
    <Carte
      title="Claude (MCP)"
      description="Lire vos dossiers depuis Claude, en lecture seule"
      actionLabel={data.enabled && !full && name === null ? 'Créer un jeton' : undefined}
      actionIcon="plus"
      onAction={() => {
        setProblem(undefined);
        setName('');
      }}
      padding="none"
    >
      <div className={`${layout.stack} ${css.pad}`}>
        {!data.enabled && (
          <Alerte
            tone="info"
            compact
            text="L’accès de Claude est coupé pour le cabinet. Le Directeur l’ouvre dans Paramètres techniques › Intégrations et API ; vos jetons fonctionneront alors."
          />
        )}
        {issued && (
          <Alerte
            tone="warning"
            title={`Jeton « ${issued.name} »`}
            text={`Il n’est affiché qu’une seule fois et vaut jusqu’au ${issued.expires}. Collez-le dans l’extension Legarec de Claude Desktop (« Jeton personnel »). Ne l’envoyez ni par e-mail ni par message : il donne accès à vos dossiers.`}
          >
            <div className={layout.stack}>
              <code className={css.token} data-testid="issued-token">
                {issued.token}
              </code>
              <div className={layout.inline}>
                <Bouton
                  variant="secondary"
                  size="sm"
                  icon="copy"
                  label="Copier le jeton"
                  onPress={() => void navigator.clipboard.writeText(issued.token).then(() => toast({ message: 'Jeton copié.' }))}
                />
                <Bouton size="sm" label="Masquer définitivement" onPress={() => setIssued(null)} />
              </div>
            </div>
          </Alerte>
        )}
        {name !== null && (
          <form
            className={layout.form}
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Champ
              label="Nom du jeton"
              value={name}
              help="Le poste où Claude l’utilisera, par exemple « Claude sur mon ordinateur »."
              error={problem}
              onChange={setName}
            />
            <div className={layout.end}>
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setName(null)} />
              <Bouton type="submit" size="sm" label="Créer le jeton" />
            </div>
          </form>
        )}
        {data.items.length === 0 && name === null && (
          <p className={layout.hint}>Aucun jeton. Avec un jeton, Claude cherche un débiteur, résume un dossier ou lit vos chiffres, sans rien modifier.</p>
        )}
        {full && <p className={layout.hint}>{PERSONAL_TOKENS_MAX} jetons au plus : révoquez-en un pour en créer un autre.</p>}
      </div>
      {data.items.length > 0 && (
        <Tableau
          caption="Jetons de Claude"
          hideCaption
          bordered={false}
          sticky={false}
          narrowCards="wide"
          rows={data.items}
          rowId={(row) => row.id}
          columns={[
            {
              key: 'name',
              label: 'Jeton',
              render: (row) => (
                <span className={layout.text}>
                  <span className={layout.strong}>{row.name}</span>
                  <span className={layout.hint}>
                    Créé le {row.created} · utilisé {row.used}
                  </span>
                </span>
              ),
            },
            { key: 'expires', label: 'Expire le', render: (row) => row.expires },
            {
              key: 'actions',
              label: 'Actions',
              render: (row) => <Bouton variant="danger-outline" size="xs" label="Révoquer" ariaLabel={`Révoquer : ${row.name}`} onPress={() => revoke(row)} />,
            },
          ]}
        />
      )}
    </Carte>
  );
}
