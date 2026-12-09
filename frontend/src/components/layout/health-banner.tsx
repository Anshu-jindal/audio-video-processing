import { useHealth } from '@/hooks/queries/use-health';

/**
 * Graceful degradation: explain *what* is unavailable instead of letting uploads fail
 * mysteriously. Browsing and playback keep working when transcription is down.
 */
export function HealthBanner() {
  const { data, isError } = useHealth();

  let message: string | null = null;

  if (isError) {
    message =
      'Cannot reach the API server. Data shown may be out of date — retrying automatically.';
  } else if (data && !data.capabilities.transcription) {
    // Dependency details are only sent to administrators; everyone else gets a generic notice.
    const failing = Object.values(data.checks ?? {})
      .filter((check) => !check.ok)
      .map((check) => check.detail);

    message = failing.length
      ? `Transcription is temporarily unavailable. ${failing.join(' · ')}`
      : 'Transcription is temporarily unavailable. Uploads are saved and can be transcribed later.';
  }

  if (!message) return null;

  return (
    <div role="alert" className="border-b border-warning/20 bg-warning-soft">
      <p className="mx-auto max-w-7xl px-4 py-2.5 text-[13px] text-warning sm:px-6 lg:px-8">
        {message}
      </p>
    </div>
  );
}
