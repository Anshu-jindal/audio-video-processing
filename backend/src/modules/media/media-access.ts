import { AppError } from '../../shared/errors/app-error.js';
import { isAdmin, type AuthContext } from '../auth/auth.types.js';
import type { MediaFile } from './media.types.js';

/**
 * The single authorization rule for media (and, through it, jobs and transcripts):
 * owners and administrators may access a file; nobody else may.
 */
export function canAccessMedia(actor: AuthContext, media: Pick<MediaFile, 'ownerId'>): boolean {
  return isAdmin(actor) || media.ownerId === actor.userId;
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
