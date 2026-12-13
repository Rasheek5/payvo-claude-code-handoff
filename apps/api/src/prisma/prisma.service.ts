import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient, PrismaPg, type Prisma } from '@payvo/db';
import { ENV, type Env } from '../config/env.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

/** A Prisma client or an interactive-transaction client. */
export type Db = Prisma.TransactionClient;
