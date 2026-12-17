import { highlight, type Lang } from '@/lib/highlight';
import type { Sample } from '@/lib/samples';
import { CodeTabs } from './CodeTabs';

/** One highlighted snippet, with a title (file name or "Response") and a copy button. */
export async function Code({ code, lang, title }: { code: string; lang: Lang; title?: string }) {
  return <CodeTabs tabs={[{ label: title ?? lang, code, html: await highlight(code, lang) }]} single />;
}

/** The same thing in several languages, e.g. a request in curl, Node.js and Python. */
export async function CodeSamples({ samples }: { samples: Sample[] }) {
  const tabs = await Promise.all(samples.map(async (s) => ({ label: s.label, code: s.code, html: await highlight(s.code, s.lang) })));
  return <CodeTabs tabs={tabs} />;
}

/** A JSON value, pretty-printed. */
export function Json({ value, title }: { value: unknown; title?: string }) {
  return <Code code={JSON.stringify(value, null, 2)} lang="json" title={title} />;
}
