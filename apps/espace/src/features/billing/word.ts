import { MERGE_FIELDS, sirenText, vatText, type BillingData, type BillingModelKind, type TemplateDetail } from '@legarec/contracts';
import { CONTRACT_ARTICLES } from '@legarec/contracts/templateCatalogue';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type ITableCellBorders,
} from 'docx';
import emblem from '@legarec/ui/marque/legarec-embleme-couleur.png?url';

/** The template of each document of Facturation, and the name of its Word file. */
export const WORD_MODELS: Record<BillingModelKind, { template: string; label: string; file: string }> = {
  INVOICE: { template: 'fac-com', label: 'Facture', file: 'modele-facture.docx' },
  QUOTE: { template: 'dev-amiable', label: 'Devis', file: 'modele-devis.docx' },
  CREDIT_NOTE: { template: 'avoir', label: 'Avoir', file: 'modele-avoir.docx' },
  CONTRACT: { template: 'con-convention', label: 'Contrat', file: 'modele-contrat.docx' },
};

// The colours of the PDF (`Charte.tsx`): a file for Word knows no token of the theme.
const NAVY = '002B74';
const INK = '16233B';
const SLATE = '5D7087';
const LINE = 'D5DCE8';
const HEAD = 'EEF2F8';
const TO_FILL = 'FFF2B3';
/** The width of the text of an A4 page with margins of 18 mm, in twentieths of a point. */
const WIDTH = 9_866;
const MARGIN = 1_020;

type Zones = Readonly<Record<string, string>>;
const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' } as const;
const THIN = { style: BorderStyle.SINGLE, size: 4, color: LINE } as const;
const NO_BORDERS: ITableCellBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const FRAME: ITableCellBorders = { top: THIN, bottom: THIN, left: THIN, right: THIN };

interface Look {
  bold?: boolean;
  color?: string;
  size?: number;
}
const run = (text: string, look: Look = {}) => new TextRun({ text, ...look });
/** What is left to type, between brackets and highlighted, so that none is forgotten. */
const blank = (label: string, look: Look = {}) =>
  new TextRun({ text: `[${label}]`, ...look, color: INK, shading: { type: ShadingType.CLEAR, color: 'auto', fill: TO_FILL } });

/** The names of the fields as one fills them in by hand, where that of the catalogue explains too much. */
const NAMES: Record<string, string> = {
  'document.numero': 'Numéro',
  'document.objet': 'Objet',
  'document.periode': 'Période',
  'document.facture_corrigee': 'Numéro et date de la facture corrigée',
  'client.nom': 'Nom du client',
};
const nameOf = (code: string) => NAMES[code] ?? MERGE_FIELDS.find((field) => field.code === code)?.label.replace(/ \(.*\)$/u, '') ?? code;

/** A text of the template: the values of the firm written, every other field left to fill in. */
function words(text: string, known: Readonly<Record<string, string>>, look: Look = {}): TextRun[] {
  return text.split('\n').flatMap((part, index) => {
    const runs = part
      .split(/(\{\{\s*[\w.]+\s*\}\})/u)
      .filter(Boolean)
      .map((piece) => {
        const code = /^\{\{\s*([\w.]+)\s*\}\}$/u.exec(piece)?.[1];
        if (!code) return run(piece, look);
        const value = known[code];
        // A value of the firm still between brackets in Paramètres › Cabinet is left to fill in as well.
        return value && !value.includes('[') ? run(value, look) : blank(nameOf(code), look);
      });
    return index === 0 ? runs : [new TextRun({ break: 1 }), ...runs];
  });
}
const paragraphs = (text: string | undefined, known: Readonly<Record<string, string>>) =>
  (text ?? '')
    .split(/\n{2,}/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => new Paragraph({ children: words(part, known), spacing: { after: 120 }, alignment: AlignmentType.LEFT }));
const title = (text: string) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [run(text, { bold: true, color: NAVY, size: 24 })],
    spacing: { before: 240, after: 100 },
    keepNext: true,
  });
const small = (text: string) => run(text, { color: SLATE, size: 16 });

const cell = (children: Paragraph[], width: number, more: { borders?: ITableCellBorders; fill?: string } = {}) =>
  new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    borders: more.borders ?? FRAME,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    ...(more.fill ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: more.fill } } : {}),
  });
const table = (widths: number[], rows: TableRow[], alignment?: (typeof AlignmentType)[keyof typeof AlignmentType]) =>
  new Table({
    rows,
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    ...(alignment ? { alignment } : {}),
  });
const row = (children: TableCell[], tableHeader = false) => new TableRow({ children, tableHeader, cantSplit: true });
const gap = (after = 120) => new Paragraph({ children: [], spacing: { after, line: 120 } });

/** The emblem of the firm; without it (the network failed), the name alone heads the page. */
const emblemRun = async (): Promise<ImageRun[]> => {
  try {
    const answer = await fetch(emblem);
    if (!answer.ok) return [];
    return [
      new ImageRun({
        type: 'png',
        data: await answer.arrayBuffer(),
        transformation: { width: 40, height: 44 },
        altText: { name: 'Emblème', title: 'Emblème', description: 'Emblème du cabinet' },
      }),
    ];
  } catch {
    return [];
  }
};

