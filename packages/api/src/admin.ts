/** The admin API (/api/admin, task 1.8): what the team sees and does. Not used by the app. */
import type { GenerationFailure, GenerationStatus, ReportReason } from './generations';

export type StaffRole = 'support' | 'moderator' | 'admin';

/** Who may do what: support sees accounts, moderators handle reports, admins do both. */
export const STAFF_CAN = {
  accounts: ['support', 'admin'],
  reports: ['moderator', 'admin'],
  audit: ['admin'],
  /** Stopping an account that breaks the rules (section 10), and letting it back in. */
  suspend: ['moderator', 'admin'],
  /** Videos that failed or seem stuck, to see what the provider said. */
  jobs: ['support', 'admin'],
  /** Adding credits to an account by hand; written to the audit log. */
  credits: ['admin'],
} as const satisfies Record<string, readonly StaffRole[]>;

export const isStaffRole = (role: unknown): role is StaffRole =>
  role === 'support' || role === 'moderator' || role === 'admin';

export interface AdminOverview {
  users: { total: number; newToday: number };
  videos: { today: number; done: number; failed: number; running: number };
  openReports: number;
  /** What the models cost us, in USD: scenarios (Claude) and videos (Higgsfield). */
  costUsd: { scenarios: number; videos: number; today: number };
  /** Credits charged for finished videos, and held by running ones. */
  credits: { charged: number; held: number };
}

export interface AdminUserRow {
  id: string;
  phone: string;
  role: string;
  status: string;
  balance: number;
  createdAt: string;
}

export interface AdminUserDetail extends AdminUserRow {
  history: { delta: number; reason: string; balanceAfter: number; createdAt: string }[];
  projects: number;
  generations: {
    id: string;
    status: GenerationStatus;
    credits: number;
    costUsd: number;
    createdAt: string;
  }[];
}

export interface AdminReport {
  id: string;
  reason: ReportReason;
  note?: string;
  status: 'open' | 'reviewed';
  createdAt: string;
  reporterPhone: string;
  generation: {
    id: string;
    ownerId: string;
    ownerPhone: string;
    ownerStatus: AccountStatus;
    status: GenerationStatus;
    hidden: boolean;
    /** The scene as the model was asked to make it. */
    prompt: string;
    /** A short-lived link to watch it, while it exists and is not hidden. */
    videoUrl?: string;
  } | null;
}

/** What a moderator decides on a report: keep the video, or hide it from its owner. */
export type ReportDecision = 'dismiss' | 'hide';

export interface AdminAuditEntry {
  id: string;
  actorPhone: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

export type AccountStatus = 'active' | 'suspended';

/** How long a video may run before the panel lists it as stuck. */
export const STUCK_AFTER_MINUTES = 30;

export interface AdminJob {
  id: string;
  ownerPhone: string;
  status: GenerationStatus;
  stuck: boolean;
  failure?: GenerationFailure;
  /** The model's name as the provider knows it, for asking them about it. */
  videoModel: string;
  credits: number;
  costUsd: number;
  createdAt: string;
  finishedAt?: string;
}
