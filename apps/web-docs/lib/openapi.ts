import { WEBHOOK_EVENT_TYPES } from '@payvo/schemas';
import { z, type ZodType } from 'zod';
import { exampleEvent } from './examples';
import { COMMON_ERRORS, RESOURCES, type Endpoint, type ErrorCase, type Resource } from './reference';
import { API_BASE, API_VERSION } from './site';

type Schema = Record<string, unknown>;

/** A zod request schema as JSON Schema: what a client sends, so defaults make fields optional. */
export const requestSchema = (schema: ZodType): Schema => {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Schema;
  return rest;
};

/** Shapes an example's null can't show. Every other null in the examples is a string or null. */
const NULL_SHAPES: Record<string, Schema> = {
  failure: {
    type: ['object', 'null'],
    properties: { code: { type: 'string' }, message: { type: 'string' } },
    required: ['code', 'message'],
  },
  methods: { type: ['array', 'null'], items: { type: 'string' } },
  nextAction: {
    type: ['object', 'null'],
    properties: { type: { enum: ['stripe_card', 'razorpay', 'qr', 'redirect', 'simulator'] } },
    required: ['type'],
    additionalProperties: true,
  },
};

/** Fields some responses leave out (a payment's `nextAction` is on create and retrieve only). */
const OPTIONAL_FIELDS = new Set(['nextAction']);

/** JSON Schema of a response object, from its typed example plus the reference's field notes. */
function schemaOf(value: unknown, key = '', notes: Record<string, string> = {}): Schema {
  const description = notes[key] ? { description: notes[key] } : {};
  if (value === null) return { ...(NULL_SHAPES[key] ?? { type: ['string', 'null'] }), ...description };
  if (Array.isArray(value)) return { type: 'array', items: value.length ? schemaOf(value[0]) : {}, ...description };
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    // Metadata is free-form: its example keys are not part of the shape.
    if (key === 'metadata') return { type: 'object', additionalProperties: { type: 'string' }, ...description };
    return {
      type: 'object',
      properties: Object.fromEntries(entries.map(([k, v]) => [k, schemaOf(v, k, notes)])),
      required: entries.map(([k]) => k).filter((k) => !OPTIONAL_FIELDS.has(k)),
      ...description,
    };
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number', ...description };
  return { type: typeof value, ...description };
}

const componentName = (r: Resource) => r.object.name.replace(/^The | object$/g, '').replace(/(^|\s)(\w)/g, (_, __, c: string) => c.toUpperCase());

