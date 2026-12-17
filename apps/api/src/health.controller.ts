import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/guards.js';
import { SkipRateLimit } from './rate-limit/rate-limit.js';

@Public()
@SkipRateLimit()
@Controller('health')
export class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}
