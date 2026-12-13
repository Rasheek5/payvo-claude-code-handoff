import { describe, expect, it } from 'vitest';
import { isPublicIp, publicUrlProblem } from './public-network.js';

describe('isPublicIp', () => {
  it.each(['8.8.8.8', '1.1.1.1', '203.0.114.1', '2606:4700:4700::1111'])('%s is public', (ip) => expect(isPublicIp(ip)).toBe(true));
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '[::1]',
    'not-an-ip',
  ])('%s is not public', (ip) => expect(isPublicIp(ip)).toBe(false));
  it('allows mapped public IPv4', () => expect(isPublicIp('::ffff:8.8.8.8')).toBe(true));
});

describe('publicUrlProblem', () => {
  it('accepts ordinary public URLs', () => {
    expect(publicUrlProblem('https://acme.example/terms')).toBeNull();
    expect(publicUrlProblem('http://acme.example:80/')).toBeNull();
  });
  it.each([
    ['ftp://acme.example', 'Only http(s) URLs are allowed'],
    ['https://user:pw@acme.example', 'URL must not contain credentials'],
    ['https://acme.example:8443', 'Only the standard ports (80, 443) are allowed'],
    ['http://169.254.169.254/latest/meta-data', 'URL must point to a public host'],
    ['http://[::1]/', 'URL must point to a public host'],
    ['http://localhost/', 'URL must point to a public host'],
    ['http://db.internal/', 'URL must point to a public host'],
    ['nonsense', 'Invalid URL'],
  ])('%s → %s', (url, problem) => expect(publicUrlProblem(url)).toBe(problem));
});
