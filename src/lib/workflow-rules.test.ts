import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySelectiveSceneInvalidation,
  calculateTotalSceneDuration,
  containsRtlScript,
  evaluatePublishEligibility,
  invalidateApprovalOnEdit,
  transitionJobStatus,
} from './workflow-rules';
import type { ProductionJob, SceneItem } from '../types/studio';

test('evaluatePublishEligibility blocks demo fixtures, animatics, unapproved, and incomplete scenes', () => {
  const blocked = evaluatePublishEligibility({
    approval: { revision: 1, status: 'pending_review' },
    renderKind: 'animatic_preview',
    isDemoData: true,
    completedScenes: 3,
    totalScenes: 5,
  });
  assert.equal(blocked.eligible, false);
  assert.equal(blocked.reasons.length, 4);

  const allowed = evaluatePublishEligibility({
    approval: { revision: 2, status: 'approved' },
    renderKind: 'motion_render',
    isDemoData: false,
    completedScenes: 5,
    totalScenes: 5,
  });
  assert.equal(allowed.eligible, true);
  assert.deepEqual(allowed.reasons, []);
});

test('invalidateApprovalOnEdit invalidates previously approved revisions', () => {
  const next = invalidateApprovalOnEdit(
    { revision: 3, status: 'approved', approvedBy: 'Director', approvedAt: '2026-12-01T00:00:00Z' },
    'Dialogue edited'
  );
  assert.equal(next.status, 'invalidated');
  assert.equal(next.approvedBy, undefined);
  assert.equal(next.invalidationReason, 'Dialogue edited');
});

test('applySelectiveSceneInvalidation marks downstream artifacts stale appropriately', () => {
  const baseScene: SceneItem = {
    id: 'sc_1',
    projectId: 'p_1',
    index: 1,
    title: 'Opening',
    durationSeconds: 12,
    thumbnailUrl: '',
    backgroundPrompt: '',
    imagePrompt: 'old',
    motionPrompt: 'pan',
    cameraMovement: 'static',
    expression: 'calm',
    gesture: 'none',
    soundEffects: [],
    narration: '',
    narrationIsRtl: false,
    visibleCharacterIds: [],
    dialogues: [],
    subtitleText: '',
    subtitleIsRtl: false,
    imageStatus: 'ready',
    motionStatus: 'ready',
    revision: 1,
  };

  const afterMotionEdit = applySelectiveSceneInvalidation(baseScene, 'motion_prompt');
  assert.equal(afterMotionEdit.imageStatus, 'ready');
  assert.equal(afterMotionEdit.motionStatus, 'stale');
  assert.equal(afterMotionEdit.revision, 2);

  const afterImageEdit = applySelectiveSceneInvalidation(baseScene, 'image_prompt');
  assert.equal(afterImageEdit.imageStatus, 'stale');
  assert.equal(afterImageEdit.motionStatus, 'stale');
});

test('transitionJobStatus never auto-completes a failed job', () => {
  const failedJob: ProductionJob = {
    id: 'j1',
    projectId: 'p1',
    projectName: 'Test',
    stage: 'voice_synthesis',
    status: 'failed',
    progressPercent: 50,
    elapsedSeconds: 100,
    completedScenes: 2,
    totalScenes: 4,
    providerModel: 'mock',
    promptTokens: 10,
    completionTokens: 5,
    errorMessage: '429 rate limit',
    retryable: true,
    isDemoData: true,
    renderKind: 'none',
    startedAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:01:00Z',
  };

  const retried = transitionJobStatus(failedJob, 'retry');
  assert.equal(retried.status, 'running');
  assert.equal(retried.errorMessage, undefined);
  assert.equal(retried.progressPercent, 50);

  const paused = transitionJobStatus(retried, 'pause');
  assert.equal(paused.status, 'paused');

  const resumed = transitionJobStatus(paused, 'resume');
  assert.equal(resumed.status, 'running');

  const cancelled = transitionJobStatus(resumed, 'cancel');
  assert.equal(cancelled.status, 'cancelled');
});

test('containsRtlScript detects Urdu text accurately', () => {
  assert.equal(containsRtlScript('ہر پتھر ایک کہانی یاد رکھتا ہے'), true);
  assert.equal(containsRtlScript('Twilight over Lahore courtyard'), false);
});

test('calculateTotalSceneDuration sums positive durations', () => {
  assert.equal(
    calculateTotalSceneDuration([{ durationSeconds: 18 }, { durationSeconds: 14 }, { durationSeconds: 20 }]),
    52
  );
});
