import type {
  ApprovalStatus,
  JobStatus,
  ProductionJob,
  RenderKind,
  RevisionApproval,
  SceneItem,
  ScheduledPublication,
} from '../types/studio';

export interface PublishEligibilityResult {
  eligible: boolean;
  reasons: string[];
}

/**
 * Enforces the production publishing safety contract:
 * - Only approved production renders can be published.
 * - Demo/test fixtures, incomplete animations, animatic previews, and unapproved revisions are strictly blocked.
 */
export function evaluatePublishEligibility(params: {
  approval: RevisionApproval;
  renderKind: RenderKind;
  isDemoData: boolean;
  completedScenes: number;
  totalScenes: number;
  allowDemoPreviewSchedule?: boolean;
}): PublishEligibilityResult {
  const reasons: string[] = [];

  if (params.approval.status !== 'approved') {
    reasons.push(
      params.approval.status === 'invalidated'
        ? 'Approval was invalidated after a revision edit. Re-approve the latest revision first.'
        : 'Current revision has not been approved.'
    );
  }

  if (params.renderKind === 'none') {
    reasons.push('No production video render exists yet.');
  } else if (params.renderKind === 'animatic_preview') {
    reasons.push('Animatic previews cannot be published. Complete a full motion render first.');
  }

  if (params.totalScenes <= 0 || params.completedScenes < params.totalScenes) {
    reasons.push(
      `Animation incomplete (${params.completedScenes}/${params.totalScenes} scenes rendered).`
    );
  }

  if (params.isDemoData && !params.allowDemoPreviewSchedule) {
    reasons.push('Demo fixture videos are locked from live YouTube publishing.');
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Editing a scene invalidates prior approvals and bumps its revision number
 * so stale approvals can never accidentally authorize publishing changed content.
 */
export function invalidateApprovalOnEdit(
  approval: RevisionApproval,
  reason: string
): RevisionApproval {
  if (approval.status === 'approved' || approval.status === 'pending_review') {
    return {
      ...approval,
      status: 'invalidated',
      approvedAt: undefined,
      approvedBy: undefined,
      invalidationReason: reason,
    };
  }
  return {
    ...approval,
    invalidationReason: approval.invalidationReason ?? reason,
  };
}

/**
 * Marks the specific downstream artifacts of a scene stale when an upstream field changes.
 */
export function applySelectiveSceneInvalidation(
  scene: SceneItem,
  changeType: 'image_prompt' | 'dialogue' | 'motion_prompt' | 'camera_movement'
): SceneItem {
  const next: SceneItem = {
    ...scene,
    revision: scene.revision + 1,
  };

  if (changeType === 'image_prompt') {
    next.imageStatus = 'stale';
    next.motionStatus = 'stale';
  } else if (changeType === 'motion_prompt' || changeType === 'camera_movement') {
    next.motionStatus = 'stale';
  }

  return next;
}

/**
 * Safe state transitions for production queue jobs.
 * Never marks a failed job as completed without going through retry -> running.
 */
export function transitionJobStatus(
  job: ProductionJob,
  action: 'retry' | 'pause' | 'resume' | 'cancel'
): ProductionJob {
  const now = new Date().toISOString();

  if (action === 'retry') {
    if (job.status !== 'failed' && job.status !== 'cancelled') return job;
    return {
      ...job,
      status: 'running',
      errorMessage: undefined,
      failedStep: undefined,
      updatedAt: now,
    };
  }

  if (action === 'pause') {
    if (job.status !== 'running' && job.status !== 'queued') return job;
    return {
      ...job,
      status: 'paused',
      updatedAt: now,
    };
  }

  if (action === 'resume') {
    if (job.status !== 'paused') return job;
    return {
      ...job,
      status: 'running',
      updatedAt: now,
    };
  }

  if (action === 'cancel') {
    if (job.status === 'completed' || job.status === 'cancelled') return job;
    return {
      ...job,
      status: 'cancelled',
      updatedAt: now,
    };
  }

  return job;
}

export function isValidStatusLabel(status: ApprovalStatus): string {
  switch (status) {
    case 'approved':
      return 'Approved';
    case 'pending_review':
      return 'Pending Review';
    case 'invalidated':
      return 'Invalidated';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Draft';
  }
}

export function jobStatusLabel(status: JobStatus): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running';
    case 'paused':
      return 'Paused';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Completed';
  }
}

export function filterPublicationsByChannel(
  items: ScheduledPublication[],
  channelId: string
): ScheduledPublication[] {
  if (channelId === 'all') return items;
  return items.filter((item) => item.channelId === channelId);
}

export function containsRtlScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

export function calculateTotalSceneDuration(scenes: Pick<SceneItem, 'durationSeconds'>[]): number {
  return scenes.reduce((sum, s) => sum + Math.max(0, s.durationSeconds), 0);
}
