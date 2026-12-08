import { useHealth } from '@/hooks/queries/use-health';
import { cn } from '@/utils/cn';

/** Compact service-health indicator for the header. */
export function SystemStatus() {
  const { data, isError, isPending } = useHealth();

  const state = isPending
    ? { label: 'Connecting…', dot: 'bg-fg-subtle' }
    : isError
      ? { label: 'API offline', dot: 'bg-danger' }
      : data?.status === 'ok'
        ? { label: 'All systems operational', dot: 'bg-success' }
        : { label: 'Degraded', dot: 'bg-warning' };

  return (
    <div
      className="flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs text-fg-muted"
      title={
        data ? `Queue: ${data.queue.running}/${data.queue.concurrency} workers busy` : undefined
      }
    >
      <span className={cn('size-2 rounded-full', state.dot)} aria-hidden />
      <span className="hidden sm:inline">{state.label}</span>
      <span className="sm:hidden">{isError ? 'Offline' : 'Status'}</span>
    </div>
  );
}
