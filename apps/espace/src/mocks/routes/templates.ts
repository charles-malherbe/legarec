import {
  administersOffice,
  billingTotals,
  COMMERCIAL_SUBJECTS,
  checkTextTemplate,
  PLACEHOLDER,
  TEMPLATE_MAX_BYTES,
  whileHidden,
  type BillingModelKind,
  type BillingPreview,
  type CustomTemplateKind,
  type Session,
  type TemplateDetail,
  type TemplateRender,
  type Zones,
  directs,
  formatCents,
  formatSiren,
  isOwnTemplate,
} from '@legarec/contracts';
import {
  ACCESS_CODE_FIELD,
  billingKindOf,
  billingSample,
  catalogueZones,
  customTemplate,
  previewable,
  sampleClaim,
  sampleTables,
  slug,
  specOf,
  storedSource,
  TEMPLATE_CATALOGUE as TEMPLATES,
  TEMPLATE_SAMPLES as SAMPLES,
  templateFile,
  zonesOfFile,
  type SampleInvoice,
  type StoredTemplate as Stored,
} from '@legarec/contracts/templateCatalogue';
import { smsSegments, withoutMarks } from '@legarec/contracts/templateRender';
import { renderBilling, renderRecovery, smsText, type BillingBlocks, type CharteAssets } from '@legarec/documents';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { personalMobileOf } from './account';
import { firmText } from './settings';
import { done, forbidden, guarded, notFound } from '../http';

type Info = { request: Request; params: Record<string, unknown> };
type Progress = { status: TemplateDetail['status']; pending: TemplateDetail['pending']; by: string; bump: number };
let progress: Record<string, Progress> = {};
let cancelled: Record<string, Progress> = {};
/** Templates added by the firm during the visit. */
let added: Stored[] = [];
let drawn = 0;
/** Templates hidden during the visit (03/12 and 05/12/2026). */
let hidden = new Set<string>();
/** The zones waiting of each template, and those published here: what the preview renders, as the API. */
let sources: Record<string, { pending?: Zones; published?: Zones }> = {};
export const resetTemplates = () => {
  sources = {};
  cancelled = {};
  progress = {};
  added = [];
  hidden = new Set();
};
const all = () => [...TEMPLATES, ...added];
const isCustom = (id: string) => added.some((item) => item.id === id);
/** As the API: every template may be hidden (question 290); those the firm added alone may be removed (13/12/2026). */
const ready = (id: string) => !isCustom(id) || sources[id]?.published !== undefined;
const actions = (item: Stored) => ({
  custom: isCustom(item.id),
  hidden: hidden.has(item.id),
  whileHidden: whileHidden(item.id),
  billing: billingKindOf(item),
  ready: ready(item.id),
});
/** A template of the firm Facturation may use (24/12/2026), as `app.own_billing_template`: its name, or nothing. */
export const ownBillingTemplate = (code: string, kind: BillingModelKind) =>
  added.find((item) => item.id === code && billingKindOf(item) === kind && ready(code) && !hidden.has(code))?.name;
