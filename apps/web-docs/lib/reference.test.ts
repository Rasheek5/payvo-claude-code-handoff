import { describe, expect, it } from 'vitest';
import { buildOpenApi } from './openapi';
import { RESOURCES } from './reference';

const endpoints = RESOURCES.flatMap((r) => r.endpoints.map((e) => ({ resource: r, endpoint: e })));

describe('API reference', () => {
  it.each(endpoints.map(({ endpoint }) => [endpoint.id, endpoint] as const))('%s: its code sample is a request the API accepts', (_, e) => {
    if (e.body) expect(e.body.safeParse(e.sample.body ?? {}).error).toBeUndefined();
    else expect(e.sample.body).toBeUndefined();
    if (e.query) expect(e.query.safeParse(e.sample.query ?? {}).error).toBeUndefined();
    expect(e.sample.method).toBe(e.method);
    expect(e.sample.idempotent ?? false).toBe(e.idempotent ?? false);
    // The sample's path is the endpoint's, with each {param} filled in.
    const pattern = new RegExp(`^${e.path.replace(/\{\w+\}/g, '[a-z]+_[A-Za-z0-9]+')}$`);
    expect(e.sample.path).toMatch(pattern);
  });

  it('documents every path parameter of every endpoint', () => {
    for (const { endpoint: e } of endpoints) {
      const inPath = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(e.pathParams?.map((p) => p.name) ?? []).toEqual(inPath);
    }
  });

  it('builds an OpenAPI document with one operation per endpoint and unique operation ids', () => {
    const doc = buildOpenApi();
    const ops = Object.values(doc.paths).flatMap((byMethod) => Object.values(byMethod)) as { operationId: string }[];
    expect(ops).toHaveLength(endpoints.length);
    const ids = [...ops.map((o) => o.operationId), ...Object.values(doc.webhooks).map((w) => w.post.operationId)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every object field a note, and every example every field', () => {
    for (const r of RESOURCES) expect(Object.keys(r.object.example as object).sort()).toEqual(Object.keys(r.object.fields).sort());
  });
});
