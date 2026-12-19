import { z } from 'zod';
import { enrichBody } from '../enrich/enrich.controller';
import { batchBody } from '../jobs/jobs.controller';
import { FIELDS } from '../model/fields';
import { STATUSES } from '../model/result';
import { batchBody as addressesBody, verifyBody } from '../verify/verify.controller';
import { optOutBody } from '../optout/optout.controller';

const schema = (body: z.ZodType) => {
  const { $schema: _draft, ...rest } = z.toJSONSchema(body, { io: 'input', unrepresentable: 'any' });
  return rest;
};
const json = (content: unknown) => ({ 'application/json': { schema: content } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const error = (description: string) => ({ description, content: json(ref('Error')) });
const COMMON = {
  401: error('Clé absente, inconnue ou révoquée'),
  403: error('Réseau non autorisé, ou clé non administratrice'),
  429: error('Débit dépassé : voir `Retry-After`'),
};
const text = { type: 'string' };
const nullable = (type: string) => ({ type: [type, 'null'] });
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const query = (name: string, content: unknown, description: string) => ({ name, in: 'query', schema: content, description });

/** The contract of the service, from the very schemas that judge the requests. */
export function openapi() {
  const provenance = { source: nullable('string'), sourceUrl: nullable('string'), method: nullable('string'), checkedAt: nullable('string') };
  const value = { type: ['string', 'array', 'null'], items: text };
  const JOB = {
    202: { description: 'Accepté, traité en arrière-plan', content: json(ref('Job')) },
    413: error('Trop de fiches'),
    422: error('Corps refusé'),
    ...COMMON,
  };
  return {
    openapi: '3.1.0',
    info: { title: "Service d'enrichissement Legarec", version: '1.0.0' },
    servers: [{ url: 'https://api.legarec.fr' }],
    security: [{ key: [] }],
    components: {
      securitySchemes: { key: { type: 'http', scheme: 'bearer', description: 'Une clé par client : `lgr_…`' } },
      schemas: {
        Error: {
          type: 'object',
          properties: { error: { type: 'object', properties: { code: text }, required: ['code'], additionalProperties: true } },
          required: ['error'],
        },
        Field: {
          type: 'object',
          properties: {
            value,
            status: { type: 'string', enum: STATUSES },
            confidence: { ...nullable('number'), minimum: 0, maximum: 1 },
            retryable: { type: 'boolean' },
            ...provenance,
            found: {
              type: 'object',
              description: 'Ce que dit la source, en cas de conflit',
              properties: { value, status: text, confidence: { type: 'number' }, ...provenance },
            },
            candidates: {
              type: 'array',
              items: { type: 'object', properties: { value, label: nullable('string'), confidence: { type: 'number' }, ...provenance } },
            },
            replaced: { type: 'string', description: 'La valeur fournie, remplacée sur demande' },
          },
          required: ['value', 'status', 'confidence', 'retryable', ...Object.keys(provenance)],
        },
        Enrichment: {
          type: 'object',
          properties: {
            complete: { type: 'boolean' },
            refusedBy: { type: 'string', enum: ['OPT_OUT_LIST', 'REGISTER'] },
            fields: { type: 'object', properties: Object.fromEntries(FIELDS.map((field) => [field, ref('Field')])) },
          },
          required: ['complete', 'fields'],
        },
        Job: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            kind: { type: 'string', enum: ['batch', 'csv'] },
            status: { type: 'string', enum: ['RUNNING', 'FINISHED'] },
            total: { type: 'integer' },
            done: { type: 'integer' },
            createdAt: text,
            finishedAt: nullable('string'),
            expiresAt: text,
          },
        },
      },
    },
    paths: {
      '/v1/enrich': {
        post: {
          summary: 'Enrichir une fiche',
          requestBody: { required: true, content: json(schema(enrichBody)) },
          responses: { 200: { description: 'Ce qui a été trouvé, complet ou non', content: json(ref('Enrichment')) }, 422: error('Fiche refusée'), ...COMMON },
        },
      },
      '/v1/enrich/batch': { post: { summary: 'Enrichir plusieurs fiches', requestBody: { required: true, content: json(schema(batchBody)) }, responses: JOB } },
      '/v1/jobs': {
        get: {
          summary: "Les derniers jobs de la clé, 50 au plus ; en-tête facultatif `Enrichment-Owner` : ceux d'une personne",
          responses: { 200: { description: 'Les jobs, sans leurs résultats', content: json({ type: 'object' }) }, ...COMMON },
        },
      },
      '/v1/jobs/csv': {
        post: {
          summary: 'Enrichir un fichier CSV, envoyé tel quel dans le corps',
          parameters: [
            query('overwrite', { type: 'boolean' }, 'Remplacer les valeurs fournies'),
            query('webhook', { type: 'string', format: 'uri' }, "Adresse à prévenir à la fin, sur l'origine autorisée pour la clé"),
            query('columns', text, 'Colonnes non reconnues : `company:Client,email:Courriel 2`'),
          ],
          requestBody: { required: true, content: { 'text/csv': { schema: { type: 'string', format: 'binary' } } } },
          responses: JOB,
        },
      },
      '/v1/jobs/{id}': {
        get: {
          summary: "Avancement et résultats d'un job",
          parameters: [
            id,
            query('offset', { type: 'integer', minimum: 0 }, 'Première fiche'),
            query('limit', { type: 'integer', minimum: 0, maximum: 500 }, 'Nombre de fiches'),
          ],
          responses: { 200: { description: 'Le job et une page de résultats', content: json(ref('Job')) }, 404: error('Aucun job de cette clé'), ...COMMON },
        },
        delete: {
          summary: 'Effacer un job et ses résultats',
          parameters: [id],
          responses: { 204: { description: 'Effacé' }, 404: error('Aucun job de cette clé'), ...COMMON },
        },
      },
      '/v1/jobs/{id}/csv': {
        get: {
          summary: 'Le fichier enrichi',
          parameters: [id, query('format', { type: 'string', enum: ['excel', 'plain'] }, 'Pour un Excel français, ou pour un programme')],
          responses: {
            200: { description: 'Le fichier', content: { 'text/csv': { schema: text } } },
            404: error('Aucun job de cette clé'),
            409: error('Pas encore terminé'),
            ...COMMON,
          },
        },
      },
      '/v1/verify': {
        post: {
          summary: 'Vérifier une adresse e-mail, sans rien envoyer',
          requestBody: { required: true, content: json(schema(verifyBody)) },
          responses: { 200: { description: 'Statut, score et contrôles', content: json({ type: 'object' }) }, ...COMMON },
        },
      },
      '/v1/verify/batch': {
        post: {
          summary: 'Vérifier plusieurs adresses e-mail',
          requestBody: { required: true, content: json(schema(addressesBody)) },
          responses: { 200: { description: 'Résumé et résultats', content: json({ type: 'object' }) }, ...COMMON },
        },
      },
      '/v1/optout': {
        post: {
          summary: "Ajouter à la liste d'opposition",
          requestBody: { required: true, content: json(schema(optOutBody)) },
          responses: { 204: { description: 'Ajouté' }, ...COMMON },
        },
        delete: {
          summary: "Retirer de la liste d'opposition (clé administratrice)",
          requestBody: { required: true, content: json(schema(optOutBody)) },
          responses: { 204: { description: 'Retiré' }, 404: error('Absent de la liste'), ...COMMON },
        },
      },
      '/health': { get: { summary: 'Le service répond', security: [], responses: { 200: { description: 'Oui' } } } },
    },
  };
}
