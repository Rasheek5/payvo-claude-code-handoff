import type { ZodType } from 'zod';
import { requestSchema } from '@/lib/openapi';
import { Md } from './Md';

type Prop = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: string;
  items?: Prop;
  anyOf?: Prop[];
};

/** "string", "integer", "array of strings", "map", "enum". */
function typeOf(p: Prop): string {
  if (p.enum) return 'enum';
  if (p.anyOf) return p.anyOf.map(typeOf).join(' | ');
  const t = Array.isArray(p.type) ? p.type.join(' | ') : p.type;
  if (t === 'array') return `array of ${p.items ? (p.items.enum ? 'enum' : `${typeOf(p.items)}s`) : 'values'}`;
  if (t === 'object') return 'map';
  return t ?? 'any';
}

/** The limits a field enforces, from its JSON Schema. */
function limits(p: Prop): string[] {
  const out: string[] = [];
  const values = p.enum ?? p.items?.enum;
  if (values) out.push(`One of ${values.map((v) => `\`${String(v)}\``).join(', ')}.`);
  if (p.format === 'email') out.push('An email address.');
  if (p.format === 'uri') out.push('An http(s) URL.');
  if (p.minLength !== undefined && p.maxLength !== undefined) out.push(`${p.minLength} to ${p.maxLength} characters.`);
  else if (p.maxLength !== undefined) out.push(`Up to ${p.maxLength} characters.`);
  if (p.default !== undefined) out.push(`Default \`${String(p.default)}\`.`);
  return out;
}

/** Request fields, straight from the API's validation schema: what it accepts is what this shows. */
export function RequestFields({ schema }: { schema: ZodType }) {
  const json = requestSchema(schema) as { properties?: Record<string, Prop>; required?: string[] };
  const required = new Set(json.required ?? []);
  const entries = Object.entries(json.properties ?? {});
  if (!entries.length) return null;
  return (
    <table className="tbl">
      <tbody>
        {entries.map(([name, p]) => (
          <tr key={name}>
            <td>
              <span className="f-name">{name}</span>
              <span className="f-type">{typeOf(p)}</span>
              {required.has(name) && <span className="f-req">required</span>}
            </td>
            <td>
              {p.description && <Md text={p.description} />}
              {limits(p).length > 0 && (
                <span className="f-meta">
                  <Md text={limits(p).join(' ')} />
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Fields of a response object, with the reference's notes. */
export function ObjectFields({ fields }: { fields: Record<string, string> }) {
  return (
    <table className="tbl">
      <tbody>
        {Object.entries(fields).map(([name, note]) => (
          <tr key={name}>
            <td>
              <span className="f-name">{name}</span>
            </td>
            <td>
              <Md text={note} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
