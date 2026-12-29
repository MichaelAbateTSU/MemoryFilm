/**
 * Proves a backup can be used. Two people buy films, a backup is taken, then one deletes a film, one closes an
 * account and a payment arrives. The database is lost and restored from the older backup. Afterwards the deleted
 * things must still be deleted, the missed payment must be found, and every order must match again. `pnpm drill:restore`
 *
 * Needs pg_dump and pg_restore, or the database container from `pnpm db:up`.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { connect } from '@memoryfilm/db';
import { closeAccount, createContext, createProject, deleteProject, handlePaymentWebhook, honorDeletions, reconcile } from '@memoryfilm/services';
import type { DemoPayments } from '@memoryfilm/services';
import { drain, LIGHT } from '../../apps/worker/src/runner.ts';
import { checkout, readyFilm, signIn, startContext } from '../integration/harness.ts';

const quiet = console.log;
console.log = () => undefined;
const must = (ok: unknown, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); };
const env = await startContext();
const { ctx, dataDir } = env;
const demo = ctx.payments as DemoPayments;
const url = new URL(ctx.config.DATABASE_URL);
const name = url.pathname.slice(1);
const inside = (args: string[], input?: Buffer) => execFileSync('docker', ['exec', '-i', 'memoryfilm-db', ...args], { input, maxBuffer: 1e9 });

const keep = await signIn(ctx, 'keeps@example.com');
const kept = await readyFilm(ctx, keep);
const paid = await checkout(ctx, keep, kept);
const e = await demo.pay(paid.session);
await handlePaymentWebhook(ctx, e.raw, e.signature);
const removed = await createProject(ctx, keep, { recipientName: 'Deleted Person', spokenName: '', creatorName: '', pov: 'I', habit: 'A secret that was deleted' });
const leaver = await signIn(ctx, 'leaves@example.com');
const late = await signIn(ctx, 'pays-later@example.com');
const lateFilm = await readyFilm(ctx, late);
const pending = await checkout(ctx, late, lateFilm);

const backupStart = Date.now();
const dump = inside(['pg_dump', '-U', 'memoryfilm', '-Fc', name]);
const backupMs = Date.now() - backupStart;

// What happens between the backup and the loss.
await deleteProject(ctx, keep, removed.id);
await closeAccount(ctx, leaver, leaver.email);
await drain(ctx, LIGHT);
const missed = await demo.pay(pending.session);
await handlePaymentWebhook(ctx, missed.raw, missed.signature);

const restoreStart = Date.now();
const fresh = `${name}_restored`;
const admin = connect(process.env.TEST_DATABASE_URL ?? 'postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm', { max: 1 });
await admin.unsafe(`create database ${fresh}`);
inside(['pg_restore', '-U', 'memoryfilm', '--no-owner', '--exit-on-error', '-d', fresh], dump);
url.pathname = `/${fresh}`;
const restored = createContext({ ...ctx.config, DATABASE_URL: url.href });
const [before] = await restored.sql<{ films: number; people: number }[]>`
  select (select count(*)::int from projects where draft->>'recipientName' = 'Deleted Person' and deleted_at is null) as films, (select count(*)::int from users where email = 'leaves@example.com') as people`;
must(before!.films === 1 && before!.people === 1, 'the backup really is from before the deletions');

const repeated = await honorDeletions(restored);
await drain(restored, LIGHT);
const found = await reconcile(restored, { repair: true });
const [after] = await restored.sql<{ films: number; people: number; orphans: number; paid: number }[]>`
  select (select count(*)::int from projects where draft::text like '%secret%') as films, (select count(*)::int from users where email = 'leaves@example.com') as people,
    (select count(*)::int from exports e left join orders o on o.id = e.order_id where o.id is null) as orphans, (select count(*)::int from orders where payment_state = 'paid') as paid`;
const left = await reconcile(restored);
const restoreMs = Date.now() - restoreStart;
must(repeated.films === 1 && repeated.accounts === 1 && after!.films === 0 && after!.people === 0, 'deleted things stay deleted');
must(found.some((f) => f.kind === 'payment_not_applied') && after!.paid === 2, 'the payment made after the backup was found and applied');
must(after!.orphans === 0 && left.every((f) => f.kind === 'waiting'), 'every order matches again');

const result = {
  ranAt: new Date().toISOString(), backupBytes: dump.length, backupMs, restoreMs, deletionsRepeated: repeated, paymentsRecovered: 1, paidOrdersAfter: after!.paid, urgentFindingsAfter: left.filter((f) => f.urgent).length,
  notCovered: 'A small local database. Hosted backups, their encryption and a copy of the file storage must be checked with the real provider.',
};
await mkdir('docs/release/drill', { recursive: true });
await writeFile('docs/release/drill/restore.json', `${JSON.stringify(result, null, 2)}\n`);
await restored.sql.end();
await admin.unsafe(`drop database ${fresh} with (force)`);
await admin.end();
await env.stop();
await rm(dataDir, { recursive: true, force: true });

console.log = quiet;
console.log(JSON.stringify(result, null, 2));
process.exit(0);
