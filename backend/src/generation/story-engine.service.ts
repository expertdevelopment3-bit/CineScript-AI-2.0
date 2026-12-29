import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { ProvidersService } from '../providers/providers.service';

const StoryBibleSchema = z.object({
  title: z.string().min(1),
  synopsis: z.string().min(1),
  genre: z.string().min(1),
  theme: z.string().min(1),
  targetAudience: z.string().min(1),
  worldRules: z.array(z.string()).default([]),
  characters: z.array(
    z.object({
      name: z.string(),
      species: z.enum(['HUMAN', 'ANIMAL', 'FANTASY', 'ROBOT', 'MYTHICAL', 'OTHER']).default('HUMAN'),
      ageGroup: z.string().default('Adult'),
      appearance: z.string(),
      personality: z.string().default(''),
      speaking: z.boolean().default(true),
    })
  ),
  locations: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      lighting: z.string().default('Natural'),
    })
  ),
  chapterOutlines: z.array(
    z.object({
      number: z.number().int().positive(),
      title: z.string(),
      summary: z.string(),
      sceneCount: z.number().int().positive().default(4),
    })
  ),
});

const ShotDirectorSchema = z.object({
  shotId: z.string().default('SH1'),
  shotType: z
    .enum([
      'establishing',
      'wide',
      'medium',
      'close_up',
      'reaction',
      'over_the_shoulder',
      'object_close_up',
      'emotional_ending',
    ])
    .default('medium'),
  durationSeconds: z.number().positive().default(5),
  characters: z.array(z.string()).default([]),
  requiredAnimals: z.array(z.string()).default([]),
  requiredObjects: z.array(z.string()).default([]),
  characterAppearance: z.string().default(''),
  characterEmotions: z.record(z.string()).or(z.string()).default({}),
  characterPositions: z.record(z.string()).or(z.string()).default({}),
  startPose: z.string().default(''),
  endPose: z.string().default(''),
  environment: z.string().default(''),
  props: z.array(z.string()).default([]),
  characterActions: z.string().default(''),
  cameraAngle: z.string().default('eye-level'),
  cameraMovement: z.string().default('slow_push_in'),
  lighting: z.string().default('warm natural sunlight'),
  soundEffects: z.array(z.string()).default([]),
  narration: z.string().default(''),
  imagePrompt: z.string().default(''),
  videoPrompt: z.string().default(''),
  continuityRequirements: z.string().default(''),
});

const StructuredScriptSchema = z.object({
  scenes: z.array(
    z.object({
      index: z.number().int().positive(),
      title: z.string(),
      objective: z.string().default(''),
      durationSeconds: z.number().positive(),
      environment: z.string(),
      environmentType: z
        .enum([
          'sunny_garden',
          'village_street',
          'forest',
          'house_interior',
          'school',
          'mountain',
          'moon_surface',
          'other',
        ])
        .default('other'),
      timeOfDay: z.enum(['day', 'sunset', 'night']).default('day'),
      weather: z.enum(['clear', 'rain', 'wind', 'snow', 'space']).default('clear'),
      lighting: z.string().default('warm sunlight'),
      imagePrompt: z.string(),
      motionPrompt: z.string(),
      cameraMovement: z.string().default('slow_push_in'),
      visibleCharacters: z.array(z.string()).default([]),
      entities: z
        .array(
          z.object({
            name: z.string(),
            species: z
              .enum(['HUMAN', 'BIRD', 'ANIMAL', 'ROBOT', 'FANTASY', 'OTHER'])
              .default('HUMAN'),
            appearance: z.string().default(''),
            action: z.string().default('idle'),
            position: z.string().default('center'),
            startPosition: z.string().optional(),
            endPosition: z.string().optional(),
            startTimeSec: z.number().nonnegative().optional(),
            endTimeSec: z.number().nonnegative().optional(),
            targetObject: z.string().optional(),
            expression: z.string().default('neutral'),
          })
        )
        .default([]),
      props: z.array(z.string()).default([]),
      actions: z.array(z.string()).default([]),
      soundEffects: z.array(z.string()).default([]),
      narration: z.string().default(''),
      shots: z.array(ShotDirectorSchema).default([]),
      dialogueLines: z.array(
        z.object({
          speakerName: z.string(),
          displayText: z.string(),
          ttsText: z.string(),
          emotion: z.string().default('neutral'),
          language: z.string().default('en'),
          pauseDurationSec: z.number().default(0.35),
        })
      ),
      subtitleText: z.string().default(''),
    })
  ),
});

