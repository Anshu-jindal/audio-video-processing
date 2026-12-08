import { Check, Loader2, RotateCcw, X } from 'lucide-react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress-bar';
import type { Job, JobStage, Media } from '@/lib/api/types';
import { cn } from '@/utils/cn';
import { formatPercent } from '@/utils/format';
import { STAGE_LABELS, STAGE_ORDER, explainJobError } from '@/utils/media-status';

export interface ProcessingStatusCardProps {
  media: Media;
  onRetry: () => void;
  onCancel: (jobId: string) => void;
  retrying: boolean;
  cancelling: boolean;
}

/** Shown while a job is queued/processing, or after it failed (with retry). */
export function ProcessingStatusCard({
  media,
  onRetry,
  onCancel,
  retrying,
  cancelling,
}: ProcessingStatusCardProps) {
  const job = media.latestJob;

  if (!job) return null;

  if (job.status === 'failed') {
    return (
      <Alert
        tone="danger"
        title="Transcription failed"
        action={
          <Button
            size="sm"
            onClick={onRetry}
            loading={retrying}
            leadingIcon={<RotateCcw className="size-3.5" />}
          >
            Try again
          </Button>
        }
      >
        {explainJobError(job.error?.code, job.error?.message)}
        {job.attempts > 1 && (
          <span className="block text-xs opacity-80">Gave up after {job.attempts} attempts.</span>
        )}
      </Alert>
    );
  }

  if (job.status !== 'queued' && job.status !== 'processing') return null;

  return (
    <Card className="p-5 animate-fade-in">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-fg">
            {job.status === 'queued' ? 'Waiting in queue' : 'Processing your file'}
          </h2>
          <p className="mt-0.5 text-[13px] text-fg-muted">{subtitle(job)}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-lg font-semibold text-fg tabular-nums">
            {formatPercent(job.progress)}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onCancel(job.id)}
            loading={cancelling}
            leadingIcon={<X className="size-3.5" />}
          >
            Cancel
          </Button>
        </div>
      </div>

      <ProgressBar
        className="mt-4"
        value={job.status === 'queued' ? undefined : job.progress}
        label="Transcription progress"
      />

      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STAGE_ORDER.map((stage) => (
          <StageStep key={stage} stage={stage} state={stageState(job, stage)} />
        ))}
      </ol>
    </Card>
  );
}

type StepState = 'done' | 'active' | 'upcoming';

function stageState(job: Job, stage: JobStage): StepState {
  if (job.status === 'queued' || !job.stage) return 'upcoming';

  const current = STAGE_ORDER.indexOf(job.stage);
  const index = STAGE_ORDER.indexOf(stage);

  return index < current ? 'done' : index === current ? 'active' : 'upcoming';
}

function StageStep({ stage, state }: { stage: JobStage; state: StepState }) {
  return (
    <li className="flex items-center gap-2">
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full text-[10px]',
          state === 'done' && 'bg-success text-white',
          state === 'active' && 'bg-accent-soft text-accent',
          state === 'upcoming' && 'border border-border text-fg-subtle',
        )}
      >
        {state === 'done' ? (
          <Check className="size-3" strokeWidth={3} />
        ) : state === 'active' ? (
          <Loader2 className="size-3 animate-spin" />
        ) : null}
      </span>
      <span
        className={cn('text-xs', state === 'upcoming' ? 'text-fg-subtle' : 'font-medium text-fg')}
      >
        {STAGE_LABELS[stage]}
      </span>
    </li>
  );
}

function subtitle(job: Job): string {
  if (job.status === 'queued') {
    return job.attempts > 0
      ? `A temporary error occurred — retrying automatically (attempt ${job.attempts + 1} of ${job.maxAttempts}).`
      : 'Your file will start processing as soon as a worker is free.';
  }

  if (job.stage === 'transcribing' && job.chunks && job.chunks.total > 1) {
    return `Transcribing part ${Math.min(job.chunks.completed + 1, job.chunks.total)} of ${job.chunks.total}. Text appears in the transcript as it's ready.`;
  }

  return job.stage ? `${STAGE_LABELS[job.stage]}…` : 'Starting…';
}
