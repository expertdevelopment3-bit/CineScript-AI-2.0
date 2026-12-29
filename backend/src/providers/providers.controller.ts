import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, Min } from 'class-validator';
import { HardwareAuditService } from './hardware-audit.service';
import { ProvidersService } from './providers.service';

export class UpdateProviderDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  modelId?: string;

  @IsOptional()
  @IsInt()
  @Min(1000)
  timeoutMs?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  concurrencyLimit?: number;

  @IsOptional()
  @IsObject()
  secrets?: Record<string, string>;
}

@ApiTags('Providers')
@ApiBearerAuth()
@Controller('providers')
export class ProvidersController {
  constructor(
    private readonly providersService: ProvidersService,
    private readonly hardwareAudit: HardwareAuditService
  ) {}

  @Get('hardware-audit')
  getHardwareAudit(@Query('refresh') refresh?: string) {
    return this.hardwareAudit.runAudit(refresh === 'true');
  }

  @Get()
  listProviders() {
    return this.providersService.listProviders();
  }

  @Get('health')
  getHealth() {
    return this.providersService.getHealthSummary();
  }

  @Patch(':id')
  updateProvider(@Param('id') id: string, @Body() dto: UpdateProviderDto) {
    return this.providersService.updateProvider(id, dto);
  }

  @Post(':id/test')
  testProvider(@Param('id') id: string) {
    return this.providersService.testProvider(id);
  }
}
