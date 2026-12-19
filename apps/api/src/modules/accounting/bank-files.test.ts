import { describe, expect, it } from 'vitest';
import { centsOf, ofDedicatedAccount, readStatement, StatementError } from './bank-files';

const encode = (text: string) => new TextEncoder().encode(text);
const IBAN = 'FR7630006000011234567890189';

const camt = (entries: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt><Stmt><Id>1</Id><Acct><Id><IBAN>${IBAN}</IBAN></Id></Acct>${entries}</Stmt></BkToCstmrStmt>
</Document>`;
const entry = (amount: string, sign: 'CRDT' | 'DBIT', name: string, text: string, reference = '', status = 'BOOK') => `
<Ntry>
  <Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${sign}</CdtDbtInd><Sts>${status}</Sts>
  <BookgDt><Dt>2026-12-15</Dt></BookgDt>
  ${reference ? `<AcctSvcrRef>${reference}</AcctSvcrRef>` : ''}
  <NtryDtls><TxDtls>
    <RltdPties><Dbtr><Nm>${name}</Nm></Dbtr><DbtrAcct><Id><IBAN>FR76 1027 8060 0000 0204 9670 154</IBAN></Id></DbtrAcct></RltdPties>
    <RmtInf><Ustrd>${text}</Ustrd></RmtInf>
  </TxDtls></NtryDtls>
</Ntry>`;

describe('statements of the dedicated account (17/12/2026)', () => {
  it('reads the amounts in cents, signed', () => {
    expect(centsOf('1200.5')).toBe(120_050);
    expect(centsOf('-12,30')).toBe(-1230);
    expect(centsOf('1 200.00')).toBe(120_000);
    expect(centsOf('12.345')).toBeNull();
  });

  it('reads the booked lines of a CAMT.053, a debit negative, the IBAN of the other party apart', () => {
    const statement = readStatement(
      encode(
        camt(
          entry('450.00', 'CRDT', 'Durand &amp; Fils', 'Virement LGR-2026-00012', 'REF-1') +
            entry('30.00', 'DBIT', 'Banque', 'Frais') +
            entry('99.00', 'CRDT', 'Pending', 'x', '', 'PDNG'),
        ),
      ),
    );
    expect(statement.format).toBe('CAMT053');
    expect(statement.account).toBe(IBAN);
    expect(statement.lines).toEqual([
      {
        fingerprint: `F:${IBAN}:ref:REF-1`,
        bookedOn: '2026-12-15',
        amount: 45_000,
        counterparty: 'Durand & Fils',
        text: 'Virement LGR-2026-00012',
        iban: 'FR7610278060000002049670154',
      },
      expect.objectContaining({ amount: -3000, text: 'Frais' }),
    ]);
  });

  it('tells two identical lines without a reference apart, and gives them the same print at each import', () => {
    const file = encode(camt(entry('10.00', 'CRDT', 'A', 'same') + entry('10.00', 'CRDT', 'A', 'same')));
    const [first, second] = readStatement(file).lines;
    expect(first!.fingerprint).not.toBe(second!.fingerprint);
    expect(readStatement(file).lines.map((line) => line.fingerprint)).toEqual([first!.fingerprint, second!.fingerprint]);
  });

  it('reads an OFX 1.x, whose tags are not closed', () => {
    const statement = readStatement(
      encode(`OFXHEADER:100
DATA:OFXSGML

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>00011234567890<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261214120000<TRNAMT>120.00<FITID>A1<NAME>MARTIN PAUL<MEMO>LGR-2026-00007 echeance
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261214<TRNAMT>-5.00<FITID>A2<NAME>FRAIS
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`),
    );
    expect(statement).toEqual({
      format: 'OFX',
      account: '00011234567890',
      lines: [
        {
          fingerprint: 'F:00011234567890:fitid:A1',
          bookedOn: '2026-12-14',
          amount: 12_000,
          counterparty: 'MARTIN PAUL',
          text: 'MARTIN PAUL LGR-2026-00007 echeance',
          iban: null,
        },
        { fingerprint: 'F:00011234567890:fitid:A2', bookedOn: '2026-12-14', amount: -500, counterparty: 'FRAIS', text: 'FRAIS', iban: null },
      ],
    });
    expect(ofDedicatedAccount(statement, IBAN)).toBe(true);
    expect(ofDedicatedAccount(statement, 'FR7630006000019999999999999')).toBe(false);
  });

  it('refuses what declares an entity, and what is neither CAMT.053 nor OFX', () => {
    for (const text of ['<!DOCTYPE x [<!ENTITY a "b">]><Document>camt.053</Document>', 'date;montant\n2026-12-01;12', ''])
      expect(() => readStatement(encode(text))).toThrow(StatementError);
  });

  it('keeps only the statement of the dedicated account', () => {
    const statement = readStatement(encode(camt(entry('1.00', 'CRDT', 'A', 'b'))));
    expect(ofDedicatedAccount(statement, 'FR76 3000 6000 0112 3456 7890 189')).toBe(true);
    expect(ofDedicatedAccount(statement, 'FR7630006000019999999999999')).toBe(false);
    expect(ofDedicatedAccount(statement, '[IBAN DU COMPTE DÉDIÉ]')).toBe(false);
  });
});

describe('CSV statements (18/12/2026)', () => {
  // As Cyberplus (Banque Populaire) exports it: a few lines of the account, then the names, a debit and a credit column.
  const cyberplus = [
    'Compte courant;FR76 3000 6000 0112 3456 7890 189',
    '',
    'Date de comptabilisation;Libelle simplifie;Libelle operation;Reference;Informations complementaires;Type operation;Debit;Credit',
    '15/12/2026;VIR SEPA DURAND;"VIR SEPA DURAND ; FACT FA-2026-118";REF1;LGR-2026-00012;Virement;;1 240,50',
    '15/12/2026;FRAIS;Frais tenue de compte;;;Frais;-12,00;',
    '16/12/2026;VIR SEPA DURAND;VIR SEPA DURAND;;;Virement;;300,00',
    '16/12/2026;VIR SEPA DURAND;VIR SEPA DURAND;;;Virement;;300,00',
  ].join('\r\n');

  it('reads the operations in cents, a debit negative, the account named before the names', () => {
    const statement = readStatement(encode(cyberplus));
    expect(statement.format).toBe('CSV');
    expect(statement.account).toBe(IBAN);
    expect(statement.lines.map((line) => [line.bookedOn, line.amount])).toEqual([
      ['2026-12-15', 124_050],
      ['2026-12-15', -1200],
      ['2026-12-16', 30_000],
      ['2026-12-16', 30_000],
    ]);
    expect(statement.lines[0]!.text).toBe('VIR SEPA DURAND ; FACT FA-2026-118 REF1 LGR-2026-00012');
    expect(ofDedicatedAccount(statement, IBAN)).toBe(true);
    expect(ofDedicatedAccount(statement, 'FR7630006000019999999999999')).toBe(false);
  });

  it('gives each line the same fingerprint at each import, two identical lines of a day apart (idempotent)', () => {
    const first = readStatement(encode(cyberplus)).lines.map((line) => line.fingerprint);
    const again = readStatement(encode(cyberplus)).lines.map((line) => line.fingerprint);
    expect(again).toEqual(first);
    expect(new Set(first).size).toBe(4);
    expect(first[2]).not.toBe(first[3]);
  });

  it('takes an identifier of the bank when it gives one, a signed amount, a comma, ISO days and the IBAN of the payer', () => {
    const text = ['date,libelle,montant,identifiant,iban emetteur,emetteur', '2026-12-17,Facture 77,"-1,50",X1,,Banque', '2026-12-17,Facture 78,25.00,X2,FR7610278060000002049670154,Martin'].join('\n');
    const statement = readStatement(encode(text));
    expect(statement.lines).toEqual([
      { fingerprint: 'F:-:csv:id:X1', bookedOn: '2026-12-17', amount: -150, counterparty: 'Banque', text: 'Facture 77', iban: null },
      { fingerprint: 'F:-:csv:id:X2', bookedOn: '2026-12-17', amount: 2500, counterparty: 'Martin', text: 'Facture 78', iban: 'FR7610278060000002049670154' },
    ]);
    // Without an account named, the statement is taken as the dedicated one (as an OFX without number).
    expect(ofDedicatedAccount(statement, IBAN)).toBe(true);
  });

  it('refuses a CSV without a day, a label and an amount, and a day that does not exist', () => {
    expect(() => readStatement(encode('nom;ville;pays\nA;B;C'))).toThrow(StatementError);
    expect(() => readStatement(encode('date;libelle;montant\n31/02/2026;X;12,00'))).toThrow(StatementError);
  });

  it('keeps the quotes inside a cell as they are', () => {
    const statement = readStatement(encode('date;libelle;montant\n01/12/2026;=HYPERLINK("x");12,00'));
    expect(statement.lines[0]!.text).toBe('=HYPERLINK("x")');
  });
});
