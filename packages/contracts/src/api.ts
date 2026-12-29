import { z } from 'zod';
import { BeatSchema, DraftSchema, LIMITS, VoiceSchema } from './draft.ts';
import type { Draft, Offer } from './draft.ts';
import type { Manifest, MediaUrls } from './manifest.ts';

export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const RequestCodeBody = z.object({ email: EmailSchema });
export const VerifyCodeBody = z.object({
  email: EmailSchema,
  code: z.string().trim().regex(/^\d{6,8}$/),
  adult: z.literal(true),
});
export const CreateProjectBody = z.object({
  recipientName: z.string().trim().min(1).max(60),
  spokenName: z.string().trim().max(80).default(''),
  creatorName: z.string().trim().max(60).default(''),
  pov: z.enum(['I', 'we']).default('I'),
  /** Typed on the home page before the film existed. */
  habit: z.string().trim().max(LIMITS.answerChars).default(''),
  permission: z.literal(true),
});
export const UploadsBody = z.object({
  version: z.number().int(),
  files: z
    .array(z.object({ name: z.string().max(255), size: z.number().int().positive(), type: z.string().max(100) }))
    .min(1)
    .max(LIMITS.maxPhotos),
});
export const SaveDraftBody = z.object({ version: z.number().int(), draft: DraftSchema });
export const StoryBody = z.object({
  version: z.number().int(),
  action: z.enum(['write', 'shorter', 'casual', 'own-words']),
  beat: BeatSchema.optional(),
});
export const PreviewBody = z.object({ version: z.number().int() });
export const NameSampleBody = z.object({ voice: VoiceSchema, spokenName: z.string().trim().min(1).max(80) });
export const CheckoutBody = z.object({
  revisionId: z.uuid(),
  manifestDigest: z.string().length(64),
  ref: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/).optional(),
});
export const CorrectionBody = z.object({ revisionId: z.uuid() });
export const CASE_KINDS = {
  late: 'My film has not arrived',
  wrong: 'Something in the film is wrong',
  download: 'I cannot download or play it',
  refund: 'I want a refund',
  other: 'Something else',
} as const;
export type CaseKind = keyof typeof CASE_KINDS;
export const SupportBody = z.object({ kind: z.enum(Object.keys(CASE_KINDS) as [CaseKind, ...CaseKind[]]), message: z.string().trim().max(1000).default('') });
export const CloseAccountBody = z.object({ email: EmailSchema });
export const OperatorCodeBody = z.object({ code: z.string().trim().regex(/^\d{6}$/) });
export const OperatorActionBody = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['retry', 'grant_correction', 'resolve_alerts']) }),
  z.object({ action: z.literal('refund'), cents: z.number().int().positive().optional(), /** The total already returned, as the operator saw it. */ seen: z.number().int().nonnegative() }),
  z.object({ action: z.literal('answer'), number: z.number().int().positive(), reply: z.string().trim().min(1).max(1000) }),
]);
export type OperatorAction = z.infer<typeof OperatorActionBody>;

export const FUNNEL_EVENTS = [
  'landing_view', 'demo_played', 'project_started', 'upload_finished', 'story_approved', 'preview_ready',
  'preview_75', 'checkout_started', 'paid', 'delivered', 'downloaded', 'correction_used', 'refunded',
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];
/** The only events a browser may report. The rest are recorded by the server. */
export const ClientEventBody = z.object({
  name: z.enum(['landing_view', 'demo_played', 'preview_75']),
  projectId: z.uuid().optional(),
});

export type AssetView = {
  id: string;
  filename: string;
  state: 'awaiting_upload' | 'uploaded' | 'ready' | 'rejected';
  problem: string | null;
  warnings: string[];
  width: number | null;
  height: number | null;
  thumbUrl: string | null;
  duplicateOf: string | null;
  takenAt: string | null;
};

export type RevisionView = {
  id: string;
  number: number;
  state: 'preparing' | 'ready' | 'failed';
  problem: string | null;
  version: number;
  manifestDigest: string | null;
};

export type ProjectView = {
  id: string;
  version: number;
  draft: Draft;
  assets: AssetView[];
  revision: RevisionView | null;
  storyAttemptsLeft: number;
  expiresAt: string;
  orderId: string | null;
  correction: { orderId: string; deadline: string } | null;
};

export type PreviewView = { manifest: Manifest; urls: MediaUrls };
/** What someone about to pay should know about the line. */
export type OfferView = { waitMinutes: number; open: boolean };

export type OrderState = 'awaiting_payment' | 'queued' | 'rendering' | 'checking' | 'ready' | 'failed' | 'refunded' | 'expired';
export type OrderView = {
  id: string;
  reference: string;
  projectId: string;
  state: OrderState;
  bytes: number | null;
  edition: number;
  /** An earlier finished file that stays available while a correction renders. */
  downloadable: boolean;
  correction: 'available' | 'in_progress' | 'used' | 'closed';
  correctionDeadline: string | null;
  deletesAt: string | null;
  /** The files are gone, but the record of the purchase stays. */
  filmDeleted: boolean;
  offer: Offer;
  amountCents: number;
  refundedCents: number;
  createdAt: string;
  paidAt: string | null;
  dueAt: string | null;
  /** Films ahead of this one and a cautious estimate, while it waits. */
  ahead: number;
  waitMinutes: number | null;
  cases: { number: number; kind: CaseKind; state: 'open' | 'answered'; reply: string | null; createdAt: string }[];
};

export type AccountView = {
  email: string;
  since: string;
  orders: { id: string; reference: string; state: OrderState; amountCents: number; refundedCents: number; currency: string; createdAt: string; filmDeleted: boolean }[];
};

export type ApiError = { error: { code: string; message: string; requestId: string; details?: unknown } };