/** Offered to send and to generate: not hidden (05/12/2026). */
export const offeredTemplate = (code: string) => !hidden.has(code);
/** Hiding and removing take the rights of the validation of templates (05/12/2026). */
const validates = (session: Session) => administersOffice(session);
const today = () => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date());
const staff = (session: Session) => session.role !== 'CREDITOR';
const imports = (session: Session) => directs(session.role) || session.role === 'COLLECTION_MANAGER';
const detail = (item: Stored, session: Session): TemplateDetail => {
  const state = progress[item.id] ?? { status: 'PUBLISHED', pending: null, by: '', bump: 0 };
  const version = item.version + state.bump;
  const { isReminder: _isReminder, zones: specs, ...shown } = item;
  const zones = sources[item.id]?.published ?? catalogueZones(item);
  return {
    ...shown,
    ...actions(item),
    subject: zones.objet ?? null,
    body: zones.corps ?? zones.texte ?? '',
    version,
    status: state.status,
    pending: state.pending,
    fileName: `${slug(item.name)}-v${version}.txt`,
    fileSize: item.kind === 'SMS' ? '0,2 Ko' : item.kind === 'INVOICE' ? '0,4 Ko' : '1,6 Ko',
    source: templateFile(item, zones),
    zones: specs.map((zone) => ({ name: zone.name, label: zone.label, max: zone.max, singleLine: zone.singleLine ?? false, text: zones[zone.name] ?? '' })),
    // The access code is offered in a letter alone (question 112).
    fields: specOf(item).fields.filter((code) => code !== ACCESS_CODE_FIELD || item.kind === 'LETTER'),
    canImport: imports(session),
    canValidate: administersOffice(session),
    validator: session.activeDelegations.includes('ADMINISTRATIVE') ? 'Directeur, ou Responsable par délégation' : 'Directeur',
    samples: SAMPLES,
    versions: [
      { number: version, what: 'Version en service', who: `${item.author} · ${item.date} · validée par Marie Dubreuil`, state: 'PUBLISHED' },
      ...[1, 2]
        .filter((back) => version - back >= 1)
        .map((back) => ({
          number: version - back,
          what: back === 1 ? 'Délai de paiement passé de 15 à 8 jours' : 'Ajout du lien vers l’espace paiement',
          who: back === 1 ? 'Hugo Benali · 14/08/2026' : `${item.author} · 02/05/2026`,
          state: 'ARCHIVED' as const,
        })),
    ],
  };
};
/** The logo and the fonts are those of the browser here: the API embeds those of the charte. */
const ASSETS: CharteAssets = { logo: '', poppins400: '', poppins500: '', poppins700: '', roboto700: '' };
/** The fixed parts of an invoice, a quote or a contract of the example, as the API prints an issued document. */
const blocOf = (item: Stored, values: Record<string, string>): BillingBlocks => {
  const quote = Boolean(item.quote);
  const contract = item.kind === 'CONTRACT';
  return {
    titre: contract ? 'Contrat' : quote ? 'Devis' : item.credit ? 'Avoir' : 'Facture',
    numero: values['document.numero'] ?? '',
    libelle_numero: contract ? 'N° de contrat' : quote ? 'N° de devis' : item.credit ? 'N° d’avoir' : 'N° de facture',
    emetteur: contract ? 'Cabinet' : 'Émetteur',
    destinataire: contract ? 'Créancier' : 'Client',
    adresse: [values['client.adresse'] ?? ''],
    facture: !quote && !contract && !item.credit,
    avoir: item.credit,
    devis: quote,
    notes: [],
    ...(item.credit ? { avoir_detaille: true, motif: 'Motif de l’avoir : Frais facturés deux fois' } : {}),
    conditions: quote ? 'Devis valable 30 jours. Bon pour accord : retour du devis daté et signé.' : 'Paiement à 30 jours, par virement ou par chèque.',
    decisions: [],
    identite: values['cabinet.nom'] ?? '',
    // The layout of the documents issued from 31/12/2026, and of the examples.
    modele: { forme: firmText('legalForm'), rcs: firmText('rcs') },
  };
};
/** As the API (15/12/2026): the zones filled with an example, laid out by the React components of `@legarec/documents`. */
const rendered = (item: Stored, zones: Zones, index: number, highlight: boolean): TemplateRender | null => {
  const { values, invoices } = sampleClaim(index);
  if (item.kind === 'SMS') {
    const { text, missing } = smsText(zones, values, highlight);
    if (missing.length > 0) return null;
    return { subject: '', html: '', segments: smsSegments(text), incomplete: PLACEHOLDER.test(withoutMarks(text)) };
  }
  if (item.kind === 'INVOICE' || item.kind === 'CONTRACT') {
    const billing = billingSample(item);
    const all = { ...values, ...billing.values };
    const lines = billing.lignes.map((line) => ({
      designation: line.designation ?? '',
      detail: line.detail ?? '',
      montant_ht: line.montant_ht ?? '',
      tva: line.tva ?? '',
      montant_ttc: line.montant_ttc ?? '',
      quantite: line.quantite ?? '',
      prix_unitaire: line.prix_unitaire ?? '',
    }));
    const family = item.kind === 'CONTRACT' ? 'CONTRACT' : item.quote ? 'QUOTE' : 'INVOICE';
    const { html } = renderBilling({ family, zones, values: all, lines, bloc: blocOf(item, all) }, ASSETS, highlight);
    return { subject: '', html, segments: [], incomplete: PLACEHOLDER.test(withoutMarks(html)) };
  }
  const page = renderRecovery(
    {
      kind: item.kind,
      zones,
      values,
      mode: item.kind === 'EMAIL' ? 'E-mail' : item.registered ? 'Lettre recommandée avec accusé de réception' : 'Courrier simple',
      address: (values['debiteur.adresse'] ?? '').split('\n'),
      invoices,
      reference: values['dossier.reference'] ?? '',
      title: item.name,
      ...sampleTables(item.id, index),
    },
    ASSETS,
    highlight,
  );
  return { subject: page.subject, html: page.html, segments: [], incomplete: PLACEHOLDER.test(page.subject) || PLACEHOLDER.test(withoutMarks(page.html)) };
};
/**
 * « Rédaction » (26/12/2026), as the API writes it: the version in service of a letter, with the debtor, the
 * creditor and the invoices of the case over the values of the example.
 */
