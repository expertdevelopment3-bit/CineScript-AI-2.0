import { Global, Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module';
import { RenderingModule } from '../rendering/rendering.module';
import { LipSyncService } from './lip-sync.service';
import { PipelineOrchestratorService } from './pipeline-orchestrator.service';
import { ComfyUiProvider } from './providers/comfyui.provider';
import { MotionProviderRegistry } from './providers/motion-provider.registry';
import { PollinationsImageProvider } from './providers/pollinations-image.provider';
import { RemoteGpuMotionProvider } from './providers/remote-gpu-motion.provider';
import { QualityValidationService } from './quality-validation.service';
import { RigAnimationService } from './rig-animation.service';
import { SoundDesignService } from './sound-design.service';
import { StoryEngineService } from './story-engine.service';
import { VisualEngineService } from './visual-engine.service';
import { VoiceEngineService } from './voice-engine.service';

@Global()
@Module({
  imports: [ProvidersModule, RenderingModule],
  providers: [
    PollinationsImageProvider,
    ComfyUiProvider,
    RemoteGpuMotionProvider,
    MotionProviderRegistry,
    SoundDesignService,
    QualityValidationService,
    StoryEngineService,
    VoiceEngineService,
    VisualEngineService,
    LipSyncService,
    RigAnimationService,
    PipelineOrchestratorService,
  ],
  exports: [
    PollinationsImageProvider,
    ComfyUiProvider,
    RemoteGpuMotionProvider,
    MotionProviderRegistry,
    SoundDesignService,
    QualityValidationService,
    StoryEngineService,
    VoiceEngineService,
    VisualEngineService,
    LipSyncService,
    RigAnimationService,
    PipelineOrchestratorService,
  ],
})
export class GenerationModule {}
