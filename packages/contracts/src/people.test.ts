import { describe, expect, it } from 'vitest';
import {
  caseLabel,
  bicText,
  companyName,
  smsIdentifier,
  emailText,
  firstNameCase,
  fullName,
  ibanText,
  lastNameCase,
  nameKept,
  personName,
  phoneText,
  sirenText,
  siretText,
  vatText,
  softCapitals,
} from './people';

describe('how people, companies and identifiers are shown', () => {
  it('writes a first name with a capital, the family name in capitals', () => {
    expect(firstNameCase('jean-pierre')).toBe('Jean-Pierre');
    expect(firstNameCase('ÉLODIE')).toBe('Élodie');
    expect(firstNameCase("d'artagnan")).toBe("D'Artagnan");
    expect(lastNameCase('Lefèvre')).toBe('LEFÈVRE');
    expect(personName('marie', 'Dubreuil')).toBe('Marie DUBREUIL');
    expect(personName('Marie', null)).toBe('Marie');
    expect(personName(undefined, 'durand')).toBe('DURAND');
  });

  it('reads a name typed in one piece', () => {
    expect(fullName('Marie Dubreuil')).toBe('Marie DUBREUIL');
    expect(fullName('DUBREUIL Marie')).toBe('Marie DUBREUIL');
    expect(fullName('jean-pierre de la tour')).toBe('Jean-Pierre De La TOUR');
    expect(fullName('Marie')).toBe('Marie');
    expect(fullName('')).toBe('');
  });

  it('never shows a company all in capitals, and prefers its display name', () => {
    expect(softCapitals('MATÉRIAUX DELTA SAS')).toBe('Matériaux Delta SAS');
    expect(softCapitals('SOCIETE DES EAUX DE PARIS')).toBe('Societe des Eaux de Paris');
    expect(softCapitals('Bâtiplus SAS')).toBe('Bâtiplus SAS');
    // Acronyms stay in capitals, and come back to them when typed otherwise (06/12/2026).
    expect(softCapitals('GHD FRANCE')).toBe('GHD France');
    expect(softCapitals('Lg Électronique')).toBe('LG Électronique');
    expect(softCapitals('ghd distribution')).toBe('GHD distribution');
    expect(softCapitals('Garage Rvb (Lyon)')).toBe('Garage RVB (Lyon)');
    expect(softCapitals('12 BD SAINT-MICHEL')).toBe('12 Bd Saint-Michel');
    expect(softCapitals('St Priest Mr Bricolage')).toBe('St Priest Mr Bricolage');
    expect(softCapitals('Ly Transports')).toBe('Ly Transports');
    expect(companyName('Bâtiplus', 'BATIPLUS SAS')).toBe('Bâtiplus');
    expect(companyName('', 'BATIPLUS SAS')).toBe('Batiplus SAS');
    expect(companyName(null, null)).toBe('');
    // Typed without any capital (22/12/2026): the first letters, the legal form and the acronyms get them.
    expect(companyName('garage valmont sarl')).toBe('Garage Valmont SARL');
    expect(companyName('les jardins du lac')).toBe('Les Jardins du Lac');
    expect(companyName('eBay')).toBe('eBay');
    expect(softCapitals('12 rue de la paix')).toBe('12 rue de la paix');
  });

  it('writes e-mail addresses in lower case and phone numbers as in France or abroad', () => {
    expect(emailText(' Marie.Dubreuil@Exemple.FR ')).toBe('marie.dubreuil@exemple.fr');
    expect(phoneText('0187880298')).toBe('01 87 88 02 98');
    expect(phoneText('+33187880298')).toBe('01 87 88 02 98');
    expect(phoneText('+3221234567')).toBe('+32 2 123 45 67');
    expect(phoneText('')).toBe('');
  });

  it('groups the SIREN, the SIRET, the IBAN and writes the BIC in capitals', () => {
    expect(sirenText('512384920')).toBe('512 384 920');
    expect(siretText('51238492000027')).toBe('512 384 920 00027');
    expect(siretText('[SIRET]')).toBe('[SIRET]');
    expect(vatText('fr76512384920')).toBe('FR 76 512 384 920');
    expect(vatText('FR 76 512384920')).toBe('FR 76 512 384 920');
    expect(vatText('[N° TVA]')).toBe('[N° TVA]');
    expect(vatText('BE0123456789')).toBe('BE0123456789');
    expect(ibanText('fr7630006000011234567890189')).toBe('FR76 3000 6000 0112 3456 7890 189');
    expect(bicText('bnpa fr pp xxx')).toBe('BNPAFRPPXXX');
  });

  it('tells a case by the SIRET of its debtor, else its SIREN, else its number (26/12/2026)', () => {
    expect(caseLabel('51238492000027', 'LGR-2026-00142')).toBe('SIRET 512 384 920 00027');
    expect(caseLabel('SIRET 512 384 920 00027', 'LGR-2026-00142')).toBe('SIRET 512 384 920 00027');
    expect(caseLabel('512384920', 'LGR-2026-00142')).toBe('SIREN 512 384 920');
    for (const none of [null, undefined, '', 'Particulier', 'SIRET à compléter']) expect(caseLabel(none, 'LGR-2026-00142')).toBe('LGR-2026-00142');
  });
});

it('names a debtor in an SMS by its SIREN, a person by the reference of the case', () => {
  expect(smsIdentifier('512384920', 'LGR-2026-00142')).toBe('SIREN 512 384 920');
  expect(smsIdentifier(null, 'LGR-2026-00142')).toBe('réf. LGR-2026-00142');
});

describe('the name kept when the Sirene register is read', () => {
  it('is the one typed, before that of the register', () => {
    expect(nameKept('Bâtiplus Amiens', 'BATIPLUS')).toBe('Bâtiplus Amiens');
    expect(nameKept(' ', 'BATIPLUS')).toBe('BATIPLUS');
  });
  it('is replaced when it only came from another entry of the register', () => {
    expect(nameKept('AUTRE SOCIETE', 'BATIPLUS', 'AUTRE SOCIETE')).toBe('BATIPLUS');
  });
});
