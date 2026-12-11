import { companyName, searchHit, type SmsThread } from '@legarec/contracts';
import { ChampChoix, useConfirm, useToast } from '@legarec/ui';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { api } from '../../app/api';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';

/** An answer from an unknown number is linked to a case by hand: the cases are asked to the API as one types. */
export function CaseLink({ thread, onLinked }: { thread: SmsThread; onLinked: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 200);
  const { data = [], isFetching } = useQuery({
    queryKey: ['link', search],
    queryFn: () => api(z.array(searchHit), '/search', { method: 'POST', body: { query: search } }),
    enabled: search.length > 1,
  });
  const debtors = query.length > 1 ? data.filter((hit) => hit.kind === 'DEBTOR') : [];
  const link = (hit: z.infer<typeof searchHit>) =>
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
        onLinked();
      },
    });
  return (
    <div className={layout.stack} style={{ padding: 'var(--sp-4) var(--sp-5)', borderTop: '1px solid var(--border)' }}>
      <ChampChoix
        label="Rattacher à un dossier"
        value=""
        options={debtors.map((hit) => ({ value: hit.id, label: companyName(hit.title), hint: hit.sub }))}
        placeholder="Débiteur, SIRET, référence…"
        help="Numéro inconnu : vérifiez l’identité avant de rattacher."
        emptyText={query.length > 1 ? 'Aucun dossier.' : 'Saisissez au moins deux caractères.'}
        loading={query.length > 1 && (search !== query || isFetching)}
        onSearch={setQuery}
        onChange={(id) => {
          const hit = debtors.find((item) => item.id === id);
          if (hit) void link(hit);
        }}
      />
    </div>
  );
}
