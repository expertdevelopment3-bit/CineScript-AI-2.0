import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileUp, Plus, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Input, Label, Panel, Textarea } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { StatusText } from '../components/ui/media-frame';
import { Switch } from '../components/ui/switch-tabs';
import { isValidStatusLabel } from '../lib/workflow-rules';
import { useEditorStore } from '../store/editor-store';

export function StoryStudioPage() {
  const {
    apiBaseUrl,
    selectedCampaignId,
    setSelectedCampaignId,
    selectedChapterId,
    setSelectedChapterId,
    setSelectedProjectId,
    setRoute,
  } = useEditorStore();

  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const [importOpen, setImportOpen] = useState(false);
  const [chapterOpen, setChapterOpen] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importGenre, setImportGenre] = useState('Historical Fiction');
  const [importLang, setImportLang] = useState('Urdu');
  const [importText, setImportText] = useState('');
  const [newChTitle, setNewChTitle] = useState('');
  const [newChSummary, setNewChSummary] = useState('');

  const { data: stories = [], isLoading } = useQuery({
    queryKey: ['stories', apiBaseUrl],
    queryFn: () => api.getStories(),
  });

  const campaign = stories.find((c: any) => c.id === selectedCampaignId) ?? stories[0];
  const chapter =
    campaign?.chapters?.find((ch: any) => ch.id === selectedChapterId) ?? campaign?.chapters?.[0];

  const createStoryMutation = useMutation({
    mutationFn: () =>
      api.createStory({
        title: importTitle.trim(),
        genre: importGenre,
        outputLanguage: importLang,
        rawContent: importText.trim(),
      }),
    onSuccess: (created) => {
      setSelectedCampaignId(created.id);
      setImportOpen(false);
      setImportTitle('');
      setImportText('');
      toast.success('Story created in PostgreSQL.');
      queryClient.invalidateQueries({ queryKey: ['stories'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create story'),
  });

  const createChapterMutation = useMutation({
    mutationFn: () =>
      api.createChapter(campaign.id, {
        title: newChTitle.trim(),
        summary: newChSummary.trim(),
      }),
    onSuccess: (ch) => {
      setSelectedChapterId(ch.id);
      setChapterOpen(false);
      setNewChTitle('');
      setNewChSummary('');
      toast.success('Chapter added.');
      queryClient.invalidateQueries({ queryKey: ['stories'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to add chapter'),
  });

  const updateChapterMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) => api.updateChapter(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] });
    },
  });

  const analyzeStoryMutation = useMutation({
    mutationFn: (storyId: string) => api.analyzeStory(storyId),
    onSuccess: (res) => {
      toast.success(`StoryBible analysis queued (Job ${res.jobId})`);
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to queue analysis'),
  });

  const approveGateMutation = useMutation({
    mutationFn: ({
      entityType,
      entityId,
      expectedRevision,
    }: {
      entityType: 'STORY' | 'VISUAL' | 'VIDEO';
      entityId: string;
      expectedRevision: number;
    }) =>
      api.approveRevision({
        entityType,
        entityId,
        expectedRevision,
        projectId: campaign.projectId,
      }),
    onSuccess: () => {
      toast.success('Revision approval recorded.');
      queryClient.invalidateQueries({ queryKey: ['stories'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Approval failed'),
  });

  if (isLoading) {
    return <Panel className="p-8 text-center text-sm text-[#8f96a3]">Loading stories...</Panel>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {stories.map((camp: any) => (
            <button
              key={camp.id}
              type="button"
              onClick={() => setSelectedCampaignId(camp.id)}
              className={`rounded-md border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                camp.id === campaign?.id
                  ? 'border-[#7c2233] bg-[#2b1318] text-white'
                  : 'border-[#262a31] bg-[#121417] text-[#a0a6b0] hover:text-white'
              }`}
            >
              {camp.title}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <FileUp className="h-3.5 w-3.5" />
            Import Story
          </Button>
          {campaign && (
            <Button size="sm" onClick={() => setChapterOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Chapter
            </Button>
          )}
        </div>
      </div>

      {!campaign ? (
        <Panel className="p-10 text-center space-y-3">
          <div className="text-sm font-medium text-[#f1f2f4]">No stories in studio</div>
          <p className="text-xs text-[#8f96a3]">
            Import a story or topic in any language to build a StoryBible and multi-chapter series.
          </p>
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <FileUp className="h-3.5 w-3.5" />
            Import First Story
          </Button>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-5">
            <Panel className="p-4 space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[#f1f2f4]">{campaign.title}</h2>
                <p className="mt-1 text-xs text-[#8f96a3] leading-relaxed">{campaign.synopsis}</p>
              </div>
              <div className="pt-3 border-t border-[#22262d] text-xs text-[#8f96a3] flex items-center justify-between">
                <span>
                  {campaign.genre} · {campaign.language}
                </span>
                <span className="font-mono tabular-nums">
                  {campaign.chapters?.length ?? 0} chapters
                </span>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => analyzeStoryMutation.mutate(campaign.id)}
              >
                <Wand2 className="h-3.5 w-3.5" />
                Analyze & Build StoryBible
              </Button>
            </Panel>

            <Panel className="divide-y divide-[#1f232a]">
              <div className="px-4 py-3 text-xs font-medium text-[#b3b8c2]">Chapters</div>
              {(campaign.chapters ?? []).map((ch: any) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedChapterId(ch.id)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    ch.id === chapter?.id ? 'bg-[#221115]' : 'hover:bg-[#171a1f]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#f1f2f4] truncate">
                      {ch.number}. {ch.title}
                    </span>
                    <span className="font-mono text-[11px] text-[#78808e] tabular-nums">
                      Rev {ch.revision}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#8f96a3] line-clamp-2">{ch.summary}</p>
                </button>
              ))}
            </Panel>

            <Panel className="p-4 space-y-2">
              <h3 className="text-sm font-semibold text-[#f1f2f4]">Continuity Bible</h3>
              <p className="text-xs text-[#9aa1ad] leading-relaxed">
                {campaign.continuityBible || 'Run "Analyze & Build StoryBible" to generate continuity rules.'}
              </p>
            </Panel>
          </div>

          {chapter && (
            <div className="lg:col-span-8 space-y-5">
              <Panel className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#22262d] pb-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[#f1f2f4]">
                      Chapter {chapter.number}: {chapter.title}
                    </h2>
                    <p className="text-xs text-[#8f96a3] mt-0.5">
                      Target {chapter.sceneTarget} scenes · Revision {chapter.revision}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#b3b8c2] cursor-pointer">
                    <span>RTL Urdu</span>
                    <Switch
                      checked={chapter.isRtl}
                      onCheckedChange={(checked) =>
                        updateChapterMutation.mutate({ id: chapter.id, patch: { isRtl: checked } })
                      }
                    />
                  </label>
                </div>

                <div>
                  <Label htmlFor="chap-body">Chapter script</Label>
                  <Textarea
                    id="chap-body"
                    rows={9}
                    dir={chapter.isRtl ? 'rtl' : 'ltr'}
                    className={chapter.isRtl ? 'font-urdu text-[16px]' : 'text-sm leading-relaxed'}
                    defaultValue={chapter.scriptBody}
                    onBlur={(e) => {
                      if (e.target.value !== chapter.scriptBody) {
                        updateChapterMutation.mutate({
                          id: chapter.id,
                          patch: { scriptBody: e.target.value },
                        });
                      }
                    }}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedProjectId(campaign.projectId);
                      setRoute('scene-editor');
                    }}
                  >
                    Open in Scene Editor
                  </Button>
                </div>
              </Panel>

              <Panel className="p-5">
                <h3 className="text-sm font-semibold text-[#f1f2f4] mb-4">
                  Revision Approval Gates (Rev {chapter.revision})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      { key: 'storyApproval', type: 'STORY', label: 'Story Approval' },
                      { key: 'visualApproval', type: 'VISUAL', label: 'Visual Approval' },
                      { key: 'videoApproval', type: 'VIDEO', label: 'Video Approval' },
                    ] as const
                  ).map((gate) => {
                    const approval = chapter[gate.key] ?? { status: 'draft' };
                    return (
                      <div
                        key={gate.key}
                        className="rounded-md border border-[#262a31] bg-[#0f1114] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#f1f2f4]">{gate.label}</span>
                          <StatusText
                            label={isValidStatusLabel(approval.status)}
                            tone={approval.status === 'approved' ? 'nominal' : 'neutral'}
                          />
                        </div>
                        <Button
                          size="sm"
                          variant={approval.status === 'approved' ? 'outline' : 'secondary'}
                          disabled={approval.status === 'approved'}
                          onClick={() =>
                            approveGateMutation.mutate({
                              entityType: gate.type,
                              entityId: chapter.id,
                              expectedRevision: chapter.revision,
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import Story</DialogTitle>
            <DialogDescription>Create a new multi-chapter story in PostgreSQL.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Story Title</Label>
              <Input value={importTitle} onChange={(e) => setImportTitle(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Genre</Label>
                <Input value={importGenre} onChange={(e) => setImportGenre(e.target.value)} />
              </div>
              <div>
                <Label>Output Language</Label>
                <Input value={importLang} onChange={(e) => setImportLang(e.target.value)} />
              </div>
            </div>
            <div>
              <Label>Manuscript / Premise</Label>
              <Textarea
                rows={6}
                dir="auto"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={!importTitle.trim() || importText.trim().length < 10}
                onClick={() => createStoryMutation.mutate()}
              >
                Create Story
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={chapterOpen} onOpenChange={setChapterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Chapter</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Chapter Title</Label>
              <Input value={newChTitle} onChange={(e) => setNewChTitle(e.target.value)} />
            </div>
            <div>
              <Label>Summary</Label>
              <Textarea
                rows={3}
                value={newChSummary}
                onChange={(e) => setNewChSummary(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setChapterOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={!newChTitle.trim()}
                onClick={() => createChapterMutation.mutate()}
              >
                Add Chapter
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
