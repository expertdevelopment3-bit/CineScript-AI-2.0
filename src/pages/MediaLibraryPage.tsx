import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioWaveform, Eye, FileText, Film, HardDrive, Image as ImageIcon, ShoppingBag, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { AuthenticatedVideoPlayer } from '../components/ui/authenticated-video';
import { Button } from '../components/ui/button';
import { Input, NativeSelect, Panel } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { formatBytes, formatDuration, formatInTimezone } from '../lib/utils';
import { useEditorStore } from '../store/editor-store';
import type { MediaAssetType, StorageProvider } from '../types/studio';

const TYPE_FILTERS: Array<{ id: 'all' | MediaAssetType; label: string }> = [
  { id: 'all', label: 'All assets' },
  { id: 'image', label: 'Images' },
  { id: 'audio', label: 'Audio' },
  { id: 'motion_clip', label: 'Motion clips' },
  { id: 'subtitle', label: 'Subtitles' },
  { id: 'final_video', label: 'Final MP4' },
];

export function MediaLibraryPage() {
  const { apiBaseUrl, defaultTimezone, selectedProjectId } = useEditorStore();
  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const [typeFilter, setTypeFilter] = useState<'all' | MediaAssetType>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | StorageProvider>('all');
  const [search, setSearch] = useState('');
  const [previewAsset, setPreviewAsset] = useState<any | null>(null);

  const { data: mediaAssets = [], isLoading } = useQuery({
    queryKey: ['media-assets', apiBaseUrl],
    queryFn: () => api.getMediaAssets(),
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects', apiBaseUrl],
    queryFn: () => api.getProjects(),
  });

  const uploadMutation = useMutation({
    mutationFn: (formData: FormData) => api.uploadMedia(formData),
    onSuccess: () => {
      toast.success('Media asset uploaded & validated.');
      queryClient.invalidateQueries({ queryKey: ['media-assets'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Upload failed'),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetProj = selectedProjectId || projects[0]?.id;
    if (!file || !targetProj) {
      toast.error('Select or create a project before uploading media.');
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('projectId', targetProj);
    const type = file.type.startsWith('video/')
      ? 'MOTION_CLIP'
      : file.type.startsWith('audio/')
      ? 'AUDIO'
      : 'IMAGE';
    fd.append('type', type);
    uploadMutation.mutate(fd);
    e.target.value = '';
  };

  const filtered = mediaAssets.filter((asset: any) => {
    if (typeFilter !== 'all' && asset.type !== typeFilter) return false;
    if (providerFilter !== 'all' && asset.storageProvider !== providerFilter) return false;
    if (
      search.trim() &&
      !asset.filename.toLowerCase().includes(search.toLowerCase()) &&
      !asset.projectName.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const renderAssetIcon = (type: string) => {
    if (type === 'image') return ImageIcon;
    if (type === 'audio') return AudioWaveform;
    if (type === 'subtitle') return FileText;
    return Film;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#262a31] bg-[#0f1114] p-1">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTypeFilter(f.id)}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                typeFilter === f.id
                  ? 'bg-[#1e2126] text-white'
                  : 'text-[#8f96a3] hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            aria-label="Search media assets"
            placeholder="Search filename or project..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56 h-9 text-xs"
          />
          <NativeSelect
            aria-label="Filter by storage provider"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value as 'all' | StorageProvider)}
            className="w-44 h-9 text-xs"
          >
            <option value="all">All storage providers</option>
            <option value="local_private">Local Private Storage</option>
            <option value="shopify_files">Shopify Files</option>
          </NativeSelect>
          <label className="inline-flex items-center gap-1.5 rounded-md bg-[#c81e37] px-3 py-2 text-xs font-medium text-white hover:bg-[#b0182f] cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Upload Asset
            <input type="file" className="hidden" onChange={handleFileChange} />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Panel className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <HardDrive className="h-4 w-4 text-[#8f96a3]" />
            <div>
              <div className="text-sm font-medium text-[#f1f2f4]">Local Private Storage</div>
              <div className="text-xs text-[#78808e]">Authoritative private workspace</div>
            </div>
          </div>
          <span className="font-mono text-xs text-[#d4d7dc] tabular-nums">
            {mediaAssets.filter((a: any) => a.storageProvider === 'local_private').length} assets
          </span>
        </Panel>

        <Panel className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShoppingBag className="h-4 w-4 text-[#8f96a3]" />
            <div>
              <div className="text-sm font-medium text-[#f1f2f4]">Shopify Files (Eligible Assets)</div>
              <div className="text-xs text-[#78808e]">Public storefront media only</div>
            </div>
          </div>
          <span className="font-mono text-xs text-[#d4d7dc] tabular-nums">
            {mediaAssets.filter((a: any) => a.shopifyFileId).length} synced
          </span>
        </Panel>
      </div>

      <Panel className="overflow-x-auto">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-[#8f96a3]">Loading media assets...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8f96a3]">
            No media assets found.
          </div>
        ) : (
          <table className="w-full text-left text-xs min-w-[820px]">
            <thead className="border-b border-[#22262d] text-[#78808e]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Asset</th>
                <th className="py-2.5 px-3 font-medium">Project</th>
                <th className="py-2.5 px-3 font-medium">Storage</th>
                <th className="py-2.5 px-3 font-medium text-right">Size</th>
                <th className="py-2.5 px-3 font-medium text-right">Specs</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f232a]">
              {filtered.map((asset: any) => {
                const Icon = renderAssetIcon(asset.type);
                return (
                  <tr key={asset.id} className="hover:bg-[#171a1f] transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-14 shrink-0 items-center justify-center rounded border border-[#262a31] bg-[#0f1114] text-[#78808e]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-mono text-[#f1f2f4] truncate max-w-[240px]">
                            {asset.filename}
                          </div>
                          <div className="text-[11px] text-[#78808e] capitalize">
                            {asset.type.replace('_', ' ')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#c7ccd4]">{asset.projectName}</td>
                    <td className="py-3 px-3 text-[#a0a6b0] whitespace-nowrap">
                      {asset.storageProvider === 'shopify_files' ? 'Shopify Files' : 'Local Private'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                      {formatBytes(asset.fileSizeBytes)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#a0a6b0] tabular-nums whitespace-nowrap">
                      {[
                        asset.dimensions,
                        asset.durationSeconds ? formatDuration(asset.durationSeconds) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusText label={asset.processingStatus} tone="nominal" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button variant="ghost" size="sm" onClick={() => setPreviewAsset(asset)}>
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>

      <Dialog open={Boolean(previewAsset)} onOpenChange={(o) => !o && setPreviewAsset(null)}>
        <DialogContent className="max-w-xl">
          {previewAsset && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono text-base break-all">
                  {previewAsset.filename}
                </DialogTitle>
                <DialogDescription>{previewAsset.projectName}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {previewAsset.type === 'image' || previewAsset.type === 'character_reference' ? (
                  <SafeMediaFrame
                    src={`${apiBaseUrl.replace(/\/$/, '')}/media/${previewAsset.id}/content`}
                    alt={previewAsset.filename}
                    aspectClass="aspect-video rounded-md"
                  />
                ) : previewAsset.type === 'final_video' || previewAsset.type === 'motion_clip' ? (
                  <AuthenticatedVideoPlayer
                    apiBaseUrl={apiBaseUrl}
                    mediaAssetId={previewAsset.id}
                    filename={previewAsset.filename}
                    className="aspect-video"
                  />
                ) : previewAsset.type === 'audio' ? (
                  <audio
                    controls
                    className="w-full"
                    src={`${apiBaseUrl.replace(/\/$/, '')}/media/${previewAsset.id}/content`}
                  />
                ) : null}
                <div className="grid grid-cols-2 gap-3 text-xs border-t border-[#22262d] pt-3">
                  <div>
                    <span className="text-[#78808e]">File size: </span>
                    <span className="font-mono text-[#f1f2f4] tabular-nums">
                      {formatBytes(previewAsset.fileSizeBytes)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#78808e]">MIME type: </span>
                    <span className="font-mono text-[#f1f2f4]">{previewAsset.mimeType}</span>
                  </div>
                  <div>
                    <span className="text-[#78808e]">SHA-256: </span>
                    <span className="font-mono text-[#f1f2f4]">{previewAsset.sha256?.slice(0, 16)}</span>
                  </div>
                  <div>
                    <span className="text-[#78808e]">Created: </span>
                    <span className="font-mono text-[#f1f2f4] tabular-nums">
                      {formatInTimezone(previewAsset.createdAt, defaultTimezone)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
