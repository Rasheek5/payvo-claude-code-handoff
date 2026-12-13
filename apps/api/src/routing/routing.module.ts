import { Module } from '@nestjs/common';
import { PaymentMethodsService } from './payment-methods.service.js';
import { PaymentMethodsController, RoutingController } from './routing.controller.js';
import { RoutingService } from './routing.service.js';

/** Mapper (routing rules) and Pay Methods. RoutingService is exported for the payments core. */
@Module({
  controllers: [RoutingController, PaymentMethodsController],
  providers: [RoutingService, PaymentMethodsService],
  exports: [RoutingService],
})
export class RoutingModule {}
