import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient, PrismaPg, type Prisma } from '@payvo/db';
import { ENV, type Env } from '../config/env.js';
import type { Keyring } from '../secrets/keyring.js';
import { KEYRING, SecretBox } from '../secrets/secret-box.service.js';
import { Pii, piiExtension } from './pii.js';

/**
 * The database client. Customer PII is sealed on write and opened on read here (pii.ts), so the
 * rest of the API works with plaintext and Postgres only ever holds ciphertext.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  /** Blind indexes for lookups on encrypted fields (Payment.customerEmailHash). */
  readonly pii: Pii;

  constructor(@Inject(ENV) env: Env, @Inject(KEYRING) keyring: Keyring) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX }) });
    this.pii = new Pii(new SecretBox(keyring), keyring.indexKey());
    // The extended client stands in for this one everywhere it is injected, transactions included.
    return this.$extends(piiExtension(this.pii)) as unknown as this;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

/** A Prisma client or an interactive-transaction client. */
export type Db = Prisma.TransactionClient;
