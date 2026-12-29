import type { CaseKind } from '@memoryfilm/contracts';
import { AppError } from '../errors.ts';
import type { User } from './auth.ts';
import { raiseAlert, rateLimit } from './context.ts';
import type { Ctx } from './context.ts';
import { queueNotice } from './orders.ts';

/** Records what a customer told us about an order. It never changes money or access by itself. */
export async function openCase(ctx: Ctx, user: User, orderId: string, input: { kind: CaseKind; message: string }): Promise<void> {
  await rateLimit(ctx, `case:${user.id}`, 6, 86400);
  await ctx.sql.begin(async (tx) => {
    const [order] = await tx`select 1 from orders where id = ${orderId} and owner_id = ${user.id} for update`;
    if (!order) throw new AppError(404, 'not_found', 'We could not find that order.');
    const [last] = await tx<{ number: number; open: boolean }[]>`
      select number, state = 'open' as open from support_cases where order_id = ${orderId} order by number desc limit 1`;
    if (last?.open) throw new AppError(409, 'case_open', 'We already have your message about this order. We will answer by email.');
    const number = (last?.number ?? 0) + 1;
    await tx`insert into support_cases (order_id, number, kind, message) values (${orderId}, ${number}, ${input.kind}, ${input.message || null})`;
    await raiseAlert(tx, 'customer_message', `${orderId}:${number}`, orderId);
  });
}

export async function answerCase(ctx: Ctx, orderId: string, number: number, reply: string): Promise<void> {
  await ctx.sql.begin(async (tx) => {
    const done = await tx`
      update support_cases set state = 'answered', reply = ${reply}, answered_at = now() where order_id = ${orderId} and number = ${number} and state = 'open' returning id`;
    if (!done.length) throw new AppError(409, 'case_closed', 'That message was already answered.');
    await tx`update alerts set resolved_at = now() where dedupe_key = ${`customer_message:${orderId}:${number}`} and resolved_at is null`;
    await queueNotice(tx, { id: orderId }, 'answered', number);
  });
}
