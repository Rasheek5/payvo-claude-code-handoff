import { Global, Module } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AuditService } from '../audit/audit.service.js';
import { Clock, SystemClock } from '../common/clock.js';
import { ENV, loadEnv, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { EmailService } from '../email/email.service.js';
import { EmailTransport, SmtpEmailTransport } from '../email/email.transport.js';
import { RateLimiter, RedisRateLimiter } from '../rate-limit/rate-limiter.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loadKeyring } from '../secrets/keyring.js';
import { KEYRING, SecretBox } from '../secrets/secret-box.service.js';
import { SessionService } from '../session/session.service.js';
import { RedisSessionStore, SessionStore } from '../session/session.store.js';
import { UsersService } from '../users/users.service.js';

/**
 * Infrastructure shared by every feature module.
 * ENV, Clock, EmailTransport, SessionStore and RateLimiter are the swappable seams (tests override them).
 */
const providers = [
  { provide: ENV, useFactory: () => loadEnv() },
  { provide: Clock, useClass: SystemClock },
  // Data-encryption keys, unwrapped through KMS at startup when configured.
  { provide: KEYRING, inject: [ENV], useFactory: (env: Env) => loadKeyring(env) },
  {
    provide: EmailTransport,
    inject: [ENV],
    useFactory: (env: Env) => new SmtpEmailTransport(env.SMTP_URL, env.EMAIL_FROM),
  },
  {
    provide: SessionStore,
    inject: [ENV],
    useFactory: (env: Env) => new RedisSessionStore(new Redis(env.REDIS_URL)),
  },
  {
    provide: RateLimiter,
    inject: [ENV],
    useFactory: (env: Env) => new RedisRateLimiter(new Redis(env.REDIS_URL)),
  },
  PrismaService,
  CryptoService,
  EmailService,
  SessionService,
  UsersService,
  AuditService,
  SecretBox,
];

@Global()
@Module({ providers, exports: providers.map((p) => ('provide' in p ? p.provide : p)) })
export class CoreModule {}
