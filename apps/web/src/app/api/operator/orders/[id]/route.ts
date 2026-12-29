import { OperatorActionBody } from '@memoryfilm/contracts';
import { operatorAct } from '@memoryfilm/services';
import { body, operatorOnly } from '@/lib/server';

export const POST = operatorOnly(async ({ request, ctx, params, user }) => operatorAct(ctx, user, params.id!, await body(request, OperatorActionBody)));
