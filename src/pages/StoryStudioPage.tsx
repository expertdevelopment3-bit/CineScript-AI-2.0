import { useState } from 'react';
import { CheckCircle2, FileUp, Plus, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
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
    campaigns,
    selectedCampaignId,
    setSelectedCampaignId,
    selectedChapterId,
    setSelectedChapterId,
    updateChapter,
    approveChapterGate,
    addCampaign,
    addChapterToCampaign,
    setRoute,
  } = useEditorStore();

  const [importOpen, setImportOpen] = useState(false);
  const [chapterOpen, setChapterOpen] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importGenre, setImportGenre] = useState('Historical Fiction');
  const [importText, setImportText] = useState('');
  const [newChTitle, setNewChTitle] = useState('');
  const [newChSummary, setNewChSummary] = useState('');

  const campaign = campaigns.find((c) => c.id === selectedCampaignId) ?? campaigns[0];
  const chapter =
    campaign?.chapters.find((ch) => ch.id === selectedChapterId) ?? campaign?.chapters[0];

  const handleImportStory = () => {
    if (!importTitle.trim() || !importText.trim()) {
      toast.error('Provide both a story title and manuscript text.');
      return;
    }
    const id = `camp_${Date.now().toString().slice(-4)}`;
    addCampaign({
      id,
      title: importTitle.trim(),
      genre: importGenre,
      language: 'Urdu / English',
      synopsis: importText.slice(0, 160),
      channelId: 'ch_qissa_urdu',
      continuityBible: 'Define recurring character props, color temperatures, and timeline rules.',
      revision: 1,
      updatedAt: new Date().toISOString(),
      chapters: [
        {
          id: `chap_${Date.now().toString().slice(-4)}`,
          number: 1,
          title: 'Chapter 1 — Imported Draft',
          summary: 'Imported manuscript ready for breakdown and enhancement.',
          scriptBody: importText.trim(),
          isRtl: /[\u0600-\u06FF]/.test(importText),
          sceneTarget: 6,
          continuityNotes: '',
          storyApproval: { revision: 1, status: 'draft' },
          visualApproval: { revision: 1, status: 'draft' },
          videoApproval: { revision: 1, status: 'draft' },
          revision: 1,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    setImportOpen(false);
    setImportTitle('');
    setImportText('');
    toast.success('Story imported as a new campaign (demo state).');
  };

  const handleAddChapter = () => {
    if (!newChTitle.trim() || !campaign) return;
    addChapterToCampaign(campaign.id, newChTitle.trim(), newChSummary.trim());
    setChapterOpen(false);
    setNewChTitle('');
    setNewChSummary('');
    toast.success('Chapter added to campaign.');
  };

  const handleAiEnhance = () => {
    if (!campaign || !chapter) return;
    updateChapter(campaign.id, chapter.id, {
      scriptBody: `${chapter.scriptBody}\n\n[Suggested Enhancement — Demo]\nTighten opening lantern close-up to establish silence before the first spoken line.`,
    });
    toast.success('Enhancement suggestion appended (mock backend response). Approvals invalidated.');
  };

  if (!campaign) return null;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {campaigns.map((camp) => (
            <button
              key={camp.id}
              type="button"
              onClick={() => setSelectedCampaignId(camp.id)}
              className={`rounded-md border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                camp.id === campaign.id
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
          <Button size="sm" onClick={() => setChapterOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Chapter
          </Button>
        </div>
      </div>

      {/* Main 2-column studio layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Chapter planner & continuity */}
        <div className="lg:col-span-4 space-y-5">
          <Panel className="p-4 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-[#f1f2f4]">{campaign.title}</h2>
              <p className="mt-1 text-xs text-[#8f96a3] leading-relaxed">{campaign.synopsis}</p>
            </div>
            <div className="pt-3 border-t border-[#22262d] text-xs text-[#8f96a3] flex items-center justify-between">
              <span>{campaign.genre} · {campaign.language}</span>
              <span className="font-mono tabular-nums">{campaign.chapters.length} chapters</span>
            </div>
          </Panel>

          <Panel className="divide-y divide-[#1f232a]">
            <div className="px-4 py-3 text-xs font-medium text-[#b3b8c2]">Chapters</div>
            {campaign.chapters.map((ch) => (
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
                <div className="mt-2 flex items-center gap-2 text-[11px] text-[#78808e]">
                  <span>Story: {isValidStatusLabel(ch.storyApproval.status)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Visual: {isValidStatusLabel(ch.visualApproval.status)}</span>
                </div>
              </button>
            ))}
          </Panel>

          <Panel className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-[#f1f2f4]">Continuity Bible</h3>
            <p className="text-xs text-[#9aa1ad] leading-relaxed">{campaign.continuityBible}</p>
          </Panel>
        </div>

        {/* Chapter editor & staged approval gates */}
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
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-[#b3b8c2] cursor-pointer">
                    <span>RTL Urdu</span>
                    <Switch
                      checked={chapter.isRtl}
                      onCheckedChange={(checked) =>
                        updateChapter(campaign.id, chapter.id, { isRtl: checked })
                      }
                    />
                  </label>
                  <Button variant="secondary" size="sm" onClick={handleAiEnhance}>
                    <Wand2 className="h-3.5 w-3.5" />
                    Enhance Script
                  </Button>
                </div>
              </div>

              <div>
                <Label htmlFor="chap-body">Chapter script</Label>
                <Textarea
                  id="chap-body"
                  rows={9}
                  dir={chapter.isRtl ? 'rtl' : 'ltr'}
                  className={chapter.isRtl ? 'font-urdu text-[16px]' : 'text-sm leading-relaxed'}
                  value={chapter.scriptBody}
                  onChange={(e) =>
                    updateChapter(campaign.id, chapter.id, { scriptBody: e.target.value })
                  }
                />
              </div>

              <div>
                <Label htmlFor="chap-continuity">Chapter continuity notes</Label>
                <Input
                  id="chap-continuity"
                  value={chapter.continuityNotes}
                  onChange={(e) =>
                    updateChapter(campaign.id, chapter.id, { continuityNotes: e.target.value })
                  }
                  placeholder="Wardrobe, lighting phase, prop positions..."
                />
              </div>

              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => setRoute('scene-editor')}>
                  Open in Scene Editor
                </Button>
              </div>
            </Panel>

            {/* Staged approval gates: Story -> Visual -> Video */}
            <Panel className="p-5">
              <h3 className="text-sm font-semibold text-[#f1f2f4] mb-4">
                Revision Approval Gates (Rev {chapter.revision})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(
                  [
                    { key: 'storyApproval', label: 'Story Approval', desc: 'Script, pacing & continuity' },
                    { key: 'visualApproval', label: 'Visual Approval', desc: 'Frames, characters & lighting' },
                    { key: 'videoApproval', label: 'Video Approval', desc: 'Final motion render & audio' },
                  ] as const
                ).map((gate) => {
                  const approval = chapter[gate.key];
                  return (
                    <div
                      key={gate.key}
                      className="rounded-md border border-[#262a31] bg-[#0f1114] p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#f1f2f4]">{gate.label}</span>
                          <StatusText
                            label={isValidStatusLabel(approval.status)}
                            tone={
                              approval.status === 'approved'
                                ? 'nominal'
                                : approval.status === 'invalidated'
                                ? 'danger'
                                : approval.status === 'pending_review'
                                ? 'warning'
                                : 'neutral'
                            }
                          />
                        </div>
                        <p className="mt-1 text-xs text-[#78808e]">{gate.desc}</p>
                        {approval.invalidationReason && (
                          <p className="mt-1.5 text-[11px] text-[#fda4af]">
                            {approval.invalidationReason}
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant={approval.status === 'approved' ? 'outline' : 'secondary'}
                        disabled={approval.status === 'approved'}
                        onClick={() => {
                          approveChapterGate(campaign.id, chapter.id, gate.key);
                          toast.success(`${gate.label} signed off for revision ${chapter.revision}.`);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {approval.status === 'approved' ? 'Signed Off' : `Approve ${gate.label.split(' ')[0]}`}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>
        )}
      </div>

      {/* Import Story Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import Story Manuscript</DialogTitle>
            <DialogDescription>
              Paste English, Urdu, or multilingual prose to create a new multi-chapter campaign.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="imp-title">Campaign title</Label>
              <Input
                id="imp-title"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="e.g. The Watchtower of Taxila"
              />
            </div>
            <div>
              <Label htmlFor="imp-genre">Genre</Label>
              <Input
                id="imp-genre"
                value={importGenre}
                onChange={(e) => setImportGenre(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="imp-text">Story text</Label>
              <Textarea
                id="imp-text"
                rows={6}
                dir="auto"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Paste your story here..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleImportStory}>Create Campaign</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Chapter Dialog */}
      <Dialog open={chapterOpen} onOpenChange={setChapterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Chapter</DialogTitle>
            <DialogDescription>Extend {campaign.title} with a planned chapter slot.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="ch-title">Chapter title</Label>
              <Input
                id="ch-title"
                value={newChTitle}
                onChange={(e) => setNewChTitle(e.target.value)}
                placeholder="e.g. Lanterns Along the River"
              />
            </div>
            <div>
              <Label htmlFor="ch-sum">Summary</Label>
              <Textarea
                id="ch-sum"
                rows={3}
                value={newChSummary}
                onChange={(e) => setNewChSummary(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setChapterOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleAddChapter}>Add Chapter</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
