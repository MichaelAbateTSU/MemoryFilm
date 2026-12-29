import { StoryBody } from '@memoryfilm/contracts';
import { runStory } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const maxDuration = 120;
export const POST = authed(async ({ request, ctx, user, params }) => runStory(ctx, user, params.id!, await body(request, StoryBody)));
