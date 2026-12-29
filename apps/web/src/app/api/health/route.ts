import { context } from '@/lib/server';

export const dynamic = 'force-dynamic';
export async function GET() {
  const database = await context().sql`select 1`.then(() => true, () => false);
  return Response.json({ database }, { status: database ? 200 : 503 });
}
