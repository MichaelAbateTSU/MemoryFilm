import { CircleAlert, Info } from 'lucide-react';

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'problem'; children: React.ReactNode }) {
  const problem = tone === 'problem';
  const Icon = problem ? CircleAlert : Info;
  return (
    <div role={problem ? 'alert' : 'status'} className={`flex gap-3 rounded-field px-4 py-3 text-[18px] ${problem ? 'bg-alarm text-white' : 'border-3 border-line bg-white text-ink'}`}>
      <Icon size={22} aria-hidden className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}
