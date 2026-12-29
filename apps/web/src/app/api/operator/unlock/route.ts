import { OperatorCodeBody } from '@memoryfilm/contracts';
import { confirmOperator } from '@memoryfilm/services';
import { authed, body, sessionToken } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user }) => confirmOperator(ctx, user, (await sessionToken())!, (await body(request, OperatorCodeBody)).code));
