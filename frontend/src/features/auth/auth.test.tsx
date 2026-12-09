import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api/api-error';
import type { User } from '@/lib/api/types';
import { renderWithProviders } from '@/test/render';
import { AuthContext, type AuthContextValue } from './auth-context';
import { LoginPage } from './login-page';
import { RequireAdmin, RequireAuth, safeNextPath } from './route-guards';

const USER: User = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  role: 'user',
  status: 'active',
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderWithAuth(ui: ReactElement, auth: Partial<AuthContextValue>, route = '/') {
  const value: AuthContextValue = {
    status: 'anonymous',
    user: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    setUser: vi.fn(),
    ...auth,
  };

  return renderWithProviders(<AuthContext.Provider value={value}>{ui}</AuthContext.Provider>, {
    route,
  });
}

describe('safeNextPath (open-redirect protection)', () => {
  it.each([
    ['/media/123', '/media/123'],
    ['/account?tab=sessions', '/account?tab=sessions'],
    [null, '/'],
    ['https://evil.example', '/'],
    ['//evil.example/path', '/'],
    ['/\\evil.example', '/'],
    ['javascript:alert(1)', '/'],
  ])('%s → %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe('route guards', () => {
  const app = (
    <Routes>
      <Route path="/login" element={<p>Login screen</p>} />
      <Route element={<RequireAuth />}>
        <Route path="/media/:id" element={<p>Private media</p>} />
        <Route element={<RequireAdmin />}>
          <Route path="/admin/users" element={<p>User management</p>} />
        </Route>
      </Route>
    </Routes>
  );

  it('sends anonymous visitors to the login page', () => {
    renderWithAuth(app, { status: 'anonymous' }, '/media/42');

    expect(screen.getByText('Login screen')).toBeInTheDocument();
    expect(screen.queryByText('Private media')).not.toBeInTheDocument();
  });

  it('shows a spinner while the session is being restored', () => {
    renderWithAuth(app, { status: 'loading' }, '/media/42');

    expect(screen.getByRole('status', { name: 'Checking your session' })).toBeInTheDocument();
  });

  it('lets signed-in users through', () => {
    renderWithAuth(app, { status: 'authenticated', user: USER }, '/media/42');

    expect(screen.getByText('Private media')).toBeInTheDocument();
  });

  it('keeps regular users out of admin pages', () => {
    renderWithAuth(app, { status: 'authenticated', user: USER }, '/admin/users');

    expect(screen.getByText('Administrators only')).toBeInTheDocument();
    expect(screen.queryByText('User management')).not.toBeInTheDocument();
  });

  it('admits administrators to admin pages', () => {
    renderWithAuth(
      app,
      { status: 'authenticated', user: { ...USER, role: 'admin' } },
      '/admin/users',
    );

    expect(screen.getByText('User management')).toBeInTheDocument();
  });
});

describe('<LoginPage>', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubConfig = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: { signupEnabled: true, password: { minLength: 10, maxLength: 128 } },
          }),
          {
            status: 200,
          },
        ),
      ),
    );

  it('signs in with the entered credentials', async () => {
    stubConfig();
    const login = vi.fn().mockResolvedValue(USER);
    renderWithAuth(<LoginPage />, { login }, '/login');

    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(login).toHaveBeenCalledWith('ada@example.com', 'correct horse battery');
  });

  it('explains a lockout and clears the password field', async () => {
    stubConfig();
    const login = vi
      .fn()
      .mockRejectedValue(new ApiError('ACCOUNT_LOCKED', 'locked', 429, { retryAfterSeconds: 600 }));
    renderWithAuth(<LoginPage />, { login }, '/login');

    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong password!!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(/sign-in is paused for about 10 minutes/)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('lets users reveal the password they typed', async () => {
    stubConfig();
    renderWithAuth(<LoginPage />, {}, '/login');

    const input = screen.getByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');

    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
  });
});
