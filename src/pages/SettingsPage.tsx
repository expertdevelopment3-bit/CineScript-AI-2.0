import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { useEditorStore } from '../store/editor-store';

export function SettingsPage() {
  const { apiBaseUrl, setApiBaseUrl, defaultTimezone, setDefaultTimezone } = useEditorStore();
  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);
  const [diagMessage, setDiagMessage] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const { data: providers = [], refetch } = useQuery({
    queryKey: ['providers', apiBaseUrl],
    queryFn: () => api.getProviders(),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateProvider(id, { enabled }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['providers'] });
      toast.success('Provider configuration updated.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to update provider.');
    },
  });

  const testProviderMutation = useMutation({
    mutationFn: (id: string) => api.testProvider(id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['providers'] });
      toast.info(`${res.providerKey}: ${res.healthState} — ${res.lastHealthMessage}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Provider test failed.');
    },
  });

  const handleRunDiagnostics = async () => {
    setTesting(true);
    try {
      const readiness = await api.getReadiness();
      setDiagMessage(
        `Backend ${readiness.status.toUpperCase()} — PG: ${readiness.checks.postgresql?.ok ? 'OK' : 'ERR'}, FFmpeg: ${readiness.checks.ffmpeg?.available ? 'OK' : 'ERR'}, FFprobe: ${readiness.checks.ffprobe?.available ? 'OK' : 'ERR'}`
      );
      refetch();
    } catch (err) {
      setDiagMessage(err instanceof Error ? err.message : 'Backend disconnected');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-8 space-y-6">
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#22262d] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#f1f2f4]">Backend Connection</h2>
              <p className="text-xs text-[#8f96a3]">
                NestJS + PostgreSQL/Prisma API endpoint (localhost or ngrok HTTPS).
              </p>
            </div>
            <StatusText label="Live API" tone="nominal" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="set-api-url">API Base URL (VITE_API_BASE_URL)</Label>
              <Input
                id="set-api-url"
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div>
              <Label htmlFor="set-tz">Default publishing timezone</Label>
              <NativeSelect
                id="set-tz"
                value={defaultTimezone}
                onChange={(e) => setDefaultTimezone(e.target.value)}
                className="font-mono text-xs"
              >
                <option value="Asia/Karachi">Asia/Karachi (UTC+5)</option>
                <option value="UTC">UTC</option>
                <option value="Asia/Dubai">Asia/Dubai (UTC+4)</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
              </NativeSelect>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button variant="secondary" size="sm" onClick={handleRunDiagnostics} disabled={testing}>
              <Activity className="h-3.5 w-3.5" />
              {testing ? 'Checking...' : 'Run Readiness Diagnostic'}
            </Button>
            {diagMessage && <span className="text-xs text-[#a0a6b0]">{diagMessage}</span>}
          </div>
        </Panel>

        <Panel className="p-5 space-y-4">
          <div className="border-b border-[#22262d] pb-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Provider Configurations</h2>
            <p className="text-xs text-[#8f96a3]">
              Real server-side provider states. Paid APIs remain disabled unless ALLOW_PAID_APIS=true.
            </p>
          </div>
          <div className="divide-y divide-[#1f232a]">
            {providers.map((p: any) => (
              <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[#f1f2f4]">{p.displayName}</span>
                    <span className="font-mono text-[11px] text-[#78808e]">{p.modelId}</span>
                  </div>
                  <div className="text-xs text-[#8f96a3]">{p.lastHealthMessage}</div>
                </div>
                <div className="flex items-center gap-3">
                  <StatusText
                    label={p.healthState}
                    tone={
                      p.healthState === 'AVAILABLE'
                        ? 'nominal'
                        : p.healthState === 'DEGRADED' || p.healthState === 'RATE_LIMITED'
                        ? 'warning'
                        : p.healthState === 'UNAVAILABLE'
                        ? 'danger'
                        : 'neutral'
                    }
                  />
                  <Switch
                    checked={p.enabled}
                    onCheckedChange={(checked) =>
                      toggleMutation.mutate({ id: p.id, enabled: checked })
                    }
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => testProviderMutation.mutate(p.id)}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Test
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <aside className="xl:col-span-4 space-y-4">
        <Panel className="p-5 space-y-2 text-xs text-[#9aa1ad] leading-relaxed">
          <h3 className="text-sm font-semibold text-[#f1f2f4]">Security Guarantee</h3>
          <p>
            This frontend holds no Gemini, Shopify, or YouTube API keys. All secret credentials,
            encryption, and PostgreSQL persistence reside strictly inside the NestJS backend.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
