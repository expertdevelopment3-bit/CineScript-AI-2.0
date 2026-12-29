import { Body, Controller, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalGateType } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import type { RequestWithUser } from '../auth/auth.guard';
import { ApprovalsService } from './approvals.service';

export class ApproveRevisionDto {
  @IsEnum(ApprovalGateType)
  entityType!: ApprovalGateType;

  @IsString()
  entityId!: string;

  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  renderId?: string;

  @IsOptional()
  @IsString()
  videoSha256?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

@ApiTags('Approvals')
@ApiBearerAuth()
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Post()
  approve(@Body() dto: ApproveRevisionDto, @Req() req: RequestWithUser) {
    return this.approvalsService.approveRevision({
      ...dto,
      approvedBy: req.user?.email ?? 'Owner',
    });
  }
}
