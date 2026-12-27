import { useState } from 'react';
import { RefreshCw, Unplug, Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { formatInTimezone } from '../lib/utils';
import { useEditorStore } from '../store/editor-store';

export function YouTubeChannelsPage() {
  const { channels, updateChannelDefaults, settings } = useEditorStore();
  const [connectOpen, setConnectOpen] = useState(false);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#8f96a3]">
          OAuth tokens are encrypted and stored strictly inside the separate NestJS + PostgreSQL backend.
        </p>
        <Button size="sm" onClick={() => setConnectOpen(true)}>
          <Youtube className="h-3.5 w-3.5" />
          Connect YouTube Channel
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {channels.map((ch) => (
          <Panel key={ch.id} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#22262d] pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#2b1318] border border-[#591c27] font-[family-name:var(--font-display)] text-sm font-semibold text-[#fecdd3]">
                  {ch.avatarInitials}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#f1f2f4] truncate">{ch.title}</h2>
                  <div className="text-xs text-[#8f96a3] font-mono truncate">
                    {ch.handle} · {ch.subscribers.toLocaleString()} subs
                  </div>
                </div>
              </div>
              <StatusText
                label={
                  ch.connectionStatus === 'connected'
                    ? 'Connected'
                    : ch.connectionStatus === 'token_expiring'
                    ? 'Token Expiring'
                    : 'Disconnected'
                }
                tone={
                  ch.connectionStatus === 'connected'
                    ? 'nominal'
                    : ch.connectionStatus === 'token_expiring'
                    ? 'warning'
                    : 'danger'
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`vis-${ch.id}`}>Default visibility</Label>
                <NativeSelect
                  id={`vis-${ch.id}`}
                  value={ch.defaultVisibility}
                  onChange={(e) =>
                    updateChannelDefaults(ch.id, {
                      defaultVisibility: e.target.value as 'private' | 'unlisted' | 'public',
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
                <Label htmlFor={`cat-${ch.id}`}>Default category</Label>
                <Input
                  id={`cat-${ch.id}`}
                  value={ch.defaultCategory}
                  onChange={(e) =>
                    updateChannelDefaults(ch.id, { defaultCategory: e.target.value })
                  }
                  className="text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-[#c7ccd4]">Auto-enable synthetic / altered media disclosure</span>
              <Switch
                aria-label={`AI disclosure for ${ch.title}`}
                checked={ch.autoDisclosureAiContent}
                onCheckedChange={(checked) =>
                  updateChannelDefaults(ch.id, { autoDisclosureAiContent: checked })
                }
              />
            </div>

            <div className="text-[11px] text-[#78808e]">
              Default tags: {ch.defaultTags.join(' · ')}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#22262d]">
              <span className="font-mono text-[11px] text-[#6e7580] tabular-nums">
                Synced {formatInTimezone(ch.lastSyncedAt, settings.defaultTimezone)}
              </span>
              <div className="flex items-center gap-2">
                {ch.connectionStatus === 'disconnected' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      updateChannelDefaults(ch.id, { connectionStatus: 'connected' });
                      toast.success(`Simulated OAuth reconnect for ${ch.title} (demo state).`);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reconnect
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      updateChannelDefaults(ch.id, { connectionStatus: 'disconnected' });
                      toast.info(`${ch.title} disconnected (demo state).`);
                    }}
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                )}
              </div>
            </div>
          </Panel>
        ))}
      </div>

      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect YouTube Channel</DialogTitle>
            <DialogDescription>
              No YouTube client secrets are stored in browser code. Initiate OAuth through your NestJS backend once deployed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs text-[#c7ccd4]">
            <div className="rounded-md border border-[#262a31] bg-[#0f1114] p-3 font-mono text-[11px] leading-relaxed">
              GET {settings.apiBaseUrl.replace(/\/$/, '')}/channels/youtube/oauth/start
            </div>
            <p className="text-[#8f96a3] leading-relaxed">
              Required scopes: <span className="font-mono text-[#d4d7dc]">youtube.upload</span>,{' '}
              <span className="font-mono text-[#d4d7dc]">youtube.readonly</span>. Uploads default to Private until verified.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConnectOpen(false)}>
                Close
              </Button>
              <Button
                onClick={() => {
                  setConnectOpen(false);
                  toast.info('Backend OAuth redirect is handled by NestJS once live API mode is enabled.');
                }}
              >
                Acknowledge Contract
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
