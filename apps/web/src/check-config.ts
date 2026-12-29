import { readConfig } from '@memoryfilm/services';

/** Stops a misconfigured server at startup instead of on a customer's first request. */
try {
  readConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
