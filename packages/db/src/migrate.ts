import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connect } from './client.ts';
import { migrate } from './migrate-lib.ts';

const env = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const sql = connect(process.env.DATABASE_URL || 'postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm', { max: 1 });
const applied = await migrate(sql);
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date');
await sql.end();
