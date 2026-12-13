import { defineConfig } from 'prisma/config';

// `prisma generate` must work without a database, so DATABASE_URL is optional here.
// Migrate commands will fail to connect if it is missing.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
