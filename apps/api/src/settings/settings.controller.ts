import { Body, Controller, Get, Put } from '@nestjs/common';
import { maintenanceSettingsSchema, notificationSettingsSchema, type NotificationSettings } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, RequireSession, RequireStepUp, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PlatformSettings } from './platform-settings.service.js';

@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly settings: PlatformSettings) {}

  /** Every staff member: the panel shows a banner while payments are paused. */
  @RequireSession('admin')
  @Get('status')
  status() {
    return this.settings.maintenance();
  }

  @RequirePermission('settings', 'view')
  @Get()
  view() {
    return this.settings.view();
  }

  /** Pausing payments affects every merchant: a fresh code first. */
  @RequirePermission('settings', 'edit')
  @RequireStepUp()
  @Put('maintenance')
  maintenance(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(maintenanceSettingsSchema)) body: z.output<typeof maintenanceSettingsSchema>, @Meta() meta: RequestMeta) {
    return this.settings.setMaintenance(actorFor(auth.user), body, meta);
  }

  @RequirePermission('settings', 'edit')
  @Put('notifications')
  notifications(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(notificationSettingsSchema)) body: NotificationSettings, @Meta() meta: RequestMeta) {
    return this.settings.setNotifications(actorFor(auth.user), body, meta);
  }
}
