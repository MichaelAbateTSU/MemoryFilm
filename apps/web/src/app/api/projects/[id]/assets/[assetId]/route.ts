import { PreviewBody } from '@memoryfilm/contracts';
import { removePhoto } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const DELETE = authed(async ({ request, ctx, user, params }) =>
  removePhoto(ctx, user, params.id!, (await body(request, PreviewBody)).version, params.assetId!));
