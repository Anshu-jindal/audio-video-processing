import type { Request, Response } from 'express';

import { getAuth } from '../../http/middleware/authenticate.js';
import { decodeOriginalName } from '../../http/middleware/upload.js';
import { sendData } from '../../http/responses.js';
import { validate } from '../../http/validation.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import type { UserRepository } from '../auth/user.repository.js';
import type { JobRepository } from '../transcription/job.repository.js';
import type { TranscriptionService } from '../transcription/transcription.service.js';
import type { TranscriptionJob } from '../transcription/transcription.types.js';
import { buildMediaLinks, presentMedia } from './media.presenter.js';
import {
  contentQuerySchema,
  importBodySchema,
  listMediaQuerySchema,
  mediaIdParamsSchema,
  uploadQuerySchema,
} from './media.schemas.js';
import type { MediaService } from './media.service.js';
import type { MediaFile } from './media.types.js';

export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    private readonly transcriptionService: TranscriptionService,
    private readonly jobs: JobRepository,
    private readonly users: UserRepository,
    private readonly authService: AuthService,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const query = validate(listMediaQuerySchema, req.query);
    const page = this.mediaService.list(auth, query);
    const latestJobs = this.jobs.findLatestByMediaIds(page.items.map((media) => media.id));

    sendData(res, await this.present(auth, page.items, latestJobs), 200, {
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      totalPages: Math.max(1, Math.ceil(page.total / page.pageSize)),
    });
  };

  upload = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const { transcribe } = validate(uploadQuerySchema, req.query);

    if (!req.file) {
      throw new AppError(ErrorCode.FILE_REQUIRED, 'Attach a media file in the "file" form field', {
        status: 400,
      });
    }

    const media = await this.mediaService.ingestUpload(auth, {
      path: req.file.path,
      originalName: decodeOriginalName(req.file.originalname),
      sizeBytes: req.file.size,
    });

    await this.respondCreated(auth, res, media, transcribe);
  };

  importFromPath = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const body = validate(importBodySchema, req.body);
    const media = await this.mediaService.importFromPath(auth, body.path);

    await this.respondCreated(auth, res, media, body.transcribe);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const media = this.mediaService.getById(auth, mediaId);
    const [dto] = await this.present(auth, [media], this.jobs.findLatestByMediaIds([mediaId]));

    sendData(res, dto);
  };

  /** Streams the file with HTTP Range support (required for seeking in <video>/<audio>). */
  streamContent = async (req: Request, res: Response): Promise<void> => {
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const { variant, download } = validate(contentQuerySchema, req.query);
    const content = await this.mediaService.getContent(getAuth(req), mediaId, variant);

    if (download) {
      res.attachment(content.fileName);
    }

    await new Promise<void>((resolve, reject) => {
      res.sendFile(
        content.path,
        {
          acceptRanges: true,
          // Private content: browsers may cache it, shared proxies/CDNs must not.
          cacheControl: false,
          headers: {
            'Cache-Control': 'private, max-age=3600',
            ...(content.mimeType && { 'Content-Type': content.mimeType }),
          },
        },
        (error) => {
          // A client aborting playback mid-stream is normal, not a server error.
          if (error && !res.headersSent) reject(error);
          else resolve();
        },
      );
    });
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const { mediaId } = validate(mediaIdParamsSchema, req.params);

    this.mediaService.getById(auth, mediaId);
    await this.transcriptionService.cancelActiveForMedia(mediaId);
    await this.mediaService.delete(auth, mediaId);

    res.status(204).end();
  };

  private async respondCreated(
    auth: AuthContext,
    res: Response,
    media: MediaFile,
    transcribe: boolean,
  ): Promise<void> {
    const job = transcribe ? this.transcriptionService.requestTranscription(auth, media.id) : null;
    const [dto] = await this.present(auth, [media], new Map(job ? [[media.id, job]] : []));

    res.location(`/api/media/${media.id}`);
    sendData(res, dto, 201);
  }

  /** Decorate media with latest job, owner and per-file signed links for the caller's session. */
  private async present(
    auth: AuthContext,
    items: MediaFile[],
    latestJobs: Map<string, TranscriptionJob>,
  ) {
    const ownerIds = [
      ...new Set(items.map((media) => media.ownerId).filter((id): id is string => !!id)),
    ];
    const owners = this.users.findByIds(ownerIds);

    return Promise.all(
      items.map(async (media) => {
        const { token, expiresAt } = await this.authService.issueMediaToken(auth, media.id);

        return presentMedia(media, latestJobs.get(media.id) ?? null, {
          links: buildMediaLinks(media.id, token, expiresAt),
          owner: media.ownerId ? (owners.get(media.ownerId) ?? null) : null,
        });
      }),
    );
  }
}