@Injectable()
export class StoryEngineService {
  private readonly logger = new Logger(StoryEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: ProvidersService
  ) {}

  private async getGeminiClient(): Promise<{ client: GoogleGenAI; model: string }> {
    const env = getEnv();
    const apiKey = await this.providers.getProviderApiKey('gemini_story', env.GEMINI_API_KEY);
    if (!apiKey) {
      throw new DomainException(
        {
          code: 'STORY_PROVIDER_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY is not configured for story generation.',
          retryable: false,
          stage: 'STORY_ANALYSIS',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }
    return {
      client: new GoogleGenAI({ apiKey }),
      model: env.GEMINI_STORY_MODEL,
    };
  }

  async analyzeAndBuildBible(storyId: string): Promise<{
    inputTokens: number;
    outputTokens: number;
  }> {
    const story = await this.prisma.story.findUnique({ where: { id: storyId } });
    if (!story) {
      throw new DomainException(
        { code: 'STORY_NOT_FOUND', message: 'Story not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const { client, model } = await this.getGeminiClient();

    const prompt = [
      `You are a senior story architect. Analyze the following story input and return ONLY valid JSON matching the schema.`,
      `RULES:`,
      `- Output language for dialogue/synopsis: "${story.outputLanguage}". Source language must NOT override the selected output language.`,
      `- Never turn creative or camera instructions into spoken dialogue.`,
      `- Do not arbitrarily alter the core plot or ending.`,
      `- Story content:\n${story.rawContent}`,
      story.creativeInstructions ? `- Creative instructions: ${story.creativeInstructions}` : '',
      story.visualStyle ? `- Visual style: ${story.visualStyle}` : '',
      story.productionInstructions ? `- Production instructions: ${story.productionInstructions}` : '',
      `JSON schema keys: title, synopsis, genre, theme, targetAudience, worldRules (string[]), characters ([{name, species, ageGroup, appearance, personality, speaking}]), locations ([{name, description, lighting}]), chapterOutlines ([{number, title, summary, sceneCount}]).`,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const rawText = response.text ?? '{}';
    const parsed = StoryBibleSchema.parse(JSON.parse(rawText));

    await this.prisma.storyBible.upsert({
      where: { storyId: story.id },
      create: {
        storyId: story.id,
        title: parsed.title,
        synopsis: parsed.synopsis,
        genre: parsed.genre,
        theme: parsed.theme,
        targetAudience: parsed.targetAudience,
        worldRulesJson: parsed.worldRules as Prisma.InputJsonValue,
        chapterOutlinesJson: parsed.chapterOutlines as Prisma.InputJsonValue,
        continuityNotes: parsed.worldRules.join(' | '),
      },
      update: {
        title: parsed.title,
        synopsis: parsed.synopsis,
        genre: parsed.genre,
        theme: parsed.theme,
        targetAudience: parsed.targetAudience,
        worldRulesJson: parsed.worldRules as Prisma.InputJsonValue,
        chapterOutlinesJson: parsed.chapterOutlines as Prisma.InputJsonValue,
        continuityNotes: parsed.worldRules.join(' | '),
        revision: { increment: 1 },
      },
    });

    for (const ch of parsed.characters) {
      const existingChar = await this.prisma.character.findFirst({
        where: { storyId: story.id, name: ch.name },
      });
      if (!existingChar) {
        await this.prisma.character.create({
          data: {
            storyId: story.id,
            name: ch.name,
            species: ch.species,
            ageGroup: ch.ageGroup,
            appearance: ch.appearance,
            personality: ch.personality,
            language: story.outputLanguage,
            seedTag: `seed-${ch.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}-${Math.floor(10000 + Math.random() * 89999)}`,
          },
        });
      }
    }

    for (const loc of parsed.locations) {
      const existingLoc = await this.prisma.location.findFirst({
        where: { storyId: story.id, name: loc.name },
      });
      if (!existingLoc) {
        await this.prisma.location.create({
          data: {
            storyId: story.id,
            name: loc.name,
            description: loc.description,
            lighting: loc.lighting,
          },
        });
      }
    }

    const usage = response.usageMetadata;
    return {
      inputTokens: usage?.promptTokenCount ?? 0,
      outputTokens: usage?.candidatesTokenCount ?? 0,
    };
  }

  async generateStructuredScenes(params: {
    projectId: string;
    storyId: string;
    chapterId?: string;
    topic: string;
    outputLanguage: string;
    durationSeconds: number;
    artStyle: string;
    narrativeMode: string;
    scriptText?: string;
  }): Promise<{ sceneCount: number; inputTokens: number; outputTokens: number }> {
    const { client, model } = await this.getGeminiClient();
    const targetScenes = params.durationSeconds <= 60 ? 6 : params.durationSeconds <= 90 ? 7 : 8;
    const isUrdu = params.outputLanguage.toLowerCase().includes('urdu');

    const prompt = [
      `You are an AI Screenplay Director and Anime/Animation Director. Generate a structured ${targetScenes}-scene cinematic screenplay in JSON.`,
      `RULES:`,
      `- Output language for all dialogueLines (displayText and ttsText), narration, and subtitleText MUST be: ${params.outputLanguage}.`,
      isUrdu
        ? `- For Urdu, use authentic Urdu Nastaliq/Arabic script (اردو). NEVER use Devanagari script.`
        : '',
      `- Total target duration: ~${params.durationSeconds} seconds (~${Math.round(params.durationSeconds / targetScenes)}s per scene).`,
      `- Selected Visual Style: "${params.artStyle}". Maintain 100% visual style consistency across every shot and imagePrompt. Never mix photorealistic photos with flat cartoons.`,
      `- Narrative mode: ${params.narrativeMode}.`,
      `- Each scene MUST include 2 to 3 cinematic shots in "shots" (12-16 shots total for a 60s story, varying shotType: establishing, wide, medium, close_up, reaction, over_the_shoulder, object_close_up, emotional_ending — never repetitive portraits).`,
      `- Every shot MUST include: shotId, shotType, durationSeconds, characters, requiredAnimals, requiredObjects, characterAppearance, characterEmotions, characterPositions, startPose, endPose, environment, props, characterActions, cameraAngle, cameraMovement, lighting, soundEffects, narration, imagePrompt (ACTION-FIRST English prompt describing the exact visible action, animals, and objects together in frame, e.g. "Medium shot of Ahmed kneeling beside a clay water bowl while a brown and white bird drinks from it"), videoPrompt (detailed motion prompt from startPose to endPose), and continuityRequirements.`,
      `- For EACH scene, also populate:`,
      `  - environmentType: one of "sunny_garden", "village_street", "forest", "house_interior", "school", "mountain", "moon_surface", "other"`,
      `  - timeOfDay: "day", "sunset", or "night"`,
      `  - weather: "clear", "rain", "wind", "snow", or "space"`,
      `  - entities: array of ONLY the characters/animals/robots actually present in this scene: [{ "name": "...", "species": "HUMAN|BIRD|ANIMAL|ROBOT|FANTASY|OTHER", "appearance": "exact consistent clothing, hair, eye color, age", "action": "...", "position": "left|center|right|sky", "expression": "..." }]`,
      `  - props: array of exact objects visible in this scene`,
      `  - soundEffects: array of scene-level ambient & SFX cues (e.g. ["birds_chirping", "water_pouring", "soft_piano_warm"])`,
      `  - dialogueLines: separate spoken lines for Narrator (speakerName: "Narrator") and speaking characters (e.g. "Ahmed"). NEVER put camera/lighting/imagePrompt instructions into dialogueLines or ttsText.`,
      params.scriptText ? `- User script/draft:\n${params.scriptText}` : `- Topic: ${params.topic}`,
      `Return ONLY valid JSON matching: { "scenes": [{ "index": 1, "title": "...", "objective": "...", "durationSeconds": 10, "environment": "...", "environmentType": "sunny_garden", "timeOfDay": "day", "weather": "clear", "lighting": "warm sunlight", "imagePrompt": "...", "motionPrompt": "...", "cameraMovement": "slow_push_in", "visibleCharacters": ["..."], "entities": [...], "props": [...], "actions": [...], "soundEffects": ["birds_chirping"], "narration": "...", "shots": [{ "shotId": "S1-SH1", "shotType": "wide", "durationSeconds": 5, "characters": [...], "characterAppearance": "...", "characterEmotions": {...}, "characterPositions": {...}, "environment": "...", "props": [...], "characterActions": "...", "cameraAngle": "eye-level", "cameraMovement": "slow_push_in", "lighting": "...", "soundEffects": [...], "narration": "...", "imagePrompt": "...", "videoPrompt": "...", "continuityRequirements": "..." }], "dialogueLines": [{ "speakerName": "Narrator", "displayText": "...", "ttsText": "...", "emotion": "warm", "language": "${isUrdu ? 'ur' : 'en'}", "pauseDurationSec": 0.35 }], "subtitleText": "..." }] }`,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    let rawJsonText = (response.text ?? '{}').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJsonText);
    } catch {
      const repairResp = await client.models.generateContent({
        model,
        contents: `Fix the following malformed JSON so it is 100% valid RFC 8259 JSON. Return ONLY valid JSON:\n${rawJsonText}`,
        config: { responseMimeType: 'application/json' },
      });
      rawJsonText = (repairResp.text ?? '{}').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      parsedJson = JSON.parse(rawJsonText);
    }

    const parsed = StructuredScriptSchema.parse(parsedJson);

    for (const sc of parsed.scenes) {
      // Upsert story characters from structured scene entities so species & appearance stay up to date
      const entityIds: string[] = [];
      for (const ent of sc.entities) {
        const nextAppearance = ent.appearance || `${ent.name} in ${params.artStyle}`;
        let char = await this.prisma.character.findFirst({
          where: { storyId: params.storyId, name: ent.name },
        });
        if (!char) {
          char = await this.prisma.character.create({
            data: {
              storyId: params.storyId,
              name: ent.name,
              species: ent.species as any,
              appearance: nextAppearance,
              colorPalette: ent.appearance || '',
              language: params.outputLanguage,
              seedTag: `seed-${ent.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}-${Math.floor(10000 + Math.random() * 89999)}`,
            },
          });
        } else if (
          char.species !== ent.species ||
          (ent.appearance && char.appearance !== ent.appearance)
        ) {
          char = await this.prisma.character.update({
            where: { id: char.id },
            data: {
              species: ent.species as any,
              appearance: nextAppearance,
              colorPalette: ent.appearance || char.colorPalette,
            },
          });
        }
        entityIds.push(char.id);
      }

      const isRtl = /[\u0600-\u06FF]/.test(sc.subtitleText || sc.dialogueLines[0]?.displayText || '');
      const createdScene = await this.prisma.scene.create({
        data: {
          projectId: params.projectId,
          chapterId: params.chapterId ?? null,
          index: sc.index,
          title: sc.title,
          objective: sc.objective,
          durationSeconds: sc.durationSeconds,
          backgroundPrompt: sc.environment,
          imagePrompt: sc.imagePrompt,
          motionPrompt: sc.motionPrompt,
          cameraMovement: sc.cameraMovement,
          soundEffectsJson: sc.soundEffects as Prisma.InputJsonValue,
          narration: sc.narration,
          narrationIsRtl: isRtl,
          subtitleText: sc.subtitleText || sc.dialogueLines.map((d) => d.displayText).join(' '),
          subtitleIsRtl: isRtl,
          visibleCharIdsJson: entityIds as Prisma.InputJsonValue,
          imageStatus: 'pending',
          motionStatus: 'animatic_only',
        },
      });

      const shotsToCreate =
        sc.shots.length > 0
          ? sc.shots
          : [
              {
                shotId: `S${sc.index}-SH1`,
                shotType: 'medium' as const,
                durationSeconds: sc.durationSeconds,
                characters: sc.visibleCharacters,
                characterAppearance: sc.entities.map((e) => `${e.name}: ${e.appearance}`).join('; '),
                characterEmotions: {},
                characterPositions: {},
                environment: sc.environment,
                props: sc.props,
                characterActions: sc.actions.join(', '),
                cameraAngle: 'eye-level',
                cameraMovement: sc.cameraMovement,
                lighting: sc.lighting,
                soundEffects: sc.soundEffects,
                narration: sc.narration,
                imagePrompt: sc.imagePrompt,
                videoPrompt: sc.motionPrompt,
                continuityRequirements: '',
              },
            ];

      for (let shIdx = 0; shIdx < shotsToCreate.length; shIdx++) {
        const sh = shotsToCreate[shIdx];
        await this.prisma.shot.create({
          data: {
            sceneId: createdScene.id,
            index: shIdx + 1,
            shotType: sh.shotType,
            visibleCharIdsJson: entityIds as Prisma.InputJsonValue,
            environment: JSON.stringify({
              shotId: sh.shotId,
              description: sh.environment || sc.environment,
              environmentType: sc.environmentType,
              timeOfDay: sc.timeOfDay,
              weather: sc.weather,
              entities: sc.entities,
              characterAppearance: sh.characterAppearance,
              characterPositions: sh.characterPositions,
              continuityRequirements: sh.continuityRequirements,
            }),
            actions: sh.characterActions || sc.actions.join(', '),
            facialExpressions:
              typeof sh.characterEmotions === 'string'
                ? sh.characterEmotions
                : JSON.stringify(sh.characterEmotions),
            cameraFraming: sh.cameraAngle || sh.shotType,
            lighting: sh.lighting || sc.lighting,
            propsJson: (sh.props.length > 0 ? sh.props : sc.props) as Prisma.InputJsonValue,
            soundEffectsJson: (
              sh.soundEffects.length > 0 ? sh.soundEffects : sc.soundEffects
            ) as Prisma.InputJsonValue,
            visualPrompt: sh.imagePrompt || sc.imagePrompt,
            motionPrompt: sh.videoPrompt || sc.motionPrompt,
            cameraMovement: sh.cameraMovement || sc.cameraMovement,
            durationSeconds: sh.durationSeconds,
          },
        });
      }

      let lineIdx = 1;
      for (const dl of sc.dialogueLines) {
        let speaker = await this.prisma.character.findFirst({
          where: { storyId: params.storyId, name: dl.speakerName },
        });
        if (!speaker) {
          speaker = await this.prisma.character.create({
            data: {
              storyId: params.storyId,
              name: dl.speakerName,
              appearance: `${dl.speakerName} in ${params.artStyle}`,
              language: params.outputLanguage,
              seedTag: `seed-${dl.speakerName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}-${Math.floor(10000 + Math.random() * 89999)}`,
            },
          });
        }

        await this.prisma.dialogueLine.create({
          data: {
            sceneId: createdScene.id,
            speakerId: speaker.id,
            index: lineIdx++,
            displayText: dl.displayText,
            ttsText: dl.ttsText,
            emotion: dl.emotion,
            language: dl.language,
            isRtl: /[\u0600-\u06FF]/.test(dl.displayText),
            pauseDurationSec: dl.pauseDurationSec,
            status: 'pending',
          },
        });
      }
    }

    const usage = response.usageMetadata;
    this.logger.log(`Generated ${parsed.scenes.length} structured scenes for project ${params.projectId}`);
    return {
      sceneCount: parsed.scenes.length,
      inputTokens: usage?.promptTokenCount ?? 0,
      outputTokens: usage?.candidatesTokenCount ?? 0,
    };
  }
}
