import { useQuery } from '@tanstack/react-query';
import { ArrowRight, AlertTriangle, CheckCircle2, Clock, Film } from 'lucide-react';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { Panel } from '../components/ui/controls';
import { formatDuration, formatElapsed, formatInTimezone } from '../lib/utils';
import { isValidStatusLabel, jobStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

export function DashboardPage() {
  const {
    setRoute,
    setSelectedProjectId,
    projects,
    jobs,
    publications,
    activity,
    providers,
    settings,
  } = useEditorStore();

  // Demonstrate TanStack Query integration with the centralized NestJS/Mock API client
  const { isLoading } = useQuery({
    queryKey: ['dashboard-snapshot', settings.useMockAdapter, settings.apiBaseUrl],
    queryFn: () =>
      createStudioApi({
        baseUrl: settings.apiBaseUrl,
        useMockAdapter: settings.useMockAdapter,
      }).getDashboardSnapshot(),
  });

  const activeProjects = projects.filter((p) => p.status !== 'published').length;
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const failedJobs = jobs.filter((j) => j.status === 'failed').length;
  const completedVideos = projects.filter((p) => p.renderKind === 'motion_render').length;
  const scheduledUploads = publications.filter((p) => p.status === 'scheduled').length;

  const stats = [
    { label: 'Active projects', value: activeProjects, note: `${projects.length} total in workspace` },
    { label: 'Generation jobs', value: activeJobs, note: failedJobs > 0 ? `${failedJobs} failed awaiting retry` : 'No failed steps' },
    { label: 'Motion renders ready', value: completedVideos, note: 'Excludes animatic previews' },
    { label: 'Scheduled uploads', value: scheduledUploads, note: settings.defaultTimezone },
  ];

  return (
    <div className="space-y-8">
      {/* KPI strip with single hairline divider rhythm (no nested card soup) */}
      <section aria-label="Production summary">
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#262a31] rounded-lg bg-[#121417] divide-y lg:divide-y-0 lg:divide-x divide-[#262a31]">
          {stats.map((stat) => (
            <div key={stat.label} className="p-5">
              <div className="text-xs font-medium text-[#8f96a3]">{stat.label}</div>
              <div className="mt-2 font-[family-name:var(--font-display)] text-3xl font-semibold text-[#f1f2f4] tabular-nums">
                {isLoading ? '—' : stat.value}
              </div>
              <div className="mt-1 text-xs text-[#6e7580]">{stat.note}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Main split: Active projects + Right rail for queue & provider health */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Active projects */}
        <section className="xl:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Active Projects</h2>
            <Button variant="ghost" size="sm" onClick={() => setRoute('story-studio')}>
              Open Story Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {projects.map((project) => (
              <Panel key={project.id} className="overflow-hidden flex flex-col">
                <SafeMediaFrame
                  src={project.thumbnailUrl}
                  alt={project.title}
                  aspectClass="aspect-video"
                  fallbackLabel={project.title}
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-[#e4e7ec]">
                    <span className="font-mono tabular-nums">
                      {project.format === 'short_9_16' ? '9:16 Short' : '16:9 Feature'} · {formatDuration(project.durationSeconds)}
                    </span>
                    <span>
                      {project.renderKind === 'motion_render'
                        ? 'Motion Render'
                        : project.renderKind === 'animatic_preview'
                        ? 'Animatic Preview'
                        : 'No Render'}
                    </span>
                  </div>
                </SafeMediaFrame>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold text-[#f1f2f4] leading-snug">
                      {project.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8f96a3]">
                      <span>{project.language}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Rev {project.revision}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {project.completedScenes}/{project.sceneCount} scenes
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-[#22262d]">
                    <StatusText
                      label={isValidStatusLabel(project.approval.status)}
                      tone={
                        project.approval.status === 'approved'
                          ? 'nominal'
                          : project.approval.status === 'invalidated'
                          ? 'danger'
                          : project.approval.status === 'pending_review'
                          ? 'warning'
                          : 'neutral'
                      }
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedProjectId(project.id);
                        setRoute('scene-editor');
                      }}
                    >
                      Edit Scenes
                    </Button>
                  </div>
                </div>
              </Panel>
            ))}
          </div>

          {/* Scheduled uploads preview table */}
          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">Scheduled Uploads</h2>
              <Button variant="ghost" size="sm" onClick={() => setRoute('calendar')}>
                View Calendar
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Panel className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="border-b border-[#22262d] text-[#78808e]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Project</th>
                    <th className="py-2.5 px-3 font-medium">Channel</th>
                    <th className="py-2.5 px-3 font-medium">Release ({settings.defaultTimezone})</th>
                    <th className="py-2.5 px-3 font-medium">Render</th>
                    <th className="py-2.5 px-4 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1f232a]">
                  {publications.map((pub) => (
                    <tr key={pub.id} className="hover:bg-[#171a1f] transition-colors">
                      <td className="py-3 px-4 font-medium text-[#f1f2f4]">{pub.projectName}</td>
                      <td className="py-3 px-3 text-[#a0a6b0]">{pub.channelName}</td>
                      <td className="py-3 px-3 font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                        {formatInTimezone(pub.scheduledAt, settings.defaultTimezone)}
                      </td>
                      <td className="py-3 px-3 text-[#8f96a3] whitespace-nowrap">
                        {pub.renderKind === 'motion_render' ? 'Motion' : pub.renderKind === 'animatic_preview' ? 'Animatic' : 'None'}
                      </td>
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
          </div>
        </section>

        {/* Right rail: Generation queue + Provider health + Recent activity */}
        <aside className="xl:col-span-4 space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">Production Queue</h2>
              <Button variant="ghost" size="sm" onClick={() => setRoute('queue')}>
                Manage
              </Button>
            </div>
            <Panel className="divide-y divide-[#1f232a]">
              {jobs.slice(0, 4).map((job) => (
                <div key={job.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#f1f2f4] truncate">
                        {job.projectName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-[#78808e] tabular-nums">
                        <span className="whitespace-nowrap">{job.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">{job.completedScenes}/{job.totalScenes} scenes</span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">{formatElapsed(job.elapsedSeconds)}</span>
                      </div>
                    </div>
                    <StatusText
                      label={jobStatusLabel(job.status)}
                      tone={
                        job.status === 'completed'
                          ? 'nominal'
                          : job.status === 'failed'
                          ? 'danger'
                          : job.status === 'running'
                          ? 'warning'
                          : 'neutral'
                      }
                    />
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#1f232a] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        job.status === 'failed'
                          ? 'bg-[#e11d48]'
                          : job.status === 'completed'
                          ? 'bg-[#16a34a]'
                          : 'bg-[#c81e37]'
                      }`}
                      style={{ width: `${Math.max(2, job.progressPercent)}%` }}
                    />
                  </div>
                  {job.errorMessage && (
                    <p className="text-xs text-[#fda4af] leading-relaxed">{job.errorMessage}</p>
                  )}
                </div>
              ))}
            </Panel>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Provider Health</h2>
            <Panel className="divide-y divide-[#1f232a]">
              {providers.map((prov) => (
                <div key={prov.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#f1f2f4] truncate">
                      {prov.name}
                    </div>
                    <div className="text-[11px] text-[#78808e] truncate">{prov.model}</div>
                  </div>
                  <StatusText
                    label={
                      prov.status === 'operational'
                        ? 'Nominal'
                        : prov.status === 'degraded'
                        ? 'Degraded'
                        : prov.status === 'mocked'
                        ? 'Mocked'
                        : 'Offline'
                    }
                    tone={
                      prov.status === 'operational'
                        ? 'nominal'
                        : prov.status === 'degraded'
                        ? 'warning'
                        : prov.status === 'offline'
                        ? 'danger'
                        : 'neutral'
                    }
                  />
                </div>
              ))}
            </Panel>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Recent Activity</h2>
            <Panel className="divide-y divide-[#1f232a]">
              {activity.slice(0, 5).map((ev) => {
                const Icon =
                  ev.kind === 'failure'
                    ? AlertTriangle
                    : ev.kind === 'approval'
                    ? CheckCircle2
                    : ev.kind === 'generation'
                    ? Film
                    : Clock;
                return (
                  <div key={ev.id} className="px-4 py-3 flex items-start gap-2.5 text-xs">
                    <Icon
                      className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${
                        ev.kind === 'failure'
                          ? 'text-[#fb7185]'
                          : ev.kind === 'approval'
                          ? 'text-[#4ade80]'
                          : 'text-[#8f96a3]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-[#c7ccd4] leading-snug">
                        <span className="font-medium text-[#f1f2f4]">{ev.actor}</span>{' '}
                        {ev.action}{' '}
                        <span className="text-[#f1f2f4]">{ev.target}</span>
                      </p>
                      <div className="mt-0.5 font-mono text-[10px] text-[#6e7580] tabular-nums">
                        {formatInTimezone(ev.timestamp, settings.defaultTimezone)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </Panel>
          </section>
        </aside>
      </div>
    </div>
  );
}
