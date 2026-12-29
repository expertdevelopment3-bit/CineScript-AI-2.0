import { JobStatus, RenderKind } from '@prisma/client';
import { PipelineOrchestratorService } from '../generation/pipeline-orchestrator.service';

describe('PipelineOrchestratorService (One-Click Automated Pipeline)', () => {
  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://postgres:admin@localhost:5432/cinescript_ai';
    process.env.APP_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SESSION_SECRET = 'test-pipeline-session-secret-12345';
    process.env.ALLOW_PAID_APIS = 'false';
  });

  it('executes all pipeline stages automatically with local ANIMATIC fallback when paid AI motion is disabled', async () => {
    const jobRecord = {
      id: 'job-pipe-1',
      status: JobStatus.RUNNING,
      checkpointJson: {},
      payloadJson: {
        isPipeline: true,
        projectId: 'proj-1',
        storyId: 'story-1',
        topic: 'A clockmaker in Lahore',
        outputLanguage: 'Urdu',
        durationSeconds: 60,
        artStyle: 'Painterly Cinematic Animation',
        narrativeMode: 'multi_character_dialogue',
        renderMode: RenderKind.ANIMATIC,
      },
    };

    const mockPrisma: any = {
      generationJob: {
        findUnique: jest.fn().mockResolvedValue(jobRecord),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          if (data.checkpointJson) jobRecord.checkpointJson = data.checkpointJson;
          return jobRecord;
        }),
      },
      jobEvent: { create: jest.fn().mockResolvedValue({}) },
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj-1',
          outputLanguage: 'Urdu',
          durationSeconds: 60,
          artStyle: 'Painterly Cinematic Animation',
          narrativeMode: 'multi_character_dialogue',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      story: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'story-1',
          revision: 1,
          rawContent: 'A clockmaker',
          creativeInstructions: '',
        }),
      },
      storyRevision: {
        findFirst: jest.fn().mockResolvedValue({
          revision: 1,
          snapshotJson: { scriptInputHash: 'different-hash' },
        }),
        create: jest.fn().mockResolvedValue({}),
      },
      scene: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sc-1',
            index: 1,
            primaryImageId: null,
            primaryMotionId: null,
            shots: [{ id: 'sh-1' }],
            dialogueLines: [
              { id: 'dl-1', audioReady: false, audioAssetId: null },
            ],
          },
        ]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      shot: { update: jest.fn().mockResolvedValue({}) },
      character: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([
          { id: 'ch-1', name: 'Ahmed', species: 'HUMAN', appearance: 'boy in blue shalwar kameez' },
        ]),
      },
      providerConfiguration: {
        findUnique: jest.fn().mockResolvedValue({ enabled: false, isPaid: true }),
      },
      mediaAsset: { findUnique: jest.fn().mockResolvedValue(null) },
    };

    const mockStoryEngine: any = {
      generateStructuredScenes: jest.fn().mockResolvedValue({ sceneCount: 1, inputTokens: 10, outputTokens: 20 }),
    };
    const mockVoiceEngine: any = {
      generateDialogueAudio: jest.fn().mockResolvedValue({
        mediaAssetId: 'aud-1',
        durationSeconds: 3.2,
        cached: false,
      }),
    };
    const mockVisualEngine: any = {
      generateCharacterReferenceSheet: jest.fn().mockResolvedValue({ mediaAssetId: 'cref-1', cached: false }),
      generateSceneImage: jest.fn().mockResolvedValue({ mediaAssetId: 'img-1', cached: false }),
    };
    const mockRigAnimation: any = {
      renderAnimatedSceneClip: jest.fn().mockResolvedValue({ mediaAssetId: 'mot-1' }),
    };
    const mockRenderer: any = {
      renderProjectOrChapter: jest.fn().mockResolvedValue({
        renderId: 'ren-1',
        mediaAssetId: 'vid-1',
        sha256: 'abc123def456',
        durationSec: 60.0,
        resolution: '720x1280',
      }),
    };
    const mockLocalStorage: any = { exists: jest.fn().mockResolvedValue(false) };

    const orchestrator = new PipelineOrchestratorService(
      mockPrisma,
      mockStoryEngine,
      mockVoiceEngine,
      mockVisualEngine,
      mockRigAnimation,
      mockRenderer,
      mockLocalStorage
    );

    const result = await orchestrator.runQuickShortPipeline('job-pipe-1');

    expect(mockVisualEngine.generateCharacterReferenceSheet).toHaveBeenCalled();
    expect(mockVisualEngine.generateSceneImage).toHaveBeenCalledWith('sc-1', { backgroundOnly: false });
    expect(mockVoiceEngine.generateDialogueAudio).toHaveBeenCalledWith('dl-1');
    expect(mockRenderer.renderProjectOrChapter).toHaveBeenCalledWith({
      projectId: 'proj-1',
      renderMode: RenderKind.ANIMATIC,
    });
    expect(result.renderMode).toBe(RenderKind.ANIMATIC);
    expect(result.completedStages).toContain('SCENE_IMAGE_GENERATION');
    expect(result.mediaAssetId).toBe('vid-1');
    expect(result.sha256).toBe('abc123def456');
  });

  it('rejects AI_MOTION with MOTION_PROVIDER_UNAVAILABLE instead of silently falling back to slideshow', async () => {
    const { MotionProviderRegistry } = await import('../generation/providers/motion-provider.registry');
    const mockComfy: any = { isAvailable: jest.fn().mockResolvedValue(false) };
    const mockRemote: any = { isAvailable: jest.fn().mockResolvedValue(false) };
    const mockAudit: any = {
      runAudit: jest.fn().mockResolvedValue({
        summary: 'No NVIDIA CUDA GPU detected.',
      }),
    };
    const registry = new MotionProviderRegistry(mockComfy, mockAudit, mockRemote);
    await expect(registry.assertMotionModeSupported(RenderKind.AI_MOTION)).rejects.toMatchObject({
      response: { code: 'MOTION_PROVIDER_UNAVAILABLE' },
    });
  });
});
