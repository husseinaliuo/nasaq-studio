import { PHOTO_KEEP_DAYS, type PhotoType, type PhotoView } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';

/*
 * Character photos (the owner's decision, 15 Dec 2026): a user may give a photo for any person
 * in their scenario, and the first frame is drawn from it. No model checks the photo (his call);
 * the user confirms they may use it and its people agreed, and that is kept with the photo.
 * A photo is kept PHOTO_KEEP_DAYS at most, and goes at once with its account.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many photos one user may keep at once: five people in a video, with room to change. */
export const PHOTOS_PER_USER = 20;

/** The part of R2 the photos use (the MEDIA bucket, or a fake in tests). */
export interface PhotoStore {
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface Photo {
  id: string;
  userId: string;
  key: string;
  expiresAt: string;
}

interface Row {
  id: string;
  user_id: string;
  key: string;
  expires_at: string;
}

const fromRow = (r: Row): Photo => ({
  id: r.id,
  userId: r.user_id,
  key: r.key,
  expiresAt: r.expires_at,
});

export const photoView = (p: Photo): PhotoView => ({ id: p.id, expiresAt: p.expiresAt });

export class PhotoLimitError extends Error {
  constructor() {
    super('Too many photos');
  }
}

export class PhotoService {
  private readonly now: () => number;
  constructor(private readonly d: { db: SqlDatabase; store: PhotoStore; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private iso(ms = this.now()) {
    return new Date(ms).toISOString();
  }

  /** Saves the file, then its row: a file with no row is removed by the next sweep's owner. */
  async add(userId: string, file: ArrayBuffer, type: PhotoType): Promise<Photo> {
    const row = await this.d.db
      .prepare('SELECT COUNT(*) AS n FROM photos WHERE user_id = ?1 AND expires_at > ?2')
      .bind(userId, this.iso())
      .first<{ n: number }>();
    if ((row?.n ?? 0) >= PHOTOS_PER_USER) throw new PhotoLimitError();
    const id = crypto.randomUUID();
    const key = `photos/${userId}/${id}`;
    await this.d.store.put(key, file, { httpMetadata: { contentType: type } });
    const at = this.iso();
    const expiresAt = this.iso(this.now() + PHOTO_KEEP_DAYS * DAY_MS);
    await this.d.db
      .prepare(
        `INSERT INTO photos (id, user_id, key, content_type, bytes, rights_confirmed_at, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)`,
      )
      .bind(id, userId, key, type, file.byteLength, at, expiresAt)
      .run();
    return { id, userId, key, expiresAt };
  }

  /** The user's photos by id, all still kept; null when any is missing, gone or someone else's. */
  async owned(userId: string, ids: string[]): Promise<Photo[] | null> {
    const found: Photo[] = [];
    for (const id of new Set(ids)) {
      const row = await this.d.db
        .prepare('SELECT * FROM photos WHERE id = ?1 AND user_id = ?2 AND expires_at > ?3')
        .bind(id, userId, this.iso())
        .first<Row>();
      if (!row) return null;
      found.push(fromRow(row));
    }
    return found;
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const row = await this.d.db
      .prepare('SELECT * FROM photos WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId)
      .first<Row>();
    if (!row) return false;
    await this.d.store.delete(row.key);
    await this.d.db.prepare('DELETE FROM photos WHERE id = ?1').bind(id).run();
    return true;
  }

  /** Every photo key of a user, so their files go before their account does. */
  async keysOf(userId: string): Promise<string[]> {
    const { results } = await this.d.db
      .prepare('SELECT key FROM photos WHERE user_id = ?1')
      .bind(userId)
      .all<{ key: string }>();
    return results.map((r) => r.key);
  }

  /** Deletes the photos past their time, files first. Returns how many went. */
  async sweep(limit = 500): Promise<number> {
    const { results } = await this.d.db
      .prepare('SELECT id, key FROM photos WHERE expires_at <= ?1 LIMIT ?2')
      .bind(this.iso(), limit)
      .all<{ id: string; key: string }>();
    if (results.length === 0) return 0;
    await this.d.store.delete(results.map((r) => r.key));
    for (const r of results) {
      await this.d.db.prepare('DELETE FROM photos WHERE id = ?1').bind(r.id).run();
    }
    return results.length;
  }
}
