import { API_KEY_DAYS, API_KEY_RATE, REQUEST_BODIES } from '@legarec/contracts';
import type { OpenAPIObject } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { EXAMPLES } from './docs-examples';

interface Schema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: string[];
  anyOf?: Schema[];
  default?: unknown;
}
interface Operation {
  summary?: string;
  description?: string;
  parameters?: { name: string; in: string }[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}
interface Field {
  path: string;
  type: string;
  description: string;
}

const escaped = (text: string) => text.replace(/[&<>"']/gu, (sign) => `&#${sign.charCodeAt(0)};`);
const TYPES: Record<string, string> = {
  string: 'texte',
  integer: 'entier',
  number: 'nombre',
  boolean: 'oui ou non',
  array: 'liste',
  object: 'objet',
  null: 'null',
};

function typeOf(schema: Schema): string {
  if (schema.enum) return schema.enum.join(' · ');
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(' ou ');
  return (Array.isArray(schema.type) ? schema.type : [schema.type ?? 'object']).map((type) => TYPES[type] ?? type).join(' ou ');
}
/** Each field on its line, those of an object or of a list after it: `invoices[].amounts.left`. */
export function fieldsOf(schema: Schema | undefined, prefix = ''): Field[] {
  return Object.entries(schema?.properties ?? {}).flatMap(([name, field]) => {
    const path = `${prefix}${name}`;
    const under = field.items?.properties ? fieldsOf(field.items, `${path}[].`) : fieldsOf(field, `${path}.`);
    return [{ path, type: typeOf(field), description: field.description ?? '' }, ...under];
  });
}
const table = (
  caption: string,
  fields: Field[],
) => `<div class="scroll" tabindex="0" role="region" aria-label="${escaped(caption)}"><table><caption>${escaped(caption)}</caption>
<thead><tr><th scope="col">Champ</th><th scope="col">Type</th><th scope="col">Contenu</th></tr></thead>
<tbody>${fields.map(({ path, type, description }) => `<tr><th scope="row"><code>${escaped(path)}</code></th><td>${escaped(type)}</td><td>${escaped(description)}</td></tr>`).join('')}</tbody></table></div>`;
const code = (label: string, text: string) =>
  `<h4>${escaped(label)}</h4><pre tabindex="0" role="region" aria-label="${escaped(label)}"><code>${escaped(text)}</code></pre>`;

const jsonOf = (content: Record<string, { schema?: Schema }> | undefined) => content?.['application/json']?.schema;

function curl(api: string, method: string, path: string, body: unknown): string {
  const lines = [
    `curl ${method === 'GET' ? '' : `--request ${method} `}${api}${path.replace('{id}', 'IDENTIFIANT')}`,
    `  --header "Authorization: Bearer $LEGAREC_API_KEY"`,
  ];
  if (body !== undefined) lines.push(`  --header "Content-Type: application/json"`, `  --data '${JSON.stringify(body)}'`);
  return lines.join(' \\\n');
}

/** What the route receives, which the description of NestJS does not hold: from the schema that checks it. */
function bodyOf(method: string, path: string) {
  const schema = (REQUEST_BODIES.open as Record<string, z.ZodType>)[`${method.toUpperCase()} ${path.slice('/open'.length)}`];
  if (!schema) return null;
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: 'input' });
  return { required: true, content: { 'application/json': { schema: json } } };
}
/** Without the bounds that only say « a safe integer ». */
const tidy = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value, (_, inner: unknown) => (typeof inner === 'number' && Math.abs(inner) === Number.MAX_SAFE_INTEGER ? undefined : inner))) as T;

/** The `/open` routes alone: what the portals call is nobody else's business. */
export function openPart(document: OpenAPIObject, api: string): OpenAPIObject {
  const paths = Object.fromEntries(
    Object.entries(document.paths)
      .filter(([path]) => path.startsWith('/open/'))
      .map(([path, methods]) => [
        path,
        Object.fromEntries(
          Object.entries(methods as Record<string, Operation>).map(([method, { summary, description, parameters, responses }]) => {
            const body = bodyOf(method, path);
            return [method, tidy({ summary, description, parameters, ...(body ? { requestBody: body } : {}), responses })];
          }),
        ),
      ]),
  ) as OpenAPIObject['paths'];
  return {
    openapi: document.openapi,
    info: { title: 'API Legarec', version: '1', description: 'Lecture des dossiers, des créanciers et des chiffres du cabinet, avec une clé d’API.' },
    servers: [{ url: api }],
    security: [{ apiKey: [] }],
    components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'Clé d’API, qui commence par lga_' } } },
    paths,
  };
}

