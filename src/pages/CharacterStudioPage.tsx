import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock, Plus, Unlock, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input, Label, NativeSelect, Panel, Textarea } from '../components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { SafeMediaFrame, StatusText } from '../components/ui/media-frame';
import { useEditorStore } from '../store/editor-store';
import type { SpeciesType } from '../types/studio';

const characterSchema = z.object({
  name: z.string().min(2, 'Character name is required.'),
  species: z.enum(['human', 'animal', 'fantasy', 'robot', 'mythical', 'other']),
  age: z.string().min(1, 'Age or era is required.'),
  appearance: z.string().min(10, 'Describe visual traits for consistency locking.'),
  personality: z.string().min(4, 'Add a brief personality note.'),
  voiceLabel: z.string().min(2),
});

type CharacterFormValues = z.infer<typeof characterSchema>;

export function CharacterStudioPage() {
  const {
    characters,
    selectedCharacterId,
    setSelectedCharacterId,
    addCharacter,
    updateCharacter,
    toggleCharacterLock,
  } = useEditorStore();

  const [speciesFilter, setSpeciesFilter] = useState<'all' | SpeciesType>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CharacterFormValues>({
    resolver: zodResolver(characterSchema),
    defaultValues: {
      species: 'human',
      voiceLabel: 'Warm Baritone (Multilingual)',
    },
  });

  const filtered =
    speciesFilter === 'all'
      ? characters
      : characters.filter((c) => c.species === speciesFilter);

  const active = characters.find((c) => c.id === selectedCharacterId) ?? characters[0];

  const onCreate = (values: CharacterFormValues) => {
    addCharacter({
      id: `char_${Date.now().toString().slice(-4)}`,
      name: values.name,
      species: values.species,
      age: values.age,
      appearance: values.appearance,
      personality: values.personality,
      referenceImages: [],
      expressions: ['Neutral', 'Thoughtful', 'Determined'],
      poses: ['Front turnaround', 'Three-quarter view'],
      voiceProvider: 'elevenlabs',
      voiceId: `custom_${Date.now().toString().slice(-4)}`,
      voiceLabel: values.voiceLabel,
      consistencyLocked: false,
      seedTag: `seed-${values.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}-${Math.floor(10000 + Math.random() * 89999)}`,
      notes: '',
      updatedAt: new Date().toISOString(),
    });
    reset();
    setCreateOpen(false);
    toast.success(`${values.name} added to Character Studio.`);
  };

  const handleVoicePreview = (label: string) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(
        `Voice preview placeholder for ${label}. Production audio routes through ElevenLabs or Azure Neural.`
      );
      utterance.rate = 0.96;
      window.speechSynthesis.speak(utterance);
      toast.info(`Playing browser preview sample for ${label}.`);
    } else {
      toast.info(`Voice preview routes via NestJS backend in production (${label}).`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & create toolbar */}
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

      {/* Master-detail grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-2.5">
          {filtered.length === 0 ? (
            <Panel className="p-6 text-center text-xs text-[#8f96a3]">
              No characters match the "{speciesFilter}" filter.
            </Panel>
          ) : (
            filtered.map((char) => (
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
                  src={char.referenceImages[0]}
                  alt={char.name}
                  aspectClass="w-14 h-14 shrink-0 rounded-md"
                  fallbackLabel={char.name.slice(0, 2)}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[#f1f2f4] truncate">{char.name}</div>
                  <div className="mt-0.5 text-xs text-[#8f96a3] capitalize">
                    {char.species} · Age {char.age}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                    <StatusText
                      label={char.consistencyLocked ? 'Consistency Locked' : 'Unlocked'}
                      tone={char.consistencyLocked ? 'nominal' : 'warning'}
                    />
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Detail editor */}
        {active && (
          <Panel className="lg:col-span-8 p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start gap-5 border-b border-[#22262d] pb-5">
              <SafeMediaFrame
                src={active.referenceImages[0]}
                alt={active.name}
                aspectClass="w-32 h-32 shrink-0 rounded-lg"
                fallbackLabel={active.name}
              />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-[#f1f2f4]">{active.name}</h2>
                    <div className="mt-0.5 text-xs text-[#8f96a3] capitalize">
                      {active.species} · Age {active.age} ·{' '}
                      <span className="font-mono">{active.seedTag}</span>
                    </div>
                  </div>
                  <Button
                    variant={active.consistencyLocked ? 'subtle' : 'secondary'}
                    size="sm"
                    onClick={() => {
                      toggleCharacterLock(active.id);
                      toast.success(
                        active.consistencyLocked
                          ? 'Consistency lock released.'
                          : 'Character seed locked for scene generation.'
                      );
                    }}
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
                <Label htmlFor="char-app">Visual appearance prompt</Label>
                <Textarea
                  id="char-app"
                  rows={4}
                  value={active.appearance}
                  onChange={(e) => updateCharacter(active.id, { appearance: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="char-notes">Continuity & rigging notes</Label>
                <Textarea
                  id="char-notes"
                  rows={4}
                  value={active.notes}
                  onChange={(e) => updateCharacter(active.id, { notes: e.target.value })}
                />
              </div>
            </div>

            {/* Expressions & Poses */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-[#22262d]">
              <div>
                <div className="text-xs font-medium text-[#b3b8c2] mb-2">Expressions library</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[#d4d7dc]">
                  {active.expressions.map((exp) => (
                    <span key={exp} className="border-b border-[#2e333c] pb-0.5">
                      {exp}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-[#b3b8c2] mb-2">Reference poses</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[#d4d7dc]">
                  {active.poses.map((pose) => (
                    <span key={pose} className="border-b border-[#2e333c] pb-0.5">
                      {pose}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Voice assignment */}
            <div className="rounded-md border border-[#262a31] bg-[#0f1114] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 flex-1">
                <Label htmlFor="char-voice" className="mb-1">
                  Assigned voice ({active.voiceProvider})
                </Label>
                <NativeSelect
                  id="char-voice"
                  value={active.voiceLabel}
                  onChange={(e) => updateCharacter(active.id, { voiceLabel: e.target.value })}
                >
                  <option>Tariq — Deep Storyteller (UR/EN)</option>
                  <option>Zara — Expressive Alto (EN/UR)</option>
                  <option>Celestial Echo (Layered Onyx)</option>
                  <option>No speech (foley & vocalizations)</option>
                  <option>Warm Baritone (Multilingual)</option>
                </NativeSelect>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="sm:mt-5"
                onClick={() => handleVoicePreview(active.voiceLabel)}
              >
                <Volume2 className="h-3.5 w-3.5" />
                Preview Voice
              </Button>
            </div>
          </Panel>
        )}
      </div>

      {/* Create Character Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Character</DialogTitle>
            <DialogDescription>
              Supports humans, animals, fantasy creatures, robots, or mythical beings.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onCreate)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="nc-name">Name</Label>
                <Input id="nc-name" {...register('name')} placeholder="e.g. Noor the Falcon" />
                {errors.name && <p className="mt-1 text-xs text-[#fb7185]">{errors.name.message}</p>}
              </div>
              <div>
                <Label htmlFor="nc-species">Species</Label>
                <NativeSelect id="nc-species" {...register('species')}>
                  <option value="human">Human</option>
                  <option value="animal">Animal</option>
                  <option value="fantasy">Fantasy</option>
                  <option value="robot">Robot</option>
                  <option value="mythical">Mythical</option>
                  <option value="other">Other</option>
                </NativeSelect>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="nc-age">Age / Era</Label>
                <Input id="nc-age" {...register('age')} placeholder="e.g. 6, Timeless, 34" />
              </div>
              <div>
                <Label htmlFor="nc-voice">Voice profile</Label>
                <Input id="nc-voice" {...register('voiceLabel')} />
              </div>
            </div>
            <div>
              <Label htmlFor="nc-app">Appearance</Label>
              <Textarea id="nc-app" rows={3} {...register('appearance')} />
              {errors.appearance && (
                <p className="mt-1 text-xs text-[#fb7185]">{errors.appearance.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="nc-pers">Personality</Label>
              <Input id="nc-pers" {...register('personality')} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add Character</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
