import { Injectable } from '@nestjs/common';
import type { WebsiteCheckId, WebsiteCheckResult, WebsiteVerification } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { WebsiteFetchError, WebsiteFetcher, type FetchedPage } from './website-fetcher.js';

type PolicyCheck = Exclude<WebsiteCheckId, 'https' | 'products'>;

/** Link text or URL words that identify each required page. */
const POLICY_PATTERNS: Record<PolicyCheck, RegExp> = {
  privacy: /privacy/i,
  terms: /terms|conditions|\btos\b|legal/i,
  refund: /refund|returns?\b|cancellation/i,
  contact: /contact|support|help|mailto:/i,
};

interface Link {
  href: string;
  text: string;
}

/**
 * Website verification (onboarding step 6). Loads the home page, requires HTTPS, then looks for
 * links to the privacy, terms, refund and contact pages and checks each one loads. Whether the
 * products are clearly listed is left to the compliance reviewer. Pages built entirely in
 * JavaScript may need a manual check too; failures only warn, they don't block submission.
 */
@Injectable()
export class WebsiteChecker {
  constructor(
    private readonly fetcher: WebsiteFetcher,
    private readonly clock: Clock,
  ) {}

  async check(rawUrl: string): Promise<WebsiteVerification> {
    const url = new URL(rawUrl);
    const results: WebsiteCheckResult[] = [];
    const done = () => ({ url: url.toString(), checkedAt: this.clock.now().toISOString(), results });

    let home: FetchedPage;
    try {
      home = await this.fetcher.fetchPage(url.toString().replace(/^http:/, 'https:'));
    } catch (e) {
      const reason = e instanceof WebsiteFetchError ? e.message : 'Could not load the website';
      results.push({ id: 'https', status: 'fail', detail: reason, url: null });
      for (const id of Object.keys(POLICY_PATTERNS) as PolicyCheck[]) results.push({ id, status: 'fail', detail: 'The home page could not be loaded', url: null });
      results.push(PRODUCTS);
      return done();
    }

    const secure = new URL(home.url).protocol === 'https:';
    results.push(
      home.status >= 400
        ? { id: 'https', status: 'fail', detail: `The home page returned HTTP ${home.status}`, url: home.url }
        : secure
          ? { id: 'https', status: 'pass', detail: 'Valid certificate', url: home.url }
          : { id: 'https', status: 'fail', detail: 'The site redirects to plain HTTP', url: home.url },
    );

    const links = home.html ? extractLinks(home.html, home.url) : [];
    const policies = await Promise.all((Object.keys(POLICY_PATTERNS) as PolicyCheck[]).map((id) => this.checkPolicy(id, links)));
    results.push(...policies, PRODUCTS);
    return done();
  }

  private async checkPolicy(id: PolicyCheck, links: Link[]): Promise<WebsiteCheckResult> {
    const pattern = POLICY_PATTERNS[id];
    const link = links.find((l) => pattern.test(l.text) || pattern.test(l.href));
    if (!link) return { id, status: 'fail', detail: 'No link found on the home page', url: null };
    if (link.href.startsWith('mailto:')) return { id, status: 'pass', detail: 'Support email link found', url: link.href };
    try {
      const page = await this.fetcher.fetchPage(link.href);
      return page.status < 400
        ? { id, status: 'pass', detail: `Found ${shortPath(link.href)}`, url: link.href }
        : { id, status: 'fail', detail: `${shortPath(link.href)} returns HTTP ${page.status}`, url: link.href };
    } catch (e) {
      return { id, status: 'fail', detail: e instanceof WebsiteFetchError ? e.message : 'Could not load the page', url: link.href };
    }
  }
}

const PRODUCTS: WebsiteCheckResult = { id: 'products', status: 'manual', detail: 'Confirmed by our compliance team during review', url: null };

/** Anchors on the page, resolved to absolute http(s)/mailto URLs. */
export function extractLinks(html: string, base: string): Link[] {
  const links: Link[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) continue;
    try {
      const href = new URL(raw, base);
      if (!['http:', 'https:', 'mailto:'].includes(href.protocol)) continue;
      links.push({ href: href.toString(), text: (m[3] ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) });
    } catch {
      // ignore malformed hrefs
    }
    if (links.length >= 500) break;
  }
  return links;
}

const shortPath = (href: string) => {
  const u = new URL(href);
  return `${u.pathname}${u.search}`.slice(0, 80) || '/';
};