const ERRORS: [string, string, string][] = [
  ['401', 'UNAUTHORIZED', 'Clé absente, fausse, expirée ou révoquée.'],
  ['403', 'FORBIDDEN', 'Appel lancé depuis une page web : une clé ne s’utilise que depuis un serveur ou un outil.'],
  ['404', 'NOT_FOUND', 'Adresse ou identifiant inconnu.'],
  ['422', 'INVALID', 'Un champ envoyé ne convient pas ; la réponse le nomme.'],
  ['429', 'TOO_MANY', 'Trop de demandes : attendez une minute.'],
  ['503', 'MAINTENANCE', 'Maintenance ou coupure passagère : réessayez plus tard.'],
];

/** Colours of the brand charter (tokens.css), its font if the reader has it; both themes, no script and no other file. */
const STYLE = `:root{color-scheme:light dark;--head:#002B74;--title:#002B74;--text:#0F1B2D;--text-2:#33455C;--page:#F6F8FB;--surface:#FFFFFF;--soft:#EEF2F8;--border:#E1E7EF;--link:#002B74}
@media (prefers-color-scheme:dark){:root{--head:#111B2E;--title:#FFFFFF;--text:#E6ECF5;--text-2:#B4C1D3;--page:#0B1220;--surface:#111B2E;--soft:#18243A;--border:#263450;--link:#D5DEEB}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:16px}
body{margin:0;background:var(--page);color:var(--text);font:16px/1.55 Roboto,system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
header{background:var(--head);color:#fff;padding:32px 24px;border-bottom:4px solid #FCBE03}header>div{max-width:1072px;margin:0 auto}main{max-width:1120px;margin:0 auto}
header p{margin:8px 0 0;color:#D5DEEB}h1{margin:0;font-size:30px;line-height:1.2}h2,h3{color:var(--title);line-height:1.3}h2{margin:0 0 8px;font-size:22px}h3{margin:0 0 4px;font-size:18px}
main{display:grid;grid-template-columns:220px minmax(0,1fr);gap:32px;padding:32px 24px 64px}
nav{position:sticky;top:24px;align-self:start}nav ul{list-style:none;margin:0;padding:0}nav a{display:block;margin:0 0 0 -12px;padding:8px 12px;border-radius:8px;text-decoration:none}nav a:hover{background:var(--soft)}
a{color:var(--link)}a:focus-visible,pre:focus-visible,.scroll:focus-visible{outline:2px solid var(--link);outline-offset:2px}
section{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:24px;margin-bottom:24px}section p{margin:8px 0 16px;color:var(--text-2)}
article{border-top:1px solid var(--border);padding-top:24px;margin-top:24px}code{font-family:ui-monospace,SFMono-Regular,Menlo,"Cascadia Mono",Consolas,monospace;font-size:14px}
.route{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px}.method{background:var(--soft);color:var(--title);border-radius:9999px;padding:2px 10px;font-size:13px;font-weight:600}
h4{margin:16px 0 0;font-size:14px;color:var(--text-2)}pre{background:var(--soft);border-radius:8px;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 16px}.scroll{overflow-x:auto;margin:8px 0 16px}
table{width:100%;border-collapse:collapse;font-size:14px}caption{text-align:left;font-weight:600;padding:8px 0}th,td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-bottom:1px solid var(--border)}thead th{color:var(--text-2);font-weight:600}tbody th{font-weight:400}td:nth-child(2){color:var(--text-2);overflow-wrap:anywhere;max-width:260px}
@media (max-width:767px){main{grid-template-columns:minmax(0,1fr);gap:16px;padding:16px 16px 48px}nav{position:static}nav ul{display:grid;grid-template-columns:1fr 1fr}nav a{padding:12px}section{padding:16px}header{padding:24px 16px}h1{font-size:26px}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
/** Nothing runs and nothing else is loaded: the page may only use the style written in it. */
export const DOCS_POLICY = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

/** The page of https://api.legarec.fr/docs, written from the description of the routes. */
export function docsPage(document: OpenAPIObject, api: string): string {
  const routes = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods as Record<string, Operation>).map(([verb, operation]) => {
      const method = verb.toUpperCase();
      return { id: `${method} ${path}`, anchor: `${verb}-${path.replace(/\W+/gu, '-').replace(/^-|-$/gu, '')}`, method, path, operation };
    }),
  );
  const articles = routes.map(({ id, anchor, method, path, operation }) => {
    const example = EXAMPLES[id];
    const body = jsonOf(operation.requestBody?.content);
    const answer = jsonOf(operation.responses?.['200']?.content);
    return `<article id="${anchor}"><h3>${escaped(operation.summary ?? path)}</h3><p class="route"><span class="method">${method}</span><code>${escaped(path)}</code></p>
