import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { errors as joseErrors, jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { z } from 'zod';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import { ROLES, type Role } from './auth.types.js';

/**
 * Distinct audiences make the two token kinds non-interchangeable: an access token can't be
 * used as a media URL token and vice versa, even though both are signed with the same key.
 */
const ACCESS_AUDIENCE = 'verbatim:api';
const MEDIA_AUDIENCE = 'verbatim:media';

/** Pinning the algorithm blocks `alg: none` and algorithm-confusion attacks. */
const ALGORITHM = 'HS256';

const accessClaimsSchema = z.object({
  sub: z.string().min(1),
  sid: z.string().min(1),
  role: z.enum(ROLES),
});

const mediaClaimsSchema = z.object({
  sub: z.string().min(1),
  sid: z.string().min(1),
  mid: z.string().min(1),
});

export interface TokenServiceConfig {
  secret: Uint8Array;
  issuer: string;
  accessTokenTtlSeconds: number;
  mediaTokenTtlSeconds: number;
}

export interface AccessTokenClaims {
  userId: string;
  sessionId: string;
  role: Role;
}

export interface MediaTokenClaims {
  userId: string;
  sessionId: string;
  mediaId: string;
}

export interface SignedToken {
  token: string;
  expiresAt: string;
}

export class TokenService {
  constructor(private readonly config: TokenServiceConfig) {}

  /** Short-lived JWT sent as `Authorization: Bearer …`. Kept in memory by the SPA, never in storage. */
  signAccessToken(claims: AccessTokenClaims): Promise<SignedToken> {
    const issuedAt = Math.floor(Date.now() / 1000);

    return this.sign({ sid: claims.sessionId, role: claims.role }, claims.userId, ACCESS_AUDIENCE, {
      issuedAt,
      expiresAt: issuedAt + this.config.accessTokenTtlSeconds,
      jti: randomUUID(),
    });
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const payload = await this.verify(token, ACCESS_AUDIENCE, ['jti']);
    const claims = accessClaimsSchema.safeParse(payload);

    if (!claims.success) throw invalidToken();

    return { userId: claims.data.sub, sessionId: claims.data.sid, role: claims.data.role };
  }

  /**
   * Media elements (`<video src>`, download links) can't send an Authorization header, so
   * they get a URL token scoped to exactly one media file, read-only, bound to the session.
   *
   * The token is *deterministic within a time bucket* (no jti, bucket-aligned iat/exp):
   * every API response in the same bucket returns the identical URL. Otherwise each poll of
   * the media endpoint would change `<video src>` and restart playback, and the browser
   * cache could never be reused. Validity is between one and two TTLs.
   */
  signMediaToken(claims: MediaTokenClaims): Promise<SignedToken> {
    const ttl = this.config.mediaTokenTtlSeconds;
    const bucketStart = Math.floor(Date.now() / 1000 / ttl) * ttl;

    return this.sign(
      { sid: claims.sessionId, mid: claims.mediaId },
      claims.userId,
      MEDIA_AUDIENCE,
      {
        issuedAt: bucketStart,
        expiresAt: bucketStart + 2 * ttl,
      },
    );
  }

  async verifyMediaToken(token: string, mediaId: string): Promise<MediaTokenClaims> {
    const payload = await this.verify(token, MEDIA_AUDIENCE, []);
    const claims = mediaClaimsSchema.safeParse(payload);

    if (!claims.success || claims.data.mid !== mediaId) throw invalidToken();

    return { userId: claims.data.sub, sessionId: claims.data.sid, mediaId: claims.data.mid };
  }

  private async sign(
    claims: Record<string, unknown>,
    subject: string,
    audience: string,
    timing: { issuedAt: number; expiresAt: number; jti?: string },
  ): Promise<SignedToken> {
    const builder = new SignJWT(claims)
      .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
      .setSubject(subject)
      .setIssuer(this.config.issuer)
      .setAudience(audience)
      .setIssuedAt(timing.issuedAt)
      .setExpirationTime(timing.expiresAt);

    if (timing.jti) builder.setJti(timing.jti);

    const token = await builder.sign(this.config.secret);

    return { token, expiresAt: new Date(timing.expiresAt * 1000).toISOString() };
  }

  private async verify(
    token: string,
    audience: string,
    extraRequiredClaims: string[],
  ): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, this.config.secret, {
        algorithms: [ALGORITHM],
        issuer: this.config.issuer,
        audience,
        requiredClaims: ['sub', 'exp', 'iat', ...extraRequiredClaims],
        clockTolerance: 5,
      });

      return payload;
    } catch (error) {
      if (error instanceof joseErrors.JWTExpired) {
        throw AppError.unauthenticated(ErrorCode.TOKEN_EXPIRED, 'Access token has expired');
      }

      throw invalidToken();
    }
  }
}

const invalidToken = () => AppError.unauthenticated(ErrorCode.INVALID_TOKEN, 'Invalid token');

/**
 * Refresh tokens are opaque random values (256 bits), not JWTs: they must be revocable and
 * looked up server-side anyway. Only their SHA-256 hash is persisted — a fast hash is fine
 * here because the input is high-entropy, unlike a password.
 */
export const RefreshTokens = {
  generate(): string {
    return randomBytes(32).toString('base64url');
  },

  hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  },
};
