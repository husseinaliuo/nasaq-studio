import { AI_CONSENT_VERSION } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';

/*
 * The user's consent to send their words to the AI providers. Agreeing to a newer version
 * closes the older one; taking it back closes the active one.
 */
export class ConsentService {
  private readonly now: () => number;

  constructor(private readonly d: { db: SqlDatabase; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  /** The version they agreed to and still stand by, or null. */
  async activeAiVersion(userId: string): Promise<number | null> {
    const row = await this.d.db
      .prepare(
        "SELECT version FROM consents WHERE user_id = ?1 AND kind = 'ai_processing' AND revoked_at IS NULL",
      )
      .bind(userId)
      .first<{ version: number }>();
    return row?.version ?? null;
  }

  async hasAi(userId: string): Promise<boolean> {
    return (await this.activeAiVersion(userId)) === AI_CONSENT_VERSION;
  }

  async agreeToAi(userId: string): Promise<void> {
    if (await this.hasAi(userId)) return;
    await this.withdrawAi(userId);
    const at = this.iso();
    try {
      await this.d.db
        .prepare(
          `INSERT INTO consents (id, user_id, kind, version, granted_at, created_at, updated_at)
           VALUES (?1, ?2, 'ai_processing', ?3, ?4, ?4, ?4)`,
        )
        .bind(crypto.randomUUID(), userId, AI_CONSENT_VERSION, at)
        .run();
    } catch (err) {
      // Agreed twice at once: the other one was written first.
      if (await this.hasAi(userId)) return;
      throw err;
    }
  }

  async withdrawAi(userId: string): Promise<void> {
    const at = this.iso();
    await this.d.db
      .prepare(
        "UPDATE consents SET revoked_at = ?2, updated_at = ?2 WHERE user_id = ?1 AND kind = 'ai_processing' AND revoked_at IS NULL",
      )
      .bind(userId, at)
      .run();
  }
}