<p>${escaped(operation.description ?? '')}</p>${
      body
        ? table(
            'Corps de la demande',
            fieldsOf(body).map((field) => (body.required?.includes(field.path) ? { ...field, type: `${field.type}, obligatoire` } : field)),
          )
        : ''
    }
${code('Exemple de demande', curl(api, method, path, example?.body))}${example ? code('Exemple de réponse', JSON.stringify(example.answer, null, 2)) : ''}
${table('Réponse', fieldsOf(answer))}</article>`;
  });
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Documentation de l’API · Legarec</title><style>${STYLE}</style></head>
<body><header><div><h1>Documentation de l’API Legarec</h1><p>Lire les dossiers, les créanciers et les chiffres du cabinet depuis un autre outil.</p></div></header>
<main><nav aria-label="Sommaire"><ul><li><a href="#commencer">Commencer</a></li><li><a href="#applications">Applications</a></li>${routes.map(({ anchor, operation }) => `<li><a href="#${anchor}">${escaped(operation.summary ?? '')}</a></li>`).join('')}<li><a href="#erreurs">Erreurs</a></li></ul></nav>
<div><section id="commencer"><h2>Commencer</h2>
<p>Un Directeur ou un Développeur crée une clé dans l’espace : Paramètres techniques › Intégrations et API › « Clés d’API ». Elle s’affiche une seule fois et vaut ${escaped(
    Object.values(API_KEY_DAYS)
      .join(', ')
      .replace(/, ([^,]*)$/u, ' ou $1'),
  )}. Envoyez-la dans l’en-tête <code>Authorization</code> de chaque demande, jamais dans l’adresse.</p>
${code('Première demande', curl(api, 'GET', '/open/account', undefined))}
<p>L’API est en lecture seule : une clé ne modifie rien. Elle lit ce que lit la personne qui l’a créée, et s’arrête si son compte est désactivé. Chaque clé peut faire ${API_KEY_RATE} demandes par minute. Les montants sont en centimes d’euro et les dates au format AAAA-MM-JJ.</p>
<p>Description pour les outils (OpenAPI) : <a href="${escaped(api)}/docs/openapi.json">openapi.json</a>.</p></section>
<section id="applications"><h2>Applications Legarec</h2><p>L’application web, celle de bureau et celle du téléphone n’ont pas besoin de clé : chacun s’y connecte avec son compte. N’inscrivez jamais une clé dans une application ou une page web remise à des utilisateurs, car elle pourrait en être extraite. Gardez-la sur un serveur ou dans le coffre de votre outil.</p></section>
<section id="routes"><h2>Ce qu’une clé peut lire</h2>${articles.join('')}</section>
<section id="erreurs"><h2>Erreurs</h2><p>Une erreur répond avec un code dans le champ <code>code</code>.</p>
<div class="scroll" tabindex="0" role="region" aria-label="Erreurs"><table><thead><tr><th scope="col">Statut</th><th scope="col">Code</th><th scope="col">Raison</th></tr></thead><tbody>${ERRORS.map(([status, name, why]) => `<tr><th scope="row">${status}</th><td><code>${name}</code></td><td>${why}</td></tr>`).join('')}</tbody></table></div></section></div></main></body></html>`;
}
