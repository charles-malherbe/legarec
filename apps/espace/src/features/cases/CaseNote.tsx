import { caseNote } from '@legarec/contracts';
import { Bouton, Case, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';
import { NoteAssistant, type NoteDraft } from './NoteAssistant';

/**
 * « Ajouter une note » of the history, noted in the audit without its text: kept in the team, or read by the creditor too
 * (21/12/2026), in its space and its monthly report. That one is confirmed: a line of the history is never taken back.
 */
export function CaseNote({ caseId, creditor, ai, onClose }: { caseId: string; creditor: string; ai: boolean; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [text, setText] = useState('');
  const [visibleToCreditor, setVisible] = useState(false);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [error, setError] = useState<string | undefined>();
  const submit = async () => {
    const parsed = caseNote.safeParse({ text, visibleToCreditor, ...(draft ? { draft } : {}) });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    const save = async () => {
      await change(`/cases/${caseId}/notes`, { body: parsed.data });
      toast({ message: visibleToCreditor ? 'Note ajoutée : le créancier peut la lire.' : 'Note ajoutée à l’historique.' });
      onClose();
    };
    if (!visibleToCreditor) return save();
    confirm({
      title: 'Ajouter cette note visible du créancier ?',
      body: 'Le créancier la lit tout de suite dans son espace, puis dans son rapport mensuel. Elle ne peut plus être modifiée ni retirée.',
      details: [
        { k: 'Créancier', v: creditor },
        { k: 'Note', v: parsed.data.text.length > 200 ? `${parsed.data.text.slice(0, 200)}…` : parsed.data.text },
      ],
      confirmLabel: 'Ajouter la note',
      onConfirm: save,
    });
  };
  return (
    <form
      className={layout.stack}
      aria-label="Ajouter une note"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Champ
        label="Note"
        type="textarea"
        required
        help={visibleToCreditor ? 'Visible de l’équipe et du créancier.' : 'Visible de l’équipe seulement, jamais du créancier.'}
        value={text}
        error={error}
        onChange={setText}
      />
      <NoteAssistant caseId={caseId} on={ai} text={text} onText={setText} onDraft={setDraft} />
      <Case
        label="Visible aussi du créancier"
        description="Affichée dans son espace et dans son rapport mensuel, avec la date et la référence du dossier, sans votre nom."
        checked={visibleToCreditor}
        onToggle={setVisible}
      />
      <div className={layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onClose} />
        <Bouton type="submit" label="Ajouter la note" />
      </div>
    </form>
  );
}
