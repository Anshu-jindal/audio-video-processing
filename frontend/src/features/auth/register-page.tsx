import { useQuery } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/ui/text-field';
import { authApi } from '@/lib/api/endpoints';
import { queryKeys } from '@/lib/query-keys';
import { useAuth } from './auth-context';
import { describeAuthError, fieldErrors } from './auth-errors';
import { AuthLayout } from './auth-layout';
import { PASSWORD_MIN_LENGTH, PasswordStrength } from './password-strength';
import { safeNextPath } from './route-guards';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const { data: config } = useQuery({ queryKey: queryKeys.auth.config, queryFn: authApi.config });

  const update = (field: keyof typeof form) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: '' }));
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (form.password.length < PASSWORD_MIN_LENGTH) {
      setErrors({ password: `Use at least ${PASSWORD_MIN_LENGTH} characters` });
      return;
    }

    setSubmitting(true);

    try {
      await register(form);
      navigate(next, { replace: true });
    } catch (caught) {
      const fields = fieldErrors(caught);
      setErrors(fields);
      if (Object.keys(fields).length === 0) setError(describeAuthError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  if (config && !config.signupEnabled) {
    return (
      <AuthLayout
        title="Sign-ups are closed"
        subtitle="This workspace isn't accepting new accounts right now."
      >
        <Alert tone="info" title="Need access?">
          Ask an administrator to re-enable sign-ups or create an account for you.
        </Alert>
        <p className="mt-6 text-center text-sm text-fg-muted">
          <Link to="/login" className="font-medium text-accent hover:underline">
            Back to sign in
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start transcribing audio and video in minutes."
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <Alert tone="danger" title="Couldn't create your account">
            {error}
          </Alert>
        )}

        <TextField
          label="Full name"
          name="name"
          autoComplete="name"
          autoFocus
          required
          maxLength={100}
          value={form.name}
          onChange={update('name')}
          error={errors.name}
        />

        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={update('email')}
          error={errors.email}
        />

        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          required
          value={form.password}
          onChange={update('password')}
          error={errors.password}
          hint={<PasswordStrength password={form.password} email={form.email} name={form.name} />}
        />

        <Button
          type="submit"
          variant="primary"
          className="h-10 w-full"
          loading={submitting}
          disabled={!form.name || !form.email || !form.password}
        >
          Create account
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-fg-muted">
        Already have an account?{' '}
        <Link
          to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`}
          className="font-medium text-accent hover:underline"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
