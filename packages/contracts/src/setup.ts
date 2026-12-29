import { z } from 'zod';

// Zod builds faster validators with eval when it can. Our pages forbid eval, so do not let it try.
// This has to run before any schema is created, so it is the first import of the package.
if ('document' in globalThis) z.config({ jitless: true });
