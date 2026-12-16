/** Generations (task 1.4): a draft scenario becomes a video, paid for with held credits. */
import type { TierId } from './projects';

export const GENERATION_ERROR_CODES = [
  /** Making videos is switched off on this server for now (the owner turns it on). */
  'GENERATION_PAUSED',
  'INSUFFICIENT_CREDITS',
  'INVALID_TIER',
  /** The scenario is too long for this tier on this server for now (TierEstimate.overLimit). */
  'OVER_LIMIT',
  /** The project is not a finished draft (still being written, refused or failed). */
  'NOT_READY',
  /** A video of this project is already being made. */
  'ALREADY_RUNNING',
  'GENERATION_NOT_FOUND',
  /** The report's reason is not one of REPORT_REASONS, or its note is too long. */
  'INVALID_REPORT',
] as const;
export type GenerationErrorCode = (typeof GENERATION_ERROR_CODES)[number];

export const isGenerationErrorCode = (code: unknown): code is GenerationErrorCode =>
  typeof code === 'string' && (GENERATION_ERROR_CODES as readonly string[]).includes(code);

/**
 * Where a video is: waiting to start, drawing the first frame, making the video, saving it to
 * our storage, done, or failed (every held credit goes back).
 */
export type GenerationStatus = 'queued' | 'image' | 'video' | 'saving' | 'done' | 'failed';

/** Why a video failed, as the app explains it. The credits always go back. */
export type GenerationFailure =
  /** The model could not make it (its own error, or every model refused it). */
  | 'provider_failed'
  /** The model's safety check stopped it. */
  | 'blocked'
  /** It took longer than the longest a model should take. */
  | 'timed_out'
  /** Our side broke. */
  | 'internal';

/** A video's shape: tall like a phone (reels), square, or wide like a screen. */
export const ASPECT_RATIOS = ['9:16', '1:1', '16:9'] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export interface GenerationView {
  id: string;
  projectId: string;
  tier: TierId;
  aspectRatio: AspectRatio;
  /** How long it was made to be, in seconds (all its parts together). */
  seconds: number;
  status: GenerationStatus;
  /** Held while it runs; charged when it is done; given back when it fails. */
  credits: number;
  failure?: GenerationFailure;
  /** Done only: a link to the video, good for a day. Ask again for a fresh one. */
  videoUrl?: string;
  /**
   * Done only, and only when the parts of a long video could not be joined into one file: a
   * link to each part, to be played one after another. videoUrl is the first of them.
   */
  partUrls?: string[];
  /** Hidden by a moderator after a report: it has no link any more. */
  removed?: true;
  createdAt: string;
  finishedAt?: string;
}

export interface GenerationResponse {
  generation: GenerationView;
}

export const isActiveGeneration = (status: GenerationStatus) =>
  status !== 'done' && status !== 'failed';

/**
 * Why someone reports a video (plan section 10, step 4): the things the platform forbids, and
 * anything else. Google Play wants a way to report from inside the app.
 */
export const REPORT_REASONS = [
  'sexual',
  'minor',
  'violence',
  'hate',
  'real_person',
  'copyright',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const isReportReason = (value: unknown): value is ReportReason =>
  typeof value === 'string' && (REPORT_REASONS as readonly string[]).includes(value);

/** The longest note that goes with a report. */
export const REPORT_NOTE_MAX = 500;

export interface ReportResponse {
  report: { id: string; status: 'open' | 'reviewed' };
}

/** "My videos" shows at most this many, newest first. */
export const VIDEO_LIST_LIMIT = 100;

/** One of the user's videos in "my videos": the video and the title of its scenario. */
export interface VideoListItem {
  generation: GenerationView;
  title?: string;
}

/** GET /api/generations */
export interface VideoListResponse {
  videos: VideoListItem[];
}
