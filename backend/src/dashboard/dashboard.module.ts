import { Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [ProvidersModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
