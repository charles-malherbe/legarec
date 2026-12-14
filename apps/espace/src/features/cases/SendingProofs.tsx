import { formatDate, PROOF_LABELS, PROVIDER_LABELS, type SendingProof } from '@legarec/contracts';
import { Badge, Bouton, useFenetre, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { useState } from 'react';
import { DocumentPreview } from '../documents/DocumentPreview';
import { proofPath, saveProof } from '../documents/documentFiles';
import css from '../documents/Documents.module.css';

/** « Preuves d’envoi » of a case (11/12/2026): each file opened under its line, or downloaded; each reading is noted. */
export function SendingProofs({ proofs }: { proofs: SendingProof[] }) {
  const toast = useToast();
  const openWindow = useFenetre();
  const [open, setOpen] = useState<string | null>(null);
  const save = async (id: string) => {
    try {
      await saveProof(id);
    } catch {
      toast({ message: 'La preuve d’envoi n’a pas pu être téléchargée. Réessayez dans un instant.' });
    }
  };
  return (
    <ul className={layout.list} aria-label="Preuves d’envoi">
      {proofs.map((proof) => {
        const key = `${proof.id}:${proof.kind}`;
        const name = `${PROOF_LABELS[proof.kind]}, ${proof.title}, ${formatDate(proof.date)}`;
        return (
          <li key={key} style={{ flexWrap: 'wrap' }}>
            <Badge label={proof.fileKind} tone={proof.kind === 'COPY' ? 'neutral' : 'success'} />
            <span className={`${layout.text} ${layout.grow}`}>
              <strong className={layout.strong}>{PROOF_LABELS[proof.kind]}</strong>
              <span className={layout.muted}>{proof.title}</span>
              <span className={layout.hint}>
                <TexteSuivi
                  text={[PROVIDER_LABELS[proof.provider], formatDate(proof.date), proof.tracking && `N° ${proof.tracking}`, proof.size]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </span>
            </span>
            <span className={layout.inline}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="eye"
                label={open === key ? 'Fermer l’aperçu' : 'Aperçu'}
                ariaLabel={`${open === key ? 'Fermer l’aperçu' : 'Aperçu'} : ${name}`}
                expanded={open === key}
                onPress={() => setOpen(open === key ? null : key)}
              />
              <Bouton
                variant="secondary"
                size="sm"
                label="Ouvrir dans une fenêtre"
                ariaLabel={`Ouvrir dans une fenêtre : ${name}`}
                title="Pour la comparer à un autre document"
                onPress={() =>
                  openWindow({
                    id: key,
                    title: name,
                    content: (
                      <DocumentPreview
                        fill
                        wide
                        path={proofPath(proof.id)}
                        item={{ id: proof.id, name: PROOF_LABELS[proof.kind], kind: proof.fileKind, state: 'RECEIVED', auditedReading: false }}
                      />
                    ),
                  })
                }
              />
              <Bouton
                variant="secondary"
                size="sm"
                icon="download"
                label="Télécharger"
                ariaLabel={`Télécharger : ${name}`}
                onPress={() => void save(proof.id)}
              />
            </span>
            {open === key && (
              <div className={css.panel}>
                <DocumentPreview
                  wide
                  path={proofPath(proof.id)}
                  item={{ id: proof.id, name: PROOF_LABELS[proof.kind], kind: proof.fileKind, state: 'RECEIVED', auditedReading: false }}
                />
              </div>
            )}
          </li>
        );
      })}
      {proofs.length === 0 && (
        <li>
          <span className={layout.muted}>
            Aucune preuve d’envoi pour l’instant. La copie de chaque courrier envoyé s’affiche ici, puis la preuve de dépôt et l’accusé de réception signé des
            lettres recommandées.
          </span>
        </li>
      )}
    </ul>
  );
}
