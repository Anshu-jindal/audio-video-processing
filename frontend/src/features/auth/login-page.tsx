import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/ui/text-field';
import { authApi } from '@/lib/api/endpoints';
import { queryKeys } from '@/lib/query-keys';
import { useAuth } from './auth-context';
import { describeAuthError } from './auth-errors';
import { AuthLayout } from './auth-layout';
import { safeNextPath } from './route-guards';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: config } = useQuery({ queryKey: queryKeys.auth.config, queryFn: authApi.config });

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await login(email, password);
      navigate(next, { replace: true });
    } catch (caught) {
      setError(describeAuthError(caught));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to your transcription workspace.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <Alert tone="danger" title="Couldn't sign you in">
            {error}
          </Alert>
        )}

        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          autoFocus
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />

        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        <Button
          type="submit"
          variant="primary"
          className="h-10 w-full"
          loading={submitting}
          disabled={!email || !password}
        >
          Sign in
        </Button>
      </form>

      {config?.signupEnabled !== false && (
        <p className="mt-6 text-center text-sm text-fg-muted">
          New here?{' '}
          <Link
            to={next === '/' ? '/register' : `/register?next=${encodeURIComponent(next)}`}
            className="font-medium text-accent hover:underline"
          >
            Create an account
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
