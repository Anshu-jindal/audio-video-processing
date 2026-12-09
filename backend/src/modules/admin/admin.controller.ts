import type { Request, Response } from 'express';
import { z } from 'zod';

import { getAuth } from '../../http/middleware/authenticate.js';
import { sendData } from '../../http/responses.js';
import { validate } from '../../http/validation.js';
import { presentUser } from '../auth/auth.presenter.js';
import { ROLES, USER_STATUSES } from '../auth/auth.types.js';
import type { UserWithStats } from '../auth/user.repository.js';
import type { AdminService } from './admin.service.js';

const userIdParamsSchema = z.object({ userId: z.uuid() });

const updateUserBodySchema = z
  .object({ role: z.enum(ROLES).optional(), status: z.enum(USER_STATUSES).optional() })
  .refine((body) => body.role !== undefined || body.status !== undefined, {
    message: 'Provide role and/or status',
  });

const updateSettingsBodySchema = z.object({ signupEnabled: z.boolean() });

const presentAdminUser = (user: UserWithStats) => ({
  ...presentUser(user),
  mediaCount: user.mediaCount,
  activeSessionCount: user.activeSessionCount,
});

export class AdminController {
  constructor(private readonly admin: AdminService) {}

  listUsers = (_req: Request, res: Response): void => {
    sendData(res, this.admin.listUsers().map(presentAdminUser));
  };

  updateUser = (req: Request, res: Response): void => {
    const { userId } = validate(userIdParamsSchema, req.params);
    const update = validate(updateUserBodySchema, req.body);

    sendData(res, presentAdminUser(this.admin.updateUser(getAuth(req), userId, update)));
  };

  revokeUserSessions = (req: Request, res: Response): void => {
    const { userId } = validate(userIdParamsSchema, req.params);

    sendData(res, { revoked: this.admin.revokeUserSessions(getAuth(req), userId) });
  };

  getSettings = (_req: Request, res: Response): void => {
    sendData(res, this.admin.getSettings());
  };

  updateSettings = (req: Request, res: Response): void => {
    sendData(res, this.admin.updateSettings(validate(updateSettingsBodySchema, req.body)));
  };
}
