import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Redis } from 'ioredis';
import { AdminController } from './admin/admin.controller.js';
import { InvitesService } from './admin/invites.service.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { SessionGuard } from './auth/guards.js';
import { OtpService } from './auth/otp.service.js';
import { SetupController } from './auth/setup.controller.js';
import { SetupService } from './auth/setup.service.js';
import { Clock, SystemClock } from './common/clock.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import { CryptoService } from './crypto/crypto.service.js';
import { EmailService } from './email/email.service.js';
import { EmailTransport, SmtpEmailTransport } from './email/email.transport.js';
import { HealthController } from './health.controller.js';
import { PrismaService } from './prisma/prisma.service.js';
import { SessionService } from './session/session.service.js';
import { RedisSessionStore, SessionStore } from './session/session.store.js';
import { UsersService } from './users/users.service.js';

/**
 * Phase 1 foundations: auth (invite / setup / login / email OTP / reset), RBAC, audit log, email.
 * ENV, Clock, EmailTransport and SessionStore are swappable (tests override them).
 */
@Module({
  controllers: [HealthController, AuthController, SetupController, AdminController],
  providers: [
    { provide: ENV, useFactory: () => loadEnv() },
    { provide: Clock, useClass: SystemClock },
    {
      provide: EmailTransport,
      inject: [ENV],
      useFactory: (env: Env) => new SmtpEmailTransport(env.SMTP_URL, env.EMAIL_FROM),
    },
    {
      provide: SessionStore,
      inject: [ENV],
      useFactory: (env: Env) => new RedisSessionStore(new Redis(env.REDIS_URL, { lazyConnect: false })),
    },
    { provide: APP_GUARD, useClass: SessionGuard },
    PrismaService,
    CryptoService,
    EmailService,
    SessionService,
    UsersService,
    AuditService,
    OtpService,
    AuthService,
    SetupService,
    InvitesService,
  ],
})
export class AppModule {}
