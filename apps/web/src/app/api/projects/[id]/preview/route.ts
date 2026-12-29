import { PreviewBody } from '@memoryfilm/contracts';
import { getPreview, intake, requestPreview } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const GET = authed(async ({ ctx, user, params }) => {
  const [preview, line] = await Promise.all([getPreview(ctx, user, params.id!), intake(ctx)]);
  return { ...preview, offer: { waitMinutes: line.waitMinutes, open: !line.closed && !ctx.config.CHECKOUTS_PAUSED } };
});
export const POST = authed(async ({ request, ctx, user, params }) =>
  Response.json(await requestPreview(ctx, user, params.id!, (await body(request, PreviewBody)).version), { status: 202 }));
