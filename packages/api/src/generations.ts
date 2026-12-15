/** Generations (task 1.4): a draft scenario becomes a video, paid for with held credits. */
import type { TierId } from './projects';

export const GENERATION_ERROR_CODES = [
  /** Making videos is switched off on this server for now (the owner turns it on). */
  'GENERATION_PAUSED',
  'INSUFFICIENT_CREDITS',
  'INVALID_TIER',
  /** The project is not a finished draft (still being written, refused or failed). */
  'NOT_READY',
  /** A video of this project is already being made. */
  'ALREADY_RUNNING',
  'GENERATION_NOT_FOUND',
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

export interface GenerationView {
  id: string;
  projectId: string;
  tier: TierId;
  status: GenerationStatus;
  /** Held while it runs; charged when it is done; given back when it fails. */
  credits: number;
  failure?: GenerationFailure;
  /** Done only: a link to the video, good for a day. Ask again for a fresh one. */
  videoUrl?: string;
  createdAt: string;
  finishedAt?: string;
}

export interface GenerationResponse {
  generation: GenerationView;
}

export const isActiveGeneration = (status: GenerationStatus) =>
  status !== 'done' && status !== 'failed';
