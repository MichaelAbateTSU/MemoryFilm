import { completeUpload } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const POST = authed(async ({ ctx, user, params }) => {
  await completeUpload(ctx, user, params.id!, params.assetId!);
  return Response.json({ ok: true }, { status: 202 });
});
