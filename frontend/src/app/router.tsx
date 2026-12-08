import { createBrowserRouter } from 'react-router-dom';

import { AppShell } from '@/components/layout/app-shell';
import { LibraryPage } from '@/features/library/library-page';
import { MediaDetailPage } from '@/features/media-detail/media-detail-page';
import { NotFoundPage } from '@/features/not-found/not-found-page';
import { RouteErrorBoundary } from './route-error-boundary';

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <LibraryPage /> },
      { path: 'media/:mediaId', element: <MediaDetailPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
