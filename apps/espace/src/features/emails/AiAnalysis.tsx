import { EMAIL_CATEGORIES, emailCategory, type EmailThread } from '@legarec/contracts';
import { Badge, Bouton, Champ, SuggestionIA, useToast, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useChange } from '../../app/data';
import css from './Emails.module.css';
import { refusalText } from './refusals';

/** Where an action proposed by the assistant leads: the payment plans of the case, or its file. */
const actionHref = (action: string, caseId: string) => (/échéancier/i.test(action) ? `/echeanciers?dossier=${caseId}` : `/debiteurs/${caseId}`);

/**
 * « Analyse IA » of the last message received (docs/ia.md): summary, facts and proposed actions, shown, never applied.
 * Its category is corrected here; the correction is recorded and undone by the toast.
 */
export function AiAnalysis({ mail, ai, canAct }: { mail: EmailThread; ai: NonNullable<EmailThread['ai']>; canAct: boolean }) {
  const change = useChange();
  const toast = useToast();
  const recategorize = async (category: string) => {
    const before = mail.category;
    try {
      await change(`/emails/${mail.id}/category`, { method: 'PUT', body: { category } });
    } catch (error) {
      toast({ tone: 'danger', message: refusalText(error) ?? 'La catégorie n’a pas été corrigée. Réessayez.' });
      return;
    }
    toast({ message: 'Catégorie corrigée.', undo: () => void change(`/emails/${mail.id}/category`, { method: 'PUT', body: { category: before } }) });
  };
  return (
    <SuggestionIA
      title="Analyse IA"
      facts={ai.facts}
      note="Proposé par l’IA d’après le message et le dossier, à vérifier."
      headerExtra={
        <Champ
          label="Catégorie"
          hideLabel
          type="select"
          value={mail.category}
          options={emailCategory.options.map((value) => ({ value, label: EMAIL_CATEGORIES[value].label }))}
          disabled={!canAct}
          onChange={(value) => void recategorize(value)}
          layout={{ marginLeft: 'auto' }}
        />
      }
    >
      <p className={layout.body}>
        <TexteIdentifiants text={ai.summary} />
      </p>
      <div className={css.aiActions}>
        <span className={layout.hint}>Actions proposées</span>
        {ai.actions.map((action) =>
          canAct ? (
            <Bouton key={action} variant="ai" size="sm" label={action} href={actionHref(action, mail.caseId)} />
          ) : (
            <Badge key={action} label={action} tone="marine" size="md" />
          ),
        )}
      </div>
      {mail.recategorized && (
        <span role="status" className={layout.hint}>
          Catégorie corrigée : la correction est enregistrée et améliore le tri.
        </span>
      )}
    </SuggestionIA>
  );
}
