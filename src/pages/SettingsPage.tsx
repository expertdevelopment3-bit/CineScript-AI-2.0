import { useState } from 'react';
import { Activity, Save } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { useEditorStore } from '../store/editor-store';
import type { StorageProvider } from '../types/studio';

export function SettingsPage() {
  const { settings, updateSettings, providers } = useEditorStore();
  const [diagMessage, setDiagMessage] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const handleRunDiagnostics = async () => {
    setTesting(true);
    const api = createStudioApi({
      baseUrl: settings.apiBaseUrl,
      useMockAdapter: settings.useMockAdapter,
    });
    const res = await api.testBackendConnection();
    setDiagMessage(res.message);
    setTesting(false);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-8 space-y-6">
        {/* Backend connection */}
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#22262d] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#f1f2f4]">Backend Connection</h2>
              <p className="text-xs text-[#8f96a3]">
                Configure the separate NestJS + PostgreSQL/Prisma API endpoint (ngrok HTTPS supported).
              </p>
            </div>
            <StatusText
              label={settings.useMockAdapter ? 'Mock Adapter' : 'Live API'}
              tone={settings.useMockAdapter ? 'warning' : 'nominal'}
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-[#262a31] bg-[#0f1114] p-3.5">
            <div>
              <div className="text-xs font-medium text-[#f1f2f4]">Use isolated mock API adapter</div>
              <div className="text-[11px] text-[#78808e]">
                Keep enabled during frontend development to use labeled demo fixtures.
              </div>
            </div>
            <Switch
              checked={settings.useMockAdapter}
              onCheckedChange={(checked) => updateSettings({ useMockAdapter: checked })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="set-api-url">API Base URL (VITE_API_BASE_URL / NEXT_PUBLIC_API_BASE_URL)</Label>
              <Input
                id="set-api-url"
                value={settings.apiBaseUrl}
                onChange={(e) => updateSettings({ apiBaseUrl: e.target.value })}
                className="font-mono text-xs"
              />
            </div>
            <div>
              <Label htmlFor="set-tz">Default publishing timezone</Label>
              <NativeSelect
                id="set-tz"
                value={settings.defaultTimezone}
                onChange={(e) => updateSettings({ defaultTimezone: e.target.value })}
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
              {testing ? 'Checking...' : 'Run Connection Diagnostic'}
            </Button>
            {diagMessage && <span className="text-xs text-[#a0a6b0]">{diagMessage}</span>}
          </div>
        </Panel>

        {/* AI & Voice providers (no API keys stored in browser!) */}
        <Panel className="p-5 space-y-4">
          <div className="border-b border-[#22262d] pb-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">AI & Voice Providers</h2>
            <p className="text-xs text-[#8f96a3]">
              Model routing preferences sent to NestJS. Provider API keys remain strictly server-side.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="set-script">Script & continuity model</Label>
              <NativeSelect
                id="set-script"
                value={settings.aiProviders.scriptModel}
                onChange={(e) =>
                  updateSettings({
                    aiProviders: { ...settings.aiProviders, scriptModel: e.target.value },
                  })
                }
                className="text-xs"
              >
                <option>gemini-2.5-pro (backend)</option>
                <option>claude-sonnet-4 (backend)</option>
                <option>gpt-4.1 (backend)</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="set-img">Storyboard image model</Label>
              <NativeSelect
                id="set-img"
                value={settings.aiProviders.imageModel}
                onChange={(e) =>
                  updateSettings({
                    aiProviders: { ...settings.aiProviders, imageModel: e.target.value },
                  })
                }
                className="text-xs"
              >
                <option>imagen-3-studio</option>
                <option>flux-dev-lora</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="set-motion">Motion synthesis provider</Label>
              <NativeSelect
                id="set-motion"
                value={settings.aiProviders.motionModel}
                onChange={(e) =>
                  updateSettings({
                    aiProviders: { ...settings.aiProviders, motionModel: e.target.value },
                  })
                }
                className="text-xs"
              >
                <option>kling-v1.6-pro</option>
                <option>runway-gen4-turbo</option>
                <option>veo-2-standard</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="set-voice">Voice provider</Label>
              <NativeSelect
                id="set-voice"
                value={settings.aiProviders.voiceProvider}
                onChange={(e) =>
                  updateSettings({
                    aiProviders: { ...settings.aiProviders, voiceProvider: e.target.value },
                  })
                }
                className="text-xs"
              >
                <option value="elevenlabs">ElevenLabs Multilingual</option>
                <option value="azure_neural">Azure Neural TTS (Urdu)</option>
                <option value="openai_tts">OpenAI Audio TTS</option>
                <option value="local_piper">Local Piper (Self-hosted)</option>
              </NativeSelect>
            </div>
          </div>
        </Panel>

        {/* Storage & Rendering */}
        <Panel className="p-5 space-y-4">
          <div className="border-b border-[#22262d] pb-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Storage & Rendering</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="set-stor">Primary storage adapter</Label>
              <NativeSelect
                id="set-stor"
                value={settings.storage.primaryProvider}
                onChange={(e) =>
                  updateSettings({
                    storage: {
                      ...settings.storage,
                      primaryProvider: e.target.value as StorageProvider,
                    },
                  })
                }
                className="text-xs"
              >
                <option value="local_private">Local Private Storage</option>
                <option value="shopify_files">Shopify Files (eligible assets)</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="set-res">Default render resolution</Label>
              <NativeSelect
                id="set-res"
                value={settings.rendering.resolution}
                onChange={(e) =>
                  updateSettings({
                    rendering: {
                      ...settings.rendering,
                      resolution: e.target.value as '1080x1920' | '1920x1080' | '1440x2560',
                    },
                  })
                }
                className="text-xs font-mono"
              >
                <option value="1080x1920">1080×1920 (Vertical 9:16)</option>
                <option value="1920x1080">1920×1080 (Landscape 16:9)</option>
                <option value="1440x2560">1440×2560 (2K Vertical)</option>
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="set-fps">Frame rate & codec</Label>
              <div className="flex gap-2">
                <NativeSelect
                  id="set-fps"
                  value={String(settings.rendering.fps)}
                  onChange={(e) =>
                    updateSettings({
                      rendering: { ...settings.rendering, fps: Number(e.target.value) as 24 | 30 },
                    })
                  }
                  className="text-xs font-mono"
                >
                  <option value="24">24 fps</option>
                  <option value="30">30 fps</option>
                </NativeSelect>
                <NativeSelect
                  aria-label="Video codec"
                  value={settings.rendering.codec}
                  onChange={(e) =>
                    updateSettings({
                      rendering: { ...settings.rendering, codec: e.target.value as 'h264' | 'h265' },
                    })
                  }
                  className="text-xs font-mono"
                >
                  <option value="h264">H.264</option>
                  <option value="h265">H.265</option>
                </NativeSelect>
              </div>
            </div>
            <div>
              <Label htmlFor="set-tok">Daily token budget</Label>
              <Input
                id="set-tok"
                type="number"
                value={settings.usageLimits.dailyTokenBudget}
                onChange={(e) =>
                  updateSettings({
                    usageLimits: {
                      ...settings.usageLimits,
                      dailyTokenBudget: Math.max(0, Number(e.target.value)),
                    },
                  })
                }
                className="font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              size="sm"
              onClick={() => toast.success('Workspace configuration saved to local session state.')}
            >
              <Save className="h-3.5 w-3.5" />
              Save Settings
            </Button>
          </div>
        </Panel>
      </div>

      {/* Right: Diagnostics summary */}
      <aside className="xl:col-span-4 space-y-4">
        <Panel className="p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#f1f2f4]">System Diagnostics</h2>
          <div className="divide-y divide-[#1f232a]">
            {providers.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-[#f1f2f4] font-medium truncate">{p.name}</div>
                  <div className="text-[11px] text-[#78808e] truncate">{p.endpointNote}</div>
                </div>
                <StatusText
                  label={p.latencyMs ? `${p.latencyMs}ms` : p.status}
                  tone={
                    p.status === 'operational'
                      ? 'nominal'
                      : p.status === 'degraded'
                      ? 'warning'
                      : 'neutral'
                  }
                />
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-5 space-y-2 text-xs text-[#9aa1ad] leading-relaxed">
          <h3 className="text-sm font-semibold text-[#f1f2f4]">Security Guarantee</h3>
          <p>
            This frontend holds no Gemini, Shopify, or YouTube API keys. All secret credentials
            and Prisma/PostgreSQL persistence reside strictly inside the separate NestJS backend.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
