import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, MinLength } from 'class-validator';
import type { RequestWithUser } from '../auth/auth.guard';
import { StoriesService } from './stories.service';

export class CreateStoryDto {
  @IsString()
  @MinLength(2)
  title!: string;

  @IsOptional()
  @IsString()
  genre?: string;

  @IsOptional()
  @IsString()
  outputLanguage?: string;

  @IsOptional()
  @IsString()
  sourceLanguage?: string;

  @IsString()
  @MinLength(10)
  rawContent!: string;

  @IsOptional()
  @IsString()
  creativeInstructions?: string;

  @IsOptional()
  @IsString()
  visualStyle?: string;

  @IsOptional()
  @IsString()
  productionInstructions?: string;

  @IsOptional()
  @IsInt()
  targetDurationSec?: number;

  @IsOptional()
  @IsString()
  channelId?: string;
}

export class CreateQuickShortDto {
  @IsString()
  @MinLength(6)
  topic!: string;

  @IsString()
  outputLanguage!: string;

  @IsInt()
  @IsIn([60, 90, 120])
  durationSeconds!: 60 | 90 | 120;

  @IsString()
  artStyle!: string;

  @IsIn(['narration', 'multi_character_dialogue'])
  narrativeMode!: 'narration' | 'multi_character_dialogue';

  @IsOptional()
  @IsString()
  channelId?: string;

  @IsOptional()
  @IsString()
  scriptText?: string;

  @IsOptional()
  @IsIn(['ANIMATIC', 'AI_MOTION', 'RIG_ANIMATION'])
  renderMode?: 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION';

  @IsOptional()
  characterIds?: string[];
}

@ApiTags('Stories')
@ApiBearerAuth()
@Controller('stories')
export class StoriesController {
  constructor(private readonly storiesService: StoriesService) {}

  @Get()
  list() {
    return this.storiesService.listStories();
  }

  @Post()
  create(@Body() dto: CreateStoryDto) {
    return this.storiesService.createStory(dto);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.storiesService.getStory(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: Partial<CreateStoryDto>) {
    return this.storiesService.updateStory(id, body);
  }

  @Post(':id/analyze')
  @HttpCode(HttpStatus.ACCEPTED)
  analyze(@Param('id') id: string) {
    return this.storiesService.enqueueAnalyze(id);
  }

  @Post(':id/generate-outline')
  @HttpCode(HttpStatus.ACCEPTED)
  generateOutline(@Param('id') id: string) {
    return this.storiesService.enqueueOutline(id);
  }

  @Post(':id/approve')
  approve(@Param('id') id: string, @Body() body: { notes?: string }, @Req() req: RequestWithUser) {
    return this.storiesService.approveStory(id, req.user?.email ?? 'Owner', body.notes);
  }
}

@ApiTags('Quick Shorts')
@ApiBearerAuth()
@Controller('shorts')
export class ShortsController {
  constructor(private readonly storiesService: StoriesService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(@Body() dto: CreateQuickShortDto) {
    return this.storiesService.createQuickShort(dto);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.storiesService.getQuickShort(id);
  }

  @Post(':id/render')
  @HttpCode(HttpStatus.ACCEPTED)
  render(@Param('id') id: string, @Body() body: { renderMode?: 'ANIMATIC' | 'AI_MOTION' }) {
    return this.storiesService.enqueueQuickShortRender(id, body.renderMode ?? 'ANIMATIC');
  }

  @Post(':id/regenerate')
  @HttpCode(HttpStatus.ACCEPTED)
  regenerate(
    @Param('id') id: string,
    @Body() body: { renderMode?: 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION' }
  ) {
    return this.storiesService.regenerateQuickShortPipeline(
      id,
      body.renderMode ?? 'RIG_ANIMATION'
    );
  }
}
