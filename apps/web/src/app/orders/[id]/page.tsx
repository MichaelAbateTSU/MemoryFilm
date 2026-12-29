import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppError, listProjects, orderView } from '@memoryfilm/services';
import { context, requirePageUser } from '@/lib/server';
import { Order } from './order';

export const metadata: Metadata = { title: 'Your order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(`/orders/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = context();
  const order = await orderView(ctx, user, id).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const film = (await listProjects(ctx, user)).find((p) => p.id === order.projectId);
  return <Order film={film && { name: film.name, cover: film.coverUrl ?? undefined }} initial={order} support={ctx.config.SUPPORT_EMAIL} />;
}
