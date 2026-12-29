import { NameSampleBody } from '@memoryfilm/contracts';
import { nameSample } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user, params }) => {
  const { voice, spokenName } = await body(request, NameSampleBody);
  return nameSample(ctx, user, params.id!, voice, spokenName);
});