export const letterFor = (id: string, own: Record<string, string>, invoices: SampleInvoice[], mode: string, highlight: boolean): string | null => {
  const item = all().find((entry) => entry.id === id);
  if (!item || item.kind !== 'LETTER') return null;
  const values: Record<string, string> = { ...sampleClaim(0).values, ...own };
  const facts = {
    kind: item.kind,
    zones: sources[item.id]?.published ?? catalogueZones(item),
    values,
    mode,
    address: (values['debiteur.adresse'] ?? '').split('\n'),
    invoices,
    reference: values['dossier.reference'] ?? '',
    title: item.name,
    ...sampleTables(item.id, 0),
  };
  return renderRecovery(facts, ASSETS, highlight).html;
};
/** What a document of Facturation being typed gives its page: amounts in cents. */
export interface TypedDocument {
  kind: BillingModelKind;
  templateId: string | null;
  number: string;
  client: { name: string; address: string; siren: string; signer?: string };
  lines: { label: string; quantity: number; unitPrice: number }[];
  terms?: { id: string; value: string }[];
  corrected?: string;
  notes?: string[];
  /** The reason and the follow-up of a credit note. */
  motive?: string;
  settlement?: string;
}
/**
 * « Créer depuis un modèle » (27/12/2026), as the API writes it: the version in service of its template, the firm of
 * Paramètres › Cabinet and what is typed.
 */
export const billingPageFor = ({
  kind,
  templateId,
  number,
  client,
  lines,
  terms = [],
  corrected,
  notes = [],
  motive = '',
  settlement = '',
}: TypedDocument): BillingPreview => {
  const catalogue = { INVOICE: 'fac-com', QUOTE: 'dev-amiable', CONTRACT: 'con-convention', CREDIT_NOTE: 'avoir' }[kind];
  // As the API: a template the firm added is read by its code; any other id names a subject, never a template (« amiable »,
  // the subject of a quote, is also the code of the letter « Relance amiable », whose page said « Facture » on a quote).
  const own = templateId && isOwnTemplate(templateId) ? all().find((entry) => entry.id === templateId) : undefined;
  const item = own ?? all().find((entry) => entry.id === catalogue)!;
  const money = (cents: number) => formatCents(cents, { decimals: 'always' });
  const inDays = (days: number) =>
    new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(Date.now() + days * 86_400_000);
  const totals = billingTotals(lines);
  const term = (id: string) => terms.find((entry) => entry.id === id)?.value ?? '';
  const values: Record<string, string> = {
    'cabinet.nom': firmText('name'),
    'cabinet.adresse': firmText('address'),
    'cabinet.telephone': firmText('phone'),
    'cabinet.email': firmText('billingEmail'),
    'cabinet.siren': firmText('siren'),
    'cabinet.tva': firmText('vat'),
    'document.numero': number,
    'document.date': inDays(0),
    'document.echeance': kind === 'INVOICE' || kind === 'QUOTE' ? inDays(30) : '',
    'document.periode': '',
    'document.objet': templateId ? (COMMERCIAL_SUBJECTS[templateId] ?? item.name) : '',
    'document.facture_corrigee': corrected ?? '',
    'document.total_ht': money(totals.net),
    'document.taux_tva': '20 %',
    'document.tva': money(totals.vat),
    'document.total_ttc': money(totals.gross),
    'client.nom': client.name,
    'client.adresse': client.address,
    'client.siren': client.siren ? formatSiren(client.siren) : '',
    'client.tva': '',
    'client.contact': client.signer ?? '',
    'commission.taux': term('rate'),
    'contrat.frais_ouverture': term('fee'),
    'contrat.echeancier': term('plan'),
    'contrat.date_effet': term('start'),
    'contrat.duree': term('term'),
    'contrat.preavis': term('notice'),
  };
  const { html } = renderBilling(
    {
      family: kind === 'CREDIT_NOTE' ? 'INVOICE' : kind,
      zones: sources[item.id]?.published ?? catalogueZones(item),
      values,
      lines: lines.map((line) => {
        const own = billingTotals([line]);
        return {
          designation: line.label,
          detail: '',
          montant_ht: money(own.net),
          tva: money(own.vat),
          montant_ttc: money(own.gross),
          quantite: line.quantity.toLocaleString('fr-FR', { maximumFractionDigits: 3 }),
          prix_unitaire: money(line.unitPrice),
        };
      }),
      bloc: {
        ...blocOf(item, values),
        ...(kind === 'CREDIT_NOTE' ? { motif: motive, suite: settlement } : {}),
        adresse: client.address.split(/,\s*(?=\d{5}\s)/u),
        notes,
        identite: `${firmText('name')}, ${firmText('legalForm')}. ${firmText('rcs')}`,
      },
    },
    ASSETS,
  );
  const printed = ['name', 'address', 'phone', 'siren', 'vat', 'rcs', 'legalForm', ...(kind === 'INVOICE' ? ['lateRate'] : [])];
  return { html, missing: printed.filter((field) => !firmText(field).trim() || PLACEHOLDER.test(firmText(field))) };
};
const onTemplate = (allow: (session: Session) => boolean, resolve: (item: Stored, session: Session, info: Info) => Response | Promise<Response>) =>
  guarded<Info>(allow, (info, session) => {
    const item = all().find((entry) => entry.id === info.params.id);
    return item ? resolve(item, session, info) : notFound();
  });

