# Frontend Audit — CineScript AI 2.0

## 1. Repository Overview
- **Framework**: React 19 + Vite 8 + TypeScript 7 (ESM) + Tailwind CSS v4.
- **State Management**:
  - `@tanstack/react-query` (`QueryClientProvider` in `src/App.tsx`), currently only used in `DashboardPage.tsx` (`getDashboardSnapshot`), while all operational data is read directly from Zustand (`useEditorStore`).
  - `zustand` (`src/store/editor-store.ts`): Holds both UI/editor state (`activeRoute`, `sidebarCollapsed`, `selectedProjectId`, `playheadSeconds`, etc.) AND all domain data (`projects`, `campaigns`, `characters`, `scenes`, `mediaAssets`, `jobs`, `publications`, `channels`, `providers`, `activity`, `quickShortDraft`, `settings`), initialized from `src/data/demo-fixtures.ts`.
- **Routing**: State-based view switching via `activeRoute: AppRoute` in `useEditorStore` (`src/App.tsx`, `src/components/layout/StudioShell.tsx`).

## 2. Pages & Routes (`AppRoute`)
| Route ID | Page Component | Purpose | Current Data Source |
|---|---|---|---|
| `dashboard` | `DashboardPage.tsx` | KPIs, active projects, scheduled uploads, queue summary, provider health, recent activity | `useEditorStore` + `DEMO_*` fixtures (React Query calls mock adapter) |
| `quick-shorts` | `QuickShortsPage.tsx` | 60/90/120s vertical short brief, editable script, cast preview, animatic/motion preview, approval, schedule/publish modals | `useEditorStore.quickShortDraft` + `DEMO_*` |
| `story-studio` | `StoryStudioPage.tsx` | Multi-chapter campaigns, continuity bible, chapter editor, RTL Urdu toggle, staged approval gates (Story/Visual/Video) | `useEditorStore.campaigns` |
| `characters` | `CharacterStudioPage.tsx` | Species-agnostic character list, appearance/notes, expressions/poses, consistency lock, voice assignment & preview | `useEditorStore.characters` |
| `scene-editor` | `SceneEditorPage.tsx` | Scene strip, 16:9 viewport preview, audio playhead, selective regeneration buttons, dialogue lines (RTL Urdu + EN), shot/camera/prompt inspector | `useEditorStore.scenes` |
| `media-library` | `MediaLibraryPage.tsx` | Asset table filtered by type & storage provider (`local_private`, `shopify_files`), search, asset inspect modal | `useEditorStore.mediaAssets` |
| `queue` | `ProductionQueuePage.tsx` | Job list with status filters, progress bar, token telemetry, failed step banner, retry/pause/resume/cancel | `useEditorStore.jobs` |
| `calendar` | `PublishingCalendarPage.tsx` | Month / Week / List views, channel filter, timezone selector (`Asia/Karachi` default) | `useEditorStore.publications` |
| `channels` | `YouTubeChannelsPage.tsx` | Connected YouTube channels, default visibility/category/tags, AI disclosure toggle, OAuth connect modal | `useEditorStore.channels` |
| `settings` | `SettingsPage.tsx` | Backend URL, mock adapter toggle, timezone, AI/voice model routing, storage & render defaults, diagnostics | `useEditorStore.settings`, `providers` |

