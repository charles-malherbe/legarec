import { companyName, vatText } from '@legarec/contracts';
import { findCompany, type CompanyRecord } from '@legarec/platform/publicData';
import { useState } from 'react';
import { Button, Card, Notice, Txt } from '../ui/kit';

/**
 * The company typed, read in the Sirene register on a press only: the number of a sole trader names a person. What the
 * register says is offered, never written by itself (28/11/2026).
 */
export function Sirene({
  number,
  onUse,
  useLabel = 'Reprendre ces informations',
}: {
  number: string;
  onUse: (record: CompanyRecord) => void;
  useLabel?: string;
}) {
  const typed = number.replace(/\s/gu, '');
  const [found, setFound] = useState<{ number: string; record: CompanyRecord | null } | null>(null);
  const [asking, setAsking] = useState(false);
  if (!/^(\d{9}|\d{14})$/u.test(typed)) return null;
  const ask = async () => {
    setAsking(true);
    const record = await findCompany(typed);
    setFound({ number: typed, record });
    setAsking(false);
  };
  if (found?.number !== typed)
    return <Button look="secondary" icon="search" label="Chercher dans le répertoire Sirene" busy={asking} onPress={() => void ask()} />;
  const { record } = found;
  if (!record)
    return <Notice tone="warning" text="Aucune entreprise trouvée pour ce numéro dans le répertoire Sirene : vérifiez-le, ou saisissez la fiche à la main." />;
  return (
    <Card>
      <Txt kind="strong">{companyName(record.name)}</Txt>
      <Txt kind="small">
        {[`${record.line}, ${record.postalCode} ${record.city}`, `TVA ${vatText(record.vatNumber)}`, record.legalForm, record.manager, record.sector]
          .filter(Boolean)
          .join('\n')}
      </Txt>
      {!record.active && <Notice tone="danger" text="Entreprise cessée selon le répertoire Sirene." />}
      <Button look="secondary" label={useLabel} onPress={() => onUse(record)} />
    </Card>
  );
}
