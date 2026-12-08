import { AlertOctagon } from 'lucide-react';
import { useRouteError } from 'react-router-dom';

import { Button } from '@/components/ui/button';

/** Last line of defence: an unexpected render error shows a recoverable page, not a blank screen. */
export function RouteErrorBoundary() {
  const error = useRouteError();

  console.error(error);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-danger-soft text-danger">
        <AlertOctagon className="size-6" />
      </div>
      <h1 className="text-lg font-semibold text-fg">Something went wrong</h1>
      <p className="mt-1 max-w-md text-sm text-fg-muted">
        An unexpected error occurred while rendering this page. Reloading usually fixes it.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload page
        </Button>
        <Button onClick={() => window.location.assign('/')}>Go to library</Button>
      </div>
    </div>
  );
}
