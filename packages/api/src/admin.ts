/** The admin API (/api/admin, task 1.8): what the team sees and does. Not used by the app. */
import type { GenerationFailure, GenerationStatus, ReportReason } from './generations';
import type { PushScreen } from './push';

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
  /** What things cost, the Higgsfield budget and the credits (owner, 16 Dec 2026). */
  money: ['admin'],
  /** Sending a notification to the users' phones; written to the audit log. */
  announce: ['admin'],
  /** The security log: failed sign-ins, limits reached, forbidden tries (owner, 19 Dec 2026). */
  security: ['admin'],
} as const satisfies Record<string, readonly StaffRole[]>;

export const isStaffRole = (role: unknown): role is StaffRole =>
  role === 'support' || role === 'moderator' || role === 'admin';

/** The periods the numbers tab shows: this many days, ending today in Baghdad. */
export const STATS_PERIODS = [7, 30, 90] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const isStatsPeriod = (days: unknown): days is StatsPeriod =>
  (STATS_PERIODS as readonly unknown[]).includes(days);

/** One day of the numbers tab. Days are Baghdad days (UTC+3 all year), not UTC ones. */
export interface AdminStatsDay {
  /** YYYY-MM-DD in Baghdad. */
  day: string;
  /** Videos started that day that finished, and those that failed. */
  videosDone: number;
  videosFailed: number;
  /** Ideas written into a scenario that day (every template). */
  scenarios: number;
  newAccounts: number;
  /** Admins only: credits the videos started that day took, after what was given back. */
  creditsSpent?: number;
  /** Admins only: what the providers charged that day, in USD. */
  costUsd?: { userVideos: number; scenarios: number; tests: number };
}

export interface AdminStats {
  period: StatsPeriod;
  /** Today in Baghdad: the last of `days`. */
  today: string;
  /** Oldest first, `period` days ending today. */
  days: AdminStatsDay[];
  /**
   * Right now, whatever the period: videos being made, those taking longer than they should
   * (STUCK_AFTER_MINUTES, not counted in `running`), open reports and every account.
   */
  now: { running: number; stuck: number; openReports: number; accounts: number };
  /** Videos started in the period. */
  videos: {
    total: number;
    done: number;
    failed: number;
    /** From start to finish, for the finished ones. */
    avgMinutes: number | null;
    avgSeconds: number | null;
    byTemplate: { templateId: string; count: number }[];
    failures: { reason: GenerationFailure; count: number }[];
  };
  /** Scenarios written in the period, and how long the writer took. */
  scenarios: {
    total: number;
    avgWriteSeconds: number | null;
    byTemplate: { templateId: string; count: number; avgWriteSeconds: number | null }[];
  };
  /** Admins only. */
  money?: {
    /** The cap the gateway keeps Higgsfield under; used counts what is reserved too. */
    budget: {
      totalUsd: number;
      usedUsd: number;
      leftUsd: number;
      userVideosUsd: number;
      testsUsd: number;
      /** About how many seconds of video what is left makes, at what finished videos cost. */
      secondsLeft: number | null;
    };
    /** For the finished videos of the period. */
    videoCostUsd: { average: number | null; perSecond: number | null };
    /**
     * Given in the period (trial and by hand), taken by the videos started in it once they ended,
     * held right now by videos being made, and left in every account right now.
     */
    credits: { trial: number; granted: number; spent: number; held: number; inAccounts: number };
  };
}

/** A notice anyone with notifications on may get, or an offer only those who asked for one get. */
export const ANNOUNCEMENT_KINDS = ['notice', 'offer'] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

/** Everyone it may go to, one account, or the sender's own phones to try it first. */
export const ANNOUNCEMENT_AUDIENCES = ['all', 'user', 'self'] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

/** What fits a phone's notification without being cut (counted in characters). */
export const ANNOUNCEMENT_TITLE_MAX = 60;
export const ANNOUNCEMENT_BODY_MAX = 180;

export interface AnnouncementTarget {
  kind: AnnouncementKind;
  audience: AnnouncementAudience;
  /** For audience 'user': the account's number, as typed. */
  phone?: string;
}

export interface AnnouncementRequest extends AnnouncementTarget {
  /** Made by the panel for each new message: sending the same one twice sends it once. */
  id: string;
  title: string;
  body: string;
  screen: PushScreen;
}

/** How many phones a message would reach, and how many accounts they belong to. */
export interface AnnouncementReach {
  phones: number;
  accounts: number;
}

export interface AdminAnnouncement {
  id: string;
  kind: AnnouncementKind;
  audience: AnnouncementAudience;
  /** For audience 'user': whose phones; empty once that account is deleted. */
  targetPhone?: string;
  title: string;
  body: string;
  screen: PushScreen;
  status: 'sending' | 'sent' | 'failed';
  /** Phones it was sent to; how many Apple and Google took, and how many they refused. */
  phones: number;
  accepted: number;
  failed: number;
  senderPhone: string;
  createdAt: string;
  finishedAt?: string;
}

export const ANNOUNCEMENT_ERROR_CODES = [
  'INVALID_ANNOUNCEMENT',
  'USER_NOT_FOUND',
  'NO_PHONES',
] as const;
export type AnnouncementErrorCode = (typeof ANNOUNCEMENT_ERROR_CODES)[number];
export const isAnnouncementErrorCode = (code: unknown): code is AnnouncementErrorCode =>
  (ANNOUNCEMENT_ERROR_CODES as readonly unknown[]).includes(code);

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
