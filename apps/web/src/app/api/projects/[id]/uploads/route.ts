import { UploadsBody } from '@memoryfilm/contracts';
import { requestUploads } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user, params }) => {
  const { version, files } = await body(request, UploadsBody);
  return requestUploads(ctx, user, params.id!, version, files);
});
