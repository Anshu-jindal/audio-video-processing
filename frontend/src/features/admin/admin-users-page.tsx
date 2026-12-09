import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MoreHorizontal, ShieldCheck, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';

import { useToast } from '@/components/feedback/toast-context';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { IconButton } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, type MenuItem } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { getErrorMessage } from '@/lib/api/api-error';
import { adminApi } from '@/lib/api/endpoints';
import type { AdminUser } from '@/lib/api/types';
import { queryKeys } from '@/lib/query-keys';
import { formatRelativeTime } from '@/utils/format';
import { useCurrentUser } from '../auth/auth-context';

type PendingAction = { user: AdminUser; kind: 'disable' | 'demote' | 'revoke' } | null;

export function AdminUsersPage() {
  const me = useCurrentUser();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingAction>(null);

  const users = useQuery({ queryKey: queryKeys.admin.users, queryFn: adminApi.users });
  const settings = useQuery({ queryKey: queryKeys.admin.settings, queryFn: adminApi.settings });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.users });

  const updateUser = useMutation({
    mutationFn: ({
      id,
      update,
    }: {
      id: string;
      update: Parameters<typeof adminApi.updateUser>[1];
    }) => adminApi.updateUser(id, update),
    onSuccess: (user) => {
      void invalidate();
      toast.success(`${user.name} updated`);
    },
    onError: (error) => toast.error('Could not update user', getErrorMessage(error)),
  });

  const revokeSessions = useMutation({
    mutationFn: (id: string) => adminApi.revokeUserSessions(id),
    onSuccess: (count) => {
      void invalidate();
      toast.success(`Signed out ${count} ${count === 1 ? 'session' : 'sessions'}`);
    },
    onError: (error) => toast.error('Could not sign out user', getErrorMessage(error)),
  });

  const updateSettings = useMutation({
    mutationFn: adminApi.updateSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.admin.settings, updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.config });
      toast.success(updated.signupEnabled ? 'Sign-ups opened' : 'Sign-ups closed');
    },
    onError: (error) => toast.error('Could not update settings', getErrorMessage(error)),
  });

  const confirmPending = () => {
    if (!pending) return;

    const { user, kind } = pending;
    const done = { onSettled: () => setPending(null) };

    if (kind === 'revoke') revokeSessions.mutate(user.id, done);
    if (kind === 'disable')
      updateUser.mutate({ id: user.id, update: { status: 'disabled' } }, done);
    if (kind === 'demote') updateUser.mutate({ id: user.id, update: { role: 'user' } }, done);
  };

  const menuFor = (user: AdminUser): MenuItem[] => [
    user.role === 'admin'
      ? {
          key: 'demote',
          label: 'Remove admin role',
          icon: <ShieldOff className="size-4" />,
          onSelect: () => setPending({ user, kind: 'demote' }),
        }
      : {
          key: 'promote',
          label: 'Make admin',
          icon: <ShieldCheck className="size-4" />,
          onSelect: () => updateUser.mutate({ id: user.id, update: { role: 'admin' } }),
        },
    {
      key: 'revoke',
      label: 'Sign out everywhere',
      icon: <LogOut className="size-4" />,
      onSelect: () => setPending({ user, kind: 'revoke' }),
    },
    user.status === 'active'
      ? {
          key: 'disable',
          label: 'Disable account',
          icon: <UserX className="size-4" />,
          danger: true,
          onSelect: () => setPending({ user, kind: 'disable' }),
        }
      : {
          key: 'enable',
          label: 'Enable account',
          icon: <UserCheck className="size-4" />,
          onSelect: () => updateUser.mutate({ id: user.id, update: { status: 'active' } }),
        },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description="Manage who can access this workspace and what they can do."
      />

      <div className="space-y-6">
        <Card>
          <div className="flex items-center justify-between gap-6 px-5 py-4">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">Allow new sign-ups</h2>
              <p className="mt-0.5 text-[13px] text-fg-muted">
                When off, only existing users can sign in. The first account is always allowed.
              </p>
            </div>
            <Switch
              label="Allow new sign-ups"
              checked={settings.data?.signupEnabled ?? false}
              disabled={!settings.data || updateSettings.isPending}
              onChange={(signupEnabled) => updateSettings.mutate({ signupEnabled })}
            />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="All users"
            description={
              users.data
                ? `${users.data.length} ${users.data.length === 1 ? 'account' : 'accounts'}`
                : undefined
            }
          />

          {users.isPending ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-10 w-full" />
              ))}
            </div>
          ) : users.isError ? (
            <div className="p-5">
              <Alert tone="danger" title="Couldn't load users">
                {getErrorMessage(users.error)}
              </Alert>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-xs text-fg-subtle">
                    <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">
                      User
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Role
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Status
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">
                      Files
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">
                      Sessions
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">
                      Last sign-in
                    </th>
                    <th scope="col" className="w-12 py-2.5 pr-5 pl-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.data.map((user) => {
                    const isSelf = user.id === me.id;

                    return (
                      <tr key={user.id}>
                        <td className="py-3 pr-3 pl-5">
                          <div className="flex items-center gap-3">
                            <Avatar name={user.name} />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-fg">
                                {user.name}
                                {isSelf && (
                                  <span className="ml-1.5 text-xs font-normal text-fg-subtle">
                                    (you)
                                  </span>
                                )}
                              </p>
                              <p className="truncate text-xs text-fg-subtle">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>
                            {user.role === 'admin' ? 'Admin' : 'Member'}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={user.status === 'active' ? 'success' : 'danger'}>
                            {user.status === 'active' ? 'Active' : 'Disabled'}
                          </Badge>
                        </td>
                        <td className="hidden px-3 py-3 text-[13px] text-fg-muted tabular-nums md:table-cell">
                          {user.mediaCount}
                        </td>
                        <td className="hidden px-3 py-3 text-[13px] text-fg-muted tabular-nums md:table-cell">
                          {user.activeSessionCount}
                        </td>
                        <td className="hidden px-3 py-3 text-[13px] text-fg-muted lg:table-cell">
                          {user.lastLoginAt ? formatRelativeTime(user.lastLoginAt) : 'Never'}
                        </td>
                        <td className="py-3 pr-5 pl-3 text-right">
                          {isSelf ? (
                            <span
                              className="text-xs text-fg-subtle"
                              title="Use the Account page to manage yourself"
                            >
                              —
                            </span>
                          ) : (
                            <DropdownMenu
                              label={`Actions for ${user.name}`}
                              trigger={({ toggle, open }) => (
                                <IconButton
                                  label="User actions"
                                  size="sm"
                                  aria-haspopup="menu"
                                  aria-expanded={open}
                                  onClick={toggle}
                                >
                                  <MoreHorizontal className="size-4" />
                                </IconButton>
                              )}
                              items={menuFor(user)}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.kind === 'disable'
            ? `Disable ${pending.user.name}?`
            : pending?.kind === 'demote'
              ? `Remove admin role from ${pending.user.name}?`
              : `Sign ${pending?.user.name} out everywhere?`
        }
        description={
          pending?.kind === 'disable'
            ? 'They will be signed out of every device immediately and won’t be able to sign in until re-enabled. Their files are kept.'
            : pending?.kind === 'demote'
              ? 'They will lose access to user management immediately.'
              : 'All of their active sessions end immediately. They can sign in again.'
        }
        confirmLabel={pending?.kind === 'disable' ? 'Disable' : 'Confirm'}
        tone={pending?.kind === 'disable' ? 'danger' : 'primary'}
        loading={updateUser.isPending || revokeSessions.isPending}
        onConfirm={confirmPending}
        onClose={() => setPending(null)}
      />
    </>
  );
}
