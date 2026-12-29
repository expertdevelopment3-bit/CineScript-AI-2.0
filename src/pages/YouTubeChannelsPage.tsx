import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Unplug, Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { formatInTimezone } from '../lib/utils';
import { useEditorStore } from '../store/editor-store';

export function YouTubeChannelsPage() {
  const { apiBaseUrl, defaultTimezone } = useEditorStore();
  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const { data: channels = [], isLoading } = useQuery({
    queryKey: ['youtube-channels', apiBaseUrl],
    queryFn: () => api.getYouTubeChannels(),
  });

  const connectMutation = useMutation({
    mutationFn: () => api.getYouTubeConnectUrl(),
    onSuccess: (res) => {
      window.location.assign(res.url);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'OAuth start failed'),
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => api.disconnectYouTubeChannel(id),
    onSuccess: () => {
      toast.info('YouTube channel disconnected.');
      queryClient.invalidateQueries({ queryKey: ['youtube-channels'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) =>
      api.updateYouTubeChannelDefaults(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['youtube-channels'] });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#8f96a3]">
          OAuth tokens are encrypted and stored strictly inside the separate NestJS + PostgreSQL backend.
        </p>
        <Button size="sm" onClick={() => connectMutation.mutate()}>
          <Youtube className="h-3.5 w-3.5" />
          Connect YouTube Channel
        </Button>
      </div>

      {isLoading ? (
        <Panel className="p-8 text-center text-sm text-[#8f96a3]">Loading channels...</Panel>
      ) : channels.length === 0 ? (
        <Panel className="p-10 text-center space-y-3">
          <div className="text-sm font-medium text-[#f1f2f4]">No YouTube channels connected</div>
          <p className="text-xs text-[#8f96a3]">
            Configure YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in backend/.env, then click Connect YouTube Channel.
          </p>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {channels.map((ch: any) => (
            <Panel key={ch.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-[#22262d] pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  {ch.thumbnailUrl ? (
                    <img
                      src={ch.thumbnailUrl}
                      alt={ch.title}
                      className="h-11 w-11 shrink-0 rounded-md object-cover border border-[#591c27]"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#2b1318] border border-[#591c27] font-[family-name:var(--font-display)] text-sm font-semibold text-[#fecdd3]">
                      {ch.avatarInitials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-[#f1f2f4] truncate">{ch.title}</h2>
                    <div className="text-xs text-[#8f96a3] font-mono truncate">
                      {ch.handle} · {ch.subscribers.toLocaleString()} subs
                    </div>
                  </div>
                </div>
                <StatusText
                  label={ch.connectionStatus}
                  tone={ch.connectionStatus === 'connected' ? 'nominal' : 'danger'}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Default visibility</Label>
                  <NativeSelect
                    value={ch.defaultVisibility}
                    onChange={(e) =>
                      updateMutation.mutate({
                        id: ch.id,
                        patch: { defaultVisibility: e.target.value.toUpperCase() },
                      })
                    }
                    className="text-xs"
                  >
                    <option value="private">Private</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </NativeSelect>
                </div>
                <div>
                  <Label>Default category</Label>
                  <Input
                    defaultValue={ch.defaultCategory}
                    onBlur={(e) =>
                      updateMutation.mutate({
                        id: ch.id,
                        patch: { defaultCategory: e.target.value },
                      })
                    }
                    className="text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[#c7ccd4]">Auto-enable synthetic / altered media disclosure</span>
                <Switch
                  checked={ch.autoDisclosureAiContent}
                  onCheckedChange={(checked) =>
                    updateMutation.mutate({
                      id: ch.id,
                      patch: { autoDisclosureAiContent: checked },
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#22262d]">
                <span className="font-mono text-[11px] text-[#6e7580] tabular-nums">
                  Synced {formatInTimezone(ch.lastSyncedAt, defaultTimezone)}
                </span>
                {ch.connectionStatus === 'connected' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => disconnectMutation.mutate(ch.id)}
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
