import { SaveDraftBody } from '@memoryfilm/contracts';
import { deleteProject, saveDraft } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const PATCH = authed(async ({ request, ctx, user, params }) => {
  const { version, draft } = await body(request, SaveDraftBody);
  return saveDraft(ctx, user, params.id!, version, draft);
});
export const DELETE = authed(({ ctx, user, params }) => deleteProject(ctx, user, params.id!));
