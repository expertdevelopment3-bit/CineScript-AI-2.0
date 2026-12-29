import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { AuthGate } from './components/auth/AuthGate';
import { StudioShell } from './components/layout/StudioShell';
import { CharacterStudioPage } from './pages/CharacterStudioPage';
import { DashboardPage } from './pages/DashboardPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { ProductionQueuePage } from './pages/ProductionQueuePage';
import { PublishingCalendarPage } from './pages/PublishingCalendarPage';
import { QuickShortsPage } from './pages/QuickShortsPage';
import { SceneEditorPage } from './pages/SceneEditorPage';
import { SettingsPage } from './pages/SettingsPage';
import { StoryStudioPage } from './pages/StoryStudioPage';
import { YouTubeChannelsPage } from './pages/YouTubeChannelsPage';
import { useEditorStore } from './store/editor-store';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function StudioRouter() {
  const activeRoute = useEditorStore((s) => s.activeRoute);
  const setRoute = useEditorStore((s) => s.setRoute);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const routeParam = params.get('route');
    const ytStatus = params.get('youtube');
    if (routeParam === 'channels') {
      setRoute('channels');
    }
    if (ytStatus === 'connected') {
      toast.success('YouTube channel connected successfully.');
      queryClient.invalidateQueries({ queryKey: ['youtube-channels'] });
    } else if (ytStatus === 'error') {
      const reason = params.get('reason') || 'YouTube authorization failed.';
      toast.error(reason);
    }
    if (routeParam || ytStatus) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [setRoute]);

  switch (activeRoute) {
    case 'dashboard':
      return <DashboardPage />;
    case 'quick-shorts':
      return <QuickShortsPage />;
    case 'story-studio':
      return <StoryStudioPage />;
    case 'characters':
      return <CharacterStudioPage />;
    case 'scene-editor':
      return <SceneEditorPage />;
    case 'media-library':
      return <MediaLibraryPage />;
    case 'queue':
      return <ProductionQueuePage />;
    case 'calendar':
      return <PublishingCalendarPage />;
    case 'channels':
      return <YouTubeChannelsPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <StudioShell>
          <StudioRouter />
        </StudioShell>
      </AuthGate>
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: {
            background: '#17191d',
            border: '1px solid #2e333d',
            color: '#f1f2f4',
          },
        }}
      />
    </QueryClientProvider>
  );
}
