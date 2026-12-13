import { Injectable } from '@nestjs/common';
import { fetch } from 'undici';
import { publicOnlyAgent, publicUrlProblem } from '../common/public-network.js';

export interface FetchedPage {
  /** URL after redirects. */
  url: string;
  status: number;
  /** HTML body (first 1 MB) when the response is HTML. */
  html: string | null;
}

export class WebsiteFetchError extends Error {}

/** Fetches merchant websites. A seam: tests and E2E replace it (no internet). */
export abstract class WebsiteFetcher {
  abstract fetchPage(url: string): Promise<FetchedPage>;
}

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;

/**
 * Real fetcher with SSRF protection: public hosts and standard ports only, checked on every
 * redirect hop and again at connect time (publicOnlyAgent), bounded time and size.
 */
@Injectable()
export class HttpWebsiteFetcher extends WebsiteFetcher {
  private readonly agent = publicOnlyAgent();

  async fetchPage(start: string): Promise<FetchedPage> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const problem = publicUrlProblem(url);
      if (problem) throw new WebsiteFetchError(problem);
      let res;
      try {
        res = await fetch(url, {
          dispatcher: this.agent,
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'user-agent': 'PayvoSiteCheck/1.0 (+https://payvo.io)', accept: 'text/html,*/*;q=0.5' },
        });
      } catch (e) {
        throw new WebsiteFetchError(describe(e));
      }
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        url = new URL(location, url).toString();
        continue;
      }
      const isHtml = (res.headers.get('content-type') ?? '').includes('html');
      return { url, status: res.status, html: isHtml ? await readCapped(res.body) : (await res.body?.cancel(), null) };
    }
    throw new WebsiteFetchError('Too many redirects');
  }
}

async function readCapped(body: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_HTML_BYTES) break;
  }
  return Buffer.concat(chunks).subarray(0, MAX_HTML_BYTES).toString('utf8');
}

function describe(e: unknown): string {
  const err = e as { name?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = err.cause?.code ?? err.code;
  if (err.name === 'TimeoutError') return 'The website took too long to respond';
  if (code === 'EBLOCKEDADDRESS') return 'The website does not resolve to a public address';
  if (code === 'ENOTFOUND') return 'The domain does not exist';
  if (code && /CERT|SSL|TLS/i.test(code)) return 'The SSL certificate is not valid';
  return 'Could not connect to the website';
}