const SUBTITLES: Record<BillingModelKind, string> = {
  INVOICE: 'Prestation de services',
  QUOTE: 'Proposition chiffrée',
  CREDIT_NOTE: 'Corrige une facture émise',
  CONTRACT: 'Recouvrement amiable de créances',
};

function meta(kind: BillingModelKind): Table {
  const items: [string, string][] = [
    [{ INVOICE: 'N° de facture', QUOTE: 'N° de devis', CREDIT_NOTE: 'N° d’avoir', CONTRACT: 'N° de contrat' }[kind], 'Numéro'],
    ['Date d’émission', 'JJ/MM/AAAA'],
    ...(kind === 'CREDIT_NOTE' ? ([['Facture corrigée', 'Numéro et date']] as [string, string][]) : []),
    ...(kind === 'QUOTE' ? ([['Valable jusqu’au', 'JJ/MM/AAAA']] as [string, string][]) : []),
    ...(kind === 'INVOICE' ? ([['Échéance', 'JJ/MM/AAAA']] as [string, string][]) : []),
  ];
  const width = Math.floor(WIDTH / items.length);
  return table(
    items.map(() => width),
    [
      row(
        items.map(([label, value]) =>
          cell([new Paragraph({ children: [small(label)] }), new Paragraph({ children: [blank(value, { bold: true })] })], width, { fill: HEAD }),
        ),
      ),
    ],
  );
}

function parties(kind: BillingModelKind, firm: BillingData['firm']): Table {
  const half = Math.floor(WIDTH / 2);
  const said = (value: string, label: string) => (value && !value.includes('[') ? run(value) : blank(label));
  const line = (...children: TextRun[]) => new Paragraph({ children });
  const contract = kind === 'CONTRACT';
  return table(
    [half, half],
    [
      row([
        cell(
          [
            line(small(contract ? 'Cabinet' : 'Émetteur')),
            line(run(firm.name, { bold: true })),
            line(run('Cabinet de recouvrement amiable')),
            line(said(firm.address, 'Adresse du cabinet')),
            line(said(firm.phone, 'Téléphone du cabinet')),
            line(said(firm.email, 'E-mail du cabinet')),
            line(run('SIREN '), said(sirenText(firm.siren), 'SIREN du cabinet')),
            line(run('TVA '), said(vatText(firm.vat), 'N° de TVA du cabinet')),
            line(said(firm.legalForm, 'Forme juridique et capital')),
            line(said(firm.rcs, 'RCS')),
          ],
          half,
        ),
        cell(
          [
            line(small(contract ? 'Créancier' : 'Client')),
            line(blank('Nom du client', { bold: true })),
            line(blank('Adresse')),
            line(blank('Code postal et ville')),
            line(run('SIREN '), blank('SIREN du client')),
            line(run('TVA '), blank('N° de TVA du client')),
          ],
          half,
        ),
      ]),
    ],
  );
}

function linesTable(): Table {
  const widths = [4_066, 900, 1_700, 1_200, 2_000];
  const right = (children: TextRun[]) => new Paragraph({ children, alignment: AlignmentType.RIGHT });
  // As the PDF prints them (26/12/2026).
  const heads = ['Désignation', 'Qté', 'PU HT', 'TVA', 'Total HT'];
  const amount = () => [blank('0.00'), run(' €')];
  const cells = [[blank('Désignation')], [blank('1')], amount(), [run('20 %')], amount()];
  return table(widths, [
    row(
      heads.map((text, index) => {
        const children = [run(text, { bold: true, color: 'FFFFFF' })];
        return cell([index === 0 ? new Paragraph({ children }) : right(children)], widths[index]!, { fill: NAVY });
      }),
      true,
    ),
    // Three lines: Word adds others with the key Tab, at the end of the last one.
    ...Array.from({ length: 3 }, () =>
      row(widths.map((width, index) => cell([index === 0 ? new Paragraph({ children: cells[index]! }) : right(cells[index]!)], width))),
    ),
  ]);
}
function totals(label: string): Table {
  const widths = [2_600, 1_800];
  return table(
    widths,
    [
      ['Total HT', false],
      ['TVA 20 %', false],
      [label, true],
    ].map(([text, grand]) =>
      row([
        cell(
          [new Paragraph({ children: [run(text as string, { bold: Boolean(grand), color: grand ? NAVY : INK })] })],
          widths[0]!,
          grand ? { fill: HEAD } : {},
        ),
        cell(
          [new Paragraph({ alignment: AlignmentType.RIGHT, children: [blank('0.00', { bold: Boolean(grand) }), run(' €', { bold: Boolean(grand) })] })],
          widths[1]!,
          grand ? { fill: HEAD } : {},
        ),
      ]),
    ),
    AlignmentType.RIGHT,
  );
}
function signatures(firm: BillingData['firm'], client: string): Table {
  const half = Math.floor(WIDTH / 2);
  const slot = (who: string) =>
    cell([new Paragraph({ children: [run(who, { bold: true })] }), new Paragraph({ children: [small('Date et signature')], spacing: { after: 1_100 } })], half);
  return table([half, half], [row([slot(`Pour ${firm.name}`), slot(client)])]);
}

