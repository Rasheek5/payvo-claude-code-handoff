import { Injectable } from '@nestjs/common';
import { SETUP_TOKEN_TTL_SECONDS, type Realm, type SetupTokenType } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { CryptoService } from '../crypto/crypto.service.js';
import type { Db } from '../prisma/prisma.service.js';

export interface IssueSetupToken {
  type: SetupTokenType;
  realm: Realm;
  subjectId: string;
  createdById?: string | null;
}

/**
 * Single-use invite / reset links. Only the SHA-256 of a token is stored, so the raw value
 * returned by `issue` exists only in the email that carries it.
 */
@Injectable()
export class SetupTokenService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  /** Creates a token, revoking any open token of the same type for the subject (newest link wins). */
  async issue(db: Db, t: IssueSetupToken): Promise<{ token: string; expiresAt: Date }> {
    const now = this.clock.now();
    await this.revokeOpen(db, t.realm, t.subjectId, t.type);
    const token = this.crypto.randomToken();
    const { expiresAt } = await db.setupToken.create({
      data: {
        type: t.type,
        realm: t.realm,
        subjectId: t.subjectId,
        tokenHash: this.crypto.sha256(token),
        expiresAt: new Date(now.getTime() + SETUP_TOKEN_TTL_SECONDS[t.type] * 1000),
        createdById: t.createdById ?? null,
      },
    });
    return { token, expiresAt };
  }

  /** Revokes open tokens for a subject (all types unless one is given). */
  async revokeOpen(db: Db, realm: Realm, subjectId: string, type?: SetupTokenType): Promise<void> {
    await db.setupToken.updateMany({
      where: { realm, subjectId, usedAt: null, revokedAt: null, ...(type ? { type } : {}) },
      data: { revokedAt: this.clock.now() },
    });
  }
}
