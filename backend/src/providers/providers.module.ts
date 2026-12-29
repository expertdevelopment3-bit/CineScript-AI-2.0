import { Module } from '@nestjs/common';
import { HardwareAuditService } from './hardware-audit.service';
import { ProvidersController } from './providers.controller';
import { ProvidersService } from './providers.service';

@Module({
  controllers: [ProvidersController],
  providers: [ProvidersService, HardwareAuditService],
  exports: [ProvidersService, HardwareAuditService],
})
export class ProvidersModule {}
