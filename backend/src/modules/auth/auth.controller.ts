import type { Request, Response } from 'express';

import { getAuth } from '../../http/middleware/authenticate.js';
import { sendData } from '../../http/responses.js';
import { validate } from '../../http/validation.js';
import type { SettingsRepository } from '../settings/settings.repository.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './auth.cookies.js';
import { presentIssuedSession, presentSession, presentUser } from './auth.presenter.js';
import {
  changePasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
  sessionIdParamsSchema,
  updateProfileBodySchema,
} from './auth.schemas.js';
import type { AuthService } from './auth.service.js';
import type { ClientInfo, IssuedSession } from './auth.types.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './password-policy.js';

const clientInfo = (req: Request): ClientInfo => ({
  userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
  ipAddress: req.ip ?? null,
});

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly settings: SettingsRepository,
    private readonly cookieSecure: boolean,
  ) {}

  /** Public: lets the sign-in page know whether to offer registration. */
  config = (_req: Request, res: Response): void => {
    sendData(res, {
      signupEnabled: this.settings.get().signupEnabled,
      password: { minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH },
    });
  };

  register = async (req: Request, res: Response): Promise<void> => {
    const body = validate(registerBodySchema, req.body);
    this.respondWithSession(res, await this.auth.register(body, clientInfo(req)), 201);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const { email, password } = validate(loginBodySchema, req.body);
    this.respondWithSession(res, await this.auth.login(email, password, clientInfo(req)));
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    try {
      this.respondWithSession(
        res,
        await this.auth.refresh(readRefreshCookie(req), clientInfo(req)),
      );
    } catch (error) {
      // A dead session's cookie is useless; clear it so the browser stops sending it.
      // (Not on a 409 race: the cookie jar already holds the newer token.)
      if ((error as { status?: number }).status === 401) clearRefreshCookie(res, this.cookieSecure);
      throw error;
    }
  };

  logout = (req: Request, res: Response): void => {
    this.auth.logout(readRefreshCookie(req), req.auth);
    clearRefreshCookie(res, this.cookieSecure);
    res.status(204).end();
  };

  me = (req: Request, res: Response): void => {
    sendData(res, presentUser(this.auth.getUser(getAuth(req))));
  };

  updateProfile = (req: Request, res: Response): void => {
    const { name } = validate(updateProfileBodySchema, req.body);
    sendData(res, presentUser(this.auth.updateProfile(getAuth(req), name)));
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    const { currentPassword, newPassword } = validate(changePasswordBodySchema, req.body);
    await this.auth.changePassword(getAuth(req), currentPassword, newPassword);
    res.status(204).end();
  };

  listSessions = (req: Request, res: Response): void => {
    const auth = getAuth(req);
    sendData(
      res,
      this.auth.listSessions(auth).map((session) => presentSession(session, auth.sessionId)),
    );
  };

  revokeSession = (req: Request, res: Response): void => {
    const auth = getAuth(req);
    const { sessionId } = validate(sessionIdParamsSchema, req.params);

    this.auth.revokeSession(auth, sessionId);

    if (sessionId === auth.sessionId) clearRefreshCookie(res, this.cookieSecure);

    res.status(204).end();
  };

  revokeOtherSessions = (req: Request, res: Response): void => {
    sendData(res, { revoked: this.auth.revokeOtherSessions(getAuth(req)) });
  };

  private respondWithSession(res: Response, issued: IssuedSession, status = 200): void {
    setRefreshCookie(res, issued.refreshToken, issued.refreshTokenExpiresAt, this.cookieSecure);
    sendData(res, presentIssuedSession(issued), status);
  }
}
