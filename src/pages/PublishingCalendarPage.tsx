import { useState } from 'react';
import { Button } from '../components/ui/button';
import { NativeSelect, Panel } from '../components/ui/controls';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { formatInTimezone, formatShortDate } from '../lib/utils';
import { filterPublicationsByChannel, isValidStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

type ViewMode = 'month' | 'week' | 'list';

const DECEMBER_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const WEEK_DAYS = [27, 28, 29, 30, 31];

export function PublishingCalendarPage() {
  const { publications, channels, settings, updateSettings } = useEditorStore();
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [channelFilter, setChannelFilter] = useState<string>('all');

  const filtered = filterPublicationsByChannel(publications, channelFilter);

  const getItemsForDay = (day: number) =>
    filtered.filter((pub) => new Date(pub.scheduledAt).getUTCDate() === day);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-md border border-[#262a31] bg-[#0f1114] p-1">
            {(['month', 'week', 'list'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  viewMode === m ? 'bg-[#1e2126] text-white' : 'text-[#8f96a3] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <NativeSelect
            aria-label="Filter by YouTube channel"
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="w-52 h-9 text-xs"
          >
            <option value="all">All channels</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.title}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#78808e] whitespace-nowrap">Timezone:</span>
          <NativeSelect
            aria-label="Calendar timezone"
            value={settings.defaultTimezone}
            onChange={(e) => updateSettings({ defaultTimezone: e.target.value })}
            className="w-44 h-9 text-xs font-mono"
          >
            <option value="Asia/Karachi">Asia/Karachi (PKT)</option>
            <option value="UTC">UTC</option>
            <option value="America/New_York">America/New_York</option>
            <option value="Europe/London">Europe/London</option>
            <option value="Asia/Dubai">Asia/Dubai</option>
          </NativeSelect>
        </div>
      </div>

      {/* Month View */}
      {viewMode === 'month' && (
        <Panel className="overflow-hidden">
          <div className="px-4 py-3 border-b border-[#22262d] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#f1f2f4]">December 2026</h2>
            <span className="font-mono text-xs text-[#78808e] tabular-nums">
              {filtered.length} releases in view
            </span>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-7 border-b border-[#22262d] text-[11px] font-medium text-[#78808e]">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="px-2 py-2 border-r last:border-r-0 border-[#1f232a]">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
            {/* Dec 2026 starts on Tuesday (2 blank cells) */}
            <div className="min-h-[104px] border-r border-b border-[#1f232a] bg-[#0e1013]" />
            <div className="min-h-[104px] border-r border-b border-[#1f232a] bg-[#0e1013]" />
            {DECEMBER_DAYS.map((day) => {
              const items = getItemsForDay(day);
              const isToday = day === 27;
              return (
                <div
                  key={day}
                  className={`min-h-[104px] p-2 border-r border-b border-[#1f232a] ${
                    isToday ? 'bg-[#1a1315]' : 'bg-[#121417]'
                  }`}
                >
                  <div
                    className={`font-mono text-[11px] tabular-nums mb-1.5 ${
                      isToday ? 'text-[#fb7185] font-semibold' : 'text-[#8f96a3]'
                    }`}
                  >
                    {day}
                  </div>
                  <div className="space-y-1">
                    {items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setViewMode('list')}
                        className={`w-full rounded border px-1.5 py-1 text-left text-[10px] leading-tight cursor-pointer transition-colors ${
                          item.status === 'published'
                            ? 'border-[#1e462d] bg-[#102418] text-[#86efac]'
                            : item.status === 'scheduled'
                            ? 'border-[#5a4319] bg-[#241b0c] text-[#fcd34d]'
                            : 'border-[#591c27] bg-[#261116] text-[#fda4af]'
                        }`}
                      >
                        <div className="font-medium truncate">{item.projectName}</div>
                        <div className="truncate opacity-80">{item.channelName}</div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
              </div>
            </div>
          </div>
        </Panel>
      )}

      {/* Week View */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {WEEK_DAYS.map((day) => {
            const items = getItemsForDay(day);
            return (
              <Panel key={day} className="p-3 space-y-3 min-h-[260px]">
                <div className="border-b border-[#22262d] pb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#f1f2f4]">Dec {day}</span>
                  {day === 27 && <span className="text-[10px] text-[#fb7185]">Today</span>}
                </div>
                {items.length === 0 ? (
                  <p className="text-[11px] text-[#6e7580]">No scheduled uploads</p>
                ) : (
                  <div className="space-y-2.5">
                    {items.map((pub) => (
                      <div
                        key={pub.id}
                        className="rounded border border-[#262a31] bg-[#0f1114] p-2.5 space-y-1.5"
                      >
                        <SafeMediaFrame
                          src={pub.thumbnailUrl}
                          alt={pub.projectName}
                          aspectClass="aspect-video rounded"
                        />
                        <div className="text-xs font-medium text-[#f1f2f4] leading-snug">
                          {pub.projectName}
                        </div>
                        <div className="text-[11px] text-[#8f96a3]">{pub.channelName}</div>
                        <StatusText
                          label={
                            pub.status === 'blocked_unapproved'
                              ? 'Blocked'
                              : pub.status
                          }
                          tone={
                            pub.status === 'published'
                              ? 'nominal'
                              : pub.status === 'scheduled'
                              ? 'warning'
                              : 'danger'
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {/* List / History View */}
      {viewMode === 'list' && (
        <Panel className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[760px]">
            <thead className="border-b border-[#22262d] text-[#78808e]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Video</th>
                <th className="py-2.5 px-3 font-medium">Channel</th>
                <th className="py-2.5 px-3 font-medium">Release ({settings.defaultTimezone})</th>
                <th className="py-2.5 px-3 font-medium">Approval</th>
                <th className="py-2.5 px-3 font-medium">Visibility</th>
                <th className="py-2.5 px-4 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f232a]">
              {filtered.map((pub) => (
                <tr key={pub.id} className="hover:bg-[#171a1f]">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <SafeMediaFrame
                        src={pub.thumbnailUrl}
                        alt={pub.projectName}
                        aspectClass="w-14 h-9 rounded shrink-0"
                      />
                      <div>
                        <div className="font-medium text-[#f1f2f4]">{pub.projectName}</div>
                        <div className="text-[11px] text-[#78808e]">
                          {pub.youtubeVideoId
                            ? `YouTube ID: ${pub.youtubeVideoId}`
                            : formatShortDate(pub.scheduledAt, settings.defaultTimezone)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#c7ccd4]">{pub.channelName}</td>
                  <td className="py-3 px-3 font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                    {formatInTimezone(pub.scheduledAt, settings.defaultTimezone)}
                  </td>
                  <td className="py-3 px-3">
                    <StatusText
                      label={isValidStatusLabel(pub.approvalStatus)}
                      tone={
                        pub.approvalStatus === 'approved'
                          ? 'nominal'
                          : pub.approvalStatus === 'invalidated'
                          ? 'danger'
                          : 'warning'
                      }
                    />
                  </td>
                  <td className="py-3 px-3 capitalize text-[#a0a6b0]">{pub.visibility}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <StatusText
                      label={
                        pub.status === 'blocked_unapproved'
                          ? 'Blocked (Unapproved)'
                          : pub.status === 'published'
                          ? 'Published (Demo)'
                          : pub.status === 'failed'
                          ? 'Failed'
                          : 'Scheduled'
                      }
                      tone={
                        pub.status === 'published'
                          ? 'nominal'
                          : pub.status === 'scheduled'
                          ? 'warning'
                          : 'danger'
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
