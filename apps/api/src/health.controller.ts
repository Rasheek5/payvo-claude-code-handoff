import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/guards.js';

@Public()
@Controller('health')
export class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}
