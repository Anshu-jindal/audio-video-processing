import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { useToast } from '@/components/feedback/toast-context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { TextField } from '@/components/ui/text-field';
import { getErrorMessage } from '@/lib/api/api-error';
import { authApi } from '@/lib/api/endpoints';
import { formatDateTime } from '@/utils/format';
import { useAuth, useCurrentUser } from '../auth/auth-context';

export function ProfileCard() {
  const user = useCurrentUser();
  const { setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);

  const save = useMutation({
    mutationFn: () => authApi.updateProfile(name),
    onSuccess: (updated) => {
      setUser(updated);
      toast.success('Profile updated');
    },
    onError: (error) => toast.error('Could not update profile', getErrorMessage(error)),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <Card>
      <CardHeader title="Profile" description="How you appear in this workspace." />
      <form onSubmit={onSubmit} className="space-y-4 px-5 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Full name"
            value={name}
            maxLength={100}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Email"
            value={user.email}
            readOnly
            disabled
            hint="Email can't be changed."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-subtle">
            Role: <span className="font-medium text-fg-muted capitalize">{user.role}</span> · Member
            since {formatDateTime(user.createdAt)}
          </p>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={save.isPending}
            disabled={!name.trim() || name.trim() === user.name}
          >
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
