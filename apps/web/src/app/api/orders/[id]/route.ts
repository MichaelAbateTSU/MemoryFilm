import { orderView } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const GET = authed(({ ctx, user, params }) => orderView(ctx, user, params.id!));
