import type { Request, Response } from 'express';

import { getAuth } from '../../http/middleware/authenticate.js';
import { sendData } from '../../http/responses.js';
import { validate } from '../../http/validation.js';
import { mediaIdParamsSchema } from '../media/media.schemas.js';
import { presentJob, presentTranscript } from './transcription.presenter.js';
import {
  createTranscriptionQuerySchema,
  jobIdParamsSchema,
  transcriptQuerySchema,
} from './transcription.schemas.js';
import type { TranscriptionService } from './transcription.service.js';

export class TranscriptionController {
  constructor(private readonly service: TranscriptionService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuth(req);
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const { mode } = validate(createTranscriptionQuerySchema, req.query);

    if (mode === 'sync') {
      sendData(res, presentTranscript(await this.service.transcribeSync(auth, mediaId)));
      return;
    }

    const job = this.service.requestTranscription(auth, mediaId);

    res.location(`/api/jobs/${job.id}`);
    sendData(res, presentJob(job), 202);
  };

  listForMedia = (req: Request, res: Response): void => {
    const { mediaId } = validate(mediaIdParamsSchema, req.params);

    sendData(res, this.service.listJobs(getAuth(req), mediaId).map(presentJob));
  };

  getTranscript = (req: Request, res: Response): void => {
    const auth = getAuth(req);
    const { mediaId } = validate(mediaIdParamsSchema, req.params);
    const { format, fromMs, toMs, download } = validate(transcriptQuerySchema, req.query);

    if (format === 'json') {
      sendData(res, presentTranscript(this.service.getTranscript(auth, mediaId, { fromMs, toMs })));
      return;
    }

    const file = this.service.exportTranscript(auth, mediaId, format);

    if (download) {
      res.attachment(file.fileName);
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.type(file.contentType).send(file.content);
  };

  getJob = (req: Request, res: Response): void => {
    const { jobId } = validate(jobIdParamsSchema, req.params);

    sendData(res, presentJob(this.service.getJob(getAuth(req), jobId)));
  };

  cancelJob = (req: Request, res: Response): void => {
    const { jobId } = validate(jobIdParamsSchema, req.params);

    sendData(res, presentJob(this.service.cancelJob(getAuth(req), jobId)));
  };
}