## 3. Domain Interfaces (`src/types/studio.ts`)
- `ProjectSummary` (format `short_9_16` | `feature_16_9`, `renderKind`, `revision`, `RevisionApproval`, `sceneCount`, `completedScenes`, `durationSeconds`)
- `StoryCampaign` & `StoryChapter` (multi-chapter, `continuityBible`, `storyApproval`, `visualApproval`, `videoApproval`, `isRtl`, `sceneTarget`)
- `CharacterProfile` (`species`, `appearance`, `personality`, `referenceImages`, `expressions`, `poses`, `voiceProvider`, `voiceId`, `voiceLabel`, `consistencyLocked`, `seedTag`)
- `SceneItem` & `DialogueLine` (`cameraMovement`, `expression`, `gesture`, `soundEffects`, `narration`, `visibleCharacterIds`, `dialogues`, `subtitleText`, `imageStatus`, `motionStatus`, `revision`)
- `MediaAsset` (`type`, `storageProvider`, `fileSizeBytes`, `dimensions`, `durationSeconds`, `processingStatus`, `previewUrl`, `mimeType`)
- `ProductionJob` (`stage`, `status`, `progressPercent`, `elapsedSeconds`, `completedScenes`, `totalScenes`, `providerModel`, `promptTokens`, `completionTokens`, `errorMessage`, `failedStep`, `retryable`, `renderKind`)
- `ScheduledPublication` (`projectId`, `channelId`, `scheduledAt`, `status`, `approvalStatus`, `renderKind`, `youtubeVideoId`, `visibility`)
- `YouTubeChannel` (`handle`, `title`, `subscribers`, `connectionStatus`, `defaultLanguage`, `defaultVisibility`, `defaultCategory`, `defaultTags`, `autoDisclosureAiContent`)
- `ProviderHealth` (`category`, `status`, `model`, `endpointNote`, `latencyMs`)
- `StudioSettings` (`apiBaseUrl`, `useMockAdapter`, `defaultTimezone`, `aiProviders`, `storage`, `rendering`, `usageLimits`)

## 4. Mock Adapters, Fixtures & Simulated Actions to Replace
1. **`src/data/demo-fixtures.ts`**: Contains `DEMO_CHANNELS`, `DEMO_CHARACTERS`, `DEMO_PROJECTS`, `DEMO_SCENES`, `DEMO_CAMPAIGNS`, `DEMO_JOBS`, `DEMO_MEDIA_ASSETS`, `DEMO_PUBLICATIONS`, `DEMO_PROVIDER_HEALTH`, `DEMO_ACTIVITY`, `DEMO_QUICK_SHORT_DRAFT`, `DEFAULT_STUDIO_SETTINGS`.
2. **`src/api/client.ts`**: `createStudioApi` defaults to `useMockAdapter: true` and `DEFAULT_BASE_URL = 'https://demo-disabled.invalid'`. Every method returns `DEMO_*` fixtures or fake IDs (`job_short_*`, `job_regen_*`).
3. **Simulated Buttons & Actions**:
   - `QuickShortsPage`: "Generate Script & Queue (Demo)" mutates local Zustand `jobs`; "Regen Failed Scene" toggles local `failedSceneFixed` boolean; "Approve Revision" mutates local state; "Schedule" adds local `ScheduledPublication`; "Publish Now" is blocked by `isDemoData`.
   - `StoryStudioPage`: "Import Story", "Add Chapter", "Enhance Script" (appends hardcoded `[Suggested Enhancement — Demo]`), and approval gate buttons mutate local Zustand state only.
   - `CharacterStudioPage`: "New Character", "Lock Consistency", appearance/notes edits, and "Preview Voice" (uses browser `window.speechSynthesis` placeholder) are local-only.
   - `SceneEditorPage`: "Regen Scene / Image / Motion / Audio", dialogue edits, and shot edits mutate local Zustand state only.
   - `ProductionQueuePage`: "Retry Failed Step", "Pause", "Resume", "Cancel" call `transitionJobStatus` in local Zustand only.
   - `YouTubeChannelsPage`: "Reconnect" / "Disconnect" toggle local `connectionStatus` only; "Connect YouTube Channel" opens an informational modal.
   - `SettingsPage`: "Run Connection Diagnostic" returns mock message when `useMockAdapter` is true; "Save Settings" only shows a toast.
4. **Assets**: `src/assets/images/*` contains 5 demo JPGs referenced by `demo-fixtures.ts`.
