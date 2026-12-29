import { create } from 'zustand';
import { DEFAULT_API_BASE_URL, getStoredToken, setStoredToken } from '../api/client';
import type { AppRoute } from '../types/studio';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface EditorStoreState {
  // Navigation & layout state
  activeRoute: AppRoute;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;

  // Auth & Connection state
  apiBaseUrl: string;
  defaultTimezone: string;
  authToken: string | null;
  currentUser: AuthUser | null;

  // Selected entity state (persisted across refresh via localStorage)
  selectedProjectId: string;
  selectedCampaignId: string;
  selectedChapterId: string;
  selectedCharacterId: string;
  selectedSceneId: string;
  activeQuickShortProjectId: string;
  activeQuickShortJobId: string;
  playheadSeconds: number;
  isPlayingPreview: boolean;
  rtlInterfaceHints: boolean;

  // Actions
  setRoute: (route: AppRoute) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setApiBaseUrl: (url: string) => void;
  setDefaultTimezone: (tz: string) => void;
  setAuth: (token: string | null, user: AuthUser | null) => void;
  setSelectedProjectId: (id: string) => void;
  setSelectedCampaignId: (id: string) => void;
  setSelectedChapterId: (id: string) => void;
  setSelectedCharacterId: (id: string) => void;
  setSelectedSceneId: (id: string) => void;
  setActiveQuickShort: (projectId: string, jobId: string) => void;
  setPlayheadSeconds: (sec: number) => void;
  setIsPlayingPreview: (playing: boolean) => void;
  setRtlInterfaceHints: (enabled: boolean) => void;
}

function readLs(key: string, fallback = ''): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLs(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export const useEditorStore = create<EditorStoreState>((set) => ({
  activeRoute: 'dashboard',
  sidebarCollapsed: false,
  mobileNavOpen: false,

  apiBaseUrl: readLs('cs_api_base_url', DEFAULT_API_BASE_URL),
  defaultTimezone: readLs('cs_timezone', 'Asia/Karachi'),
  authToken: getStoredToken(),
  currentUser: null,

  selectedProjectId: readLs('cs_selected_project_id'),
  selectedCampaignId: readLs('cs_selected_campaign_id'),
  selectedChapterId: readLs('cs_selected_chapter_id'),
  selectedCharacterId: readLs('cs_selected_character_id'),
  selectedSceneId: readLs('cs_selected_scene_id'),
  activeQuickShortProjectId: readLs('cs_qs_project_id'),
  activeQuickShortJobId: readLs('cs_qs_job_id'),
  playheadSeconds: 0,
  isPlayingPreview: false,
  rtlInterfaceHints: false,

  setRoute: (route) => set({ activeRoute: route, mobileNavOpen: false }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  setApiBaseUrl: (url) => {
    writeLs('cs_api_base_url', url);
    set({ apiBaseUrl: url });
  },
  setDefaultTimezone: (tz) => {
    writeLs('cs_timezone', tz);
    set({ defaultTimezone: tz });
  },
  setAuth: (token, user) => {
    setStoredToken(token);
    set({ authToken: token, currentUser: user });
  },
  setSelectedProjectId: (id) => {
    writeLs('cs_selected_project_id', id);
    set({ selectedProjectId: id });
  },
  setSelectedCampaignId: (id) => {
    writeLs('cs_selected_campaign_id', id);
    set({ selectedCampaignId: id });
  },
  setSelectedChapterId: (id) => {
    writeLs('cs_selected_chapter_id', id);
    set({ selectedChapterId: id });
  },
  setSelectedCharacterId: (id) => {
    writeLs('cs_selected_character_id', id);
    set({ selectedCharacterId: id });
  },
  setSelectedSceneId: (id) => {
    writeLs('cs_selected_scene_id', id);
    set({ selectedSceneId: id });
  },
  setActiveQuickShort: (projectId, jobId) => {
    writeLs('cs_qs_project_id', projectId);
    writeLs('cs_qs_job_id', jobId);
    set({ activeQuickShortProjectId: projectId, activeQuickShortJobId: jobId });
  },
  setPlayheadSeconds: (sec) => set({ playheadSeconds: Math.max(0, sec) }),
  setIsPlayingPreview: (playing) => set({ isPlayingPreview: playing }),
  setRtlInterfaceHints: (enabled) => set({ rtlInterfaceHints: enabled }),
}));
