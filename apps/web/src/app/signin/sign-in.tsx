'use client';
import { SignInForm } from '@/components/sign-in-form';

export function SignIn({ next }: { next: string }) {
  return <SignInForm onDone={() => window.location.assign(next)} />;
}
