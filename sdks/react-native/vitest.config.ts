import { defineConfig } from 'vitest/config';

// The bridge's pure logic only; the native side is tested in sdks/android and sdks/ios.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });
