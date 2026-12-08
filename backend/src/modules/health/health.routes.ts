import { Router } from 'express';

import { sendData } from '../../http/responses.js';
import type { HealthService } from './health.service.js';

export function createHealthRouter(service: HealthService): Router {
  const router = Router();

  /** Always 200 while the process is up; `data.status` reports degraded dependencies. */
  router.get('/', async (_req, res) => {
    sendData(res, await service.getStatus());
  });

  return router;
}
