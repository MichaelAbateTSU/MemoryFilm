import { retryUpload } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const POST = authed(({ ctx, user, params }) => retryUpload(ctx, user, params.id!, params.assetId!));
