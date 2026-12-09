import { Download, ExternalLink, MoreHorizontal, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { MediaKindIcon } from '@/components/media/media-kind-icon';
import { MediaStatusBadge } from '@/components/media/media-status-badge';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { ProgressBar } from '@/components/ui/progress-bar';
import type { Media } from '@/lib/api/types';
import { formatBytes, formatDateTime, formatDuration, formatRelativeTime } from '@/utils/format';
import { describeProgress, isActiveStatus } from '@/utils/media-status';

export interface MediaTableProps {
  items: Media[];
  onDelete: (media: Media) => void;
  /** Admin "Everyone" view: show who owns each file. */
  showOwner?: boolean;
}

export function MediaTable({ items, onDelete, showOwner = false }: MediaTableProps) {
  const navigate = useNavigate();

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border text-xs font-medium text-fg-subtle">
            <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">
              File
            </th>
            {showOwner && (
              <th scope="col" className="hidden px-3 py-2.5 font-medium sm:table-cell">
                Owner
              </th>
            )}
            <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">
              Duration
            </th>
            <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">
              Size
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Status
            </th>
            <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">
              Uploaded
            </th>
            <th scope="col" className="w-12 py-2.5 pr-5 pl-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-border">
          {items.map((media) => (
            <tr
              key={media.id}
              onClick={() => navigate(`/media/${media.id}`)}
              className="group cursor-pointer transition-colors hover:bg-surface-hover"
            >
              <td className="py-3 pr-3 pl-5">
                <div className="flex min-w-0 items-center gap-3">
                  <MediaKindIcon kind={media.kind} />
                  <div className="min-w-0">
                    <Link
                      to={`/media/${media.id}`}
                      onClick={(event) => event.stopPropagation()}
                      className="block max-w-[16rem] truncate text-[13px] font-medium text-fg group-hover:text-accent sm:max-w-md"
                    >
                      {media.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-fg-subtle">
                      {media.extension.toUpperCase()}
                      <span className="md:hidden">
                        {' · '}
                        {formatDuration(media.durationMs)} · {formatBytes(media.sizeBytes)}
                      </span>
                    </p>
                  </div>
                </div>
              </td>

              {showOwner && (
                <td className="hidden px-3 py-3 sm:table-cell">
                  {media.owner ? (
                    <div className="flex items-center gap-2" title={media.owner.email}>
                      <Avatar name={media.owner.name} size="sm" />
                      <span className="max-w-32 truncate text-[13px] text-fg-muted">
                        {media.owner.name}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[13px] text-fg-subtle">—</span>
                  )}
                </td>
              )}

              <td className="hidden px-3 py-3 text-[13px] text-fg-muted tabular-nums md:table-cell">
                {formatDuration(media.durationMs)}
              </td>

              <td className="hidden px-3 py-3 text-[13px] text-fg-muted tabular-nums md:table-cell">
                {formatBytes(media.sizeBytes)}
              </td>

              <td className="px-3 py-3">
                <StatusCell media={media} />
              </td>

              <td className="hidden px-3 py-3 text-[13px] text-fg-muted lg:table-cell">
                <time dateTime={media.createdAt} title={formatDateTime(media.createdAt)}>
                  {formatRelativeTime(media.createdAt)}
                </time>
              </td>

              <td
                className="py-3 pr-5 pl-3 text-right"
                onClick={(event) => event.stopPropagation()}
              >
                <DropdownMenu
                  label={`Actions for ${media.name}`}
                  trigger={({ toggle, open, id }) => (
                    <IconButton
                      label="More actions"
                      size="sm"
                      aria-haspopup="menu"
                      aria-expanded={open}
                      aria-controls={open ? id : undefined}
                      onClick={toggle}
                    >
                      <MoreHorizontal className="size-4" />
                    </IconButton>
                  )}
                  items={[
                    {
                      key: 'open',
                      label: 'Open',
                      icon: <ExternalLink className="size-4" />,
                      onSelect: () => navigate(`/media/${media.id}`),
                    },
                    {
                      key: 'download',
                      label: 'Download original',
                      icon: <Download className="size-4" />,
                      href: media.links.download,
                    },
                    {
                      key: 'delete',
                      label: 'Delete',
                      icon: <Trash2 className="size-4" />,
                      danger: true,
                      onSelect: () => onDelete(media),
                    },
                  ]}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusCell({ media }: { media: Media }) {
  if (media.status === 'processing' && media.latestJob) {
    return (
      <div className="w-36 space-y-1.5">
        <MediaStatusBadge
          status="processing"
          label={`${Math.round(media.latestJob.progress * 100)}%`}
        />
        <ProgressBar value={media.latestJob.progress} size="xs" label={describeProgress(media)} />
      </div>
    );
  }

  return (
    <span
      title={
        isActiveStatus(media.status)
          ? describeProgress(media)
          : (media.latestJob?.error?.message ?? undefined)
      }
    >
      <MediaStatusBadge status={media.status} />
    </span>
  );
}
