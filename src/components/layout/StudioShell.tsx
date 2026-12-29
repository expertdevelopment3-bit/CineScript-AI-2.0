import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarDays,
  Clapperboard,
  FolderOpen,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Scissors,
  Settings,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import { createStudioApi } from '../../api/client';
import { cn } from '../../lib/utils';
import { useEditorStore } from '../../store/editor-store';
import type { AppRoute } from '../../types/studio';
import { Button } from '../ui/button';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'Workspace' | 'Studio' | 'Operations';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'quick-shorts', label: 'Quick Shorts', icon: Scissors, group: 'Workspace' },
  { id: 'story-studio', label: 'Story Studio', icon: BookOpen, group: 'Studio' },
  { id: 'characters', label: 'Characters', icon: Users, group: 'Studio' },
  { id: 'scene-editor', label: 'Scene Editor', icon: Clapperboard, group: 'Studio' },
  { id: 'media-library', label: 'Media Library', icon: FolderOpen, group: 'Studio' },
  { id: 'queue', label: 'Production Queue', icon: ListChecks, group: 'Operations' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'Operations' },
  { id: 'channels', label: 'YouTube Channels', icon: Youtube, group: 'Operations' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'Operations' },
];

const ROUTE_TITLES: Record<AppRoute, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Production Overview',
    subtitle: 'Active projects, generation queue, scheduled uploads, and backend adapter health',
  },
  'quick-shorts': {
    title: 'Quick Shorts',
    subtitle: '60–120 second vertical video workflow with script preview and publish safety gates',
  },
  'story-studio': {
    title: 'Story Studio',
    subtitle: 'Multi-chapter campaigns, continuity bibles, and staged approval sign-offs',
  },
  characters: {
    title: 'Character Studio',
    subtitle: 'Species-agnostic character library, voice assignment, and visual consistency locking',
  },
  'scene-editor': {
    title: 'Scene Editor',
    subtitle: 'Visual storyboard, RTL Urdu dialogue editing, camera choreography, and selective regeneration',
  },
  'media-library': {
    title: 'Media Library',
    subtitle: 'Organized asset catalog across local private storage and eligible Shopify Files',
  },
  queue: {
    title: 'Production Queue',
    subtitle: 'Live job diagnostics, real scene progress, token usage, and recoverable step retries',
  },
  calendar: {
    title: 'Publishing Calendar',
    subtitle: 'Scheduled releases, approval readiness, and publishing history in your configured timezone',
  },
  channels: {
    title: 'YouTube Channels',
    subtitle: 'Channel connections, default publishing metadata, and AI content disclosure controls',
  },
  settings: {
    title: 'Settings',
    subtitle: 'NestJS API base URL, provider routing, storage adapters, rendering defaults, and diagnostics',
  },
};

