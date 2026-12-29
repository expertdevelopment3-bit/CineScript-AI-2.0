import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { getStoredToken } from '../../api/client';
import { Button } from './button';

export function AuthenticatedVideoPlayer({
  apiBaseUrl,
  mediaAssetId,
  filename,
  className = '',
}: {
  apiBaseUrl: string;
  mediaAssetId: string;
  filename?: string;
  className?: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const cleanBase = apiBaseUrl.replace(/\/$/, '');
  const contentUrl = `${cleanBase}/media/${mediaAssetId}/content`;

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function loadVideo() {
      setLoading(true);
      setError(null);
      try {
        const token = getStoredToken();
        const resp = await fetch(contentUrl, {
          credentials: 'include',
          headers: {
            'ngrok-skip-browser-warning': 'true',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (!resp.ok) {
          throw new Error(`Failed to load video stream (HTTP ${resp.status})`);
        }
        const contentType = resp.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
          throw new Error('Received HTML instead of MP4 (check ngrok or auth configuration).');
        }
        const blob = await resp.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setBlobUrl(createdUrl);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load video');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadVideo();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [contentUrl, reloadKey]);

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename || `cinescript-${mediaAssetId.slice(0, 8)}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (loading) {
    return (
      <div className="rounded-md border border-[#262a31] bg-[#0f1114] p-10 text-center text-xs text-[#8f96a3]">
        Loading verified MP4 stream...
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div className="rounded-md border border-[#591c27] bg-[#241014] p-5 text-center space-y-3">
        <div className="text-xs text-[#fda4af]">{error || 'Video stream unavailable.'}</div>
        <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Video Load
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <video
        controls
        playsInline
        preload="metadata"
        className={`w-full rounded-md border border-[#262a31] bg-black ${className}`}
        src={blobUrl}
      />
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={handleDownload}>
          <Download className="h-3.5 w-3.5" />
          Download MP4
        </Button>
      </div>
    </div>
  );
}
