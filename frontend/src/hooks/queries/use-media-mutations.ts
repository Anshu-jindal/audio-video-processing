import { useMutation, useQueryClient } from '@tanstack/react-query';

import { getErrorMessage } from '@/lib/api/api-error';
import { mediaApi, transcriptionApi } from '@/lib/api/endpoints';
import { queryKeys } from '@/lib/query-keys';
import { useToast } from '@/components/feedback/toast-context';

export function useDeleteMedia() {
  const queryClient = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: (id: string) => mediaApi.remove(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.media.detail(id) });
      queryClient.removeQueries({ queryKey: queryKeys.media.transcript(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.all });
      toast.success('File deleted');
    },
    onError: (error) => toast.error('Could not delete file', getErrorMessage(error)),
  });
}

export function useStartTranscription() {
  const queryClient = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: (mediaId: string) => transcriptionApi.start(mediaId),
    onSuccess: (_job, mediaId) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.detail(mediaId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.all });
      toast.success('Transcription started');
    },
    onError: (error) => toast.error('Could not start transcription', getErrorMessage(error)),
  });
}

export function useCancelJob(mediaId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: (jobId: string) => transcriptionApi.cancel(jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.detail(mediaId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.transcript(mediaId) });
      toast.info('Transcription cancelled');
    },
    onError: (error) => toast.error('Could not cancel', getErrorMessage(error)),
  });
}
