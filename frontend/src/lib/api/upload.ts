import { getValidAccessToken } from '@/lib/auth/session';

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

export interface UploadOptions {
  onProgress?: (progress: UploadProgress) => void;
  transcribe?: boolean;
}

/**
 * Upload a file with progress reporting. Uses XMLHttpRequest because `fetch` still has no
 * cross-browser upload-progress events. The file is streamed by the browser, never loaded
 * into memory.
 *
 * A fresh access token is obtained *before* sending: the server authenticates before it
 * reads the body, so a token that's valid when the upload starts covers even a long upload.
 */
export function uploadMedia(
  file: File,
  { onProgress, transcribe = true }: UploadOptions = {},
): UploadHandle {
  const xhr = new XMLHttpRequest();
  let aborted = false;

  const promise = (async () => {
    const token = await getValidAccessToken();

    if (aborted) throw ApiError.aborted();
    if (!token)
      throw new ApiError('UNAUTHENTICATED', 'Your session has ended. Sign in again.', 401);

    return send(xhr, file, token, transcribe, onProgress);
  })();

  return {
    promise,
    abort: () => {
      aborted = true;
      xhr.abort();
    },
  };
}

function send(
  xhr: XMLHttpRequest,
  file: File,
  token: string,
  transcribe: boolean,
  onProgress?: (progress: UploadProgress) => void,
): Promise<Media> {
  return new Promise<Media>((resolve, reject) => {
    xhr.open('POST', buildUrl('/api/media', { transcribe }));
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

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
}