const errorResponse = (cases: { code: string; when: string }[]) => ({
  description: cases.map((c) => `\`${c.code}\`: ${c.when}`).join('\n\n'),
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

function operation(endpoint: Endpoint, resource: Resource) {
  const parameters = [
    ...(endpoint.pathParams ?? []).map((p) => ({ name: p.name, in: 'path', required: true, description: p.description, schema: { type: 'string' } })),
    ...Object.entries((endpoint.query ? requestSchema(endpoint.query).properties : {}) as Record<string, Schema>).map(([name, schema]) => ({
      name,
      in: 'query',
      required: false,
      description: schema.description,
      schema,
    })),
    ...(endpoint.idempotent ? [{ $ref: '#/components/parameters/IdempotencyKey' }] : []),
  ];

  const isList = endpoint.id.startsWith('list-');
  const objectRef = { $ref: `#/components/schemas/${componentName(resource)}` };
  const responseSchema = isList
    ? { type: 'object', properties: { object: { const: 'list' }, data: { type: 'array', items: objectRef }, hasMore: { type: 'boolean' } }, required: ['object', 'data', 'hasMore'] }
    : objectRef;

  const byStatus = new Map<number, ErrorCase[]>();
  for (const e of [...COMMON_ERRORS, ...endpoint.errors]) byStatus.set(e.status, [...(byStatus.get(e.status) ?? []), e]);

  return {
    operationId: endpoint.id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()),
    summary: endpoint.title,
    description: `${endpoint.description}\n\nNeeds the \`${endpoint.scope}\` permission.${endpoint.rules ? `\n\n${endpoint.rules.map((r) => `- ${r}`).join('\n')}` : ''}`,
    tags: [resource.title],
    ...(parameters.length ? { parameters } : {}),
    ...(endpoint.body
      ? { requestBody: { required: true, content: { 'application/json': { schema: requestSchema(endpoint.body), example: endpoint.sample.body } } } }
      : {}),
    responses: {
      [endpoint.response.status]: {
        description: endpoint.idempotent ? 'Created. A replay of the same Idempotency-Key returns 200 with the first response.' : 'OK',
        content: { 'application/json': { schema: responseSchema, example: endpoint.response.example } },
      },
      ...(endpoint.idempotent
        ? { 200: { description: 'Replay of an earlier request with this Idempotency-Key: the first response again, with the `Idempotent-Replayed: true` header.', content: { 'application/json': { schema: responseSchema } } } }
        : {}),
      ...Object.fromEntries([...byStatus].map(([status, cases]) => [status, errorResponse(cases)])),
    },
  };
}

/** OpenAPI 3.1 for /v1, served at /openapi.json for SDK generators and API tools. */
export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const resource of RESOURCES) {
    for (const endpoint of resource.endpoints) {
      (paths[endpoint.path] ??= {})[endpoint.method.toLowerCase()] = operation(endpoint, resource);
    }
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Payvo API',
      version: API_VERSION,
      description: 'One API for local payment methods across Southeast Asia and India. Amounts are integers in minor units.',
    },
    servers: [{ url: API_BASE }],
    security: [{ apiKey: [] }],
    tags: RESOURCES.map((r) => ({ name: r.title, description: r.intro })),
    paths,
    webhooks: Object.fromEntries(
      WEBHOOK_EVENT_TYPES.map((type) => [
        type,
        {
          post: {
            operationId: type.replace(/\.(\w)/g, (_, c: string) => c.toUpperCase()),
            summary: type,
            description: 'Signed with the endpoint secret in the `Payvo-Signature` header. Reply with any 2xx within 10 seconds.',
            requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Event' }, example: exampleEvent(type) } } },
            responses: { 200: { description: 'Received.' } },
          },
        },
      ]),
    ),
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', description: 'A secret key: `pvsk_test_…` or `pvsk_live_…`.' },
      },
      parameters: {
        IdempotencyKey: {
          name: 'Idempotency-Key',
          in: 'header',
          required: true,
          description: 'A unique value per operation (1 to 255 characters). Retrying with the same key returns the first result instead of creating a second one.',
          schema: { type: 'string', minLength: 1, maxLength: 255 },
        },
      },
      schemas: {
        ...Object.fromEntries(RESOURCES.map((r) => [componentName(r), schemaOf(r.object.example, '', r.object.fields)])),
        Event: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Unique id, `evt_…`. The same id is sent on every retry: use it to skip duplicates.' },
            object: { const: 'event' },
            type: { type: 'string', enum: [...WEBHOOK_EVENT_TYPES] },
            mode: { type: 'string', enum: ['test', 'live'] },
            createdAt: { type: 'string', format: 'date-time' },
            data: { type: 'object', description: 'The object the event is about, as the API returns it.' },
          },
          required: ['id', 'object', 'type', 'mode', 'createdAt', 'data'],
        },
        Error: {
          type: 'object',
          properties: {
            code: { type: 'string', description: 'Stable, machine-readable error code.' },
            message: { type: 'string', description: 'What went wrong, in plain English. May change: match on `code`.' },
            issues: {
              type: 'array',
              description: 'For VALIDATION_FAILED: each invalid field.',
              items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } }, required: ['path', 'message'] },
            },
            retryAfter: { type: 'integer', description: 'For RATE_LIMITED: seconds to wait, as in the Retry-After header.' },
          },
          required: ['code', 'message'],
        },
      },
    },
  };
}
