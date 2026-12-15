import {
  DEFAULT_TEMPLATE_ID,
  isTemplateId,
  type ProjectSource,
  type ProjectStatus,
  type ProjectSummary,
  type ProjectView,
  type ScenarioRefusalReason,
  type TemplateId,
  type TierEstimate,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { maxWords, type Scenario, type Template } from '@nasaq/scenario';

/** A scenario still "writing" after this long was cut off (the Worker stopped): shown as failed. */
export const WRITING_TIMEOUT_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Row {
  id: string;
  user_id: string;
  idea: string;
  template_id: string;
  dialect_id: string;
  status: ProjectStatus;
  scenario_json: string | null;
  refusal_reason: string | null;
  source: ProjectSource;
  writer_cost_usd: number;
  photos_json: string | null;
  created_at: string;
}

/** Which person of a project has a photo: their id ("a" to "e") to the photo's id. */
export type ProjectPhotos = Partial<Record<string, string>>;

export interface Project {
  id: string;
  userId: string;
  idea: string;
  templateId: string;
  dialectId: string;
  status: ProjectStatus;
  scenario?: Scenario;
  refusalReason?: ScenarioRefusalReason;
  /** "own" when the user wrote the lines; the small model's cost then goes into the video's price. */
  source: ProjectSource;
  /** What writing the scenario cost us, in USD. */
  writerCostUsd: number;
  /** The people the user gave a photo for, the first frame is drawn from it. */
  photos?: ProjectPhotos;
  createdAt: string;
}

export interface ProjectDeps {
  db: SqlDatabase;
  now?: () => number;
}

/** Projects in D1. Every read and write is scoped to its owner. */
export class ProjectService {
  private readonly now: () => number;
  constructor(private readonly d: ProjectDeps) {
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  /** Scenarios started by the user in the last 24 hours. */
  async writtenToday(userId: string): Promise<number> {
    const since = new Date(this.now() - DAY_MS).toISOString();
    const row = await this.d.db
      .prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id = ?1 AND created_at > ?2')
      .bind(userId, since)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  async start(p: {
    userId: string;
    idea: string;
    templateId: string;
    dialectId: string;
    source?: ProjectSource;
    photos?: ProjectPhotos;
  }) {
    const id = crypto.randomUUID();
    const at = this.iso();
    const photos = p.photos && Object.keys(p.photos).length > 0 ? JSON.stringify(p.photos) : null;
    await this.d.db
      .prepare(
        `INSERT INTO projects (id, user_id, idea, template_id, dialect_id, status, source, photos_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'writing', ?6, ?7, ?8, ?8)`,
      )
      .bind(id, p.userId, p.idea, p.templateId, p.dialectId, p.source ?? 'ready', photos, at)
      .run();
    return id;
  }

  /** Ends the writing, with what it cost and how long it took. */
  async finish(
    id: string,
    end:
      | { status: 'draft'; scenario: Scenario }
      | { status: 'refused'; reason: ScenarioRefusalReason }
      | { status: 'failed' },
    spend: { costUsd: number; ms: number },
  ) {
    await this.d.db
      .prepare(
        `UPDATE projects SET status = ?2, scenario_json = ?3, refusal_reason = ?4,
           writer_cost_usd = ?5, writer_ms = ?6, updated_at = ?7
         WHERE id = ?1 AND status = 'writing'`,
      )
      .bind(
        id,
        end.status,
        end.status === 'draft' ? JSON.stringify(end.scenario) : null,
        end.status === 'refused' ? end.reason : null,
        spend.costUsd,
        Math.round(spend.ms),
        this.iso(),
      )
      .run();
  }

  async get(userId: string, id: string): Promise<Project | null> {
    const row = await this.d.db
      .prepare('SELECT * FROM projects WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId)
      .first<Row>();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      idea: row.idea,
      templateId: row.template_id,
      dialectId: row.dialect_id,
      status: this.statusOf(row),
      ...(row.scenario_json ? { scenario: JSON.parse(row.scenario_json) as Scenario } : {}),
      ...(row.refusal_reason ? { refusalReason: row.refusal_reason as ScenarioRefusalReason } : {}),
      source: row.source,
      writerCostUsd: row.writer_cost_usd,
      ...(row.photos_json ? { photos: JSON.parse(row.photos_json) as ProjectPhotos } : {}),
      createdAt: row.created_at,
    };
  }

  /** A scenario still writing after WRITING_TIMEOUT_MS was cut off: it shows as failed. */
  private statusOf(row: Pick<Row, 'status' | 'created_at'>): ProjectStatus {
    const stale =
      row.status === 'writing' && this.now() - Date.parse(row.created_at) > WRITING_TIMEOUT_MS;
    return stale ? 'failed' : row.status;
  }

  /** The user's projects, newest first: titles and lengths only, for the library. */
  async list(userId: string, limit: number): Promise<ProjectSummary[]> {
    const { results } = await this.d.db
      .prepare(
        `SELECT id, idea, template_id, status, scenario_json, created_at FROM projects
         WHERE user_id = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2`,
      )
      .bind(userId, limit)
      .all<Pick<Row, 'id' | 'idea' | 'template_id' | 'status' | 'scenario_json' | 'created_at'>>();
    return results.map((row) => {
      const scenario = row.scenario_json
        ? (JSON.parse(row.scenario_json) as Pick<Scenario, 'title' | 'totalSeconds'>)
        : undefined;
      return {
        id: row.id,
        idea: row.idea,
        templateId: templateIdOf(row.template_id),
        status: this.statusOf(row),
        ...(scenario ? { title: scenario.title, totalSeconds: scenario.totalSeconds } : {}),
        createdAt: row.created_at,
      };
    });
  }

  /** The photos of a scenario read from free text, once its people have their ids. */
  async setPhotos(id: string, photos: ProjectPhotos): Promise<void> {
    const json = Object.keys(photos).length > 0 ? JSON.stringify(photos) : null;
    await this.d.db
      .prepare('UPDATE projects SET photos_json = ?2, updated_at = ?3 WHERE id = ?1')
      .bind(id, json, this.iso())
      .run();
  }

  /** Saves edited lines. Only a draft changes; false when it is gone or no longer a draft. */
  async saveScenario(userId: string, id: string, scenario: Scenario): Promise<boolean> {
    const result = await this.d.db
      .prepare(
        `UPDATE projects SET scenario_json = ?3, updated_at = ?4
         WHERE id = ?1 AND user_id = ?2 AND status = 'draft'`,
      )
      .bind(id, userId, JSON.stringify(scenario), this.iso())
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }
}

/** What the app sees of a project: the Arabic text and lengths, never the English prompts. */
export function projectView(
  project: Project,
  template: Template,
  estimate?: { tiers: TierEstimate[]; balance: number },
): ProjectView {
  const s = project.scenario;
  return {
    id: project.id,
    idea: project.idea,
    templateId: templateIdOf(project.templateId),
    status: project.status,
    source: project.source,
    ...(s ? { title: s.title, logline: s.logline, totalSeconds: s.totalSeconds } : {}),
    characters: s
      ? s.characters.map((c) => ({
          id: c.id,
          name: c.name,
          ...(project.photos?.[c.id] ? { hasPhoto: true } : {}),
        }))
      : [],
    shots: s
      ? s.shots.map((shot) =>
          shot.kind === 'talk'
            ? {
                n: shot.n,
                kind: 'talk' as const,
                seconds: shot.seconds,
                speaker: shot.speaker,
                line: shot.line,
                maxWords: maxWords(template, shot.seconds),
              }
            : { n: shot.n, kind: 'silent' as const, seconds: shot.seconds },
        )
      : [],
    ...(project.refusalReason ? { refusalReason: project.refusalReason } : {}),
    ...(estimate && project.status === 'draft' ? { estimate } : {}),
    createdAt: project.createdAt,
  };
}

/** A saved template id as the app knows it; an unknown one (never written today) reads as a sketch. */
export const templateIdOf = (id: string): TemplateId =>
  isTemplateId(id) ? id : DEFAULT_TEMPLATE_ID;