/** The words of each document, laid out as its PDF is (`BillingPage` of `@legarec/documents`). */
function content(kind: BillingModelKind, zones: Zones, firm: BillingData['firm'], known: Readonly<Record<string, string>>): (Paragraph | Table)[] {
  const object = () => new Paragraph({ children: [run('Objet : ', { bold: true }), ...words(zones.objet ?? '', known)], spacing: { before: 120, after: 160 } });
  if (kind === 'CONTRACT')
    return [
      object(),
      ...CONTRACT_ARTICLES.flatMap((article, index) => [title(`Article ${index + 1} – ${article.title}`), ...paragraphs(zones[article.name], known)]),
      ...paragraphs(zones.mandat, known),
      gap(),
      signatures(firm, 'Pour le créancier'),
    ];
  if (kind === 'QUOTE')
    return [
      object(),
      ...paragraphs(zones.introduction, known),
      title(zones.detail ?? 'Détail'),
      linesTable(),
      gap(),
      totals('Total TTC'),
      title('Conditions'),
      ...paragraphs(
        'Devis valable 30 jours. Bon pour accord : retour du devis daté et signé. Les frais de procédure réels sont refacturés sur justificatif.',
        known,
      ),
      ...paragraphs(zones.mention, known),
      gap(),
      signatures(firm, 'Bon pour accord, pour le client'),
    ];
  if (kind === 'CREDIT_NOTE')
    return [
      ...paragraphs(zones.introduction_avoir, known),
      title(zones.detail ?? 'Détail'),
      linesTable(),
      gap(),
      totals('Total de l’avoir TTC'),
      gap(),
      new Paragraph({ children: [run('Motif : '), blank('Motif de l’avoir')], spacing: { after: 120 } }),
      ...paragraphs(zones.mention_avoir, known),
    ];
  return [
    ...paragraphs(zones.introduction, known),
    title(zones.detail ?? 'Détail'),
    linesTable(),
    gap(),
    totals('Net à payer TTC'),
    title('Règlement'),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        run('Paiement à 30 jours, par virement ou par chèque. Pénalités de retard : '),
        firm.lateRate && !firm.lateRate.includes('[') ? run(firm.lateRate) : blank('Taux des pénalités de retard'),
        run(
          '. Indemnité forfaitaire pour frais de recouvrement entre professionnels : 40 € (article L441-10 du Code de commerce). Escompte pour paiement anticipé : néant. Catégorie de l’opération : prestation de services.',
        ),
      ],
    }),
    ...paragraphs(zones.mention, known),
  ];
}

/** The template in service as a Word file, to fill in and to change by hand (request of the user, 24/12/2026). */
export async function wordModel(kind: BillingModelKind, template: Pick<TemplateDetail, 'zones'>, firm: BillingData['firm']): Promise<Blob> {
  const zones = Object.fromEntries(template.zones.map((zone) => [zone.name, zone.text]));
  const known = {
    'cabinet.nom': firm.name,
    'cabinet.adresse': firm.address,
    'cabinet.telephone': firm.phone,
    'cabinet.email': firm.email,
    'cabinet.siren': sirenText(firm.siren),
    'cabinet.tva': vatText(firm.vat),
  };
  const { label } = WORD_MODELS[kind];
  const half = Math.floor(WIDTH / 2);
  const logo = await emblemRun();
  const file = new Document({
    title: `Modèle : ${label}`,
    creator: firm.name,
    styles: { default: { document: { run: { font: 'Arial', size: 20, color: INK, language: { value: 'fr-FR' } } } } },
    sections: [
      {
        properties: { page: { size: { width: 11_906, height: 16_838 }, margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ size: 16, color: SLATE, children: ['Page ', PageNumber.CURRENT, ' sur ', PageNumber.TOTAL_PAGES] })],
              }),
            ],
          }),
        },
        children: [
          table(
            [half, half],
            [
              row([
                cell([new Paragraph({ children: [...logo, run(`${logo.length > 0 ? '  ' : ''}${firm.name}`, { bold: true, color: NAVY, size: 30 })] })], half, {
                  borders: NO_BORDERS,
                }),
                cell(
                  [
                    new Paragraph({
                      heading: HeadingLevel.HEADING_1,
                      alignment: AlignmentType.RIGHT,
                      children: [run(label, { bold: true, color: NAVY, size: 40 })],
                    }),
                    new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(SUBTITLES[kind], { color: SLATE })] }),
                  ],
                  half,
                  { borders: NO_BORDERS },
                ),
              ]),
            ],
          ),
          gap(),
          meta(kind),
          gap(),
          parties(kind, firm),
          gap(),
          ...content(kind, zones, firm, known),
        ],
      },
    ],
  });
  return Packer.toBlob(file);
}
