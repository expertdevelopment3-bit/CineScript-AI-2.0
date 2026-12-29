import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SpeciesType } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import type { RequestWithUser } from '../auth/auth.guard';
import { VoiceEngineService } from '../generation/voice-engine.service';
import { CharactersService } from './characters.service';

export class CreateCharacterDto {
  @IsOptional()
  @IsString()
  storyId?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsEnum(SpeciesType)
  species?: SpeciesType;

  @IsOptional()
  @IsString()
  ageGroup?: string;

  @IsString()
  appearance!: string;

  @IsOptional()
  @IsString()
  personality?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateCharacterDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  appearance?: string;

  @IsOptional()
  @IsString()
  personality?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  consistencyLocked?: boolean;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  voiceProfileId?: string | null;
}

@ApiTags('Characters')
@ApiBearerAuth()
@Controller('characters')
export class CharactersController {
  constructor(
    private readonly charactersService: CharactersService,
    private readonly voiceEngine: VoiceEngineService
  ) {}

  @Get()
  list(@Query('storyId') storyId?: string) {
    return this.charactersService.listCharacters(storyId);
  }

  @Post()
  create(@Body() dto: CreateCharacterDto) {
    return this.charactersService.createCharacter(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCharacterDto) {
    return this.charactersService.updateCharacter(id, dto);
  }

  @Post(':id/generate-reference')
  @HttpCode(HttpStatus.ACCEPTED)
  generateReference(@Param('id') id: string) {
    return this.charactersService.enqueueReferenceGeneration(id);
  }

  @Post(':id/preview-voice')
  previewVoice(
    @Param('id') id: string,
    @Body() body: { text?: string; language?: string }
  ) {
    return this.voiceEngine.previewCharacterVoice({
      characterId: id,
      text: body.text,
      language: body.language,
    });
  }

  @Post(':id/approve')
  approve(@Param('id') id: string, @Body() body: { notes?: string }, @Req() req: RequestWithUser) {
    return this.charactersService.approveCharacter(id, req.user?.email ?? 'Owner', body.notes);
  }
}
