import { ApiError, download } from '@legarec/platform';
import { Bouton, useToast, VisionneuseDocument } from '@legarec/ui';
import { useState, type ReactNode } from 'react';

/**
 * « Voir » a file of the case on the spot (11/12/2026), beside the button that downloads it (`children`). `label` says in
 * full what is read: « l’échéancier », « la quittance de 500,00 € ».
 */
export function Voir({ path, label, disabled, children }: { path: string; label: string; disabled?: boolean; children?: ReactNode }) {
  const toast = useToast();
  const [file, setFile] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(false);
  const open = async () => {
    setLoading(true);
    try {
      setFile((await download(path)).blob);
    } catch (error) {
      const absent = error instanceof ApiError && error.status === 404;
      toast({ message: absent ? 'Ce document n’est pas disponible.' : 'Le document n’a pas pu être ouvert. Réessayez dans un instant.', tone: 'danger' });
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
        {children}
        <Bouton
          variant="link"
          size="sm"
          icon="eye"
          label={file ? 'Fermer' : 'Voir'}
          ariaLabel={`${file ? 'Fermer' : 'Voir'} : ${label}`}
          expanded={!!file}
          disabled={disabled}
          loading={loading}
          onPress={() => (file ? setFile(null) : void open())}
        />
      </span>
      {file && (
        <div style={{ flexBasis: '100%', minWidth: 0, width: '100%' }}>
          <VisionneuseDocument file={file} kind="PDF" name={label} />
        </div>
      )}
    </>
  );
}
