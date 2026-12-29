import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Panel } from '../components/ui/controls';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { formatDuration, formatElapsed, formatInTimezone } from '../lib/utils';
import { isValidStatusLabel, jobStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

export function DashboardPage() {
  const { setRoute, setSelectedProjectId, apiBaseUrl, defaultTimezone } = useEditorStore();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboard-overview', apiBaseUrl],
    queryFn: () => createStudioApi(apiBaseUrl).getDashboardOverview(),
    refetchInterval: (query) => {
      const jobs = query.state.data?.jobs ?? [];
      const hasActive = jobs.some((j: any) => j.status === 'running' || j.status === 'queued');
      return hasActive ? 4000 : false;
    },
  });

  if (isError) {
    return (
      <Panel className="p-8 text-center space-y-4">
        <div className="text-base font-semibold text-[#fb7185]">Backend disconnected</div>
        <p className="text-xs text-[#8f96a3]">
          {error instanceof Error ? error.message : 'Unable to load dashboard overview.'}
        </p>
        <Button size="sm" onClick={() => refetch()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Connection
        </Button>
      </Panel>
    );
  }

  const counters = data?.counters ?? {
    totalProjects: 0,
    activeProjects: 0,
    generationJobs: 0,
    failedJobs: 0,
    motionRendersReady: 0,
    scheduledUploads: 0,
  };
  const projects = data?.projects ?? [];
  const jobs = data?.jobs ?? [];
  const publications = data?.publications ?? [];
  const activity = data?.activity ?? [];
  const providers = data?.providers ?? [];

  const stats = [
    {
      label: 'Active projects',
      value: counters.activeProjects,
      note: `${counters.totalProjects} total in workspace`,
    },
    {
      label: 'Generation jobs',
      value: counters.generationJobs,
      note:
        counters.failedJobs > 0
          ? `${counters.failedJobs} failed awaiting retry`
          : 'No failed steps',
    },
    {
      label: 'Motion renders ready',
      value: counters.motionRendersReady,
      note: 'Excludes animatic previews',
    },
    {
      label: 'Scheduled uploads',
      value: counters.scheduledUploads,
      note: defaultTimezone,
    },
  ];

  return (
    <div className="space-y-8">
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Active Projects</h2>
            <Button variant="ghost" size="sm" onClick={() => setRoute('story-studio')}>
              Open Story Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          {projects.length === 0 ? (
            <Panel className="p-8 text-center space-y-3">
              <div className="text-sm font-medium text-[#f1f2f4]">No projects yet</div>
              <p className="text-xs text-[#8f96a3]">
                Create a Quick Short or import a multi-chapter story in Story Studio to get started.
              </p>
              <div className="flex justify-center gap-2">
                <Button size="sm" onClick={() => setRoute('quick-shorts')}>
                  Create Quick Short
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setRoute('story-studio')}>
                  Open Story Studio
                </Button>
              </div>
            </Panel>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {projects.map((project: any) => (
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
                        {project.format === 'short_9_16' ? '9:16 Short' : '16:9 Feature'} ·{' '}
                        {formatDuration(project.durationSeconds)}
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
          )}

          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">Scheduled Uploads</h2>
              <Button variant="ghost" size="sm" onClick={() => setRoute('calendar')}>
                View Calendar
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Panel className="overflow-x-auto">
              {publications.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8f96a3]">
                  No scheduled uploads yet.
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[600px]">
                  <thead className="border-b border-[#22262d] text-[#78808e]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Project</th>
                      <th className="py-2.5 px-3 font-medium">Channel</th>
                      <th className="py-2.5 px-3 font-medium">Release ({defaultTimezone})</th>
                      <th className="py-2.5 px-3 font-medium">Render</th>
                      <th className="py-2.5 px-4 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f232a]">
                    {publications.map((pub: any) => (
                      <tr key={pub.id} className="hover:bg-[#171a1f] transition-colors">
                        <td className="py-3 px-4 font-medium text-[#f1f2f4]">{pub.projectName}</td>
                        <td className="py-3 px-3 text-[#a0a6b0]">{pub.channelName}</td>
                        <td className="py-3 px-3 font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                          {formatInTimezone(pub.scheduledAt, defaultTimezone)}
                        </td>
                        <td className="py-3 px-3 text-[#8f96a3] whitespace-nowrap">
                          {pub.renderKind === 'motion_render'
                            ? 'Motion'
                            : pub.renderKind === 'animatic_preview'
                            ? 'Animatic'
                            : 'None'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <StatusText label={pub.status} tone="neutral" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
        </section>

        <aside className="xl:col-span-4 space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f1f2f4]">Production Queue</h2>
              <Button variant="ghost" size="sm" onClick={() => setRoute('queue')}>
                Manage
              </Button>
            </div>
            <Panel className="divide-y divide-[#1f232a]">
              {jobs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8f96a3]">
                  No generation jobs in queue.
                </div>
              ) : (
                jobs.slice(0, 4).map((job: any) => (
                  <div key={job.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#f1f2f4] truncate">
                          {job.projectName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-[#78808e] tabular-nums">
                          <span className="whitespace-nowrap">{job.stage}</span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">
                            {job.completedScenes}/{job.totalScenes} units
                          </span>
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
                ))
              )}
            </Panel>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[#f1f2f4]">Provider Health</h2>
            <Panel className="divide-y divide-[#1f232a]">
              {providers.map((prov: any) => (
                <div key={prov.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#f1f2f4] truncate">
                      {prov.name}
                    </div>
                    <div className="text-[11px] text-[#78808e] truncate">{prov.model}</div>
                  </div>
                  <StatusText
                    label={prov.status}
                    tone={
                      prov.status === 'AVAILABLE'
                        ? 'nominal'
                        : prov.status === 'DEGRADED' || prov.status === 'RATE_LIMITED'
                        ? 'warning'
                        : prov.status === 'UNAVAILABLE'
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
              {activity.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8f96a3]">No recent activity.</div>
              ) : (
                activity.slice(0, 5).map((ev: any) => (
                  <div key={ev.id} className="px-4 py-2.5 text-xs space-y-0.5">
                    <div className="text-[#d4d7dc]">
                      <span className="font-medium text-[#f1f2f4]">{ev.actor}</span> {ev.action}{' '}
                      <span className="font-mono text-[#8f96a3]">{ev.target}</span>
                    </div>
                    <div className="text-[11px] text-[#6e7580] font-mono">
                      {formatInTimezone(ev.timestamp, defaultTimezone)}
                    </div>
                  </div>
                ))
              )}
            </Panel>
          </section>
        </aside>
      </div>
    </div>
  );
}
