import { create } from 'zustand';
import {
  DEFAULT_STUDIO_SETTINGS,
  DEMO_ACTIVITY,
  DEMO_CAMPAIGNS,
  DEMO_CHANNELS,
  DEMO_CHARACTERS,
  DEMO_JOBS,
  DEMO_MEDIA_ASSETS,
  DEMO_PROJECTS,
  DEMO_PROVIDER_HEALTH,
  DEMO_PUBLICATIONS,
  DEMO_QUICK_SHORT_DRAFT,
  DEMO_SCENES,
} from '../data/demo-fixtures';
import {
  applySelectiveSceneInvalidation,
  invalidateApprovalOnEdit,
  transitionJobStatus,
} from '../lib/workflow-rules';
import type {
  ActivityEvent,
  AppRoute,
  CharacterProfile,
  MediaAsset,
  ProductionJob,
  ProjectSummary,
  ProviderHealth,
  QuickShortDraft,
  SceneItem,
  ScheduledPublication,
  StoryCampaign,
  StudioSettings,
  YouTubeChannel,
} from '../types/studio';

interface EditorStoreState {
  // Navigation & layout state
  activeRoute: AppRoute;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;

  // Selected entity state
  selectedProjectId: string;
  selectedCampaignId: string;
  selectedChapterId: string;
  selectedCharacterId: string;
  selectedSceneId: string;
  playheadSeconds: number;
  isPlayingPreview: boolean;
  rtlInterfaceHints: boolean;

  // Working demo state (isolated behind explicit mock adapter)
  settings: StudioSettings;
  projects: ProjectSummary[];
  campaigns: StoryCampaign[];
  characters: CharacterProfile[];
  scenes: SceneItem[];
  mediaAssets: MediaAsset[];
  jobs: ProductionJob[];
  publications: ScheduledPublication[];
  channels: YouTubeChannel[];
  providers: ProviderHealth[];
  activity: ActivityEvent[];
  quickShortDraft: QuickShortDraft;

  // Navigation actions
  setRoute: (route: AppRoute) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setSelectedProjectId: (id: string) => void;
  setSelectedCampaignId: (id: string) => void;
  setSelectedChapterId: (id: string) => void;
  setSelectedCharacterId: (id: string) => void;
  setSelectedSceneId: (id: string) => void;
  setPlayheadSeconds: (sec: number) => void;
  setIsPlayingPreview: (playing: boolean) => void;
  setRtlInterfaceHints: (enabled: boolean) => void;

  // Settings
  updateSettings: (patch: Partial<StudioSettings>) => void;

  // Quick Shorts actions
  updateQuickShortDraft: (patch: Partial<QuickShortDraft>) => void;
  approveQuickShort: () => void;
  upgradeQuickShortToMotion: () => void;
  queueQuickShortJob: (title: string) => void;

  // Story Studio actions
  updateChapter: (
    campaignId: string,
    chapterId: string,
    patch: Partial<StoryCampaign['chapters'][number]>
  ) => void;
  approveChapterGate: (
    campaignId: string,
    chapterId: string,
    gate: 'storyApproval' | 'visualApproval' | 'videoApproval'
  ) => void;
  addCampaign: (campaign: StoryCampaign) => void;
  addChapterToCampaign: (campaignId: string, title: string, summary: string) => void;

  // Character Studio actions
  addCharacter: (character: CharacterProfile) => void;
  updateCharacter: (id: string, patch: Partial<CharacterProfile>) => void;
  toggleCharacterLock: (id: string) => void;

  // Scene Editor actions
  updateScene: (
    sceneId: string,
    patch: Partial<SceneItem>,
    invalidationType?: 'image_prompt' | 'dialogue' | 'motion_prompt' | 'camera_movement'
  ) => void;
  updateDialogueLine: (sceneId: string, dialogueId: string, text: string, speakerId?: string) => void;
  addDialogueLine: (sceneId: string, speakerId: string, text: string, isRtl: boolean) => void;
  regenerateSceneTarget: (
    sceneId: string,
    target: 'scene' | 'image' | 'dialogue' | 'motion',
    dialogueId?: string
  ) => void;

  // Queue actions
  applyJobAction: (jobId: string, action: 'retry' | 'pause' | 'resume' | 'cancel') => void;

  // Publishing & Calendar actions
  schedulePublication: (pub: ScheduledPublication) => void;
  updateChannelDefaults: (channelId: string, patch: Partial<YouTubeChannel>) => void;
}

