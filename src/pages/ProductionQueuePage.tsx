import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Pause, Play, RefreshCw, RotateCcw, Square } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Panel } from '../components/ui/controls';
import { StatusText } from '../components/ui/media-frame';
import { formatElapsed, formatInTimezone } from '../lib/utils';
import { jobStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';
import type { JobStatus } from '../types/studio';

export function ProductionQueuePage() {
  const { apiBaseUrl, defaultTimezone } = useEditorStore();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | JobStatus>('all');
  const api = createStudioApi(apiBaseUrl);

  const { data: jobs = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['jobs', apiBaseUrl],
    queryFn: () => api.getJobs(),
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      const active = list.some(
        (j: any) => j.status === 'running' || j.status === 'queued' || j.status === 'waiting_provider'
      );
      return active ? 3000 : false;
    },
  });

  const actionMutation = useMutation({
    mutationFn: async ({ jobId, action }: { jobId: string; action: 'retry' | 'cancel' | 'resume' }) => {
      if (action === 'retry') return api.retryJob(jobId);
      if (action === 'cancel') return api.cancelJob(jobId);
      return api.resumeJob(jobId);
    },
    onSuccess: (_, vars) => {
      toast.success(`Job ${vars.action} dispatched.`);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Job action failed');
    },
  });

  if (isError) {
    return (
      <Panel className="p-8 text-center space-y-3">
        <div className="text-sm font-semibold text-[#fb7185]">Backend disconnected</div>
        <Button size="sm" onClick={() => refetch()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Connection
        </Button>
      </Panel>
    );
  }

  const filtered = filter === 'all' ? jobs : jobs.filter((j: any) => j.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#262a31] bg-[#0f1114] p-1">
          {(['all', 'running', 'queued', 'paused', 'failed', 'completed', 'cancelled'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  filter === st
                    ? 'bg-[#1e2126] text-white'
                    : 'text-[#8f96a3] hover:text-white'
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>

        <span className="text-xs text-[#78808e]">
          PostgreSQL-backed pg-boss queue · Adaptive polling stops on terminal states
        </span>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          <Panel className="p-10 text-center text-sm text-[#8f96a3]">Loading jobs...</Panel>
        ) : filtered.length === 0 ? (
          <Panel className="p-10 text-center text-sm text-[#8f96a3]">
            No jobs in "{filter}" state.
          </Panel>
        ) : (
          filtered.map((job: any) => (
            <Panel key={job.id} className="p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h2 className="text-base font-semibold text-[#f1f2f4]">{job.projectName}</h2>
                    <span className="font-mono text-xs text-[#78808e]">{job.id}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#8f96a3]">
                    <span>
                      Stage: <span className="text-[#d4d7dc]">{job.stage}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Model: <span className="font-mono text-[#d4d7dc]">{job.providerModel}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Started {formatInTimezone(job.startedAt, defaultTimezone)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <StatusText
                    label={jobStatusLabel(job.status)}
                    tone={
                      job.status === 'completed'
                        ? 'nominal'
                        : job.status === 'failed' || job.status === 'cancelled'
                        ? 'danger'
                        : job.status === 'running'
                        ? 'warning'
                        : 'neutral'
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-[#a0a6b0]">
                    Units: {job.completedScenes}/{job.totalScenes}
                  </span>
                  <span className="text-[#f1f2f4]">{job.progressPercent}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#1e2126] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      job.status === 'completed'
                        ? 'bg-[#16a34a]'
                        : job.status === 'failed'
                        ? 'bg-[#e11d48]'
                        : job.status === 'paused'
                        ? 'bg-[#d97706]'
                        : 'bg-[#c81e37]'
                    }`}
                    style={{ width: `${job.progressPercent}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-[#22262d] pt-3 text-xs">
                <div>
                  <div className="text-[#78808e]">Elapsed time</div>
                  <div className="mt-0.5 font-mono text-[#f1f2f4] tabular-nums">
                    {formatElapsed(job.elapsedSeconds)}
                  </div>
                </div>
                <div>
                  <div className="text-[#78808e]">Prompt tokens</div>
                  <div className="mt-0.5 font-mono text-[#f1f2f4] tabular-nums">
                    {job.promptTokens.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[#78808e]">Completion tokens</div>
                  <div className="mt-0.5 font-mono text-[#f1f2f4] tabular-nums">
                    {job.completionTokens.toLocaleString()}
                  </div>
                </div>
              </div>

              {job.errorMessage && (
                <div className="rounded-md border border-[#591c27] bg-[#241014] p-3 text-xs text-[#fda4af] space-y-1">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Failed Step: {job.failedStep || job.stage}</span>
                  </div>
                  <p className="pl-6">{job.errorMessage}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#22262d] pt-3">
                {(job.status === 'failed' || job.status === 'cancelled') && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => actionMutation.mutate({ jobId: job.id, action: 'retry' })}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Failed Step
                  </Button>
                )}
                {job.status === 'paused' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => actionMutation.mutate({ jobId: job.id, action: 'resume' })}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </Button>
                )}
                {(job.status === 'running' || job.status === 'queued' || job.status === 'paused') && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => actionMutation.mutate({ jobId: job.id, action: 'cancel' })}
                  >
                    <Square className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                )}
              </div>
            </Panel>
          ))
        )}
      </div>
    </div>
  );
}
