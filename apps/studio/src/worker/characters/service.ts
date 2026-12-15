import {
  CAST_MAX,
  CHARACTERS_MAX,
  type CharacterInput,
  type CharacterStyle,
  type CharacterView,
  isVoiceId,
  voiceCue,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import type { CastMember } from '@nasaq/scenario';

interface Row {
  id: string;
  user_id: string;
  name: string;
  description: string;
  style: CharacterStyle;
  look_en: string | null;
  voice_id: string | null;
  created_at: string;
  updated_at: string;
}

export class CharacterLimitError extends Error {
  constructor() {
    super(`At most ${CHARACTERS_MAX} characters`);
  }
}

const view = (row: Row): CharacterView => ({
  id: row.id,
  name: row.name,
  description: row.description,
  style: row.style,
  ...(isVoiceId(row.voice_id) ? { voiceId: row.voice_id } : {}),
  hasLook: row.look_en !== null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** A character cast in one video, with what is needed to keep its look afterwards. */
export interface Cast {
  id: string;
  updatedAt: string;
  member: CastMember;
}

const castOf = (row: Row): Cast => ({
  id: row.id,
  updatedAt: row.updated_at,
  member: {
    name: row.name,
    description: row.description,
    style: row.style,
    ...(row.look_en ? { look: row.look_en } : {}),
    ...(isVoiceId(row.voice_id) ? { voice: voiceCue(row.voice_id) } : {}),
  },
});

/** Saved characters in D1. Every read and write is scoped to its owner. */
export class CharacterService {
  private readonly now: () => number;
  constructor(private readonly d: { db: SqlDatabase; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  async list(userId: string): Promise<CharacterView[]> {
    const { results } = await this.d.db
      .prepare('SELECT * FROM characters WHERE user_id = ?1 ORDER BY created_at, id')
      .bind(userId)
      .all<Row>();
    return results.map(view);
  }

  private row(userId: string, id: string) {
    return this.d.db
      .prepare('SELECT * FROM characters WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId)
      .first<Row>();
  }

  async create(userId: string, input: CharacterInput): Promise<CharacterView> {
    const count = await this.d.db
      .prepare('SELECT COUNT(*) AS n FROM characters WHERE user_id = ?1')
      .bind(userId)
      .first<{ n: number }>();
    if ((count?.n ?? 0) >= CHARACTERS_MAX) throw new CharacterLimitError();
    const id = crypto.randomUUID();
    const at = this.iso();
    await this.d.db
      .prepare(
        `INSERT INTO characters (id, user_id, name, description, style, voice_id, created_at,
           updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`,
      )
      .bind(id, userId, input.name, input.description, input.style, input.voiceId ?? null, at)
      .run();
    return view((await this.row(userId, id))!);
  }

  /** A new description or style means a new look: it is drawn again next time. */
  async update(userId: string, id: string, input: CharacterInput): Promise<CharacterView | null> {
    const before = await this.row(userId, id);
    if (!before) return null;
    const redraw = before.description !== input.description || before.style !== input.style;
    await this.d.db
      .prepare(
        `UPDATE characters SET name = ?3, description = ?4, style = ?5,
           look_en = CASE WHEN ?6 = 1 THEN NULL ELSE look_en END, updated_at = ?7, voice_id = ?8
         WHERE id = ?1 AND user_id = ?2`,
      )
      .bind(
        id,
        userId,
        input.name,
        input.description,
        input.style,
        redraw ? 1 : 0,
        this.iso(),
        input.voiceId ?? null,
      )
      .run();
    return view((await this.row(userId, id))!);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    if (!(await this.row(userId, id))) return false;
    await this.d.db
      .prepare('DELETE FROM characters WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId)
      .run();
    return true;
  }

  /** The characters to cast, in the order asked, or null when one isn't theirs or is twice. */
  async cast(userId: string, ids: readonly string[]): Promise<Cast[] | null> {
    if (ids.length > CAST_MAX || new Set(ids).size !== ids.length) return null;
    const cast: Cast[] = [];
    for (const id of ids) {
      const row = await this.row(userId, id);
      if (!row) return null;
      cast.push(castOf(row));
    }
    return cast;
  }

  /** Every saved character, ready to cast: a scenario written freely finds them by name. */
  async everyone(userId: string): Promise<Cast[]> {
    const { results } = await this.d.db
      .prepare('SELECT * FROM characters WHERE user_id = ?1 ORDER BY created_at, id')
      .bind(userId)
      .all<Row>();
    return results.map(castOf);
  }

  /**
   * Keeps the look the writer made for a character drawn the first time. Skipped when the
   * character was changed while the scenario was written.
   */
  async keepLook(userId: string, cast: Cast, look: string): Promise<void> {
    if (cast.member.look) return;
    await this.d.db
      .prepare(
        `UPDATE characters SET look_en = ?3
         WHERE id = ?1 AND user_id = ?2 AND look_en IS NULL AND updated_at = ?4`,
      )
      .bind(cast.id, userId, look, cast.updatedAt)
      .run();
  }
}
