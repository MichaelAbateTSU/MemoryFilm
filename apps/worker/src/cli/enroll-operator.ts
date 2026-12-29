/** Gives an operator a new authenticator key. Run it on the server: pnpm operator:enroll you@example.com */
import { createContext, enrollOperator, loadRootEnv, readConfig } from '@memoryfilm/services';

loadRootEnv();
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw new Error('Usage: pnpm operator:enroll you@example.com');
const ctx = createContext(readConfig());
const { key, uri } = await enrollOperator(ctx, email);
console.log(`Add this to an authenticator app, then sign in and open /operator.\n\n  Key: ${key}\n  Link: ${uri}\n\nIt is shown once. Running this again replaces it.`);
await ctx.sql.end();
