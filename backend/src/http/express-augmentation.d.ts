import type { AuthContext } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authentication middleware once the caller is verified. */
      auth?: AuthContext;
    }
  }
}

export {};
