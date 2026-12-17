/** Projects (/api/projects): an idea, its scenario as it is written, and what making it costs. */
import type { GenerationView } from './generations';
import type { VoiceId } from './voices';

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
  /** A photo given for a person is gone (kept 30 days at most) or is not this user's. */
  'PHOTO_NOT_FOUND',
  /** The user has not agreed to send their words to the AI providers (the consent screen). */
  'CONSENT_REQUIRED',
  'INVALID_TEMPLATE',
  /** Not enough credits for a ready-made scenario. Nothing was sent to the writer. */
  'INSUFFICIENT_CREDITS',
  /** A scenario the user wrote breaks a rule: the problems say which part and why. Free. */
  'INVALID_OWN',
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
export const TEMPLATE_IDS = ['tahshish', 'talking', 'free'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export const DEFAULT_TEMPLATE_ID: TemplateId = 'tahshish';
export const isTemplateId = (id: unknown): id is TemplateId =>
  typeof id === 'string' && (TEMPLATE_IDS as readonly string[]).includes(id);
/** How many saved characters each template takes. */
export const TEMPLATE_CAST_MAX: Record<TemplateId, number> = { tahshish: 5, talking: 1, free: 26 };
/** Who speaks, in the order they first appear: "a" is the first person, "z" the 26th. */
export const SPEAKER_IDS = [
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
  'k',
  'l',
  'm',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
  'x',
  'y',
  'z',
] as const;
export type SpeakerId = (typeof SPEAKER_IDS)[number];
/** How many lines a scenario the user writes may have (minTalkShots to shots.max of the template). */
export const TEMPLATE_OWN_LINES: Record<TemplateId, { min: number; max: number }> = {
  tahshish: { min: 2, max: 5 },
  talking: { min: 2, max: 3 },
  free: { min: 0, max: 200 },
};

/**
 * Character photos (/api/photos): the user may give a photo for any person, and the video draws
 * that person from it. Kept 30 days at most, and deleted with the account.
 */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_KEEP_DAYS = 30;
/** The header that says the user confirmed they may use the photo, and its people agreed. */
export const PHOTO_RIGHTS_HEADER = 'x-photo-rights';
export const PHOTO_ERROR_CODES = [
  'PHOTO_TYPE',
  'PHOTO_TOO_BIG',
  'PHOTO_RIGHTS_REQUIRED',
  'TOO_MANY_PHOTOS',
  'PHOTO_NOT_FOUND',
] as const;
export type PhotoErrorCode = (typeof PHOTO_ERROR_CODES)[number];
export const isPhotoErrorCode = (code: unknown): code is PhotoErrorCode =>
  typeof code === 'string' && (PHOTO_ERROR_CODES as readonly string[]).includes(code);
export interface PhotoView {
  id: string;
  expiresAt: string;
}

export type ProjectStatus = 'writing' | 'draft' | 'refused' | 'failed';

export interface ProjectCharacter {
  id: string;
  name: string;
  /** The user gave a photo for this person: the video draws them from it. */
  hasPhoto?: boolean;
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
  /**
   * The video would cost more than one video may cost on this server for now: it cannot be
   * made at this tier. A shorter scenario fits.
   */
  overLimit?: true;
}

export interface CostEstimate {
  tiers: TierEstimate[];
  /** The user's balance when the estimate was made. */
  balance: number;
}

/** Who wrote the scenario: the writer from an idea ("ready"), or the user ("own"). */
export type ProjectSource = 'ready' | 'own';

export interface ProjectView {
  id: string;
  idea: string;
  templateId: TemplateId;
  status: ProjectStatus;
  source?: ProjectSource;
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

/*
 * A scenario the user writes themselves (task 1.12b): POST /api/projects/own. Free for the user:
 * a small model fills in only the English the image and video models need, and its cost is added
 * to the price of the video. The lines are kept word for word.
 */
export const OWN_PLACE_MAX = 150;
export const OWN_NAME_MAX = 30;
export const OWN_DESCRIPTION_MAX = 200;

/**
 * A saved character by its id, or a new one by name and an optional description. Either may carry
 * a photo the user uploaded first (POST /api/photos): the video draws that person from it.
 */
export type OwnCharacter = (
  { castId: string } | { name: string; description?: string; voiceId?: VoiceId }
) & { photoId?: string };

export interface OwnLineInput {
  /** "a" is the first character, "b" the second, and so on. */
  speaker: SpeakerId;
  line: string;
}

export interface OwnScenarioInput {
  templateId?: TemplateId;
  place: string;
  characters: OwnCharacter[];
  /** In order; the last is the punchline. */
  lines: OwnLineInput[];
}

export const OWN_PROBLEM_CODES = [
  'PLACE_EMPTY',
  'PLACE_TOO_LONG',
  'CHARACTER_COUNT',
  'NAME_EMPTY',
  'NAME_TOO_LONG',
  'NAME_NOT_ARABIC',
  'DESCRIPTION_TOO_LONG',
  'LINE_COUNT',
  'UNKNOWN_SPEAKER',
  'LINE_EMPTY',
  'LINE_TOO_MANY_CHARS',
  'LINE_NOT_ARABIC',
  'LINE_DIGITS',
  'LINE_QUOTES',
  'LINE_TOO_LONG',
  'TOTAL_TOO_LONG',
] as const;
export type OwnProblemCode = (typeof OWN_PROBLEM_CODES)[number];

export interface OwnProblem {
  code: OwnProblemCode;
  /** The character or line it is about, from 0. */
  index?: number;
  /** CHARACTER_COUNT and LINE_COUNT: how many are allowed; TOTAL_TOO_LONG: the seconds. */
  min?: number;
  max?: number;
  /** LINE_TOO_LONG */
  needsSeconds?: number;
  seconds?: number;
  maxWords?: number;
}

/** POST /api/projects/own answers 400 with this when what the user wrote breaks a rule. */
export interface InvalidOwnError {
  error: { code: 'INVALID_OWN'; problems: OwnProblem[] };
}

/*
 * A scenario written freely (the owner's decision, 16 Dec 2026): POST /api/projects/text. Any
 * text, any length: a small model reads it into people and scenes, the spoken lines kept word for
 * word, and the video is made part by part. Its length is limited only by what it costs.
 */
export const FREE_TEXT_MAX = 8000;

/** A photo for a person, by the name the text gives them. */
export interface FreePhoto {
  name: string;
  photoId: string;
}

export interface FreeScenarioInput {
  text: string;
  photos?: FreePhoto[];
}

/** One line in the user's library: enough to find a project again, without its lines. */
export interface ProjectSummary {
  id: string;
  idea: string;
  templateId: TemplateId;
  status: ProjectStatus;
  title?: string;
  totalSeconds?: number;
  /**
   * The newest finished video made from this project, when there is one: a link to it, good
   * for a day, so the library can show the video itself on the card.
   */
  videoUrl?: string;
  createdAt: string;
}

/** GET /api/projects: the user's projects, newest first. */
export interface ProjectListResponse {
  projects: ProjectSummary[];
}

/** The most projects the library lists at once. */
export const PROJECT_LIST_LIMIT = 50;
