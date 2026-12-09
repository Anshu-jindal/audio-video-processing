import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';

import { useToast } from '@/components/feedback/toast-context';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { PasswordField } from '@/components/ui/text-field';
import { authApi } from '@/lib/api/endpoints';
import { queryKeys } from '@/lib/query-keys';
import { useAuth } from '../auth/auth-context';
import { describeAuthError } from '../auth/auth-errors';
import { PASSWORD_MIN_LENGTH, PasswordStrength } from '../auth/password-strength';

const EMPTY = { current: '', next: '', confirm: '' };

export function PasswordCard() {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const mismatch = form.confirm.length > 0 && form.confirm !== form.next;

  const change = useMutation({
    mutationFn: () => authApi.changePassword(form.current, form.next),
    onSuccess: () => {
      setForm(EMPTY);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.sessions });
      toast.success('Password changed', 'You have been signed out of all other devices.');
    },
    onError: (caught) => setError(describeAuthError(caught)),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    change.mutate();
  };

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (event: ChangeEvent<HTMLInputElement>) =>
      setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  return (
    <Card>
      <CardHeader
        title="Password"
        description="Changing your password signs you out everywhere except this device."
      />
      <form onSubmit={onSubmit} className="space-y-4 px-5 py-5" noValidate>
        {error && (
          <Alert tone="danger" title="Password not changed">
            {error}
          </Alert>
        )}

        {/* Hidden username field lets password managers associate the new password correctly. */}
        <input type="text" autoComplete="username" hidden readOnly />

        <PasswordField
          label="Current password"
          autoComplete="current-password"
          required
          {...field('current')}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <PasswordField
            label="New password"
            autoComplete="new-password"
            required
            hint={<PasswordStrength password={form.next} email={user?.email} name={user?.name} />}
            {...field('next')}
          />
          <PasswordField
            label="Confirm new password"
            autoComplete="new-password"
            required
            error={mismatch ? "Passwords don't match" : null}
            {...field('confirm')}
          />
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={change.isPending}
            disabled={
              !form.current || form.next.length < PASSWORD_MIN_LENGTH || form.next !== form.confirm
            }
          >
            Update password
          </Button>
        </div>
      </form>
    </Card>
  );
}
