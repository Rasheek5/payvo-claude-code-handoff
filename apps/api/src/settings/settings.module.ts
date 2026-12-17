import { Global, Module } from '@nestjs/common';
import { OpsNotifier } from './ops-notifier.js';
import { PlatformSettings } from './platform-settings.service.js';
import { SettingsController } from './settings.controller.js';

/** Admin → Settings. Global: payment entry points check maintenance mode; health checks notify. */
@Global()
@Module({ controllers: [SettingsController], providers: [PlatformSettings, OpsNotifier], exports: [PlatformSettings, OpsNotifier] })
export class SettingsModule {}
