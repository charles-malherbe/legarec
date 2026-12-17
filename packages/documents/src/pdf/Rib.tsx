import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { PdfPage, Title } from './parts';

/** What the RIB prints: the dedicated account of the firm (question 273), nothing of any case. */
export interface RibData {
  name: string;
  holder: string;
  iban: string;
  bic: string;
}

const CSS = `
  @page {
    size: A4;
    margin: 16mm 16mm 20mm;
  }
  .account { margin: 4mm 0 6mm; }
  .account tbody th { width: 55mm; font-weight: 500; font-size: 8.5pt; color: var(--slate); vertical-align: baseline; }
  .account td { padding-top: 2.4mm; padding-bottom: 2.4mm; font-weight: 500; font-size: 12pt; letter-spacing: 0.3pt; color: var(--navy); vertical-align: baseline; }
`;

/**
 * RIB of the dedicated account of the firm (question 273), at the charte of the cabinet's models (06/12/2026), its texts
 * unchanged: the logo and the firm, the title, the account, then the reference to give, in a box.
 */
export function Rib({ data, assets }: { data: RibData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title="Relevé d’identité bancaire" assets={assets} css={CSS}>
      <header className="doc-head">
        <img className="logo" src={assets.logo} alt="Logo du cabinet" />
        <div className="issuer">
          <strong>{data.name}</strong> · Cabinet de recouvrement amiable
        </div>
      </header>
      <Title>Relevé d’identité bancaire</Title>
      <table className="lines account">
        <tbody>
          <tr>
            <th>Titulaire du compte</th>
            <td>{data.holder}</td>
          </tr>
          <tr>
            <th>IBAN</th>
            <td>{data.iban}</td>
          </tr>
          <tr>
            <th>BIC</th>
            <td>{data.bic}</td>
          </tr>
        </tbody>
      </table>
      <div className="box">
        <p>
          <strong>Référence à indiquer (obligatoire)</strong> : la référence de votre dossier, imprimée sur votre courrier (LGR-…), dans le libellé du virement.
          Sans elle, votre paiement ne peut pas être rattaché à votre dossier.
        </p>
      </div>
    </PdfPage>
  );
}
