import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { getEnv } from '../config/env.config';

const execFileAsync = promisify(execFile);

export interface HardwareAuditReport {
  auditedAt: string;
  platform: string;
  cpu: {
    model: string;
    cores: number;
  };
  ram: {
    totalGb: number;
    freeGb: number;
  };
  gpus: Array<{
    name: string;
    vramGb: number;
    isNvidiaCuda: boolean;
  }>;
  cuda: {
    available: boolean;
    deviceCount: number;
    nvidiaSmiPresent: boolean;
  };
  python: {
    available: boolean;
    version: string | null;
    pytorchInstalled: boolean;
    pytorchVersion: string | null;
  };
  tools: {
    ffmpegAvailable: boolean;
    ffmpegVersion: string | null;
    edgeTtsAvailable: boolean;
    comfyUiReachable: boolean;
    comfyUiUrl: string;
    museTalkAvailable: boolean;
    museTalkUrl: string;
  };
  capabilities: {
    localImageDiffusion: boolean;
    localVideoDiffusion: boolean;
    localNeuralLipSync: boolean;
    freeCloudStoryScreenplay: boolean;
    freeCloudImageKeyframes: boolean;
    freeTtsVoiceActing: boolean;
    ffmpegCompositionAndAudioMix: boolean;
    lightweightCanvasFallback: boolean;
  };
  supportedModels: string[];
  blockedModels: Array<{
    model: string;
    reason: string;
  }>;
  recommendedMode: 'AI_MOTION' | 'ANIMATIC' | 'RIG_ANIMATION';
  summary: string;
}

@Injectable()
export class HardwareAuditService {
  private readonly logger = new Logger(HardwareAuditService.name);
  private cachedReport: HardwareAuditReport | null = null;
  private cacheTimestamp = 0;