export function StudioShell({ children }: { children: React.ReactNode }) {
  const {
    activeRoute,
    setRoute,
    sidebarCollapsed,
    toggleSidebar,
    mobileNavOpen,
    setMobileNavOpen,
    apiBaseUrl,
    defaultTimezone,
    currentUser,
    setAuth,
  } = useEditorStore();

  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs-badge', apiBaseUrl],
    queryFn: () => createStudioApi(apiBaseUrl).getJobs(),
    enabled: Boolean(currentUser),
    refetchInterval: 30_000,
  });

  const failedJobCount = jobs.filter((j: any) => j.status === 'failed').length;
  const pageInfo = ROUTE_TITLES[activeRoute];
  const groups: NavItem['group'][] = ['Workspace', 'Studio', 'Operations'];

  const renderNavContent = (compact: boolean) => (
    <div className="flex h-full flex-col">
      {/* Brand mark */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-[#22262d]',
          compact ? 'justify-center px-2' : 'justify-between px-4'
        )}
      >
        <button
          type="button"
          onClick={() => setRoute('dashboard')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c81e37] rounded cursor-pointer"
          aria-label="CineScript AI 2.0 Home"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#c81e37] text-white">
            <Clapperboard className="h-4 w-4" aria-hidden="true" />
          </span>
          {!compact && (
            <span className="font-[family-name:var(--font-display)] text-[15px] font-semibold tracking-tight text-[#f1f2f4] whitespace-nowrap">
              CineScript AI
            </span>
          )}
        </button>

        {!compact && (
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded text-[#7f8694] hover:bg-[#1e2126] hover:text-white cursor-pointer"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Nav links */}
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {groups.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group}>
              {!compact && (
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#666d78]">
                  {group}
                </div>
              )}
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  const showFailCount = item.id === 'queue' && failedJobCount > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRoute(item.id)}
                      title={compact ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c81e37]',
                        compact && 'justify-center px-2',
                        active
                          ? 'bg-[#2b1318] text-white'
                          : 'text-[#a0a6b0] hover:bg-[#1a1d22] hover:text-[#f1f2f4]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? 'text-[#f43f5e]' : 'text-[#78808e]'
                        )}
                        aria-hidden="true"
                      />
                      {!compact && (
                        <>
                          <span className="truncate whitespace-nowrap flex-1 text-left">
                            {item.label}
                          </span>
                          {showFailCount && (
                            <span className="font-mono text-[11px] text-[#fb7185] tabular-nums">
                              {failedJobCount} err
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Expand button when collapsed + quiet adapter notice */}
      <div className="border-t border-[#22262d] p-3">
        {compact ? (
          <button
            type="button"
            onClick={toggleSidebar}
            className="flex h-8 w-full items-center justify-center rounded text-[#8f96a3] hover:bg-[#1e2126] hover:text-white cursor-pointer"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        ) : (
          <div className="space-y-1 text-[11px] text-[#78808e]">
            <div className="font-medium text-[#b3b8c2]">NestJS API Connected</div>
            <div className="truncate font-mono text-[10px]">
              TZ: {defaultTimezone}
            </div>
            {currentUser && (
              <button
                type="button"
                onClick={async () => {
                  await createStudioApi(apiBaseUrl).logout().catch(() => undefined);
                  setAuth(null, null);
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-[#a0a6b0] hover:text-white cursor-pointer"
              >
                <LogOut className="h-3 w-3" />
                Sign out ({currentUser.email})
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0b0c0e] text-[#f1f2f4] flex">
      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 border-r border-[#22262d] bg-[#101215] sticky top-0 h-screen transition-[width] duration-200',
          sidebarCollapsed ? 'w-16' : 'w-60'
        )}
      >
        {renderNavContent(sidebarCollapsed)}
      </aside>

      {/* Mobile navigation drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-[#262a31] bg-[#101215] h-full">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="absolute right-3 top-3.5 rounded p-1 text-[#a0a6b0] hover:bg-[#1e2126] hover:text-white cursor-pointer"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar — clean contextual header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#22262d] bg-[#0b0c0e]/95 px-4 sm:px-6 backdrop-blur">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#2b3038] text-[#d4d7dc] hover:bg-[#1a1d22] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0 flex items-center gap-2 text-xs text-[#78808e]">
              <span className="hidden sm:inline whitespace-nowrap">CineScript AI 2.0</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-medium text-[#f1f2f4] truncate">{pageInfo.title}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-[#9aa1ad] whitespace-nowrap">
              Live NestJS API
            </span>
            {activeRoute !== 'quick-shorts' && (
              <Button
                size="sm"
                onClick={() => setRoute('quick-shorts')}
              >
                New Quick Short
              </Button>
            )}
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          <div className="mb-6 flex flex-col gap-1 border-b border-[#1d2026] pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#f1f2f4]">
                {pageInfo.title}
              </h1>
              <p className="mt-1 text-sm text-[#8f96a3]">{pageInfo.subtitle}</p>
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
