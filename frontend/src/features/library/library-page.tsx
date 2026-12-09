import { FolderOpen, SearchX } from 'lucide-react';
import { useState } from 'react';

import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { useMediaList } from '@/hooks/queries/use-media';
import { useDeleteMedia } from '@/hooks/queries/use-media-mutations';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { getErrorMessage } from '@/lib/api/api-error';
import type { Media } from '@/lib/api/types';
import { LIBRARY_PAGE_SIZE } from '@/lib/constants';
import { useCurrentUser } from '../auth/auth-context';
import { MediaTable } from './media-table/media-table';
import { ScopeToggle } from './scope-toggle';
import { MediaTableSkeleton } from './media-table/media-table-skeleton';
import { UploadDropzone } from './upload/upload-dropzone';
import { UploadQueueList } from './upload/upload-queue-list';

export function LibraryPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Media | null>(null);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const isAdmin = useCurrentUser().role === 'admin';

  const debouncedSearch = useDebouncedValue(search.trim());
  const { data, isPending, isError, error, refetch, isFetching } = useMediaList({
    page,
    pageSize: LIBRARY_PAGE_SIZE,
    search: debouncedSearch || undefined,
    scope,
  });

  const onScopeChange = (value: 'mine' | 'all') => {
    setScope(value);
    setPage(1);
  };
  const deleteMedia = useDeleteMedia();

  const onSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;

    deleteMedia.mutate(pendingDelete.id, {
      onSettled: () => setPendingDelete(null),
      onSuccess: () => {
        // Step back if we just deleted the last item on this page.
        if (data && data.items.length === 1 && page > 1) setPage(page - 1);
      },
    });
  };

  return (
    <>
      <PageHeader
        title="Library"
        description="Upload audio or video to get accurate, time-synced transcripts — processed entirely on this server."
      />

      <div className="space-y-6">
        <UploadDropzone />
        <UploadQueueList />

        <Card>
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">
                {scope === 'all' ? 'All files' : 'Your files'}
              </h2>
              <p className="text-[13px] text-fg-muted">
                {data ? `${data.meta.total} ${data.meta.total === 1 ? 'file' : 'files'}` : ' '}
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              {isAdmin && <ScopeToggle value={scope} onChange={onScopeChange} />}
              <SearchInput
                value={search}
                onChange={onSearchChange}
                placeholder="Search by file name"
                aria-label="Search files"
                className="w-full sm:w-64"
              />
            </div>
          </div>

          {isPending ? (
            <MediaTableSkeleton />
          ) : isError ? (
            <div className="p-5">
              <Alert
                tone="danger"
                title="Couldn't load your files"
                action={
                  <Button size="sm" onClick={() => refetch()} loading={isFetching}>
                    Retry
                  </Button>
                }
              >
                {getErrorMessage(error)}
              </Alert>
            </div>
          ) : data.items.length === 0 ? (
            debouncedSearch ? (
              <EmptyState
                icon={<SearchX className="size-6" />}
                title="No matching files"
                description={`Nothing matches “${debouncedSearch}”. Try a different name.`}
                action={<Button onClick={() => onSearchChange('')}>Clear search</Button>}
              />
            ) : (
              <EmptyState
                icon={<FolderOpen className="size-6" />}
                title="No files yet"
                description="Upload your first recording above. Transcription starts automatically once the upload finishes."
              />
            )
          ) : (
            <>
              <MediaTable
                items={data.items}
                onDelete={setPendingDelete}
                showOwner={scope === 'all'}
              />
              {data.meta.totalPages > 1 && (
                <Pagination
                  page={data.meta.page}
                  totalPages={data.meta.totalPages}
                  total={data.meta.total}
                  pageSize={data.meta.pageSize}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this file?"
        description={
          <>
            <span className="font-medium text-fg">{pendingDelete?.name}</span> and its transcript
            will be permanently removed. Any transcription in progress will be cancelled.
          </>
        }
        confirmLabel="Delete"
        tone="danger"
        loading={deleteMedia.isPending}
        onConfirm={confirmDelete}
        onClose={() => setPendingDelete(null)}
      />
    </>
  );
}
