import { z } from 'zod';

export const BEATS = ['opening', 'moment', 'reflection'] as const;
export const BeatSchema = z.enum(BEATS);
export type Beat = z.infer<typeof BeatSchema>;

export const ANSWER_KEYS = ['habit', 'moment', 'change'] as const;
export type AnswerKey = (typeof ANSWER_KEYS)[number];

export const BEAT_SOURCE: Record<Beat, AnswerKey> = {
  opening: 'habit',
  moment: 'moment',
  reflection: 'change',
};

export const SOURCE_IDS = ['recipient', 'creator', ...ANSWER_KEYS] as const;
export const SourceIdSchema = z.enum(SOURCE_IDS);
export type SourceId = z.infer<typeof SourceIdSchema>;

export const LIMITS = {
  minPhotos: 8,
  maxPhotos: 24,
  maxFileBytes: 20 * 1024 * 1024,
  maxTotalBytes: 300 * 1024 * 1024,
  maxPixels: 50_000_000,
  answerChars: 1200,
  /** Slightly more than an answer, so an answer always fits when used word for word. */
  paragraphChars: 1250,
  /** Stored photo files per film, including ones no longer in the draft. */
  storedPhotos: 48,
  dedicationChars: 160,
  storyAttempts: 3,
  /** Full narrations, measured in characters of a full-length script. */
  narrationChars: 3 * 2400,
  /** Extra narration that comes with each included correction. */
  correctionChars: 2 * 2400,
  activeUnpaidProjects: 2,
  correctionHours: 24,
  priceCents: 1000,
  currency: 'usd',
  /** Promised in the terms. Orders that miss it are refunded without anyone asking. */
  deliverHours: 24,
  keepDays: 30,
} as const;

/** Changes whenever the terms or privacy page change in meaning. Stored at sign-in and on each order. */
export const TERMS_VERSION = '2026-12-23';

/** Copied onto each order when checkout opens. Raise the version when anything here changes. */
export const OFFER = {
  sku: 'birthday-film',
  version: 1,
  name: 'MemoryFilm, one full HD film',
  priceCents: LIMITS.priceCents,
  currency: LIMITS.currency,
  quantity: 1,
  width: 1920,
  height: 1080,
  corrections: 1,
  correctionHours: LIMITS.correctionHours,
  deliverHours: LIMITS.deliverHours,
  keepDays: LIMITS.keepDays,
} as const;
export type Offer = { -readonly [K in keyof typeof OFFER]: (typeof OFFER)[K] extends number ? number : string };

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const;

export const VoiceSchema = z.enum(['june', 'theo']);
export type Voice = z.infer<typeof VoiceSchema>;
export const VOICES: Record<Voice, { name: string; description: string }> = {
  june: { name: 'June', description: 'Warm and unhurried' },
  theo: { name: 'Theo', description: 'Low and steady' },
};

export const TrackSchema = z.enum(['kitchen-light', 'long-way-home', 'sunday-table']);
export type Track = z.infer<typeof TrackSchema>;
export const TRACKS: Record<Track, { name: string; description: string; license: string }> = {
  'kitchen-light': { name: 'Kitchen Light', description: 'Slow piano', license: 'memoryfilm-original-v1' },
  'long-way-home': { name: 'Long Way Home', description: 'Soft pads and plucked strings', license: 'memoryfilm-original-v1' },
  'sunday-table': { name: 'Sunday Table', description: 'A gentle waltz', license: 'memoryfilm-original-v1' },
};

export const PhotoChoiceSchema = z.object({
  assetId: z.uuid(),
  beat: BeatSchema.nullable().default(null),
  favorite: z.boolean().default(false),
  still: z.boolean().default(false),
  fit: z.enum(['whole', 'fill']).default('whole'),
  focal: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).default({ x: 0.5, y: 0.4 }),
});
export type PhotoChoice = z.infer<typeof PhotoChoiceSchema>;

export const SentenceSchema = z.object({
  text: z.string().max(LIMITS.paragraphChars),
  sourceIds: z.array(SourceIdSchema).max(5),
});
export type Sentence = z.infer<typeof SentenceSchema>;

export const ParagraphSchema = z.object({
  beat: BeatSchema,
  text: z.string().max(LIMITS.paragraphChars),
  /** Generated sentences with their sources, kept so the creator can check where a line came from. */
  sentences: z.array(SentenceSchema).max(60).default([]),
  origin: z.enum(['written', 'own', 'edited']).default('written'),
  locked: z.boolean().default(false),
  approved: z.boolean().default(false),
});
export type Paragraph = z.infer<typeof ParagraphSchema>;

export const SettingsSchema = z.object({
  voice: VoiceSchema.default('june'),
  narration: z.enum(['voice', 'cards']).default('voice'),
  music: z.union([TrackSchema, z.literal('none')]).default('kitchen-light'),
  captions: z.boolean().default(true),
});
export type Settings = z.infer<typeof SettingsSchema>;

const answer = z.string().max(LIMITS.answerChars).default('');

export const DraftSchema = z.object({
  recipientName: z.string().max(60).default(''),
  spokenName: z.string().max(80).default(''),
  creatorName: z.string().max(60).default(''),
  pov: z.enum(['I', 'we']).default('I'),
  answers: z.object({ habit: answer, moment: answer, change: answer }).prefault({}),
  dedication: z.string().max(LIMITS.dedicationChars).default(''),
  photos: z
    .array(PhotoChoiceSchema)
    .max(LIMITS.maxPhotos)
    .refine((p) => new Set(p.map((x) => x.assetId)).size === p.length, 'duplicate photo')
    .default([]),
  coverAssetId: z.uuid().nullable().default(null),
  endingAssetId: z.uuid().nullable().default(null),
  script: z
    .array(ParagraphSchema)
    .max(BEATS.length)
    .refine((p) => new Set(p.map((x) => x.beat)).size === p.length, 'duplicate beat')
    .default([]),
  settings: SettingsSchema.prefault({}),
});
export type Draft = z.infer<typeof DraftSchema>;

export const emptyDraft = (): Draft => DraftSchema.parse({});

/** The spoken variant only swaps the name; the displayed text is never changed. */
export function spokenText(text: string, draft: Pick<Draft, 'recipientName' | 'spokenName'>): string {
  const name = draft.recipientName.trim();
  const spoken = draft.spokenName.trim();
  if (!name || !spoken || name === spoken) return text;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'gu'), () => spoken);
}

export type DraftProblem = { field: string; message: string };

/** Everything that must be true before a draft can be frozen into a revision. */
export function draftProblems(draft: Draft): DraftProblem[] {
  const out: DraftProblem[] = [];
  if (!draft.recipientName.trim()) out.push({ field: 'recipientName', message: 'Tell us who the film is for.' });
  if (draft.photos.length < LIMITS.minPhotos)
    out.push({ field: 'photos', message: `Add at least ${LIMITS.minPhotos} photos. You have ${draft.photos.length}.` });
  if (!draft.dedication.trim()) out.push({ field: 'dedication', message: 'Write the last line of the film.' });
  const spoken = draft.script.filter((p) => p.text.trim());
  if (spoken.length === 0) out.push({ field: 'script', message: 'The film needs at least one paragraph.' });
  if (spoken.some((p) => !p.approved)) out.push({ field: 'script', message: 'Read and approve every paragraph first.' });
  return out;
}
