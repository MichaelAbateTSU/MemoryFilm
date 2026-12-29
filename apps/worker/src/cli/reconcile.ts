/**
 * Compares orders with jobs, files and the payment processor.
 *   pnpm reconcile [--days 30] [--repair]
 * Reads only, unless --repair is given, which applies payments we were never told about.
 */
import { createContext, loadRootEnv, readConfig, reconcile } from '@memoryfilm/services';

loadRootEnv();
const args = process.argv.slice(2);
const days = Number(args[args.indexOf('--days') + 1] || 30) || 30;
const ctx = createContext(readConfig());
const findings = await reconcile(ctx, { since: new Date(Date.now() - days * 86_400_000), repair: args.includes('--repair'), files: true });
const [count] = await ctx.sql<{ paid: number; cents: number; refunded: number }[]>`
  select count(*)::int as paid, coalesce(sum(amount_cents), 0)::int as cents, coalesce(sum(refunded_cents), 0)::int as refunded from orders where paid_at is not null`;
console.log(`${count!.paid} paid orders. Took $${(count!.cents / 100).toFixed(2)}, returned $${(count!.refunded / 100).toFixed(2)}.`);
if (findings.length === 0) console.log('Every order agrees with its jobs, files and payment.');
for (const f of findings) console.log(`${f.urgent ? 'ACT ' : 'wait'}  ${(f.reference ?? f.subject).padEnd(12)} ${f.kind}, ${f.ageMinutes} min\n      ${f.impact}. ${f.next}.`);
await ctx.sql.end();
process.exitCode = findings.some((f) => f.urgent) ? 1 : 0;
