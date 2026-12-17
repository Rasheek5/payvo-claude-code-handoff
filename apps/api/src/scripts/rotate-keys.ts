/**
 * Re-encrypts all data with the active key (the first in SECRETS_ENCRYPTION_KEYS), and encrypts
 * any customer PII stored before encryption at rest. Safe to re-run. docs/INCIDENT-RUNBOOK.md.
 *   pnpm --filter @payvo/api build && pnpm --filter @payvo/api keys:rotate
 */
import { KeyRotation } from '../secrets/key-rotation.service.js';
import { runTask } from './run.js';

await runTask(async (app) => {
  const report = await app.get(KeyRotation).run();
  console.log(JSON.stringify(report, null, 2));
  if (report.auditLogOnOlderKeys) {
    console.log(`Keep older keys in the ring to read ${report.auditLogOnOlderKeys} audit-log IP addresses (audit entries are immutable).`);
  }
});
