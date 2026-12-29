import { CreateProjectBody } from '@memoryfilm/contracts';
import { createProject } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user }) => {
  const { permission: _confirmed, ...input } = await body(request, CreateProjectBody);
  return createProject(ctx, user, input);
});