  async runAudit(forceRefresh = false): Promise<HardwareAuditReport> {
    if (!forceRefresh && this.cachedReport && Date.now() - this.cacheTimestamp < 60_000) {
      return this.cachedReport;
    }

    const env = getEnv();
    const cpus = os.cpus();
    const totalGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
    const freeGb = Number((os.freemem() / 1024 ** 3).toFixed(2));

    const gpus: HardwareAuditReport['gpus'] = [];
    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            'Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM | ConvertTo-Json -Compress',
          ],
          { timeout: 8000 }
        );
        const raw = stdout.trim();
        if (raw) {
          const parsed = JSON.parse(raw);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          for (const g of list) {
            const name = String(g?.Name || 'Unknown GPU');
            const vramBytes = Number(g?.AdapterRAM || 0);
            gpus.push({
              name,
              vramGb: Number((vramBytes / 1024 ** 3).toFixed(2)),
              isNvidiaCuda: /nvidia|geforce|rtx|gtx|quadro|tesla/i.test(name),
            });
          }
        }
      } catch (err) {
        this.logger.debug(`GPU query skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    let nvidiaSmiPresent = false;
    try {
      await execFileAsync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], {
        timeout: 4000,
      });
      nvidiaSmiPresent = true;
    } catch {
      nvidiaSmiPresent = false;
    }

    let pythonAvailable = false;
    let pythonVersion: string | null = null;
    let pytorchInstalled = false;
    let pytorchVersion: string | null = null;
    let cudaAvailable = false;
    let cudaDeviceCount = 0;

    try {
      const { stdout } = await execFileAsync('python', ['--version'], { timeout: 4000 });
      pythonAvailable = true;
      pythonVersion = stdout.trim();
      try {
        const { stdout: torchOut } = await execFileAsync(
          'python',
          [
            '-c',
            'import torch, json; print(json.dumps({"v": torch.__version__, "cuda": torch.cuda.is_available(), "n": torch.cuda.device_count() if torch.cuda.is_available() else 0}))',
          ],
          { timeout: 6000 }
        );
        const t = JSON.parse(torchOut.trim()) as { v: string; cuda: boolean; n: number };
        pytorchInstalled = true;
        pytorchVersion = t.v;
        cudaAvailable = Boolean(t.cuda);
        cudaDeviceCount = Number(t.n || 0);
      } catch {
        pytorchInstalled = false;
      }
    } catch {
      pythonAvailable = false;
    }

    let ffmpegAvailable = false;
    let ffmpegVersion: string | null = null;
    try {
      const { stdout } = await execFileAsync(env.FFMPEG_PATH, ['-version'], { timeout: 4000 });
      ffmpegAvailable = true;
      ffmpegVersion = stdout.split(/\r?\n/)[0]?.trim() || 'ffmpeg';
    } catch {
      ffmpegAvailable = false;
    }

    let edgeTtsAvailable = false;
    try {
      await execFileAsync(env.EDGE_TTS_PATH, ['--version'], { timeout: 4000 });
      edgeTtsAvailable = true;
    } catch {
      edgeTtsAvailable = false;
    }

    const comfyUiUrl = process.env.COMFYUI_URL || 'http://127.0.0.1:8188';
    let comfyUiReachable = false;
    try {
      const r = await fetch(`${comfyUiUrl}/system_stats`, { signal: AbortSignal.timeout(2000) });
      comfyUiReachable = r.ok;
    } catch {
      comfyUiReachable = false;
    }

    const museTalkUrl = process.env.MUSETALK_URL || 'http://127.0.0.1:8190';
    let museTalkAvailable = false;
    try {
      const r = await fetch(`${museTalkUrl}/health`, { signal: AbortSignal.timeout(1500) });
      museTalkAvailable = r.ok;
    } catch {
      museTalkAvailable = false;
    }

    const hasCapableCudaGpu = cudaAvailable && gpus.some((g) => g.isNvidiaCuda && g.vramGb >= 6);
    const localImageDiffusion = comfyUiReachable || (hasCapableCudaGpu && pytorchInstalled);
    const localVideoDiffusion =
      comfyUiReachable || (cudaAvailable && gpus.some((g) => g.isNvidiaCuda && g.vramGb >= 8) && totalGb >= 16);
    const localNeuralLipSync = museTalkAvailable || (hasCapableCudaGpu && pytorchInstalled);

    const blockedModels: HardwareAuditReport['blockedModels'] = [];
    if (!localVideoDiffusion) {
      const reason = !cudaAvailable
        ? `No NVIDIA CUDA GPU detected (found: ${gpus.map((g) => `${g.name} ${g.vramGb}GB`).join(', ') || 'none'}); ${totalGb}GB system RAM; ComfyUI not reachable at ${comfyUiUrl}.`
        : `Insufficient VRAM/RAM (${totalGb}GB RAM) for local video diffusion.`;
      blockedModels.push(
        { model: 'Wan 2.1 / Wan 2.2 (I2V)', reason: `Requires >=8-12GB NVIDIA CUDA VRAM & >=16GB RAM. ${reason}` },
        { model: 'LTX-Video (2B)', reason: `Requires >=8-12GB NVIDIA CUDA VRAM & >=16GB RAM. ${reason}` },
        { model: 'FLUX.1 / SDXL (Local)', reason: `Requires >=8-12GB NVIDIA CUDA VRAM & PyTorch CUDA. ${reason}` }
      );
    }
    if (!localNeuralLipSync) {
      blockedModels.push({
        model: 'MuseTalk (Local Lip-Sync)',
        reason: `Requires PyTorch + NVIDIA CUDA GPU (>=4-8GB VRAM) or external MuseTalk service at ${museTalkUrl}. Also note: MuseTalk targets realistic human faces and is unreliable on stylized 2D anime faces.`,
      });
    }

    const supportedModels = [
      ...(env.GEMINI_API_KEY ? [`Gemini Story/Screenplay Director (${env.GEMINI_STORY_MODEL})`] : []),
      'Pollinations Free Image / Flux Keyframes (Cloud Free Tier)',
      ...(edgeTtsAvailable ? ['Microsoft Edge TTS (Urdu & English Multi-Voice)'] : []),
      ...(ffmpegAvailable ? ['FFmpeg 9.1 (Audio Ducking, Sound Mixing, Subtitles, H.264 MP4)'] : []),
      ...(comfyUiReachable ? [`ComfyUI Local Workflow Server (${comfyUiUrl})`] : []),
      ...(museTalkAvailable ? [`MuseTalk Lip-Sync Server (${museTalkUrl})`] : []),
    ];

    const recommendedMode: HardwareAuditReport['recommendedMode'] = localVideoDiffusion
      ? 'AI_MOTION'
      : 'ANIMATIC';

    const summary = localVideoDiffusion
      ? 'Local AI video generation (ComfyUI / CUDA) is available.'
      : `Local AI video diffusion (Wan/LTX-Video/FLUX) and MuseTalk cannot run on this machine (${cpus[0]?.model ?? 'CPU'}, ${totalGb}GB RAM, no NVIDIA CUDA GPU). Recommended free workflow: AI Screenplay + Character Reference Sheets + Style-Locked Anime Keyframes (Pollinations) + Multi-Voice Edge TTS + FFmpeg Sound Design & Cinematic Composition (ANIMATIC).`;

    const report: HardwareAuditReport = {
      auditedAt: new Date().toISOString(),
      platform: `${os.platform()} ${os.arch()} (${os.release()})`,
      cpu: {
        model: cpus[0]?.model ?? 'Unknown CPU',
        cores: cpus.length,
      },
      ram: {
        totalGb,
        freeGb,
      },
      gpus,
      cuda: {
        available: cudaAvailable,
        deviceCount: cudaDeviceCount,
        nvidiaSmiPresent,
      },
      python: {
        available: pythonAvailable,
        version: pythonVersion,
        pytorchInstalled,
        pytorchVersion,
      },
      tools: {
        ffmpegAvailable,
        ffmpegVersion,
        edgeTtsAvailable,
        comfyUiReachable,
        comfyUiUrl,
        museTalkAvailable,
        museTalkUrl,
      },
      capabilities: {
        localImageDiffusion,
        localVideoDiffusion,
        localNeuralLipSync,
        freeCloudStoryScreenplay: Boolean(env.GEMINI_API_KEY),
        freeCloudImageKeyframes: true,
        freeTtsVoiceActing: edgeTtsAvailable,
        ffmpegCompositionAndAudioMix: ffmpegAvailable,
        lightweightCanvasFallback: true,
      },
      supportedModels,
      blockedModels,
      recommendedMode,
      summary,
    };

    this.cachedReport = report;
    this.cacheTimestamp = Date.now();
    return report;
  }
}