export const templateHandlers = [
  http.get(
    '/api/templates',
    guarded(staff, () =>
      HttpResponse.json({
        items: all().map((item) => {
          const { id, name, channel, category, date, uses } = item;
          return { id, name, channel, category, date, uses, ...actions(item) };
        }),
      }),
    ),
  ),
  http.post(
    '/api/templates',
    guarded(imports, async ({ request }, session) => {
      const { name, kind } = (await request.json()) as { name: string; kind: CustomTemplateKind };
      const wanted = name.trim();
      if (all().some((item) => item.name.toLowerCase() === wanted.toLowerCase())) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
      const id = `perso-${(++drawn).toString(16).padStart(12, '0')}`;
      added.push(customTemplate({ code: id, name: wanted, kind, date: today() }));
      audit(session, `Modèle « ${wanted} » ajouté`);
      return HttpResponse.json({ id });
    }),
  ),
  ...(['hide', 'show'] as const).map((action) =>
    http.post(
      `/api/templates/:id/${action}`,
      onTemplate(validates, (item, session) => {
        // Already so: PostgreSQL says the state changed since the screen read it.
        if (hidden.has(item.id) === (action === 'hide')) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (action === 'hide') hidden.add(item.id);
        else hidden.delete(item.id);
        audit(session, action === 'hide' ? 'Modèle masqué' : 'Modèle réaffiché');
        return done();
      }),
    ),
  ),
  // A template the firm added (13/12/2026): it leaves the visit, hidden or not; the API keeps it, logically, with its versions.
  http.delete(
    '/api/templates/:id',
    onTemplate(validates, (item, session) => {
      if (!isCustom(item.id)) return HttpResponse.json({ code: 'TEMPLATE_BUILT_IN' }, { status: 409 });
      added = added.filter((entry) => entry.id !== item.id);
      hidden.delete(item.id);
      delete progress[item.id];
      delete cancelled[item.id];
      // Without content, as the API: neither name nor text.
      audit(session, 'Modèle supprimé', 'ADMINISTRATIVE');
      return done();
    }),
  ),
  http.get(
    '/api/templates/:id',
    onTemplate(staff, (item, session) => HttpResponse.json(detail(item, session))),
  ),
  http.post(
    '/api/templates/:id/import',
    onTemplate(imports, async (item, session, { request }) => {
      const body = (await request.json()) as { fileName: string; zones?: Zones; source?: string };
      if (body.source !== undefined && new Blob([body.source]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
      // The `.txt` file of sections the espace downloads, or the zones of its editor; a file without a section is no template.
      const zones = body.zones ?? zonesOfFile(body.source ?? '');
      if (!zones || Object.keys(zones).length === 0) return HttpResponse.json({ code: 'NOT_A_TEMPLATE_FILE' }, { status: 422 });
      if (new Blob([storedSource(zones)]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
      const report = checkTextTemplate(specOf(item), zones);
      const pending = { fileName: body.fileName, accepted: report.accepted, checks: report.checks, zones };
      sources[item.id] = { ...sources[item.id], pending: report.accepted ? zones : undefined };
      progress[item.id] = { status: report.accepted ? 'IMPORTED' : 'PUBLISHED', pending, by: session.userId, bump: progress[item.id]?.bump ?? 0 };
      return done();
    }),
  ),
  http.delete(
    '/api/templates/:id/import',
    onTemplate(imports, (item) => {
      const before = progress[item.id];
      if (before?.status === 'WAITING') return forbidden();
      if (before?.pending) cancelled[item.id] = before;
      progress[item.id] = { status: 'PUBLISHED', pending: null, by: '', bump: before?.bump ?? 0 };
      return done();
    }),
  ),
  // The API keeps the cancelled file for a while: « Annuler » works even after a reload.
  http.post(
    '/api/templates/:id/import/undo',
    onTemplate(imports, (item) => {
      const before = cancelled[item.id];
      if (!before) return notFound();
      progress[item.id] = before;
      delete cancelled[item.id];
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/restore',
    onTemplate(imports, (item, session) => {
      progress[item.id] = { status: 'RESTORED', pending: null, by: session.userId, bump: progress[item.id]?.bump ?? 0 };
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/submit',
    onTemplate(imports, async (item, _session, { request }) => {
      const state = progress[item.id];
      const { acknowledged } = (await request.json()) as { acknowledged: boolean };
      if (!state || state.status === 'PUBLISHED' || state.status === 'WAITING') return forbidden();
      if (state.pending?.checks.some((check) => check.level === 'WARNING') && !acknowledged) return HttpResponse.json({ code: 'WARNINGS' }, { status: 422 });
      state.status = 'WAITING';
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/review',
    onTemplate(administersOffice, async (item, session, { request }) => {
      const state = progress[item.id];
      const { approved } = (await request.json()) as { approved: boolean };
      if (state?.status !== 'WAITING') return forbidden();
      audit(session, `Modèle « ${item.name} » ${approved ? 'publié' : 'refusé'}`, 'ADMINISTRATIVE');
      progress[item.id] = { status: 'PUBLISHED', pending: null, by: '', bump: state.bump + (approved ? 1 : 0) };
      if (approved && sources[item.id]?.pending) sources[item.id] = { published: sources[item.id]?.pending };
      return done();
    }),
  ),
  // The preview as it leaves (15/12/2026): the same components as the API, with the example asked.
  http.get(
    '/api/templates/:id/render',
    onTemplate(staff, (item, _session, { request }) => {
      const query = new URL(request.url).searchParams;
      const index = SAMPLES.findIndex((entry) => entry.id === (query.get('sample') || 'bp'));
      if (index < 0) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      const version = query.get('version') ?? 'current';
      const zones =
        version === 'pending'
          ? progress[item.id]?.pending?.accepted
            ? sources[item.id]?.pending
            : undefined
          : version === 'current'
            ? (sources[item.id]?.published ?? catalogueZones(item))
            : catalogueZones(item);
      if (zones === undefined) return notFound();
      const render = rendered(item, zones, index, query.get('highlight') === '1');
      return render ? HttpResponse.json(render) : HttpResponse.json({ code: 'TEMPLATE_UNREADABLE' }, { status: 422 });
    }),
  ),
  // The editor of the espace (14/12/2026, zone by zone since 15/12/2026): checked as an import, rendered once accepted; nothing kept.
  http.post(
    '/api/templates/:id/draft',
    onTemplate(imports, async (item, _session, { request }) => {
      const { zones, sample: sampleId, highlight } = (await request.json()) as { zones: Zones; sample: string; highlight: boolean };
      if (new Blob([storedSource(zones)]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
      const index = SAMPLES.findIndex((entry) => entry.id === sampleId);
      if (index < 0) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      const report = checkTextTemplate(specOf(item), zones);
      const render = report.accepted ? rendered(item, zones, index, highlight) : null;
      return HttpResponse.json({ accepted: report.accepted, checks: report.checks, render });
    }),
  ),
  // A PDF of the example chosen, written at once here; the API has the worker write it.
  http.post(
    '/api/templates/:id/preview',
    onTemplate(staff, async (item, _session, { request }) => {
      const { sample } = (await request.json()) as { sample: string };
      if (!previewable(item)) return HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 });
      if (!SAMPLES.some((entry) => entry.id === sample)) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      return HttpResponse.json({ id: 'apercu' });
    }),
  ),
  http.get(
    '/api/templates/previews/:id/file',
    guarded<Info>(staff, ({ params }) =>
      params.id === 'apercu'
        ? new HttpResponse('%PDF-1.4\n%%EOF\n', { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="apercu.pdf"' } })
        : notFound(),
    ),
  ),
  http.post(
    '/api/templates/:id/test',
    // An e-mail to one's address; an SMS to one's personal mobile of Mon compte, refused without one (11/12/2026).
    onTemplate(imports, (item, session) =>
      item.kind === 'EMAIL'
        ? done()
        : item.kind === 'SMS'
          ? personalMobileOf(session.userId, session)
            ? done()
            : HttpResponse.json({ code: 'NO_MOBILE' }, { status: 409 })
          : HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 }),
    ),
  ),
];
