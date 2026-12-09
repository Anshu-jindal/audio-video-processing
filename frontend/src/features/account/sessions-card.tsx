import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, LogOut, Monitor, Smartphone } from 'lucide-react';

import { useToast } from '@/components/feedback/toast-context';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api/api-error';
import { authApi } from '@/lib/api/endpoints';
import type { ActiveSession } from '@/lib/api/types';
import { queryKeys } from '@/lib/query-keys';
import { formatDateTime, formatRelativeTime } from '@/utils/format';
import { useAuth } from '../auth/auth-context';

const isMobile = (session: ActiveSession) => /Android|iOS|iPadOS/.test(session.device);

export function SessionsCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { logout } = useAuth();

  const sessions = useQuery({ queryKey: queryKeys.auth.sessions, queryFn: authApi.sessions });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.auth.sessions });

  const revoke = useMutation({
    mutationFn: (session: ActiveSession) => authApi.revokeSession(session.id),
    onSuccess: () => {
      void refresh();
      toast.success('Device signed out');
    },
    onError: (error) => toast.error('Could not sign out device', getErrorMessage(error)),
  });

  const revokeOthers = useMutation({
    mutationFn: authApi.revokeOtherSessions,
    onSuccess: (count) => {
      void refresh();
      toast.success(
        count
          ? `Signed out of ${count} other ${count === 1 ? 'device' : 'devices'}`
          : 'No other devices to sign out',
      );
    },
    onError: (error) => toast.error('Could not sign out other devices', getErrorMessage(error)),
  });

  const others = sessions.data?.filter((session) => !session.current).length ?? 0;

  return (
    <Card>
      <CardHeader
        title="Active sessions"
        description="Devices currently signed in to your account. Sign out any you don't recognise."
        actions={
          <Button
            size="sm"
            onClick={() => revokeOthers.mutate()}
            loading={revokeOthers.isPending}
            disabled={others === 0}
          >
            Sign out other devices
          </Button>
        }
      />

      {sessions.isPending ? (
        <div className="space-y-3 p-5">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : sessions.isError ? (
        <div className="p-5">
          <Alert tone="danger" title="Couldn't load sessions">
            {getErrorMessage(sessions.error)}
          </Alert>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {sessions.data.map((session) => {
            const Icon = isMobile(session) ? Smartphone : Monitor;

            return (
              <li key={session.id} className="flex items-center gap-4 px-5 py-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-fg-muted">
                  <Icon className="size-[18px]" />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-fg">
                    {session.device}
                    {session.current && <Badge tone="success">This device</Badge>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-fg-subtle">
                    <span className="inline-flex items-center gap-1">
                      <Globe className="size-3" /> {session.ipAddress ?? 'Unknown IP'}
                    </span>
                    <span aria-hidden>·</span>
                    <span title={formatDateTime(session.lastUsedAt)}>
                      Active {formatRelativeTime(session.lastUsedAt)}
                    </span>
                    <span aria-hidden>·</span>
                    <span>Signed in {formatDateTime(session.createdAt)}</span>
                  </p>
                </div>

                {session.current ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    leadingIcon={<LogOut className="size-3.5" />}
                    onClick={() => void logout()}
                  >
                    Sign out
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="hover:text-danger"
                    loading={revoke.isPending && revoke.variables?.id === session.id}
                    onClick={() => revoke.mutate(session)}
                  >
                    Revoke
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
