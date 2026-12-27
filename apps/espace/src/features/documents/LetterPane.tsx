import { caseLabel, DELIVERY_LABELS, IMPORTED_LETTER_LABEL, type CaseExchangeItem } from '@legarec/contracts';
import { Badge, Bouton, Carte, Faits, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { CHANNEL, DELIVERY } from '../cases/exchangeBadges';

/** One letter beside the list, in the desktop application (27/12/2026): where it stands and what can be done from it. */
export function LetterPane({ row, onAcknowledgment, onUnmatch }: { row: CaseExchangeItem; onAcknowledgment: () => void; onUnmatch: () => void }) {
  return (
    <Carte title={row.title} description={`${CHANNEL[row.channel].label} · ${row.date}`}>
      <div className={layout.stack}>
        {row.delivery && (
          <div className={layout.tightStack}>
            <span>
              <Badge label={DELIVERY_LABELS[row.delivery]} tone={DELIVERY[row.delivery]} />
            </span>
            {row.text && (
              <span className={layout.hint}>
                <TexteSuivi text={row.text} />
              </span>
            )}
          </div>
        )}
        <Faits
          items={[
            ['Débiteur', row.debtor],
            ['Dossier', <TexteIdentifiants key="case" text={caseLabel(row.siret, row.reference)} />],
            ['Créancier', row.creditor],
            !!row.tracking && ['N° de suivi', <TexteIdentifiants key="tracking" text={row.tracking} />],
            !!row.imported && ['Origine', IMPORTED_LETTER_LABEL],
          ]}
        />
        <div className={layout.inline}>
          {row.acknowledgmentId && <Bouton label="Voir l’accusé de réception" haspopup="dialog" onPress={onAcknowledgment} />}
          <Bouton variant="secondary" label="Ouvrir le dossier" icon="arrow-right" href={`/debiteurs/${row.caseId}?onglet=echanges`} />
          {row.importId && (
            <Bouton variant="ghost" label="Dissocier" ariaLabel={`Dissocier du dossier ${row.debtor} : courrier du ${row.date}`} onPress={onUnmatch} />
          )}
        </div>
      </div>
    </Carte>
  );
}
