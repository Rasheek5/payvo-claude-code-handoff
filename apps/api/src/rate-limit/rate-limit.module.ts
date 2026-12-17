import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard, RateLimitService } from './rate-limit.js';

/** Registers the global rate-limit guard; RateLimitService is shared (the merchant API key guard). */
@Global()
@Module({ providers: [RateLimitService, { provide: APP_GUARD, useClass: RateLimitGuard }], exports: [RateLimitService] })
export class RateLimitModule {}
