import { API_BASE } from './site';

/** One API call, for code samples. */
export interface SampleRequest {
  method: 'GET' | 'POST';
  path: string;
  body?: object;
  query?: Record<string, string>;
  /** POST endpoints that create something take an Idempotency-Key. */
  idempotent?: boolean;
}

export interface Sample {
  label: string;
  lang: 'bash' | 'js' | 'python';
  code: string;
}

const url = (r: SampleRequest) => `${API_BASE}${r.path}${r.query ? `?${new URLSearchParams(r.query)}` : ''}`;
const indent = (text: string, by: string) => text.split('\n').join(`\n${by}`);

/** JSON as a Python literal (true/false/null differ). */
const py = (v: unknown): string => JSON.stringify(v, null, 4).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None');

/** The same call as curl, Node (built-in fetch) and Python (requests). */
export function samples(r: SampleRequest): Sample[] {
  const idem = r.idempotent ? 'order-1042-attempt-1' : null;
  const curl = [
    `curl ${r.method === 'GET' ? '' : `-X ${r.method} `}${url(r)} \\`,
    `  -H "Authorization: Bearer $PAYVO_SECRET_KEY"${r.body || idem ? ' \\' : ''}`,
    ...(idem ? [`  -H "Idempotency-Key: ${idem}"${r.body ? ' \\' : ''}`] : []),
    ...(r.body ? [`  -H "Content-Type: application/json" \\`, `  -d '${JSON.stringify(r.body, null, 2)}'`] : []),
  ].join('\n');

  const node = [
    `const res = await fetch('${url(r)}', {`,
    `  method: '${r.method}',`,
    `  headers: {`,
    `    Authorization: \`Bearer \${process.env.PAYVO_SECRET_KEY}\`,`,
    ...(idem ? [`    'Idempotency-Key': '${idem}',`] : []),
    ...(r.body ? [`    'Content-Type': 'application/json',`] : []),
    `  },`,
    ...(r.body ? [`  body: JSON.stringify(${indent(JSON.stringify(r.body, null, 2), '  ')}),`] : []),
    `});`,
    `const data = await res.json();`,
  ].join('\n');

  const python = [
    'import os',
    'import requests',
    '',
    `res = requests.${r.method.toLowerCase()}(`,
    `    "${url(r)}",`,
    `    headers={`,
    `        "Authorization": f"Bearer {os.environ['PAYVO_SECRET_KEY']}",`,
    ...(idem ? [`        "Idempotency-Key": "${idem}",`] : []),
    `    },`,
    ...(r.body ? [`    json=${indent(py(r.body), '    ')},`] : []),
    `)`,
    'data = res.json()',
  ].join('\n');

  return [
    { label: 'curl', lang: 'bash', code: curl },
    { label: 'Node.js', lang: 'js', code: node },
    { label: 'Python', lang: 'python', code: python },
  ];
}
