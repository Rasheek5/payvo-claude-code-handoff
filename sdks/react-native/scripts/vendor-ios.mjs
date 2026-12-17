#!/usr/bin/env node
// Copies the Payvo iOS SDK's sources into this package (vendor/ios), so the published pod
// compiles them directly. One source of truth (sdks/ios); the copy is never committed.
import { cpSync, rmSync } from 'node:fs';

const from = new URL('../../ios/Sources/PayvoCheckout/', import.meta.url);
const to = new URL('../vendor/ios/', import.meta.url);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (path) => !path.endsWith('.md') });
console.log('Vendored the Payvo iOS SDK into vendor/ios.');
