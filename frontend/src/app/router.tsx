import { createBrowserRouter } from 'react-router-dom';

import { AppShell } from '@/components/layout/app-shell';
import { AccountPage } from '@/features/account/account-page';
import { AdminUsersPage } from '@/features/admin/admin-users-page';
import { LoginPage } from '@/features/auth/login-page';
import { RegisterPage } from '@/features/auth/register-page';
import { GuestOnly, RequireAdmin, RequireAuth } from '@/features/auth/route-guards';
import { LibraryPage } from '@/features/library/library-page';
import { MediaDetailPage } from '@/features/media-detail/media-detail-page';
import { NotFoundPage } from '@/features/not-found/not-found-page';
import { RouteErrorBoundary } from './route-error-boundary';

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorBoundary />,
    children: [
      // Public
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
        ],
      },

      // Signed-in
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { index: true, element: <LibraryPage /> },
              { path: 'media/:mediaId', element: <MediaDetailPage /> },
              { path: 'account', element: <AccountPage /> },
              {
                path: 'admin',
                element: <RequireAdmin />,
                children: [{ path: 'users', element: <AdminUsersPage /> }],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
