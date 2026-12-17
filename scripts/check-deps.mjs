#!/usr/bin/env node
// Fails when a package.json pins an external dependency itself instead of using the shared
// catalog in pnpm-workspace.yaml ("catalog:"), so every package stays on one version.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dirs = ['.', 'e2e', ...['apps', 'packages', 'sdks'].flatMap((d) => readdirSync(join(root, d)).map((n) => join(d, n)))];
const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const problems = [];
for (const dir of dirs) {
  const file = join(root, dir, 'package.json');
  if (!existsSync(file)) continue;
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  for (const section of SECTIONS) {
    // A published SDK's peer ranges say which versions of the merchant's app it supports; they
    // aren't versions this repo installs, so they stay ranges.
    if (section === 'peerDependencies' && !pkg.private && dir.startsWith('sdks')) continue;
    for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
      if (spec !== 'catalog:' && !spec.startsWith('workspace:')) problems.push(`${join(dir, 'package.json')}: ${section}.${name} is "${spec}"`);
    }
  }
}
if (problems.length) {
  console.error('Use "catalog:" and set the version in pnpm-workspace.yaml:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('All external dependencies use the shared catalog.');
