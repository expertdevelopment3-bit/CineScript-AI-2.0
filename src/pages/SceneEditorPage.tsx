import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Film, Image as ImageIcon, RefreshCw, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { formatDuration } from '../lib/utils';
import { calculateTotalSceneDuration } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

export function SceneEditorPage() {
  const { apiBaseUrl, selectedProjectId, selectedSceneId, setSelectedSceneId } = useEditorStore();
  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const { data: scenes = [], isLoading } = useQuery({
    queryKey: ['scenes', selectedProjectId, apiBaseUrl],
    queryFn: () => api.getScenes(selectedProjectId || undefined),
  });

  const { data: characters = [] } = useQuery({
    queryKey: ['characters', apiBaseUrl],
    queryFn: () => api.getCharacters(),
  });

  const scene = scenes.find((s: any) => s.id === selectedSceneId) ?? scenes[0];
  const totalDuration = calculateTotalSceneDuration(scenes);

  const updateSceneMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) => api.updateScene(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scenes'] });
      toast.success('Scene updated.');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Update failed'),
  });

  const updateDialogueMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) => api.updateDialogue(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scenes'] });
    },
  });

  const regenMutation = useMutation({
    mutationFn: async ({
      target,
      id,
    }: {
      target: 'image' | 'motion' | 'audio';
      id: string;
    }) => {
      if (target === 'image') return api.regenerateSceneImage(id);
      if (target === 'motion') return api.regenerateSceneMotion(id);
      return api.regenerateDialogueAudio(id);
    },
    onSuccess: (res, vars) => {
      toast.success(`Selective ${vars.target} job queued (${res.jobId})`);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['scenes'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Regeneration failed'),
  });

  if (isLoading) {
    return <Panel className="p-8 text-center text-sm text-[#8f96a3]">Loading scenes...</Panel>;
  }

  if (!scene) {
    return (
      <Panel className="p-10 text-center space-y-2">
        <div className="text-sm font-medium text-[#f1f2f4]">No scenes available</div>
        <p className="text-xs text-[#8f96a3]">
          Generate a Quick Short or Story Chapter first to inspect and edit scenes.
        </p>
      </Panel>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <aside className="xl:col-span-3 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-[#8f96a3] px-1">
          <span className="font-medium text-[#d4d7dc]">Scenes ({scenes.length})</span>
          <span className="font-mono tabular-nums">{formatDuration(totalDuration)} total</span>
        </div>
        {scenes.map((sc: any) => {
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
                fallbackLabel={`Scene ${sc.index}`}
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
                  <StatusText label={sc.motionStatus} tone="neutral" />
                </div>
              </div>
            </button>
          );
        })}
      </aside>

      <div className="xl:col-span-5 space-y-5">
        <Panel className="overflow-hidden">
          <SafeMediaFrame
            src={scene.thumbnailUrl}
            alt={scene.title}
            aspectClass="aspect-video border-0"
            fallbackLabel={scene.title}
          >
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
        </Panel>

        {scene.lastError && (
          <div className="flex items-start gap-2 rounded-lg border border-[#591c27] bg-[#241014] p-3.5 text-xs text-[#fda4af]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{scene.lastError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => regenMutation.mutate({ target: 'image', id: scene.id })}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            Regen Image
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => regenMutation.mutate({ target: 'motion', id: scene.id })}
          >
            <Film className="h-3.5 w-3.5" />
            Regen Motion
          </Button>
        </div>

        <Panel className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#f1f2f4]">Dialogue Lines</h2>
            <span className="text-[11px] text-[#78808e]">RTL Urdu & English supported</span>
          </div>

          <div className="space-y-3">
            {(scene.dialogues ?? []).map((line: any) => (
              <div
                key={line.id}
                className="rounded-md border border-[#262a31] bg-[#0f1114] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <NativeSelect
                    value={line.speakerId}
                    onChange={(e) =>
                      updateDialogueMutation.mutate({
                        id: line.id,
                        patch: { speakerId: e.target.value },
                      })
                    }
                    className="h-7 text-xs w-40"
                  >
                    {characters.map((ch: any) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <div className="flex items-center gap-2">
                    <StatusText
                      label={line.status}
                      tone={line.status === 'ready' ? 'nominal' : 'warning'}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => regenMutation.mutate({ target: 'audio', id: line.id })}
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
                  defaultValue={line.text}
                  onBlur={(e) => {
                    if (e.target.value !== line.text) {
                      updateDialogueMutation.mutate({
                        id: line.id,
                        patch: { displayText: e.target.value },
                      });
                    }
                  }}
                />
                {line.audioUrl && (
                  <audio controls className="w-full h-8" src={line.audioUrl} />
                )}
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel className="xl:col-span-4 p-4 space-y-4">
        <h2 className="text-sm font-semibold text-[#f1f2f4]">Shot & Camera Inspector</h2>
        <div>
          <Label>Camera movement (preserves dialogue audio)</Label>
          <NativeSelect
            value={scene.cameraMovement}
            onChange={(e) =>
              updateSceneMutation.mutate({
                id: scene.id,
                patch: { cameraMovement: e.target.value },
              })
            }
          >
            <option value="static">Static</option>
            <option value="slow_push_in">Slow push in</option>
            <option value="pan_left">Pan left</option>
            <option value="pan_right">Pan right</option>
            <option value="crane_up">Crane up</option>
            <option value="handheld_drift">Handheld drift</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Visual image prompt</Label>
          <Textarea
            rows={4}
            defaultValue={scene.imagePrompt}
            onBlur={(e) => {
              if (e.target.value !== scene.imagePrompt) {
                updateSceneMutation.mutate({
                  id: scene.id,
                  patch: { imagePrompt: e.target.value },
                });
              }
            }}
          />
        </div>
        <div>
          <Label>Motion prompt</Label>
          <Textarea
            rows={3}
            defaultValue={scene.motionPrompt}
            onBlur={(e) => {
              if (e.target.value !== scene.motionPrompt) {
                updateSceneMutation.mutate({
                  id: scene.id,
                  patch: { motionPrompt: e.target.value },
                });
              }
            }}
          />
        </div>
      </Panel>
    </div>
  );
}
