import type { Request, Response } from 'express';

import { decodeOriginalName } from '../../http/middleware/upload.js';
import { sendData } from '../../http/responses.js';
import { validate } from '../../http/validation.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { JobRepository } from '../transcription/job.repository.js';
import type { TranscriptionService } from '../transcription/transcription.service.js';
import { presentMedia } from './media.presenter.js';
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
  ) {}

  list = (req: Request, res: Response): void => {
    const query = validate(listMediaQuerySchema, req.query);
    const page = this.mediaService.list(query);
    const latestJobs = this.jobs.findLatestByMediaIds(page.items.map((media) => media.id));

    sendData(
      res,
      page.items.map((media) => presentMedia(media, latestJobs.get(media.id) ?? null)),
      200,
      {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        totalPages: Math.max(1, Math.ceil(page.total / page.pageSize)),
      },
    );
  };

  upload = async (req: Request, res: Response): Promise<void> => {
    const { transcribe } = validate(uploadQuerySchema, req.query);

    if (!req.file) {
      throw new AppError(ErrorCode.FILE_REQUIRED, 'Attach a media file in the "file" form field', {
        status: 400,
      });
    }

    const media = await this.mediaService.ingestUpload({
      path: req.file.path,
      originalName: decodeOriginalName(req.file.originalname),
      sizeBytes: req.file.size,
    });

    this.respondCreated(res, media, transcribe);
  };

  importFromPath = async (req: Request, res: Response): Promise<void> => {
    const body = validate(importBodySchema, req.body);
    const media = await this.mediaService.importFromPath(body.path);

    this.respondCreated(res, media, body.transcribe);
  };

  getById = (req: Request, res: Response): void => {
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const media = this.mediaService.getById(mediaId);
    const latestJob = this.jobs.findLatestByMediaIds([mediaId]).get(mediaId) ?? null;

    sendData(res, presentMedia(media, latestJob));
  };

  /** Streams the file with HTTP Range support (required for seeking in <video>/<audio>). */
  streamContent = async (req: Request, res: Response): Promise<void> => {
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const { variant, download } = validate(contentQuerySchema, req.query);
    const content = await this.mediaService.getContent(mediaId, variant);

    if (download) {
      res.attachment(content.fileName);
    }

    await new Promise<void>((resolve, reject) => {
      res.sendFile(
        content.path,
        {
          acceptRanges: true,
          cacheControl: true,
          maxAge: '1h',
          headers: content.mimeType ? { 'Content-Type': content.mimeType } : {},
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
    const { mediaId } = validate(mediaIdParamsSchema, req.params);

    this.mediaService.getById(mediaId);
    await this.transcriptionService.cancelActiveForMedia(mediaId);
    await this.mediaService.delete(mediaId);

    res.status(204).end();
  };

  private respondCreated(res: Response, media: MediaFile, transcribe: boolean): void {
    const job = transcribe ? this.transcriptionService.requestTranscription(media.id) : null;

    res.location(`/api/media/${media.id}`);
    sendData(res, presentMedia(media, job), 201);
  }
}
