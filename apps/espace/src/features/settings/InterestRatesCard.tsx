import { formatDate, interestRates, todayInParis } from '@legarec/contracts';
import { ApiError, ecbRateOn } from '@legarec/platform';
import { Bouton, Carte, Champ, ChampNombre, EtatListe, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './InterestRatesCard.module.css';

/**
 * Hors maquette (question 146) : taux saisis chaque semestre (question 75). Le taux de la BCE sert entre professionnels,
 * majoré de 10 points, quand le mandat ne prévoit pas de taux ; le taux légal sert aux particuliers, après la mise en demeure.
 */
const KINDS = [
  { value: 'ECB', label: 'Taux de la BCE (professionnels, + 10 points)' },
  { value: 'LEGAL_INDIVIDUAL', label: 'Taux légal (particuliers)' },
];
const KIND_LABELS: Record<string, string> = { ECB: 'Taux de la BCE', LEGAL_INDIVIDUAL: 'Taux légal (particuliers)' };
const percent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const semesterLabel = (day: string) => `${day.slice(5, 7) === '01' ? '1er' : '2d'} semestre ${day.slice(0, 4)}`;
/** The semester before, the current one (chosen first) and the next two. */
function semesters(today: string) {
  const year = Number(today.slice(0, 4));
  const current = Number(today.slice(5, 7)) <= 6 ? 0 : 1;
  return [-1, 0, 1, 2].map((step) => {
    const index = current + step;
    return `${year + Math.floor(index / 2)}-${((index % 2) + 2) % 2 === 0 ? '01' : '07'}-01`;
  });
}
/** `2,15` → 215 points de base; null when it is not a rate. */
const parseRate = (text: string) => {
  const match = /^(\d{1,2})(?:[,.](\d{1,2}))?\s*%?$/u.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
};

export function InterestRatesCard() {
  const { data, error, refetch } = useApi(interestRates, '/interest-rates');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const choices = semesters(todayInParis());
  const [kind, setKind] = useState('ECB');
  const [semester, setSemester] = useState(choices[1] ?? '');
  const [rate, setRate] = useState('');
  const [problem, setProblem] = useState<string>();
  // The ECB publishes its rate: proposed for a semester begun, typed only once a person chose it.
  const begun = semester <= todayInParis();
  const published = useQuery({
    queryKey: ['ecb-rate', semester],
    queryFn: ({ signal }) => ecbRateOn(semester, signal),
    enabled: kind === 'ECB' && begun,
    staleTime: 60 * 60 * 1000,
  }).data;
  const proposal = kind === 'ECB' && begun ? published : null;
  const save = () => {
    const rateBp = parseRate(rate);
    if (rateBp === null || rateBp > 5000) {
      setProblem('Saisissez un taux, par exemple 2,15.');
      return;
    }
    setProblem(undefined);
    confirm({
      title: 'Enregistrer ce taux ?',
      body: 'Les intérêts des dossiers concernés sont recalculés avec ce taux.',
      details: [
        { k: 'Taux', v: KIND_LABELS[kind] ?? kind },
        { k: 'Semestre', v: semesterLabel(semester) },
        { k: 'Valeur', v: percent(rateBp) },
      ],
      confirmLabel: 'Enregistrer le taux',
      onConfirm: async () => {
        const shown = data?.items.find((item) => item.kind === kind && item.validFrom === semester)?.rateBp ?? null;
        await change('/interest-rates', { method: 'PUT', body: { kind, validFrom: semester, rateBp, expected: shown } });
        setRate('');
        toast({ message: 'Taux enregistré.' });
      },
    });
  };
  type Rate = NonNullable<typeof data>['items'][number];
  const edit = (row: Rate) => {
    setKind(row.kind);
    setSemester(row.validFrom);
    setRate((row.rateBp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    setProblem(undefined);
  };
  const remove = (row: Rate) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer ce taux ?',
      body: 'Sans taux, aucun intérêt n’est calculé pour ce semestre.',
      details: [
        { k: 'Taux', v: KIND_LABELS[row.kind] ?? row.kind },
        { k: 'Semestre', v: semesterLabel(row.validFrom) },
        { k: 'Valeur', v: percent(row.rateBp) },
      ],
      confirmLabel: 'Supprimer le taux',
      onConfirm: async () => {
        try {
          await change('/interest-rates/removal', { body: { kind: row.kind, validFrom: row.validFrom, expected: row.rateBp } });
        } catch (failure) {
          toast(
            failure instanceof ApiError && failure.status === 409
              ? { message: 'Ce taux vient d’être modifié par quelqu’un d’autre : rien n’a été supprimé.', tone: 'danger' }
              : { message: 'La suppression n’a pas abouti. Réessayez.', tone: 'danger' },
          );
          return;
        }
        toast({
          message: 'Taux supprimé.',
          undo: () =>
            void change('/interest-rates', { method: 'PUT', body: { kind: row.kind, validFrom: row.validFrom, rateBp: row.rateBp, expected: null } }).catch(
              () => toast({ message: 'L’annulation n’a pas abouti.', tone: 'danger' }),
            ),
        });
      },
    });
  // A rate of an older semester, chosen to be corrected, stays in the list.
  const semesterChoices = choices.includes(semester) ? choices : [...choices, semester].sort();
  return (
    <Carte title="Taux d’intérêt" description="Publiés chaque semestre : à saisir par le Directeur." padding="none">
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : (
        <div className={css.body}>
          {data.items.length === 0 ? (
            <EtatListe kind="empty" compact title="Aucun taux saisi" text="Sans taux, aucun intérêt n’est calculé pour le semestre." />
          ) : (
            <Tableau
              caption="Taux d’intérêt saisis"
              hideCaption
              narrowCards
              bordered={false}
              rows={data.items}
              rowId={(row) => `${row.kind}-${row.validFrom}`}
              columns={[
                { key: 'semester', label: 'Semestre', render: (row) => semesterLabel(row.validFrom) },
                { key: 'kind', label: 'Taux', render: (row) => KIND_LABELS[row.kind] },
                { key: 'rate', label: 'Valeur', render: (row) => percent(row.rateBp) },
                { key: 'by', label: 'Saisi par', render: (row) => `${row.enteredBy} · ${formatDate(row.updatedAt)}` },
                ...(data.canEdit
                  ? [
                      {
                        key: 'actions',
                        label: 'Actions',
                        align: 'right' as const,
                        render: (row: Rate) => {
                          const name = `${KIND_LABELS[row.kind]}, ${semesterLabel(row.validFrom)}`;
                          return (
                            <span className={css.actions}>
                              <Bouton variant="secondary" size="sm" label="Modifier" ariaLabel={`Modifier : ${name}`} onPress={() => edit(row)} />
                              <Bouton
                                variant="danger-outline"
                                size="sm"
                                icon="trash"
                                label="Supprimer"
                                ariaLabel={`Supprimer : ${name}`}
                                onPress={() => remove(row)}
                              />
                            </span>
                          );
                        },
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {data.canEdit && (
            <div className={css.form}>
              <Champ label="Taux" type="select" value={kind} options={KINDS} onChange={setKind} />
              <Champ
                label="Semestre"
                type="select"
                value={semester}
                options={semesterChoices.map((value) => ({ value, label: semesterLabel(value) }))}
                onChange={setSemester}
              />
              <ChampNombre
                label="Valeur"
                value={rate}
                suffix="%"
                allowDecimal
                decimalScale={2}
                min={0}
                max={99.99}
                placeholder="2,15"
                error={problem}
                onChange={setRate}
              />
              <Bouton label="Enregistrer le taux" onPress={save} />
            </div>
          )}
          {data.canEdit && proposal && (
            <p className={`${layout.hint} ${css.proposal}`}>
              Taux publié par la Banque centrale européenne, en vigueur au {formatDate(semester)} : {proposal.rate.toLocaleString('fr-FR')} % (depuis le{' '}
              {formatDate(proposal.since)}).{' '}
              <Bouton
                variant="link"
                size="sm"
                label="Reprendre ce taux"
                ariaLabel={`Reprendre le taux de ${proposal.rate.toLocaleString('fr-FR')} %`}
                onPress={() => setRate(proposal.rate.toLocaleString('fr-FR', { minimumFractionDigits: 2 }))}
              />
            </p>
          )}
        </div>
      )}
    </Carte>
  );
}
