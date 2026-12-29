import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JobStatus } from '@prisma/client';
import { JobsService } from './jobs.service';

@ApiTags('Jobs')
@ApiBearerAuth()
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Get()
  list(@Query('status') status?: JobStatus) {
    return this.jobsService.listJobs(status);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.jobsService.getJob(id);
  }

  @Get(':id/events')
  getEvents(@Param('id') id: string) {
    return this.jobsService.getJobEvents(id);
  }

  @Post(':id/retry')
  retry(@Param('id') id: string) {
    return this.jobsService.retryJob(id);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string) {
    return this.jobsService.cancelJob(id);
  }

  @Post(':id/resume')
  resume(@Param('id') id: string) {
    return this.jobsService.resumeJob(id);
  }
}