export const useEditorStore = create<EditorStoreState>((set) => ({
  activeRoute: 'dashboard',
  sidebarCollapsed: false,
  mobileNavOpen: false,

  selectedProjectId: DEMO_PROJECTS[0].id,
  selectedCampaignId: DEMO_CAMPAIGNS[0].id,
  selectedChapterId: DEMO_CAMPAIGNS[0].chapters[0].id,
  selectedCharacterId: DEMO_CHARACTERS[0].id,
  selectedSceneId: DEMO_SCENES[0].id,
  playheadSeconds: 4.5,
  isPlayingPreview: false,
  rtlInterfaceHints: false,

  settings: DEFAULT_STUDIO_SETTINGS,
  projects: DEMO_PROJECTS,
  campaigns: DEMO_CAMPAIGNS,
  characters: DEMO_CHARACTERS,
  scenes: DEMO_SCENES,
  mediaAssets: DEMO_MEDIA_ASSETS,
  jobs: DEMO_JOBS,
  publications: DEMO_PUBLICATIONS,
  channels: DEMO_CHANNELS,
  providers: DEMO_PROVIDER_HEALTH,
  activity: DEMO_ACTIVITY,
  quickShortDraft: DEMO_QUICK_SHORT_DRAFT,

  setRoute: (route) => set({ activeRoute: route, mobileNavOpen: false }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  setSelectedProjectId: (id) => set({ selectedProjectId: id }),
  setSelectedCampaignId: (id) =>
    set((s) => {
      const camp = s.campaigns.find((c) => c.id === id);
      return {
        selectedCampaignId: id,
        selectedChapterId: camp?.chapters[0]?.id ?? '',
      };
    }),
  setSelectedChapterId: (id) => set({ selectedChapterId: id }),
  setSelectedCharacterId: (id) => set({ selectedCharacterId: id }),
  setSelectedSceneId: (id) => set({ selectedSceneId: id }),
  setPlayheadSeconds: (sec) => set({ playheadSeconds: Math.max(0, sec) }),
  setIsPlayingPreview: (playing) => set({ isPlayingPreview: playing }),
  setRtlInterfaceHints: (enabled) => set({ rtlInterfaceHints: enabled }),

  updateSettings: (patch) =>
    set((s) => ({
      settings: { ...s.settings, ...patch },
    })),

  updateQuickShortDraft: (patch) =>
    set((s) => {
      const contentChanged =
        patch.scriptText !== undefined ||
        patch.topic !== undefined ||
        patch.artStyle !== undefined ||
        patch.durationSeconds !== undefined;
      return {
        quickShortDraft: {
          ...s.quickShortDraft,
          ...patch,
          revision: contentChanged ? s.quickShortDraft.revision + 1 : s.quickShortDraft.revision,
          approval: contentChanged
            ? invalidateApprovalOnEdit(
                s.quickShortDraft.approval,
                'Draft modified; re-approval required before publishing.'
              )
            : s.quickShortDraft.approval,
        },
      };
    }),

  approveQuickShort: () =>
    set((s) => ({
      quickShortDraft: {
        ...s.quickShortDraft,
        approval: {
          revision: s.quickShortDraft.revision,
          status: 'approved',
          approvedBy: 'Studio Director (Demo)',
          approvedAt: new Date().toISOString(),
          notes:
            s.quickShortDraft.renderKind === 'motion_render'
              ? 'Motion render approved.'
              : 'Approved preview draft (upgrade to full motion render before live publish).',
        },
      },
      activity: [
        {
          id: `act_${Date.now()}`,
          actor: 'Studio Director',
          action: `approved revision ${s.quickShortDraft.revision} of`,
          target: 'Quick Short Draft',
          timestamp: new Date().toISOString(),
          kind: 'approval',
        },
        ...s.activity,
      ],
    })),

  upgradeQuickShortToMotion: () =>
    set((s) => ({
      quickShortDraft: {
        ...s.quickShortDraft,
        renderKind: 'motion_render',
      },
    })),

  queueQuickShortJob: (title) =>
    set((s) => {
      const jobId = `job_qs_${Date.now().toString().slice(-4)}`;
      const newJob: ProductionJob = {
        id: jobId,
        projectId: 'proj_clockmaker_short',
        projectName: title.slice(0, 48) || 'Untitled Quick Short',
        stage: 'script_synthesis',
        status: 'queued',
        progressPercent: 0,
        elapsedSeconds: 0,
        completedScenes: 0,
        totalScenes: s.quickShortDraft.durationSeconds === 60 ? 4 : s.quickShortDraft.durationSeconds === 90 ? 5 : 6,
        providerModel: `${s.settings.aiProviders.scriptModel} (mock)`,
        promptTokens: 0,
        completionTokens: 0,
        retryable: false,
        isDemoData: true,
        renderKind: 'none',
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return {
        jobs: [newJob, ...s.jobs],
        activity: [
          {
            id: `act_${Date.now()}`,
            actor: 'Quick Shorts',
            action: `queued demo generation job ${jobId} for`,
            target: newJob.projectName,
            timestamp: new Date().toISOString(),
            kind: 'generation',
          },
          ...s.activity,
        ],
      };
    }),

  updateChapter: (campaignId, chapterId, patch) =>
    set((s) => ({
      campaigns: s.campaigns.map((camp) =>
        camp.id !== campaignId
          ? camp
          : {
              ...camp,
              updatedAt: new Date().toISOString(),
              chapters: camp.chapters.map((ch) => {
                if (ch.id !== chapterId) return ch;
                const scriptChanged = patch.scriptBody !== undefined && patch.scriptBody !== ch.scriptBody;
                return {
                  ...ch,
                  ...patch,
                  revision: scriptChanged ? ch.revision + 1 : ch.revision,
                  storyApproval: scriptChanged
                    ? invalidateApprovalOnEdit(ch.storyApproval, 'Chapter script updated.')
                    : ch.storyApproval,
                  visualApproval: scriptChanged
                    ? invalidateApprovalOnEdit(ch.visualApproval, 'Upstream script changed.')
                    : ch.visualApproval,
                  videoApproval: scriptChanged
                    ? invalidateApprovalOnEdit(ch.videoApproval, 'Upstream script changed.')
                    : ch.videoApproval,
                  updatedAt: new Date().toISOString(),
                };
              }),
            }
      ),
    })),

  approveChapterGate: (campaignId, chapterId, gate) =>
    set((s) => ({
      campaigns: s.campaigns.map((camp) =>
        camp.id !== campaignId
          ? camp
          : {
              ...camp,
              chapters: camp.chapters.map((ch) =>
                ch.id !== chapterId
                  ? ch
                  : {
                      ...ch,
                      [gate]: {
                        revision: ch.revision,
                        status: 'approved',
                        approvedBy: 'Studio Director (Demo)',
                        approvedAt: new Date().toISOString(),
                      },
                    }
              ),
            }
      ),
      activity: [
        {
          id: `act_${Date.now()}`,
          actor: 'Studio Director',
          action: `signed off ${gate.replace('Approval', '')} approval for`,
          target: chapterId,
          timestamp: new Date().toISOString(),
          kind: 'approval',
        },
        ...s.activity,
      ],
    })),

  addCampaign: (campaign) =>
    set((s) => ({
      campaigns: [campaign, ...s.campaigns],
      selectedCampaignId: campaign.id,
      selectedChapterId: campaign.chapters[0]?.id ?? '',
    })),

  addChapterToCampaign: (campaignId, title, summary) =>
    set((s) => ({
      campaigns: s.campaigns.map((camp) => {
        if (camp.id !== campaignId) return camp;
        const nextNum = camp.chapters.length + 1;
        const newCh = {
          id: `chap_${Date.now().toString().slice(-4)}`,
          number: nextNum,
          title,
          summary,
          scriptBody: '',
          isRtl: false,
          sceneTarget: 6,
          continuityNotes: '',
          storyApproval: { revision: 1, status: 'draft' as const },
          visualApproval: { revision: 1, status: 'draft' as const },
          videoApproval: { revision: 1, status: 'draft' as const },
          revision: 1,
          updatedAt: new Date().toISOString(),
        };
        return {
          ...camp,
          chapters: [...camp.chapters, newCh],
        };
      }),
    })),

  addCharacter: (character) =>
    set((s) => ({
      characters: [character, ...s.characters],
      selectedCharacterId: character.id,
    })),

  updateCharacter: (id, patch) =>
    set((s) => ({
      characters: s.characters.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c
      ),
    })),

  toggleCharacterLock: (id) =>
    set((s) => ({
      characters: s.characters.map((c) =>
        c.id === id
          ? { ...c, consistencyLocked: !c.consistencyLocked, updatedAt: new Date().toISOString() }
          : c
      ),
    })),

  updateScene: (sceneId, patch, invalidationType) =>
    set((s) => ({
      scenes: s.scenes.map((scene) => {
        if (scene.id !== sceneId) return scene;
        const updated = { ...scene, ...patch };
        return invalidationType
          ? applySelectiveSceneInvalidation(updated, invalidationType)
          : updated;
      }),
      projects: invalidationType
        ? s.projects.map((p) =>
            p.id === s.scenes.find((sc) => sc.id === sceneId)?.projectId
              ? {
                  ...p,
                  approval: invalidateApprovalOnEdit(
                    p.approval,
                    `Scene edited (${invalidationType.replace('_', ' ')}).`
                  ),
                }
              : p
          )
        : s.projects,
    })),

  updateDialogueLine: (sceneId, dialogueId, text, speakerId) =>
    set((s) => ({
      scenes: s.scenes.map((scene) =>
        scene.id !== sceneId
          ? scene
          : {
              ...scene,
              revision: scene.revision + 1,
              dialogues: scene.dialogues.map((d) =>
                d.id !== dialogueId
                  ? d
                  : {
                      ...d,
                      text,
                      speakerId: speakerId ?? d.speakerId,
                      audioReady: false,
                      status: 'pending',
                    }
              ),
            }
      ),
    })),

  addDialogueLine: (sceneId, speakerId, text, isRtl) =>
    set((s) => ({
      scenes: s.scenes.map((scene) =>
        scene.id !== sceneId
          ? scene
          : {
              ...scene,
              revision: scene.revision + 1,
              dialogues: [
                ...scene.dialogues,
                {
                  id: `dlg_${Date.now().toString().slice(-4)}`,
                  speakerId,
                  text,
                  language: isRtl ? 'ur' : 'en',
                  isRtl,
                  emotion: 'Neutral',
                  audioDurationSec: 3.5,
                  audioReady: false,
                  status: 'pending',
                },
              ],
            }
      ),
    })),

  regenerateSceneTarget: (sceneId, target, dialogueId) =>
    set((s) => {
      const targetScene = s.scenes.find((sc) => sc.id === sceneId);
      const jobId = `job_regen_${Date.now().toString().slice(-4)}`;
      const newJob: ProductionJob = {
        id: jobId,
        projectId: targetScene?.projectId ?? 'proj_lahore_echo',
        projectName: targetScene ? `${targetScene.title} (${target})` : 'Scene Regeneration',
        stage:
          target === 'image'
            ? 'scene_imaging'
            : target === 'dialogue'
            ? 'voice_synthesis'
            : target === 'motion'
            ? 'motion_generation'
            : 'scene_imaging',
        status: 'running',
        progressPercent: 18,
        elapsedSeconds: 4,
        completedScenes: 0,
        totalScenes: 1,
        providerModel: `${s.settings.aiProviders.motionModel} (mock)`,
        promptTokens: 820,
        completionTokens: 140,
        retryable: false,
        isDemoData: true,
        renderKind: target === 'motion' ? 'motion_render' : 'animatic_preview',
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      return {
        scenes: s.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          return {
            ...sc,
            lastError: undefined,
            imageStatus: target === 'image' || target === 'scene' ? 'generating' : sc.imageStatus,
            motionStatus: target === 'motion' || target === 'scene' ? 'generating' : sc.motionStatus,
            dialogues:
              target === 'dialogue' && dialogueId
                ? sc.dialogues.map((d) =>
                    d.id === dialogueId ? { ...d, status: 'regenerating' } : d
                  )
                : sc.dialogues,
          };
        }),
        jobs: [newJob, ...s.jobs],
        activity: [
          {
            id: `act_${Date.now()}`,
            actor: 'Scene Editor',
            action: `queued selective ${target} regeneration (${jobId}) for`,
            target: targetScene?.title ?? sceneId,
            timestamp: new Date().toISOString(),
            kind: 'generation',
          },
          ...s.activity,
        ],
      };
    }),

  applyJobAction: (jobId, action) =>
    set((s) => ({
      jobs: s.jobs.map((j) => (j.id === jobId ? transitionJobStatus(j, action) : j)),
      activity: [
        {
          id: `act_${Date.now()}`,
          actor: 'Queue Operator',
          action: `${action} invoked on`,
          target: jobId,
          timestamp: new Date().toISOString(),
          kind: action === 'cancel' ? 'failure' : 'generation',
        },
        ...s.activity,
      ],
    })),

  schedulePublication: (pub) =>
    set((s) => ({
      publications: [pub, ...s.publications],
      activity: [
        {
          id: `act_${Date.now()}`,
          actor: 'Publishing Calendar',
          action: 'scheduled release for',
          target: pub.projectName,
          timestamp: new Date().toISOString(),
          kind: 'publish',
        },
        ...s.activity,
      ],
    })),

  updateChannelDefaults: (channelId, patch) =>
    set((s) => ({
      channels: s.channels.map((ch) => (ch.id === channelId ? { ...ch, ...patch } : ch)),
    })),
}));
