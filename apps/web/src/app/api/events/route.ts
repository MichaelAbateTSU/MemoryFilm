import { ClientEventBody } from '@memoryfilm/contracts';
import { ownedProject, rateLimit, track } from '@memoryfilm/services';
import { body, clientIp, open } from '@/lib/server';

export const POST = open(async ({ request, ctx, user }) => {
  const { name, projectId } = await body(request, ClientEventBody);
  await rateLimit(ctx, `event:${user?.id ?? (await clientIp())}`, user ? 200 : 2000, 3600);
  if (projectId && user) await ownedProject(ctx.sql, user, projectId);
  await track(ctx, ctx.sql, name, { projectId: user ? projectId : undefined });
});
