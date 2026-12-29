import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ProjectFormat, ProjectStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { ProjectsService } from './projects.service';

export class CreateProjectDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsEnum(ProjectFormat)
  format?: ProjectFormat;

  @IsOptional()
  @IsString()
  outputLanguage?: string;

  @IsOptional()
  @IsString()
  artStyle?: string;

  @IsOptional()
  @IsString()
  narrativeMode?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  durationSeconds?: number;

  @IsOptional()
  @IsString()
  channelId?: string;
}

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;

  @IsOptional()
  @IsString()
  outputLanguage?: string;

  @IsOptional()
  @IsString()
  artStyle?: string;

  @IsOptional()
  @IsString()
  channelId?: string | null;
}

@ApiTags('Projects')
@ApiBearerAuth()
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  list() {
    return this.projectsService.listProjects();
  }

  @Post()
  create(@Body() dto: CreateProjectDto) {
    return this.projectsService.createProject(dto);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.projectsService.getProject(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projectsService.updateProject(id, dto);
  }
}
