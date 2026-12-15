/** Projects (/api/projects): an idea, its scenario as it is written, and what making it costs. */
import type { GenerationView } from './generations';

export const PROJECT_ERROR_CODES = [
  'INVALID_IDEA',
  /** The writer would not write this idea (a real person, politics, and so on). */
  'SCENARIO_REFUSED',
  /** The writer's answers broke the rules twice, or stopped early. The held credits go back. */
  'SCENARIO_FAILED',
  'TOO_MANY_SCENARIOS',
  'INVALID_LINES',
  'PROJECT_NOT_FOUND',
  /** The scenario is still being written, or is no longer a draft. */
  'NOT_EDITABLE',
  /** The user has not agreed to send their words to the AI providers (the consent screen). */
  'CONSENT_REQUIRED',
  'INVALID_TEMPLATE',
  /** Not enough credits for a ready-made scenario. Nothing was sent to the writer. */
  'INSUFFICIENT_CREDITS',
] as const;
export type ProjectErrorCode = (typeof PROJECT_ERROR_CODES)[number];

export const isProjectErrorCode = (code: unknown): code is ProjectErrorCode =>
  typeof code === 'string' && (PROJECT_ERROR_CODES as readonly string[]).includes(code);

/** Why the writer refused, as the app explains it. */
export const REFUSAL_REASONS = [
  'real_person',
  'politics_religion_or_group',
  'sexual',
  'minors',
  'violence_or_hate',
  'brand_or_copyright',
  'other',
  'model_refusal',
] as const;
export type ScenarioRefusalReason = (typeof REFUSAL_REASONS)[number];

export const IDEA_MAX_CHARS = 300;

/**
 * What kind of video a project makes: a sketch with up to two people ("tahshish"), or one
 * person talking to the camera ("talking"). The writer's rules for each are in packages/scenario.
 */
export const TEMPLATE_IDS = ['tahshish', 'talking'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export const DEFAULT_TEMPLATE_ID: TemplateId = 'tahshish';
export const isTemplateId = (id: unknown): id is TemplateId =>
  typeof id === 'string' && (TEMPLATE_IDS as readonly string[]).includes(id);
/** How many saved characters each template takes. */
export const TEMPLATE_CAST_MAX: Record<TemplateId, number> = { tahshish: 2, talking: 1 };

export type ProjectStatus = 'writing' | 'draft' | 'refused' | 'failed';

export interface ProjectCharacter {
  id: string;
  name: string;
}

/** What the user sees of a shot. The English prompts stay on the server. */
export interface ProjectShot {
  n: number;
  kind: 'talk' | 'silent';
  seconds: number;
  /** Talk shots: who speaks and what they say. */
  speaker?: string;
  line?: string;
  /** Talk shots: about how many words fit, so the app can warn while the user types. */
  maxWords?: number;
}

export type TierId = 'fast' | 'best';

export interface TierEstimate {
  id: TierId;
  credits: number;
}

export interface CostEstimate {
  tiers: TierEstimate[];
  /** The user's balance when the estimate was made. */
  balance: number;
}

export interface ProjectView {
  id: string;
  idea: string;
  templateId: TemplateId;
  status: ProjectStatus;
  title?: string;
  logline?: string;
  characters: ProjectCharacter[];
  shots: ProjectShot[];
  totalSeconds?: number;
  refusalReason?: ScenarioRefusalReason;
  /** Drafts only. */
  estimate?: CostEstimate;
  /** The newest video made (or being made) from this project. */
  generation?: GenerationView;
  createdAt: string;
}

/** The scenario so far, while it is being written. A repair answer starts over (answer 2). */
export interface ScenarioPreviewEvent {
  type: 'preview';
  answer: number;
  title?: string;
  characters: ProjectCharacter[];
  lines: { n: number; speaker: string; line: string }[];
}

/**
 * POST /api/projects answers with one JSON object per line (application/x-ndjson): previews
 * while the scenario is written, then one `done` or `error`. Errors found before writing starts
 * (signed out, a bad idea, the daily limit) come as a plain JSON error instead.
 */
export type ProjectStreamEvent =
  | { type: 'started'; id: string }
  | ScenarioPreviewEvent
  | { type: 'done'; project: ProjectView }
  | { type: 'error'; code: ProjectErrorCode | 'INTERNAL'; project?: ProjectView };

/** A spoken line the user changed. */
export interface LineEdit {
  n: number;
  line: string;
}

export const LINE_PROBLEM_CODES = [
  'NOT_A_TALK_SHOT',
  'EMPTY',
  'TOO_MANY_CHARS',
  'NOT_ARABIC',
  'DIGITS',
  'QUOTES',
  'TOO_LONG',
] as const;
export type LineProblemCode = (typeof LINE_PROBLEM_CODES)[number];

export interface LineProblem {
  n: number;
  code: LineProblemCode;
  needsSeconds?: number;
  seconds?: number;
  maxWords?: number;
}

/** PATCH /api/projects/:id/lines answers 400 with this when a line breaks a rule. */
export interface InvalidLinesError {
  error: { code: 'INVALID_LINES'; problems: LineProblem[] };
}

export interface ProjectResponse {
  project: ProjectView;
}

/** One line in the user's library: enough to find a project again, without its lines. */
export interface ProjectSummary {
  id: string;
  idea: string;
  templateId: TemplateId;
  status: ProjectStatus;
  title?: string;
  totalSeconds?: number;
  createdAt: string;
}

/** GET /api/projects: the user's projects, newest first. */
export interface ProjectListResponse {
  projects: ProjectSummary[];
}

/** The most projects the library lists at once. */
export const PROJECT_LIST_LIMIT = 50;
