import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { FirmDocument, firmIdentity, type FirmLine } from './parts';

/** What the RIB prints: the dedicated account of the firm (question 273), nothing of any case. */
export interface RibData {
  /** Its address, its phone, its e-mail and its SIREN are printed once typed (26/12/2026). */
  firm: FirmLine;
  holder: string;
  /** The name of the bank (29/12/2026), once typed. */
  bank: string;
  iban: string;
  bic: string;
}

const CSS = `
  .lines.sheet td + td { font-weight: 500; font-size: 11pt; color: var(--navy); }
  .lines.sheet td { padding-top: 2mm; padding-bottom: 2mm; vertical-align: middle; }
`;

/**
 * RIB of the dedicated account of the firm (question 273), laid out as the cabinet's model (29/12/2026): the account, then the
 * reference to give, in a box.
 */
export function Rib({ data, assets }: { data: RibData; assets: CharteAssets }): ReactElement {
  const lines = [
    ['Titulaire du compte', data.holder],
    ['Banque', data.bank],
    ['IBAN', data.iban],
    ['BIC', data.bic],
  ].filter(([, value]) => value);
  return (
    <FirmDocument
      title="Relevé d’identité bancaire"
      identity={firmIdentity(data.firm)}
      kind="RIB"
      subtitle="Relevé d’identité bancaire"
      assets={assets}
      css={CSS}
    >
      <table className="lines sheet">
        <tbody>
          {lines.map(([label, value]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="box">
        <p>
          <strong>Référence à indiquer (obligatoire)</strong> : la référence de votre dossier, imprimée sur votre courrier (LGR-…), dans le libellé du virement.
          Sans elle, votre paiement ne peut pas être rattaché à votre dossier.
        </p>
      </div>
    </FirmDocument>
  );
}
