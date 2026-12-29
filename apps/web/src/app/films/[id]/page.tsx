import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppError, projectView } from '@memoryfilm/services';
import { context, requirePageUser } from '@/lib/server';
import { Editor } from './editor';
import { STEPS } from './steps';
import type { Step } from './steps';

export const metadata: Metadata = { title: 'Your film' };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id } = await params;
  const { step } = await searchParams;
  const user = await requirePageUser(`/films/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = context();
  const view = await projectView(ctx, user, id).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const start = STEPS.some((s) => s.id === step) ? (step as Step) : view.revision ? 'preview' : view.draft.script.length ? 'words' : 'photos';
  return (
    <Editor initial={view} start={start} demoVoice={ctx.speech.demo} demoStory={ctx.story.demo} demoPayments={ctx.config.demoPayments} />
  );
}
