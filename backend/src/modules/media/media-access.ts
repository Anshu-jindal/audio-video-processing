import { AppError } from '../../shared/errors/app-error.js';
import type { AuthContext } from '../auth/auth.types.js';
import type { MediaFile } from './media.types.js';

/**
 * The single authorization rule for media (and, through it, jobs, transcripts, exports and
 * streaming): only the file's owner may access it. Recordings are private, and that
 * includes administrators: their extra powers are about managing accounts, not content.
 */
export function canAccessMedia(actor: AuthContext, media: Pick<MediaFile, 'ownerId'>): boolean {
  return media.ownerId !== null && media.ownerId === actor.userId;
}

/**
 * Throws 404, not 403, for other people's files: a 403 would confirm that the id exists,
 * letting an attacker enumerate valid ids.
 */
export function assertCanAccessMedia(
  actor: AuthContext,
  media: MediaFile | null,
  id: string,
): MediaFile {
  if (!media || !canAccessMedia(actor, media)) {
    throw AppError.notFound('Media', id);
  }

  return media;
}
