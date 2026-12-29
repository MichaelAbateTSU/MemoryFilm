import { LocalStorage } from '@memoryfilm/services';
import { context } from '@/lib/server';

/** Only used with local storage. Supabase serves its own signed links. */
async function handle(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { storage } = context();
  if (!(storage instanceof LocalStorage)) return new Response(null, { status: 404 });
  return storage.handle(request, (await params).token);
}
export { handle as GET, handle as HEAD, handle as PUT };
