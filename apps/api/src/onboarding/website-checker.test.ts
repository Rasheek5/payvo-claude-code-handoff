import { describe, expect, it } from 'vitest';
import { extractLinks } from './website-checker.js';

describe('extractLinks', () => {
  it('resolves relative links and strips markup from link text', () => {
    const html = `<nav><a class="x" href="/privacy"><span>Privacy</span> Policy</a>
      <a href='https://other.example/terms'>Terms</a><a href="mailto:hi@acme.example">Email us</a>
      <a href="#top">Top</a><a href="javascript:void(0)">JS</a><a href="tel:+65">Call</a></nav>`;
    expect(extractLinks(html, 'https://acme.example/shop/')).toEqual([
      { href: 'https://acme.example/privacy', text: 'Privacy Policy' },
      { href: 'https://other.example/terms', text: 'Terms' },
      { href: 'mailto:hi@acme.example', text: 'Email us' },
    ]);
  });
});
