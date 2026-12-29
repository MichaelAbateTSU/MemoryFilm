import { projectView } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const GET = authed(({ ctx, user, params }) => projectView(ctx, user, params.id!));
