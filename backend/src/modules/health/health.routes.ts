import { Router } from 'express';

import type { AuthMiddleware } from '../../http/middleware/authenticate.js';
import { sendData } from '../../http/responses.js';
import type { HealthService } from './health.service.js';

/**
 * Public liveness/capability endpoint (used by load balancers and the UI). Dependency
 * details — filesystem paths, binary versions, queue load — are reconnaissance gold for an
 * attacker, so they're only included for authenticated administrators.
 */
export function createHealthRouter(
  service: HealthService,
  { optionalAuth }: AuthMiddleware,
): Router {
  const router = Router();

  /** Always 200 while the process is up; `data.status` reports degraded dependencies. */
  router.get('/', optionalAuth, async (req, res) => {
    const { checks, queue, ...publicStatus } = await service.getStatus();

    sendData(res, req.auth?.role === 'admin' ? { ...publicStatus, checks, queue } : publicStatus);
  });

  return router;
}
