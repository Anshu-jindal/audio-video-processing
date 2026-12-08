import { ApiError, type ApiErrorBody } from './api-error';
import { buildUrl } from './http-client';
import type { Media } from './types';

export interface UploadProgress {
  loaded: number;
  total: number;
}

export interface UploadHandle {
  promise: Promise<Media>;
  abort: () => void;
}

/**
 * Upload a file with progress reporting. Uses XMLHttpRequest because `fetch` still has no
 * cross-browser upload-progress events. The file is streamed by the browser, never
 * loaded into memory.
 */
export function uploadMedia(
  file: File,
  {
    onProgress,
    transcribe = true,
  }: { onProgress?: (progress: UploadProgress) => void; transcribe?: boolean } = {},
): UploadHandle {
  const xhr = new XMLHttpRequest();

  const promise = new Promise<Media>((resolve, reject) => {
    xhr.open('POST', buildUrl('/api/media', { transcribe }));
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.({ loaded: event.loaded, total: event.total });
    };

    xhr.onload = () => {
      let body: ({ data?: Media } & ApiErrorBody) | null = null;

      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && body?.data) {
        resolve(body.data);
      } else {
        reject(ApiError.fromBody(xhr.status, body));
      }
    };

    xhr.onerror = () => reject(ApiError.network());
    xhr.onabort = () => reject(ApiError.aborted());

    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });

  return { promise, abort: () => xhr.abort() };
}
