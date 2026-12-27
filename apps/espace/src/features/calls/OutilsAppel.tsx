import { companyName, formatCents, fullName, type CallTarget } from '@legarec/contracts';
import { Bouton, Chronologie, Onglets, TexteIdentifiants, type OngletItem } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import css from './Calls.module.css';
import { ClavierAppel } from './ClavierAppel';
import type { Place } from './usePlace';

/** `queue`, `sheet` and `debtor` are tabs only where the page lacks the room to show them beside the others. */
export type Outil = 'script' | 'history' | 'keypad' | 'other' | 'queue' | 'sheet' | 'debtor';
export const isTool = (tool: Outil) => tool !== 'queue' && tool !== 'sheet' && tool !== 'debtor';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** The tabs of the tools; `more` stands around them where the page is short of room. */
export function outilsTabs(
  tool: Outil,
  onTool: (tool: Outil) => void,
  { noKey, demo, place, waiting }: { noKey: boolean; demo: boolean; place: Place; waiting: number },
) {
  const tab = (id: Outil, label: string, more?: Partial<OngletItem>): OngletItem => ({ label, selected: tool === id, pick: () => onTool(id), ...more });
  return [
    ...(place === 'all' ? [] : [tab('queue', 'File', { count: waiting, tip: 'File d’appels' })]),
    ...(place === 'tabs' ? [tab('sheet', 'Fiche', { tip: 'Qualifier l’appel' })] : []),
    tab('script', 'Script'),
    tab('history', 'Historique'),
    ...(place === 'all' ? [] : [tab('debtor', 'Coordonnées', { tip: 'Coordonnées du débiteur' })]),
    // The keypad sends its tones through 3CX during the call: not without an API key.
    ...(noKey ? [] : [tab('keypad', 'Clavier')]),
    // Without a key, a number that is in no case is handed to the 3CX app, as at the end of the queue.
    ...(noKey && !demo ? [tab('other', 'Autre numéro')] : []),
  ];
}

/** What helps to hold the call, beside its sheet: the script, the last exchanges, the keypad. */
export function OutilsAppel({
  target,
  tool,
  tabs,
  hidden,
  down,
  inCall,
  onDial,
}: {
  target: CallTarget;
  tool: Outil;
  /** Its own tabs; none where they are those of the page. */
  tabs: OngletItem[] | null;
  hidden: boolean;
  down: boolean;
  inCall: boolean;
  onDial: (value: string) => void;
}) {
  const [dialed, setDialed] = useState('');
  return (
    <section aria-label="Outils d'appel" hidden={hidden} className={`${layout.card} ${css.tools}`}>
      {tabs && (
        <div className={layout.tabs}>
          <Onglets variant="underline" label="Outils" items={tabs} />
        </div>
      )}
      <div className={css.toolBody}>
        {tool === 'script' && (
          <Chronologie
            label="Script de l’appel"
            items={[
              [
                'Se présenter',
                `Au nom de Legarec, pour le compte de ${companyName(target.creditor)}. Vérifier que l’on parle à ${fullName(target.contact)} et annoncer l’enregistrement.`,
              ],
              [
                'Rappeler la créance',
                `${formatCents(target.amount)} restent dus, retard maximal de ${target.daysLate} j. Citer les numéros de facture si demandé.`,
              ],
              ['Vérifier les coordonnées', 'Confirmer le numéro et l’adresse e-mail. Corriger dans « Coordonnées du débiteur » en cas d’erreur.'],
              ['Obtenir un engagement', 'Une date et un montant précis. Sinon, proposer un échéancier (6 mois maximum sans validation).'],
              ['Conclure', 'Reformuler l’engagement et annoncer l’e-mail de confirmation avec le lien de l’espace paiement.'],
            ].map(([title, text], index) => ({
              id: title!,
              number: index + 1,
              title,
              lines: [
                <span key="text" className={layout.muted}>
                  {text}
                </span>,
              ],
            }))}
          />
        )}
        {tool === 'history' && (
          <div className={layout.stack}>
            <Chronologie
              label="Derniers échanges"
              items={target.history.map((item) => ({
                id: item.text,
                title: item.channel,
                lines: [<TexteIdentifiants key="text" text={item.text} />, item.when],
              }))}
            />
            <Link to={`/debiteurs/${target.caseId}`} className={layout.link}>
              Ouvrir la fiche complète →
            </Link>
          </div>
        )}
        {tool === 'other' && <ClavierAppel down={down} bare />}
        {tool === 'keypad' && (
          <div className={layout.stack}>
            <div className={layout.between}>
              <output className={css.display}>{dialed || 'Composer un numéro'}</output>
              <Bouton variant="ghost" icon="x" iconOnly label="Effacer le dernier chiffre" onPress={() => setDialed(dialed.slice(0, -1))} />
            </div>
            <div className={css.keypad}>
              {KEYS.map((key) => (
                <Bouton key={key} variant="secondary" size="lg" label={key} onPress={() => setDialed((dialed + key).slice(0, 15))} />
              ))}
            </div>
            <Bouton label="Appeler ce numéro" icon="phone" disabled={dialed.length < 10 || down || inCall} onPress={() => onDial(dialed)} />
            <span className={layout.hint}>Les touches du clavier envoient des tonalités pendant l&apos;appel (serveurs vocaux).</span>
          </div>
        )}
      </div>
    </section>
  );
}
