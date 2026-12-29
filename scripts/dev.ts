import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const children: ChildProcess[] = ['web', 'worker'].map((app) =>
  spawn('pnpm', ['--filter', `@memoryfilm/${app}`, 'dev'], { cwd: root, stdio: 'inherit' }),
);
const stop = () => children.forEach((c) => c.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// One without the other is only half an app, so they stop together.
for (const c of children)
  c.on('exit', (code) => {
    stop();
    process.exitCode ??= code ?? 0;
  });
