import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { IMG_SHORT_CLOCKMAKER } from '../data/demo-fixtures';
import { containsRtlScript, evaluatePublishEligibility, isValidStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

const quickShortSchema = z.object({
  topic: z.string().min(6, 'Enter a topic or story premise (at least 6 characters).'),
  outputLanguage: z.string().min(2),
  durationSeconds: z.enum(['60', '90', '120']),
  artStyle: z.string().min(2),
  narrativeMode: z.enum(['narration', 'multi_character_dialogue']),
  channelId: z.string().min(1),
});

type QuickShortFormValues = z.infer<typeof quickShortSchema>;

const ART_STYLES = [
  'Painterly Cinematic Animation',
  '2D-3D Hybrid Folklore',
  'Muted Ink Documentary',
  'Stylized Stop-Motion Look',
  'Classic Hand-Drawn Storybook',
];

export function QuickShortsPage() {
  const {
    quickShortDraft,
    updateQuickShortDraft,
    approveQuickShort,
    upgradeQuickShortToMotion,
    queueQuickShortJob,
    channels,
    characters,
    jobs,
    schedulePublication,
    settings,
    setRoute,
  } = useEditorStore();

  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [failedSceneFixed, setFailedSceneFixed] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('2026-12-31T15:00');
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>('private');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<QuickShortFormValues>({
    resolver: zodResolver(quickShortSchema),
    defaultValues: {
      topic: quickShortDraft.topic,
      outputLanguage: quickShortDraft.outputLanguage,
      durationSeconds: String(quickShortDraft.durationSeconds) as '60' | '90' | '120',
      artStyle: quickShortDraft.artStyle,
      narrativeMode: quickShortDraft.narrativeMode,
      channelId: quickShortDraft.channelId,
    },
  });

  const activeJob = jobs.find((j) => j.projectId === 'proj_clockmaker_short');
  const completedScenes = failedSceneFixed ? 5 : 4;
  const totalScenes = 5;

  const publishCheck = evaluatePublishEligibility({
    approval: quickShortDraft.approval,
    renderKind: quickShortDraft.renderKind,
    isDemoData: settings.useMockAdapter,
    completedScenes,
    totalScenes,
    allowDemoPreviewSchedule: false,
  });

  const scheduleCheck = evaluatePublishEligibility({
    approval: quickShortDraft.approval,
    renderKind: quickShortDraft.renderKind,
    isDemoData: settings.useMockAdapter,
    completedScenes,
    totalScenes,
    allowDemoPreviewSchedule: true,
  });

  const topicIsRtl = containsRtlScript(quickShortDraft.topic);
  const scriptIsRtl = containsRtlScript(quickShortDraft.scriptText);
  const selectedChannel = channels.find((c) => c.id === quickShortDraft.channelId);

  const onGenerateSubmit = (values: QuickShortFormValues) => {
    const duration = Number(values.durationSeconds) as 60 | 90 | 120;
    updateQuickShortDraft({
      topic: values.topic,
      outputLanguage: values.outputLanguage,
      durationSeconds: duration,
      artStyle: values.artStyle,
      narrativeMode: values.narrativeMode,
      channelId: values.channelId,
      renderKind: 'animatic_preview',
    });
    queueQuickShortJob(values.topic);
    toast.success('Demo generation job queued in Production Queue (mock adapter).');
  };

  const handleRegenerateFailedScene = () => {
    setFailedSceneFixed(true);
    toast.success('Scene 3 regenerated (demo state updated to 5/5 scenes ready).');
  };

  const handleScheduleConfirm = () => {
    if (!scheduleCheck.eligible) return;
    schedulePublication({
      id: `pub_${Date.now().toString().slice(-4)}`,
      projectId: 'proj_clockmaker_short',
      projectName: quickShortDraft.topic.slice(0, 48) || 'Quick Short',
      channelId: quickShortDraft.channelId,
      channelName: selectedChannel?.title ?? 'YouTube Channel',
      scheduledAt: new Date(scheduleDate).toISOString(),
      status: 'scheduled',
      approvalStatus: quickShortDraft.approval.status,
      renderKind: quickShortDraft.renderKind,
      visibility,
      thumbnailUrl: IMG_SHORT_CLOCKMAKER,
      isDemoData: settings.useMockAdapter,
    });
    setScheduleOpen(false);
    toast.success('Added to Publishing Calendar (labeled demo schedule).');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left column: Input form, script editor, character selection */}
      <div className="xl:col-span-7 space-y-6">
        <Panel className="p-5">
          <form onSubmit={handleSubmit(onGenerateSubmit)} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">Short Brief</h2>
              <span className="font-mono text-xs text-[#78808e] tabular-nums">
                Rev {quickShortDraft.revision} · {isValidStatusLabel(quickShortDraft.approval.status)}
              </span>
            </div>

            <div>
              <Label htmlFor="qs-topic">Topic or story (any language)</Label>
              <Textarea
                id="qs-topic"
                dir={topicIsRtl ? 'rtl' : 'ltr'}
                className={topicIsRtl ? 'font-urdu text-[15px]' : ''}
                {...register('topic', {
                  onChange: (e) => updateQuickShortDraft({ topic: e.target.value }),
                })}
                placeholder="Write a story premise in Urdu, English, Arabic, Hindi, or any language..."
              />
              {errors.topic && (
                <p className="mt-1 text-xs text-[#fb7185]">{errors.topic.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="qs-lang">Output language</Label>
                <NativeSelect id="qs-lang" {...register('outputLanguage')}>
                  <option value="Urdu (with English subtitles)">Urdu + EN Subtitles</option>
                  <option value="English">English</option>
                  <option value="Urdu">Urdu only</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Arabic">Arabic</option>
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="qs-mode">Narrative mode</Label>
                <NativeSelect id="qs-mode" {...register('narrativeMode')}>
                  <option value="multi_character_dialogue">Multi-character dialogue</option>
                  <option value="narration">Single narrator</option>
                </NativeSelect>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="qs-duration">Duration</Label>
                <NativeSelect id="qs-duration" {...register('durationSeconds')}>
                  <option value="60">60s (4 scenes)</option>
                  <option value="90">90s (5 scenes)</option>
                  <option value="120">120s (6 scenes)</option>
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="qs-style">Art style</Label>
                <NativeSelect id="qs-style" {...register('artStyle')}>
                  {ART_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="qs-channel">Target channel</Label>
                <NativeSelect id="qs-channel" {...register('channelId')}>
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.title}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#22262d]">
              <span className="text-xs text-[#78808e]">
                Calls NestJS <code className="font-mono text-[#a0a6b0]">POST /shorts</code> in production
              </span>
              <Button type="submit">Generate Script & Queue (Demo)</Button>
            </div>
          </form>
        </Panel>

        {/* Editable script preview */}
        <Panel className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#f1f2f4]">Editable Script Preview</h2>
              <p className="text-xs text-[#8f96a3]">
                Editing invalidates any prior revision approval automatically.
              </p>
            </div>
            <span className="text-xs text-[#78808e]">
              {scriptIsRtl ? 'Mixed RTL detected' : 'LTR'}
            </span>
          </div>
          <Textarea
            aria-label="Editable short script"
            rows={10}
            dir="auto"
            value={quickShortDraft.scriptText}
            onChange={(e) => updateQuickShortDraft({ scriptText: e.target.value })}
            className="font-urdu text-[14px] leading-7"
          />
          {quickShortDraft.approval.status === 'invalidated' && (
            <div className="flex items-start gap-2 rounded-md border border-[#591c27] bg-[#241014] p-3 text-xs text-[#fda4af]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{quickShortDraft.approval.invalidationReason}</span>
            </div>
          )}
        </Panel>

        {/* Character previews */}
        <Panel className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Cast Preview</h2>
            <Button variant="ghost" size="sm" onClick={() => setRoute('characters')}>
              Manage Characters
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {characters.slice(0, 4).map((char) => {
              const selected = quickShortDraft.selectedCharacterIds.includes(char.id);
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => {
                    const next = selected
                      ? quickShortDraft.selectedCharacterIds.filter((id) => id !== char.id)
                      : [...quickShortDraft.selectedCharacterIds, char.id];
                    updateQuickShortDraft({ selectedCharacterIds: next });
                  }}
                  className={`flex items-center gap-3 rounded-md border p-2.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#7c2233] bg-[#221115]'
                      : 'border-[#262a31] bg-[#0f1114] hover:border-[#343a44]'
                  }`}
                >
                  <SafeMediaFrame
                    src={char.referenceImages[0]}
                    alt={char.name}
                    aspectClass="w-12 h-12 shrink-0 rounded"
                    fallbackLabel={char.name.slice(0, 2)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#f1f2f4] truncate">{char.name}</div>
                    <div className="text-[11px] text-[#8f96a3] truncate">
                      {char.species} · {char.consistencyLocked ? 'Seed locked' : 'Unlocked'}
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-[#a0a6b0]">
                    {selected ? 'In cast' : 'Add'}
                  </span>
                </button>
              );
            })}
          </div>
        </Panel>
      </div>

      {/* Right column: 9:16 Vertical Player, Progress, Approval & Publishing Gate */}
      <div className="xl:col-span-5 space-y-6">
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#f1f2f4]">9:16 Output Preview</h2>
              <p className="text-xs text-[#8f96a3]">
                {quickShortDraft.renderKind === 'motion_render'
                  ? 'Motion-based animation render (ready for review)'
                  : 'Animatic preview only — not publishable'}
              </p>
            </div>
            <StatusText
              label={
                quickShortDraft.renderKind === 'motion_render'
                  ? 'Motion Render'
                  : 'Animatic Preview'
              }
              tone={quickShortDraft.renderKind === 'motion_render' ? 'nominal' : 'warning'}
            />
          </div>

          {/* 9:16 vertical player container */}
          <div className="mx-auto w-full max-w-[260px]">
            <SafeMediaFrame
              src={IMG_SHORT_CLOCKMAKER}
              alt="Clockmaker 9:16 vertical preview frame"
              aspectClass="aspect-[9/16] rounded-lg"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/45" />
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-[#e4e7ec]">
                <span>1080×1920</span>
                <span>{isPreviewPlaying ? 'Playing Preview' : 'Paused'}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewPlaying((v) => !v)}
                aria-label={isPreviewPlaying ? 'Pause vertical preview' : 'Play vertical preview'}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-12 w-12 items-center justify-center rounded-full bg-black/65 border border-white/25 text-white hover:bg-[#c81e37] transition-colors cursor-pointer"
              >
                {isPreviewPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
              </button>
              <div className="absolute bottom-3 left-3 right-3 text-center">
                <p
                  dir="rtl"
                  className="font-urdu text-sm text-white drop-shadow leading-relaxed"
                >
                  وقت واپس نہیں آتا، مگر سچ ہمیشہ اپنا راستہ ڈھونڈ لیتا ہے۔
                </p>
              </div>
            </SafeMediaFrame>
          </div>

          {/* Generation progress + failed scene recovery */}
          <div className="space-y-2.5 pt-3 border-t border-[#22262d]">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#b3b8c2] font-medium">Scene Render Progress</span>
              <span className="font-mono text-[#f1f2f4] tabular-nums">
                {completedScenes}/{totalScenes} scenes · {failedSceneFixed ? '100%' : `${activeJob?.progressPercent ?? 68}%`}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#1f232a] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  failedSceneFixed ? 'bg-[#16a34a]' : 'bg-[#c81e37]'
                }`}
                style={{ width: failedSceneFixed ? '100%' : `${activeJob?.progressPercent ?? 68}%` }}
              />
            </div>

            {!failedSceneFixed && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#591c27] bg-[#241014] px-3 py-2 text-xs">
                <span className="text-[#fda4af]">Scene 3 motion render timed out.</span>
                <Button variant="destructive" size="sm" onClick={handleRegenerateFailedScene}>
                  <RefreshCw className="h-3 w-3" />
                  Retry Scene 3
                </Button>
              </div>
            )}

            {quickShortDraft.renderKind !== 'motion_render' && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  upgradeQuickShortToMotion();
                  toast.success('Switched to simulated full motion render for review.');
                }}
              >
                Upgrade Animatic to Motion Render (Demo)
              </Button>
            )}
          </div>
        </Panel>

        {/* Approval & YouTube Publishing Gate */}
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Approval & Publishing</h2>
            <StatusText
              label={isValidStatusLabel(quickShortDraft.approval.status)}
              tone={quickShortDraft.approval.status === 'approved' ? 'nominal' : 'warning'}
            />
          </div>

          <ul className="space-y-2 text-xs">
            <li className="flex items-center gap-2 text-[#c7ccd4]">
              <CheckCircle2
                className={`h-3.5 w-3.5 shrink-0 ${
                  completedScenes === totalScenes ? 'text-[#4ade80]' : 'text-[#6e7580]'
                }`}
              />
              <span>All scenes rendered ({completedScenes}/{totalScenes})</span>
            </li>
            <li className="flex items-center gap-2 text-[#c7ccd4]">
              <CheckCircle2
                className={`h-3.5 w-3.5 shrink-0 ${
                  quickShortDraft.renderKind === 'motion_render' ? 'text-[#4ade80]' : 'text-[#6e7580]'
                }`}
              />
              <span>Motion-based animation (not animatic preview)</span>
            </li>
            <li className="flex items-center gap-2 text-[#c7ccd4]">
              <CheckCircle2
                className={`h-3.5 w-3.5 shrink-0 ${
                  quickShortDraft.approval.status === 'approved' ? 'text-[#4ade80]' : 'text-[#6e7580]'
                }`}
              />
              <span>Director approval on Revision {quickShortDraft.revision}</span>
            </li>
            {settings.useMockAdapter && (
              <li className="flex items-center gap-2 text-[#fbbf24]">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>Demo adapter blocks live YouTube publishing automatically</span>
              </li>
            )}
          </ul>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                approveQuickShort();
                toast.success(`Revision ${quickShortDraft.revision} approved.`);
              }}
              disabled={quickShortDraft.approval.status === 'approved'}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {quickShortDraft.approval.status === 'approved' ? 'Approved' : 'Approve Final Video'}
            </Button>

            <Button
              variant="outline"
              onClick={() => setScheduleOpen(true)}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Schedule Publication
            </Button>
          </div>

          <Button
            className="w-full"
            variant={publishCheck.eligible ? 'default' : 'destructive'}
            onClick={() => setPublishOpen(true)}
          >
            <Upload className="h-3.5 w-3.5" />
            Publish to YouTube
          </Button>
        </Panel>
      </div>

      {/* Schedule Modal */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule YouTube Release</DialogTitle>
            <DialogDescription>
              Timezone: {settings.defaultTimezone}. Only approved motion renders may be scheduled.
            </DialogDescription>
          </DialogHeader>
          {scheduleCheck.eligible ? (
            <div className="space-y-4">
              <div>
                <Label htmlFor="sch-date">Release date & time</Label>
                <Input
                  id="sch-date"
                  type="datetime-local"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="sch-vis">Visibility</Label>
                <NativeSelect
                  id="sch-vis"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as 'private' | 'unlisted' | 'public')}
                >
                  <option value="private">Private (Recommended for initial upload)</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </NativeSelect>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setScheduleOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleScheduleConfirm}>Confirm Demo Schedule</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-md border border-[#591c27] bg-[#241014] p-4 space-y-2 text-xs text-[#fda4af]">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>Scheduling blocked by safety rules</span>
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  {scheduleCheck.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-end">
                <Button variant="secondary" onClick={() => setScheduleOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Publish Safety Guard Modal */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish Safety Check</DialogTitle>
            <DialogDescription>
              CineScript AI never publishes unapproved, incomplete, animatic, or demo fixture videos.
            </DialogDescription>
          </DialogHeader>
          {publishCheck.eligible ? (
            <div className="space-y-4 text-sm text-[#c7ccd4]">
              <p>
                Ready to submit <strong className="text-white">{selectedChannel?.title}</strong> via NestJS publishing API.
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setPublishOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    setPublishOpen(false);
                    toast.success('Publish request sent to NestJS backend.');
                  }}
                >
                  Confirm Upload
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-md border border-[#591c27] bg-[#241014] p-4 space-y-2 text-xs text-[#fda4af]">
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>Live YouTube publishing blocked</span>
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  {publishCheck.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-end">
                <Button variant="secondary" onClick={() => setPublishOpen(false)}>
                  Understood
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
