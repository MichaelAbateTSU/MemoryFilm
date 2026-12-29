/** Creates the two private Supabase buckets. Safe to run again. */
import { createClient } from '@supabase/supabase-js';
import { LIMITS } from '@memoryfilm/contracts';
import { loadRootEnv, readConfig } from './config.ts';
import { uploadsBucket } from './storage/index.ts';

loadRootEnv();
const config = readConfig();
if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first.');
const { storage } = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);
for (const [name, fileSizeLimit] of [[config.SUPABASE_BUCKET, 200 * 1024 * 1024], [uploadsBucket(config), LIMITS.maxFileBytes]] as const) {
  const options = { public: false, fileSizeLimit };
  const { error } = await storage.createBucket(name, options);
  if (error) {
    const updated = await storage.updateBucket(name, options);
    if (updated.error) throw updated.error;
  }
  console.log(`Bucket "${name}" is private and ready.`);
}
