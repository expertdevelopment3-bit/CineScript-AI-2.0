import { useState } from 'react';
import {
  AlertTriangle,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { formatDuration } from '../lib/utils';
import { calculateTotalSceneDuration, containsRtlScript } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';
import type { SceneItem } from '../types/studio';

export function SceneEditorPage() {
  const {
    scenes,
    characters,
    selectedSceneId,
    setSelectedSceneId,
    playheadSeconds,
    setPlayheadSeconds,
    isPlayingPreview,
    setIsPlayingPreview,
    updateScene,
    updateDialogueLine,
    addDialogueLine,
    regenerateSceneTarget,
  } = useEditorStore();

  const [newLineText, setNewLineText] = useState('');
  const [newLineSpeaker, setNewLineSpeaker] = useState(characters[0]?.id ?? 'char_tariq');
  const [newLineRtl, setNewLineRtl] = useState(true);

  const scene = scenes.find((s) => s.id === selectedSceneId) ?? scenes[0];
  const totalDuration = calculateTotalSceneDuration(scenes);

  if (!scene) return null;

  const handleToggleCharacterVisibility = (charId: string) => {
    const visible = scene.visibleCharacterIds.includes(charId);
    const next = visible
      ? scene.visibleCharacterIds.filter((id) => id !== charId)
      : [...scene.visibleCharacterIds, charId];
    updateScene(scene.id, { visibleCharacterIds: next }, 'image_prompt');
  };

  const handleAddDialogue = () => {
    if (!newLineText.trim()) return;
    addDialogueLine(scene.id, newLineSpeaker, newLineText.trim(), newLineRtl || containsRtlScript(newLineText));
    setNewLineText('');
    toast.success('Dialogue line added. Voice synthesis marked pending.');
  };

  const triggerSelectiveRegen = (target: 'scene' | 'image' | 'dialogue' | 'motion', dialogueId?: string) => {
    regenerateSceneTarget(scene.id, target, dialogueId);
    toast.success(`Selective ${target} regeneration queued (mock NestJS job).`);
  };

  return (
    <div className="space-y-5">
      {/* Top workspace grid: Monitor + Scene Strip / Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Scene thumbnails */}
        <aside className="xl:col-span-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#8f96a3] px-1">
            <span className="font-medium text-[#d4d7dc]">Scenes ({scenes.length})</span>
            <span className="font-mono tabular-nums">{formatDuration(totalDuration)} total</span>
          </div>
          {scenes.map((sc) => {
            const active = sc.id === scene.id;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setSelectedSceneId(sc.id)}
                className={`w-full rounded-lg border overflow-hidden text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#c81e37] bg-[#1e1215]'
                    : 'border-[#262a31] bg-[#121417] hover:border-[#363c46]'
                }`}
              >
                <SafeMediaFrame
                  src={sc.thumbnailUrl}
                  alt={sc.title}
                  aspectClass="aspect-video border-0 border-b border-[#22262d]"
                >
                  <div className="absolute bottom-1.5 right-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">
                    {formatDuration(sc.durationSeconds)}
                  </div>
                </SafeMediaFrame>
                <div className="p-2.5">
                  <div className="text-xs font-medium text-[#f1f2f4] truncate">
                    {sc.index}. {sc.title}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[#8f96a3]">
                    <span>Rev {sc.revision}</span>
                    <StatusText
                      label={
                        sc.motionStatus === 'failed'
                          ? 'Motion failed'
                          : sc.motionStatus === 'animatic_only'
                          ? 'Animatic'
                          : sc.motionStatus === 'generating'
                          ? 'Rendering'
                          : sc.motionStatus === 'stale'
                          ? 'Stale'
                          : 'Ready'
                      }
                      tone={
                        sc.motionStatus === 'failed'
                          ? 'danger'
                          : sc.motionStatus === 'ready'
                          ? 'nominal'
                          : 'warning'
                      }
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Center: Viewport preview + Dialogues + Audio/Subtitle */}
        <div className="xl:col-span-5 space-y-5">
          <Panel className="overflow-hidden">
            <SafeMediaFrame
              src={scene.thumbnailUrl}
              alt={scene.title}
              aspectClass="aspect-video border-0"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35" />
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[11px] text-[#e4e7ec]">
                <span className="font-medium">
                  Scene {scene.index} · {scene.cameraMovement.replace('_', ' ')}
                </span>
                <span>
                  {scene.motionStatus === 'animatic_only'
                    ? 'Animatic Preview'
                    : scene.motionStatus === 'ready'
                    ? 'Motion Clip'
                    : scene.motionStatus}
                </span>
              </div>
              <div className="absolute bottom-4 left-4 right-4 text-center">
                <p
                  dir={scene.subtitleIsRtl ? 'rtl' : 'ltr'}
                  className={`inline-block rounded bg-black/65 px-3 py-1.5 text-sm text-white ${
                    scene.subtitleIsRtl ? 'font-urdu text-[16px]' : ''
                  }`}
                >
                  {scene.subtitleText}
                </p>
              </div>
            </SafeMediaFrame>

            {/* Playback & Audio bar */}
            <div className="p-3.5 border-t border-[#22262d] flex items-center gap-3">
              <Button
                variant="secondary"
                size="icon"
                aria-label={isPlayingPreview ? 'Pause preview' : 'Play preview'}
                onClick={() => setIsPlayingPreview(!isPlayingPreview)}
              >
                {isPlayingPreview ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
              </Button>
              <div className="flex-1 min-w-0">
                <input
                  type="range"
                  min={0}
                  max={scene.durationSeconds}
                  step={0.1}
                  value={Math.min(playheadSeconds, scene.durationSeconds)}
                  onChange={(e) => setPlayheadSeconds(Number(e.target.value))}
                  aria-label="Scene audio playhead"
                  className="w-full h-1.5 rounded-full appearance-none bg-[#262a31] accent-[#c81e37] cursor-pointer"
                />
              </div>
              <span className="font-mono text-xs text-[#a0a6b0] tabular-nums whitespace-nowrap">
                {formatDuration(playheadSeconds)} / {formatDuration(scene.durationSeconds)}
              </span>
            </div>
          </Panel>

          {/* Error banner if scene failed */}
          {scene.lastError && (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-[#591c27] bg-[#241014] p-3.5 text-xs text-[#fda4af]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{scene.lastError}</span>
              </div>
              <Button variant="destructive" size="sm" onClick={() => triggerSelectiveRegen('motion')}>
                Retry Motion
              </Button>
            </div>
          )}

          {/* Selective regeneration actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => triggerSelectiveRegen('scene')}>
              <RefreshCw className="h-3.5 w-3.5" />
              Regen Scene
            </Button>
            <Button variant="outline" size="sm" onClick={() => triggerSelectiveRegen('image')}>
              <ImageIcon className="h-3.5 w-3.5" />
              Regen Image
            </Button>
            <Button variant="outline" size="sm" onClick={() => triggerSelectiveRegen('motion')}>
              <Film className="h-3.5 w-3.5" />
              Regen Motion
            </Button>
          </div>

          {/* Dialogue lines editor (English & RTL Urdu) */}
          <Panel className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#f1f2f4]">Dialogue Lines</h2>
              <span className="text-[11px] text-[#78808e]">RTL Urdu supported</span>
            </div>

            <div className="space-y-3">
              {scene.dialogues.map((line) => (
                <div
                  key={line.id}
                  className="rounded-md border border-[#262a31] bg-[#0f1114] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <NativeSelect
                        aria-label="Speaker"
                        value={line.speakerId}
                        onChange={(e) =>
                          updateDialogueLine(scene.id, line.id, line.text, e.target.value)
                        }
                        className="h-7 text-xs w-40"
                      >
                        {characters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name}
                          </option>
                        ))}
                      </NativeSelect>
                      <span className="font-mono text-[11px] text-[#78808e] tabular-nums">
                        {line.audioDurationSec.toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusText
                        label={line.status}
                        tone={
                          line.status === 'ready'
                            ? 'nominal'
                            : line.status === 'failed'
                            ? 'danger'
                            : 'warning'
                        }
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => triggerSelectiveRegen('dialogue', line.id)}
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        Regen Audio
                      </Button>
                    </div>
                  </div>
                  <Textarea
                    rows={2}
                    dir={line.isRtl ? 'rtl' : 'ltr'}
                    className={line.isRtl ? 'font-urdu text-[15px]' : 'text-xs'}
                    value={line.text}
                    onChange={(e) => updateDialogueLine(scene.id, line.id, e.target.value)}
                  />
                </div>
              ))}
            </div>

            {/* Add dialogue line */}
            <div className="pt-3 border-t border-[#22262d] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <NativeSelect
                  aria-label="New line speaker"
                  value={newLineSpeaker}
                  onChange={(e) => setNewLineSpeaker(e.target.value)}
                  className="h-8 text-xs w-44"
                >
                  {characters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name}
                    </option>
                  ))}
                </NativeSelect>
                <label className="flex items-center gap-2 text-xs text-[#a0a6b0] cursor-pointer">
                  <span>RTL</span>
                  <Switch checked={newLineRtl} onCheckedChange={setNewLineRtl} />
                </label>
              </div>
              <div className="flex gap-2">
                <Input
                  dir={newLineRtl ? 'rtl' : 'ltr'}
                  className={newLineRtl ? 'font-urdu' : ''}
                  placeholder={newLineRtl ? 'مکالمہ یہاں لکھیں...' : 'Add spoken dialogue line...'}
                  value={newLineText}
                  onChange={(e) => setNewLineText(e.target.value)}
                />
                <Button size="sm" variant="secondary" onClick={handleAddDialogue}>
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
            </div>
          </Panel>
        </div>

        {/* Right: Inspector (Narration, prompts, camera, expression, SFX, cast visibility) */}
        <aside className="xl:col-span-4 space-y-4">
          <Panel className="p-4 space-y-4">
            <h2 className="text-sm font-semibold text-[#f1f2f4]">Scene Inspector</h2>

            <div>
              <div className="flex items-center justify-between mb-1">
                <Label htmlFor="sc-narr" className="mb-0">Narration</Label>
                <button
                  type="button"
                  onClick={() => updateScene(scene.id, { narrationIsRtl: !scene.narrationIsRtl })}
                  className="text-[11px] text-[#a0a6b0] hover:text-white cursor-pointer"
                >
                  Dir: {scene.narrationIsRtl ? 'RTL' : 'LTR'}
                </button>
              </div>
              <Textarea
                id="sc-narr"
                rows={2}
                dir={scene.narrationIsRtl ? 'rtl' : 'ltr'}
                className={scene.narrationIsRtl ? 'font-urdu text-[15px]' : 'text-xs'}
                value={scene.narration}
                onChange={(e) => updateScene(scene.id, { narration: e.target.value }, 'dialogue')}
              />
            </div>

            <div>
              <Label htmlFor="sc-sub">Subtitle preview text</Label>
              <Input
                id="sc-sub"
                dir={scene.subtitleIsRtl ? 'rtl' : 'ltr'}
                className={scene.subtitleIsRtl ? 'font-urdu' : 'text-xs'}
                value={scene.subtitleText}
                onChange={(e) =>
                  updateScene(scene.id, {
                    subtitleText: e.target.value,
                    subtitleIsRtl: containsRtlScript(e.target.value),
                  })
                }
              />
            </div>

            <div>
              <Label htmlFor="sc-bg">Scene background</Label>
              <Textarea
                id="sc-bg"
                rows={2}
                className="text-xs"
                value={scene.backgroundPrompt}
                onChange={(e) =>
                  updateScene(scene.id, { backgroundPrompt: e.target.value }, 'image_prompt')
                }
              />
            </div>

            <div>
              <Label htmlFor="sc-img">Image prompt</Label>
              <Textarea
                id="sc-img"
                rows={2}
                className="text-xs"
                value={scene.imagePrompt}
                onChange={(e) =>
                  updateScene(scene.id, { imagePrompt: e.target.value }, 'image_prompt')
                }
              />
            </div>

            <div>
              <Label htmlFor="sc-mot">Motion prompt</Label>
              <Textarea
                id="sc-mot"
                rows={2}
                className="text-xs"
                value={scene.motionPrompt}
                onChange={(e) =>
                  updateScene(scene.id, { motionPrompt: e.target.value }, 'motion_prompt')
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="sc-cam">Camera movement</Label>
                <NativeSelect
                  id="sc-cam"
                  value={scene.cameraMovement}
                  onChange={(e) =>
                    updateScene(
                      scene.id,
                      { cameraMovement: e.target.value as SceneItem['cameraMovement'] },
                      'camera_movement'
                    )
                  }
                  className="text-xs"
                >
                  <option value="static">Static</option>
                  <option value="slow_push_in">Slow push in</option>
                  <option value="pan_left">Pan left</option>
                  <option value="pan_right">Pan right</option>
                  <option value="crane_up">Crane up</option>
                  <option value="handheld_drift">Handheld drift</option>
                  <option value="dolly_zoom">Dolly zoom</option>
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="sc-exp">Expression</Label>
                <Input
                  id="sc-exp"
                  value={scene.expression}
                  onChange={(e) => updateScene(scene.id, { expression: e.target.value })}
                  className="text-xs"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="sc-gest">Gesture</Label>
              <Input
                id="sc-gest"
                value={scene.gesture}
                onChange={(e) => updateScene(scene.id, { gesture: e.target.value })}
                className="text-xs"
              />
            </div>

            {/* Character visibility */}
            <div className="pt-2 border-t border-[#22262d] space-y-2">
              <div className="text-xs font-medium text-[#b3b8c2]">Visible characters</div>
              <div className="space-y-1.5">
                {characters.map((ch) => (
                  <div key={ch.id} className="flex items-center justify-between text-xs">
                    <span className="text-[#c7ccd4]">{ch.name}</span>
                    <Switch
                      aria-label={`Show ${ch.name}`}
                      checked={scene.visibleCharacterIds.includes(ch.id)}
                      onCheckedChange={() => handleToggleCharacterVisibility(ch.id)}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Sound effects */}
            <div className="pt-2 border-t border-[#22262d]">
              <div className="text-xs font-medium text-[#b3b8c2] mb-1.5">Sound effects</div>
              <div className="text-xs text-[#8f96a3] leading-relaxed">
                {scene.soundEffects.join(' · ')}
              </div>
            </div>
          </Panel>
        </aside>
      </div>

      {/* Bottom Video Timeline */}
      <Panel className="p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#f1f2f4]">Video Timeline</span>
          <span className="font-mono text-[#8f96a3] tabular-nums">
            Total sequence: {formatDuration(totalDuration)}
          </span>
        </div>
        <div className="overflow-x-auto pb-1">
          <div className="flex gap-1.5 min-w-[640px]">
            {scenes.map((sc) => {
              const widthPct = (sc.durationSeconds / Math.max(1, totalDuration)) * 100;
              const active = sc.id === scene.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSelectedSceneId(sc.id)}
                  style={{ width: `${widthPct}%` }}
                  className={`rounded border p-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#c81e37] bg-[#2b1318]'
                      : 'border-[#262a31] bg-[#17191d] hover:border-[#363c46]'
                  }`}
                >
                  <div className="text-[11px] font-medium text-[#f1f2f4] truncate">
                    S{sc.index}: {sc.title}
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#8f96a3] tabular-nums">
                    <span>{sc.durationSeconds}s</span>
                    <span>{sc.dialogues.length} lines</span>
                  </div>
                  {/* Audio track bar */}
                  <div className="mt-1.5 h-1.5 rounded bg-[#262a31] overflow-hidden">
                    <div
                      className={`h-full ${
                        sc.motionStatus === 'failed'
                          ? 'bg-[#e11d48]'
                          : sc.motionStatus === 'animatic_only'
                          ? 'bg-[#d97706]'
                          : 'bg-[#16a34a]'
                      }`}
                      style={{ width: '100%' }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </Panel>
    </div>
  );
}
