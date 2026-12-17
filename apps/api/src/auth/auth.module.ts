import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountSecurityController } from './account-security.controller.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionGuard } from './guards.js';
import { OtpService } from './otp.service.js';
import { SetupController } from './setup.controller.js';
import { SetupTokenService } from './setup-token.service.js';
import { SetupService } from './setup.service.js';

/** Login, email OTP, invite/reset setup links, and the global default-deny session guard. */
@Module({
  controllers: [AccountSecurityController, AuthController, SetupController],
  providers: [AuthService, SetupService, OtpService, SetupTokenService, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [SetupTokenService],
})
export class AuthModule {}
