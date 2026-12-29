import { CorrectionBody } from '@memoryfilm/contracts';
import { submitCorrection } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user, params }) => {
  await submitCorrection(ctx, user, params.id!, (await body(request, CorrectionBody)).revisionId);
  return Response.json({ ok: true }, { status: 202 });
});
