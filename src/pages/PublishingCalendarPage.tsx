import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createStudioApi } from '../api/client';
import { NativeSelect, Panel } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { formatInTimezone, formatShortDate } from '../lib/utils';
import { filterPublicationsByChannel, isValidStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

export function PublishingCalendarPage() {
  const { apiBaseUrl, defaultTimezone, setDefaultTimezone } = useEditorStore();
  const api = createStudioApi(apiBaseUrl);
  const [channelFilter, setChannelFilter] = useState<string>('all');

  const { data: publications = [], isLoading } = useQuery({
    queryKey: ['publishing-schedule', apiBaseUrl],
    queryFn: () => api.getPublishingSchedule(),
  });

  const { data: channels = [] } = useQuery({
    queryKey: ['youtube-channels', apiBaseUrl],
    queryFn: () => api.getYouTubeChannels(),
  });

  const filtered = filterPublicationsByChannel(publications, channelFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <NativeSelect
          aria-label="Filter by YouTube channel"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="w-52 h-9 text-xs"
        >
          <option value="all">All channels</option>
          {channels.map((ch: any) => (
            <option key={ch.id} value={ch.id}>
              {ch.title}
            </option>
          ))}
        </NativeSelect>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#78808e] whitespace-nowrap">Timezone:</span>
          <NativeSelect
            aria-label="Calendar timezone"
            value={defaultTimezone}
            onChange={(e) => setDefaultTimezone(e.target.value)}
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

      <Panel className="p-4 text-xs text-[#8f96a3]">
        Note: Scheduled tasks execute only while this local machine and worker process are running.
        Incomplete or unapproved chapters are placed on HOLD automatically.
      </Panel>

      <Panel className="overflow-x-auto">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-[#8f96a3]">Loading schedule...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8f96a3]">
            No scheduled publications yet. Approve a production render first to schedule it.
          </div>
        ) : (
          <table className="w-full text-left text-xs min-w-[760px]">
            <thead className="border-b border-[#22262d] text-[#78808e]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Video</th>
                <th className="py-2.5 px-3 font-medium">Channel</th>
                <th className="py-2.5 px-3 font-medium">Release ({defaultTimezone})</th>
                <th className="py-2.5 px-3 font-medium">Approval</th>
                <th className="py-2.5 px-3 font-medium">Visibility</th>
                <th className="py-2.5 px-4 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f232a]">
              {filtered.map((pub: any) => (
                <tr key={pub.id} className="hover:bg-[#171a1f]">
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#f1f2f4]">{pub.projectName}</div>
                    <div className="text-[11px] text-[#78808e]">
                      {pub.youtubeVideoId
                        ? `YouTube ID: ${pub.youtubeVideoId}`
                        : formatShortDate(pub.scheduledAt, defaultTimezone)}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#c7ccd4]">{pub.channelName}</td>
                  <td className="py-3 px-3 font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                    {formatInTimezone(pub.scheduledAt, defaultTimezone)}
                  </td>
                  <td className="py-3 px-3">
                    <StatusText label={isValidStatusLabel(pub.approvalStatus)} tone="neutral" />
                  </td>
                  <td className="py-3 px-3 capitalize text-[#a0a6b0]">{pub.visibility}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <StatusText
                      label={pub.holdReason ? `HOLD: ${pub.holdReason}` : pub.status}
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
        )}
      </Panel>
    </div>
  );
}
