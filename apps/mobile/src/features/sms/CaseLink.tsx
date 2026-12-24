import { companyName, searchHit, type SearchResult, type SmsThread } from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { api } from '../../lib/api';
import { useChange } from '../../lib/data';
import { useDebounced } from '../../lib/useDebounced';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { Card, Problem, Row, SearchField, Txt } from '../../ui/kit';

const hits = z.array(searchHit);
/** An answer from an unknown number is linked to a case by hand: the cases are asked to the API as one types. */
export function CaseLink({ thread }: { thread: SmsThread }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const query = useDebounced(typed.trim());
  const asked = query.length >= 2;
  const { data, error } = useQuery({
    queryKey: ['/search', query],
    queryFn: ({ signal }) => api(hits, '/search', { method: 'POST', body: { query }, signal }),
    enabled: asked,
  });
  const debtors = asked ? data?.filter((hit) => hit.kind === 'DEBTOR') : undefined;
  const link = (hit: SearchResult) =>
    confirm({
      title: `Rattacher ce numéro à ${companyName(hit.title)} ?`,
      body: 'Le numéro est ajouté aux coordonnées du débiteur (à vérifier) et la conversation rejoint l’historique du dossier.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Numéro', v: thread.phone },
        { k: 'Dossier', v: `${companyName(hit.title)} · ${hit.sub}` },
      ],
      onConfirm: async () => {
        await change(`/sms/${thread.id}/link`, { body: { caseId: hit.id.replace('d:', '') } });
        toast({ message: `Conversation rattachée à ${companyName(hit.title)}.` });
      },
    });
  return (
    <Card title="Rattacher à un dossier">
      <Txt kind="small">Numéro inconnu : vérifiez l’identité avant de rattacher.</Txt>
      <SearchField value={typed} onChange={setTyped} placeholder="Débiteur, SIRET, référence…" />
      {asked && error ? <Problem text={failureText(error)} /> : null}
      {debtors?.length === 0 && <Txt color="text-2">Aucun dossier.</Txt>}
      <View>
        {debtors?.map((hit, index) => (
          <Row
            key={hit.id}
            label={`${companyName(hit.title)}. ${hit.sub}`}
            hint="Propose de rattacher le numéro à ce dossier"
            last={index === debtors.length - 1}
            onPress={() => link(hit)}
          >
            <Txt kind="strong">{companyName(hit.title)}</Txt>
            <Txt kind="small">{hit.sub}</Txt>
          </Row>
        ))}
      </View>
    </Card>
  );
}
