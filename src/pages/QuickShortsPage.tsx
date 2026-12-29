import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
} from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { AuthenticatedVideoPlayer } from '../components/ui/authenticated-video';
import { Button } from '../components/ui/button';
import { Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { formatElapsed } from '../lib/utils';
import { containsRtlScript } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

const ART_STYLES = [
  'Anime 2D',
  'Cinematic 3D',
  'Cartoon',
  'Fantasy',
  'Illustrated Storytelling',
  'Painterly Cinematic Animation',
  '2D-3D Hybrid Folklore',
  'Muted Ink Documentary',
  'Stylized Stop-Motion Look',
  'Classic Hand-Drawn Storybook',
];

const PIPELINE_STAGE_ORDER = [
  'PROJECT_VALIDATION',
  'STORY_GENERATION',
  'SCRIPT_GENERATION',
  'CHARACTER_GENERATION',
  'STORYBOARD_GENERATION',
  'SCENE_IMAGE_GENERATION',
  'VOICEOVER_GENERATION',
  'MOTION_ASSET_GENERATION',
  'SUBTITLE_GENERATION',
  'AUDIO_COMPOSITION',
  'VIDEO_RENDER',
  'VIDEO_VALIDATION',
  'COMPLETED',
];

export function QuickShortsPage() {
  const {
    apiBaseUrl,
    activeQuickShortProjectId,
    activeQuickShortJobId,
    setActiveQuickShort,
    setSelectedProjectId,
    setRoute,
  } = useEditorStore();

  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const [topic, setTopic] = useState('');
  const [outputLanguage, setOutputLanguage] = useState('Urdu');
  const [durationSeconds, setDurationSeconds] = useState<'60' | '90' | '120'>('60');
  const [artStyle, setArtStyle] = useState(ART_STYLES[0]);
  const [narrativeMode, setNarrativeMode] = useState<'narration' | 'multi_character_dialogue'>(
    'multi_character_dialogue'
  );
  const [channelId, setChannelId] = useState('');
  const [scriptText, setScriptText] = useState('');
  const [renderMode, setRenderMode] = useState<'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION'>('ANIMATIC');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const { data: hardwareAudit } = useQuery({
    queryKey: ['hardware-audit', apiBaseUrl],
    queryFn: () => api.getHardwareAudit(),
  });

  useEffect(() => {
    if (hardwareAudit?.recommendedMode) {
      setRenderMode(hardwareAudit.recommendedMode);
    }
  }, [hardwareAudit?.recommendedMode]);

  const { data: channels = [] } = useQuery({
    queryKey: ['youtube-channels', apiBaseUrl],
    queryFn: () => api.getYouTubeChannels(),
  });

  const { data: shortProject } = useQuery({
    queryKey: ['quick-short', activeQuickShortProjectId, apiBaseUrl],
    queryFn: () => api.getQuickShort(activeQuickShortProjectId),
    enabled: Boolean(activeQuickShortProjectId),
    refetchInterval: (query) => {
      const jobs = query.state.data?.jobs ?? [];
      const active = jobs.some((j: any) => j.status === 'QUEUED' || j.status === 'RUNNING');
      return active ? 2500 : false;
    },
  });

  const { data: activeJob } = useQuery({
    queryKey: ['job', activeQuickShortJobId, apiBaseUrl],
    queryFn: () => api.getJob(activeQuickShortJobId),
    enabled: Boolean(activeQuickShortJobId),
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st === 'QUEUED' || st === 'RUNNING' ? 2000 : false;
    },
  });

  const { data: jobEvents = [] } = useQuery({
    queryKey: ['job-events', activeQuickShortJobId, activeJob?.status, activeJob?.currentStage, apiBaseUrl],
    queryFn: () => api.getJobEvents(activeQuickShortJobId),
    enabled: Boolean(activeQuickShortJobId),
  });

  useEffect(() => {
    if (activeJob?.status === 'COMPLETED' && activeQuickShortProjectId) {
      queryClient.invalidateQueries({ queryKey: ['quick-short', activeQuickShortProjectId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    }
  }, [activeJob?.status, activeQuickShortProjectId, queryClient]);

  const createMutation = useMutation({
    mutationFn: () =>
      api.createQuickShort({
        topic: topic.trim(),
        outputLanguage,
        durationSeconds: Number(durationSeconds) as 60 | 90 | 120,
        artStyle,
        narrativeMode,
        channelId: channelId || undefined,
        scriptText: scriptText.trim() || undefined,
        renderMode,
      }),
    onSuccess: (res: any) => {
      setActiveQuickShort(res.projectId, res.jobId);
      setSelectedProjectId(res.projectId);
      toast.success(
        res.deduplicated
          ? `Attached to active pipeline job (${res.jobId})`
          : `Automated video pipeline started (Job ${res.jobId})`
      );
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to start Create Video pipeline');
    },
  });

  const renderMutation = useMutation({
    mutationFn: (renderMode: 'ANIMATIC' | 'AI_MOTION') =>
      api.renderQuickShort(activeQuickShortProjectId, renderMode),
    onSuccess: (res) => {
      setActiveQuickShort(activeQuickShortProjectId, res.jobId);
      toast.success(`Render queued (Job ${res.jobId})`);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['quick-short', activeQuickShortProjectId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to queue render');
    },
  });

  const regenerateMutation = useMutation({
    mutationFn: () => api.regenerateQuickShort(activeQuickShortProjectId, 'RIG_ANIMATION'),
    onSuccess: (res) => {
      setActiveQuickShort(activeQuickShortProjectId, res.jobId);
      toast.success(`Regenerating video pipeline (Job ${res.jobId})`);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['quick-short', activeQuickShortProjectId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to start regeneration pipeline');
    },
  });

  const retryMutation = useMutation({
    mutationFn: () => api.retryJob(activeQuickShortJobId),
    onSuccess: () => {
      toast.success('Retrying failed pipeline stage.');
      queryClient.invalidateQueries({ queryKey: ['job', activeQuickShortJobId] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Retry failed'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelJob(activeQuickShortJobId),
    onSuccess: () => {
      toast.info('Pipeline cancelled.');
      queryClient.invalidateQueries({ queryKey: ['job', activeQuickShortJobId] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });

  const approveRenderMutation = useMutation({
    mutationFn: (renderId: string) => api.approveRender(renderId, 'Approved from Quick Shorts'),
    onSuccess: () => {
      toast.success('Video render approved for publishing.');
      queryClient.invalidateQueries({ queryKey: ['quick-short', activeQuickShortProjectId] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Approval failed'),
  });

  const topicIsRtl = containsRtlScript(topic);
  const latestRender = shortProject?.renders?.[0];
  const isPipelineRunning =
    activeJob?.status === 'QUEUED' || activeJob?.status === 'RUNNING';

  const completedStages: string[] = Array.isArray(activeJob?.checkpointJson?.completedStages)
    ? activeJob.checkpointJson.completedStages
    : [];

  const elapsedSeconds = activeJob?.startedAt
    ? Math.max(
        0,
        Math.floor(
          ((activeJob.completedAt ? new Date(activeJob.completedAt).getTime() : Date.now()) -
            new Date(activeJob.startedAt).getTime()) /
            1000
        )
      )
    : 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-6 space-y-6">
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Create Video</h2>
            {shortProject && (
              <span className="font-mono text-xs text-[#78808e]">
                Rev {shortProject.revision} · {shortProject.status}
              </span>
            )}
          </div>

          <div>
            <Label htmlFor="qs-topic">Story prompt or topic (any language)</Label>
            <Textarea
              id="qs-topic"
              rows={4}
              dir={topicIsRtl ? 'rtl' : 'ltr'}
              className={topicIsRtl ? 'font-urdu text-[15px]' : ''}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Write a story premise in Urdu, English, Arabic, Hindi, or any language..."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="qs-lang">Output language</Label>
              <NativeSelect
                id="qs-lang"
                value={outputLanguage}
                onChange={(e) => setOutputLanguage(e.target.value)}
              >
                <option value="Urdu">Urdu (اردو)</option>
                <option value="English">English</option>
                <option value="Arabic">Arabic</option>
                <option value="Hindi">Hindi</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="qs-mode">Narrative mode</Label>
              <NativeSelect
                id="qs-mode"
                value={narrativeMode}
                onChange={(e) =>
                  setNarrativeMode(e.target.value as 'narration' | 'multi_character_dialogue')
                }
              >
                <option value="multi_character_dialogue">Multi-character dialogue</option>
                <option value="narration">Single narrator</option>
              </NativeSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="qs-duration">Duration</Label>
              <NativeSelect
                id="qs-duration"
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value as '60' | '90' | '120')}
              >
                <option value="60">60s (4 scenes)</option>
                <option value="90">90s (5 scenes)</option>
                <option value="120">120s (6 scenes)</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="qs-style">Art style</Label>
              <NativeSelect
                id="qs-style"
                value={artStyle}
                onChange={(e) => setArtStyle(e.target.value)}
              >
                {ART_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="qs-channel">Target channel</Label>
              <NativeSelect
                id="qs-channel"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
              >
                <option value="">Select channel (optional)</option>
                {channels.map((ch: any) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div>
            <Label htmlFor="qs-render-mode">Animation / Render Mode</Label>
            <NativeSelect
              id="qs-render-mode"
              value={renderMode}
              onChange={(e) =>
                setRenderMode(e.target.value as 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION')
              }
            >
              <option value="ANIMATIC">
                Cinematic Storyboard Animatic (Action Keyframes + Camera Motion — Recommended on this PC)
              </option>
              <option value="RIG_ANIMATION">
                Lightweight 2D Canvas Fallback (Articulated Sprites)
              </option>
              <option value="AI_MOTION">
                AI Video Diffusion (Wan / LTX-Video — Requires Remote GPU or CUDA)
              </option>
            </NativeSelect>
            {hardwareAudit && !hardwareAudit.capabilities?.localVideoDiffusion && (
              <p className="mt-1 text-[11px] text-amber-400/90">
                Local CUDA/Remote GPU not detected ({hardwareAudit.cpu?.model}, {hardwareAudit.ram?.totalGb}GB RAM).
                Selecting AI Video Diffusion will return MOTION_PROVIDER_UNAVAILABLE.
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="qs-script">Optional script or creative notes</Label>
            <Textarea
              id="qs-script"
              rows={4}
              dir="auto"
              value={scriptText}
              onChange={(e) => setScriptText(e.target.value)}
              placeholder="Optional pre-written script or scene notes..."
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#22262d]">
            <span className="text-xs text-[#78808e]">
              One-click automated script, voiceover, subtitles &amp; FFmpeg MP4
            </span>
            <Button
              disabled={topic.trim().length < 6 || createMutation.isPending || isPipelineRunning}
              onClick={() => createMutation.mutate()}
            >
              <Sparkles className="h-4 w-4" />
              {createMutation.isPending
                ? 'Starting...'
                : isPipelineRunning
                ? 'Pipeline Running...'
                : 'Create Video'}
            </Button>
          </div>
        </Panel>

        {shortProject?.scenes?.length > 0 && (
          <Panel className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">
                Generated Scenes ({shortProject.scenes.length})
              </h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedProjectId(shortProject.id);
                  setRoute('scene-editor');
                }}
              >
                Open in Scene Editor
              </Button>
            </div>
            <div className="space-y-2">
              {shortProject.scenes.map((sc: any) => (
                <div
                  key={sc.id}
                  className="rounded border border-[#262a31] bg-[#0f1114] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#f1f2f4]">
                      {sc.index}. {sc.title}
                    </span>
                    <span className="font-mono text-[#78808e]">
                      {sc.cameraMovement} · {sc.durationSeconds}s
                    </span>
                  </div>
                  <p className="text-[#8f96a3]" dir="auto">
                    {sc.subtitleText}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        )}
      </div>

      <aside className="xl:col-span-6 space-y-5">
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Pipeline &amp; Video Preview</h2>
            {activeJob && (
              <StatusText
                label={`${activeJob.currentStage} (${activeJob.status})`}
                tone={
                  activeJob.status === 'COMPLETED'
                    ? 'nominal'
                    : activeJob.status === 'FAILED'
                    ? 'danger'
                    : 'warning'
                }
              />
            )}
          </div>

          {activeJob && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-[#a0a6b0]">
                  Stage: {activeJob.currentStage} · Elapsed {formatElapsed(elapsedSeconds)}
                </span>
                <span className="text-[#f1f2f4]">{activeJob.progressPercent}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#1e2126] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    activeJob.status === 'COMPLETED'
                      ? 'bg-[#16a34a]'
                      : activeJob.status === 'FAILED'
                      ? 'bg-[#e11d48]'
                      : 'bg-[#c81e37]'
                  }`}
                  style={{ width: `${Math.max(2, activeJob.progressPercent)}%` }}
                />
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {PIPELINE_STAGE_ORDER.map((stage) => {
                  const done = completedStages.includes(stage);
                  const current = activeJob.currentStage === stage && activeJob.status === 'RUNNING';
                  return (
                    <span
                      key={stage}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] border ${
                        done
                          ? 'border-[#1e462d] bg-[#102418] text-[#86efac]'
                          : current
                          ? 'border-[#7c2233] bg-[#2b1318] text-[#fecdd3]'
                          : 'border-[#22262d] bg-[#0f1114] text-[#6e7580]'
                      }`}
                    >
                      {stage}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {activeJob?.lastErrorMessage && (
            <div className="rounded border border-[#591c27] bg-[#241014] p-3 text-xs text-[#fda4af] space-y-1.5">
              <div className="font-mono text-[11px] font-semibold text-[#fb7185]">
                Error Code: {activeJob.lastErrorCode || activeJob.currentStage}
              </div>
              <div>{activeJob.lastErrorMessage}</div>
            </div>
          )}

          {activeJob && (activeJob.status === 'FAILED' || isPipelineRunning) && (
            <div className="flex flex-wrap gap-2">
              {activeJob.status === 'FAILED' && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={retryMutation.isPending}
                  onClick={() => retryMutation.mutate()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Failed Stage
                </Button>
              )}
              {isPipelineRunning && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={cancelMutation.isPending}
                  onClick={() => cancelMutation.mutate()}
                >
                  <Square className="h-3.5 w-3.5" />
                  Cancel Generation
                </Button>
              )}
            </div>
          )}

          {latestRender?.mediaAssetId ? (
            <div className="space-y-3 pt-2 border-t border-[#22262d]">
              <AuthenticatedVideoPlayer
                apiBaseUrl={apiBaseUrl}
                mediaAssetId={latestRender.mediaAssetId}
                filename={`cinescript-${shortProject.id.slice(0, 8)}.mp4`}
                className="aspect-[9/16] max-h-[440px]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#8f96a3]">
                <span>
                  {latestRender.renderMode} · {latestRender.resolution} ·{' '}
                  {latestRender.durationSec.toFixed(1)}s · SHA-256{' '}
                  {latestRender.sha256.slice(0, 12)}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={regenerateMutation.isPending || isPipelineRunning}
                    onClick={() => regenerateMutation.mutate()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Regenerate Video
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={approveRenderMutation.isPending}
                    onClick={() => approveRenderMutation.mutate(latestRender.id)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve for Publishing
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-[#262a31] bg-[#0f1114] p-8 text-center text-xs text-[#8f96a3]">
              Enter a story prompt and click <strong>Create Video</strong> to automatically generate
              your script, voiceover, subtitles, and validated MP4.
            </div>
          )}

          {jobEvents.length > 0 && (
            <div className="rounded border border-[#262a31] bg-[#0f1114] p-3 space-y-1.5 max-h-44 overflow-y-auto">
              <div className="text-[11px] font-medium text-[#8f96a3]">Job Event Log</div>
              {jobEvents.map((ev: any) => (
                <div key={ev.id} className="font-mono text-[11px] text-[#c7ccd4] flex gap-2">
                  <span
                    className={
                      ev.level === 'ERROR'
                        ? 'text-[#fb7185]'
                        : ev.level === 'WARN'
                        ? 'text-[#fbbf24]'
                        : 'text-[#86efac]'
                    }
                  >
                    [{ev.level}]
                  </span>
                  <span className="text-[#78808e]">{ev.stage}:</span>
                  <span className="break-all">{ev.message}</span>
                </div>
              ))}
            </div>
          )}

          {activeQuickShortProjectId && (
            <div className="pt-2 border-t border-[#22262d]">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-[#78808e] hover:text-[#f1f2f4] cursor-pointer"
              >
                {showAdvanced ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                Advanced / Developer Tools
              </button>
              {showAdvanced && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={renderMutation.isPending}
                    onClick={() => renderMutation.mutate('ANIMATIC')}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Manual Animatic Render (FFmpeg)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={renderMutation.isPending}
                    onClick={() => renderMutation.mutate('AI_MOTION')}
                  >
                    <Film className="h-3.5 w-3.5" />
                    Manual AI Motion Render
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRoute('queue')}>
                    Open Production Queue
                  </Button>
                </div>
              )}
            </div>
          )}
        </Panel>
      </aside>
    </div>
  );
}
