import { callsData, companyName, formatCents, formatDate, fullName, siretText, type CallTarget } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { CallSheet } from '../../features/calls/CallSheet';
import { Numbers } from '../../features/calls/Numbers';
import { outcomeLabel, phoneOf, scriptOf } from '../../features/calls/sheet';
import { CaseName } from '../../features/CaseName';
import { late } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { Button, Card, css, Empty, Fact, Failure, Loading, Notice, Txt } from '../../ui/kit';

export default function Call() {
  const { id, campagne } = useLocalSearchParams<{ id: string; campagne?: string }>();
  const { data, error, isPending, refetch } = useApi(callsData, campagne ? `/calls?campaign=${encodeURIComponent(campagne)}` : '/calls');
  if (isPending) return <Loading />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const target = data.targets.find((item) => item.caseId === id);
  if (!target) return <Empty title="Appel sorti de la file" text="Ce débiteur n’est plus à appeler aujourd’hui." />;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={css.grow}>
      <ScrollView contentContainerStyle={css.page} keyboardShouldPersistTaps="handled">
        <Card>
          <CaseName
            caseId={target.caseId}
            name={target.debtor}
            text={[target.reference, target.siret && siretText(target.siret)].filter(Boolean).join(' · ')}
          />
          <Txt>
            {target.slot} · {target.reason}
          </Txt>
          <View style={{ gap: 6 }}>
            <Fact label="Reste dû" value={formatCents(target.amount)} strong />
            <Fact label="Retard" value={late(target.daysLate) ?? 'Aucun'} />
            <Fact label="Créancier" value={companyName(target.creditor)} />
            {!!target.contact && <Fact label="Contact" value={[fullName(target.contact), target.role].filter(Boolean).join(' · ')} />}
          </View>
        </Card>
        {target.doneOutcome && <Notice tone="success" text={`Appel déjà qualifié : ${outcomeLabel(target.doneOutcome)}.`} />}
        <Numbers target={target} main={phoneOf(target)?.id} />
        <CallSheet key={target.caseId} target={target} onSaved={() => router.back()} />
        <Help target={target} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** What helps during the call, folded until it is asked for. */
function Help({ target }: { target: CallTarget }) {
  const [open, setOpen] = useState<'script' | 'invoices' | 'history' | null>(null);
  const part = (id: NonNullable<typeof open>, title: string, lines: { key: string; title: string; text: string }[]) => (
    <Card>
      <Button
        look="link"
        icon={open === id ? 'minus' : 'plus'}
        label={title}
        spoken={`${title}, ${open === id ? 'affiché' : 'masqué'}`}
        onPress={() => setOpen(open === id ? null : id)}
      />
      {open === id &&
        (lines.length ? (
          lines.map((line) => (
            <View key={line.key} accessible>
              <Txt kind="strong">{line.title}</Txt>
              <Txt color="text-2">{line.text}</Txt>
            </View>
          ))
        ) : (
          <Txt color="text-2">Rien à afficher.</Txt>
        ))}
    </Card>
  );
  return (
    <>
      {part(
        'script',
        'Script',
        scriptOf(target).map(([title, text], index) => ({ key: title, title: `${index + 1}. ${title}`, text })),
      )}
      {part(
        'invoices',
        'Factures',
        target.invoices.map((item) => ({ key: item.number, title: `${item.number} · ${formatCents(item.amount)}`, text: `Échue le ${formatDate(item.due)}` })),
      )}
      {part(
        'history',
        'Historique du débiteur',
        target.history.map((item, index) => ({ key: String(index), title: `${item.channel} · ${item.when}`, text: item.text })),
      )}
    </>
  );
}
