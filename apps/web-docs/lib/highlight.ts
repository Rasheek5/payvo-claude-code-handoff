import 'server-only';
import { createHighlighter, createJavaScriptRegexEngine, type Highlighter } from 'shiki';

export const LANGS = ['bash', 'json', 'ts', 'tsx', 'js', 'html', 'python', 'http', 'kotlin', 'swift', 'dart'] as const;
export type Lang = (typeof LANGS)[number];

/** One highlighter per server process (creating one is the slow part). JS regex engine: no WASM. */
let highlighter: Promise<Highlighter> | undefined;

/** The docs' snippets are fixed, so each is highlighted once per process. */
const cache = new Map<string, string>();

/** Code as highlighted HTML, rendered on the server: readers download no highlighter. */
export async function highlight(code: string, lang: Lang): Promise<string> {
  const key = `${lang}\u0000${code}`;
  const hit = cache.get(key);
  if (hit) return hit;
  highlighter ??= createHighlighter({ themes: ['github-light'], langs: [...LANGS], engine: createJavaScriptRegexEngine() });
  const html = (await highlighter).codeToHtml(code, { lang, theme: 'github-light' });
  cache.set(key, html);
  return html;
}
