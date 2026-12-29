import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Unlock, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { createStudioApi } from '../api/client';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { useEditorStore } from '../store/editor-store';
import type { SpeciesType } from '../types/studio';

export function CharacterStudioPage() {
  const { apiBaseUrl, selectedCharacterId, setSelectedCharacterId } = useEditorStore();
  const queryClient = useQueryClient();
  const api = createStudioApi(apiBaseUrl);

  const [speciesFilter, setSpeciesFilter] = useState<'all' | SpeciesType>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [species, setSpecies] = useState<SpeciesType>('human');
  const [ageGroup, setAgeGroup] = useState('Adult');
  const [language, setLanguage] = useState('Urdu');
  const [appearance, setAppearance] = useState('');
  const [personality, setPersonality] = useState('');

  const { data: characters = [], isLoading } = useQuery({
    queryKey: ['characters', apiBaseUrl],
    queryFn: () => api.getCharacters(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.createCharacter({
        name: name.trim(),
        species: species.toUpperCase(),
        ageGroup,
        language,
        appearance: appearance.trim(),
        personality: personality.trim(),
      }),
    onSuccess: (created) => {
      setSelectedCharacterId(created.id);
      setCreateOpen(false);
      setName('');
      setAppearance('');
      setPersonality('');
      toast.success('Character saved to PostgreSQL.');
      queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create character'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) => api.updateCharacter(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
  });

  const previewVoiceMutation = useMutation({
    mutationFn: (id: string) => api.previewCharacterVoice(id),
    onSuccess: (res) => {
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audio.play().catch(() => undefined);
      toast.success(`Playing ${res.voice} (${res.durationSeconds.toFixed(1)}s)`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Voice preview failed'),
  });

  const filtered =
    speciesFilter === 'all'
      ? characters
      : characters.filter((c: any) => c.species === speciesFilter);
  const active = characters.find((c: any) => c.id === selectedCharacterId) ?? characters[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#262a31] bg-[#0f1114] p-1">
          {(['all', 'human', 'animal', 'fantasy', 'robot', 'other'] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeciesFilter(sp)}
              className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                speciesFilter === sp
                  ? 'bg-[#1e2126] text-white'
                  : 'text-[#8f96a3] hover:text-white'
              }`}
            >
              {sp}
            </button>
          ))}
        </div>

        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          New Character
        </Button>
      </div>

      {isLoading ? (
        <Panel className="p-8 text-center text-sm text-[#8f96a3]">Loading characters...</Panel>
      ) : characters.length === 0 ? (
        <Panel className="p-10 text-center space-y-3">
          <div className="text-sm font-medium text-[#f1f2f4]">No characters yet</div>
          <p className="text-xs text-[#8f96a3]">
            Create characters manually or analyze a story in Story Studio to populate your cast.
          </p>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Create Character
          </Button>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-2.5">
            {filtered.map((char: any) => (
              <button
                key={char.id}
                type="button"
                onClick={() => setSelectedCharacterId(char.id)}
                className={`w-full rounded-lg border p-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  char.id === active?.id
                    ? 'border-[#7c2233] bg-[#221115]'
                    : 'border-[#262a31] bg-[#121417] hover:border-[#343a44]'
                }`}
              >
                <SafeMediaFrame
                  src={char.referenceImages?.[0]}
                  alt={char.name}
                  aspectClass="w-14 h-14 shrink-0 rounded-md"
                  fallbackLabel={char.name.slice(0, 2)}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[#f1f2f4] truncate">{char.name}</div>
                  <div className="mt-0.5 text-xs text-[#8f96a3] capitalize">
                    {char.species} · {char.age}
                  </div>
                  <div className="mt-1">
                    <StatusText
                      label={char.consistencyLocked ? 'Consistency Locked' : 'Unlocked'}
                      tone={char.consistencyLocked ? 'nominal' : 'warning'}
                    />
                  </div>
                </div>
              </button>
            ))}
          </div>

          {active && (
            <Panel className="lg:col-span-8 p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start gap-5 border-b border-[#22262d] pb-5">
                <SafeMediaFrame
                  src={active.referenceImages?.[0]}
                  alt={active.name}
                  aspectClass="w-32 h-32 shrink-0 rounded-lg"
                  fallbackLabel={active.name}
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold text-[#f1f2f4]">{active.name}</h2>
                      <div className="mt-0.5 text-xs text-[#8f96a3] capitalize">
                        {active.species} · {active.age} ·{' '}
                        <span className="font-mono">{active.seedTag}</span>
                      </div>
                    </div>
                    <Button
                      variant={active.consistencyLocked ? 'subtle' : 'secondary'}
                      size="sm"
                      onClick={() =>
                        updateMutation.mutate({
                          id: active.id,
                          patch: { consistencyLocked: !active.consistencyLocked },
                        })
                      }
                    >
                      {active.consistencyLocked ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Locked
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Lock Consistency
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-sm text-[#c7ccd4] leading-relaxed">{active.personality}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label>Visual appearance prompt</Label>
                  <Textarea
                    rows={4}
                    defaultValue={active.appearance}
                    onBlur={(e) => {
                      if (e.target.value !== active.appearance) {
                        updateMutation.mutate({
                          id: active.id,
                          patch: { appearance: e.target.value },
                        });
                      }
                    }}
                  />
                </div>
                <div>
                  <Label>Continuity & rigging notes</Label>
                  <Textarea
                    rows={4}
                    defaultValue={active.notes}
                    onBlur={(e) => {
                      if (e.target.value !== active.notes) {
                        updateMutation.mutate({
                          id: active.id,
                          patch: { notes: e.target.value },
                        });
                      }
                    }}
                  />
                </div>
              </div>

              <div className="rounded-md border border-[#262a31] bg-[#0f1114] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="text-xs text-[#c7ccd4]">
                  Voice: <span className="font-mono text-[#f1f2f4]">{active.voiceLabel}</span> (
                  {active.language})
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={previewVoiceMutation.isPending}
                  onClick={() => previewVoiceMutation.mutate(active.id)}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  {previewVoiceMutation.isPending ? 'Synthesizing...' : 'Preview Voice (Backend)'}
                </Button>
              </div>
            </Panel>
          )}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Character</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label>Species</Label>
                <NativeSelect
                  value={species}
                  onChange={(e) => setSpecies(e.target.value as SpeciesType)}
                >
                  <option value="human">Human</option>
                  <option value="animal">Animal</option>
                  <option value="fantasy">Fantasy</option>
                  <option value="robot">Robot</option>
                  <option value="other">Other</option>
                </NativeSelect>
              </div>
              <div>
                <Label>Age Group</Label>
                <Input value={ageGroup} onChange={(e) => setAgeGroup(e.target.value)} />
              </div>
              <div>
                <Label>Language</Label>
                <Input value={language} onChange={(e) => setLanguage(e.target.value)} />
              </div>
            </div>
            <div>
              <Label>Visual Appearance</Label>
              <Textarea
                rows={3}
                value={appearance}
                onChange={(e) => setAppearance(e.target.value)}
              />
            </div>
            <div>
              <Label>Personality</Label>
              <Input value={personality} onChange={(e) => setPersonality(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={name.trim().length < 2 || appearance.trim().length < 5}
                onClick={() => createMutation.mutate()}
              >
                Create Character
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
