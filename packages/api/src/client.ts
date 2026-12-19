import type { FailureCode, MeResponse, RequestCodeResponse, VerifyResponse } from './auth';
import {
  isAnnouncementErrorCode,
  type AccountStatus,
  type AdminAnnouncement,
  type AdminAuditEntry,
  type AdminJob,
  type AdminReport,
  type AdminStats,
  type AdminUserDetail,
  type AdminUserRow,
  type AnnouncementErrorCode,
  type AnnouncementReach,
  type AnnouncementRequest,
  type AnnouncementTarget,
  type ReportDecision,
  type StaffRole,
  type StatsPeriod,
} from './admin';
import {
  isCharacterErrorCode,
  type CharacterErrorCode,
  type CharacterInput,
  type CharacterListResponse,
  type CharacterResponse,
} from './characters';
import type { ConsentsResponse } from './consents';
import type { PushPreferences, PushTokenRequest } from './push';
import type { AdminSecurity } from './security';
import {
  isIapErrorCode,
  type CreditsResponse,
  type IapCatalogResponse,
  type IapErrorCode,
  type IapVerifyRequest,
  type IapVerifyResponse,
} from './credits';
import { CLIENT_HEADER, NATIVE_CLIENT, isAuthErrorCode } from './auth';
import {
  isGenerationErrorCode,
  type AspectRatio,
  type GenerationErrorCode,
  type GenerationResponse,
  type ReportReason,
  type ReportResponse,
  type VideoListResponse,
} from './generations';
import {
  PHOTO_RIGHTS_HEADER,
  isPhotoErrorCode,
  isProjectErrorCode,
  type LineEdit,
  type PhotoErrorCode,
  type PhotoType,
  type PhotoView,
  type LineProblem,
  type OwnProblem,
  type FreeScenarioInput,
  type OwnScenarioInput,
  type ProjectErrorCode,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectStreamEvent,
  type ProjectView,
  type ScenarioPreviewEvent,
  type TemplateId,
  type TierId,
} from './projects';

/** C: the error codes of that call that are kept as they are; any other is 'server'. */
export type Result<T, C extends string = never> =
  { ok: true; data: T } | { ok: false; code: FailureCode | C; status?: number };

export type IapFailureCode = FailureCode | IapErrorCode;

export type ProjectFailureCode =
  FailureCode | ProjectErrorCode | GenerationErrorCode | CharacterErrorCode | PhotoErrorCode;
export type ProjectResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: ProjectFailureCode;
      status?: number;
      /** INVALID_LINES: what is wrong with each line. */
      problems?: LineProblem[];
      /** INVALID_OWN: what is wrong with the scenario the user wrote. */
      ownProblems?: OwnProblem[];
      /** SCENARIO_REFUSED or SCENARIO_FAILED: the project as saved (with the refusal reason). */
      project?: ProjectView;
    };

const failureCode = (code: unknown): ProjectFailureCode =>
  isAuthErrorCode(code) ||
  isProjectErrorCode(code) ||
  isGenerationErrorCode(code) ||
  isCharacterErrorCode(code) ||
  isPhotoErrorCode(code)
    ? code
    : 'server';

/** Splits a stream of bytes into lines, as they come. */
async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf('\n');
      while (end >= 0) {
        yield buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

export interface WriteScenarioOptions {
  /** Each preview while the scenario is written. */
  onPreview?: (preview: ScenarioPreviewEvent) => void;
  /** The project's id as soon as it exists, so the app can come back to it. */
  onStarted?: (id: string) => void;
  /** The kind of video; the server makes a sketch when this is left out. */
  templateId?: TemplateId;
  /** Saved characters to cast, in order ("a", "b", and so on): at most TEMPLATE_CAST_MAX. */
  castIds?: readonly string[];
  /** Give up when nothing arrives for this long (the writer thinks before it writes). */
  idleMs?: number;
  signal?: AbortSignal;
}

export interface ApiClientOptions {
  /** Where the API lives, without a trailing slash. Empty for the same origin (the web app). */
  baseUrl: string;
  /** Native apps: the session token from the secure store. The web app uses its cookie. */
  getToken?: () => string | null | Promise<string | null>;
  /** Native apps identify themselves so the server returns the token instead of a cookie. */
  native?: boolean;
  fetch?: typeof fetch;
  /**
   * For the scenario stream only: a fetch whose answer body can be read as it arrives (React
   * Native's own fetch can't; expo/fetch can). Defaults to `fetch`.
   */
  streamFetch?: typeof fetch;
  /** Give up after this long, so a dead connection does not leave a spinner forever. */
  timeoutMs?: number;
}

/** A small typed client for the API. It never throws: every failure is a code to explain. */
export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 20_000;

  async function headersFor(hasBody: boolean, accept = 'application/json') {
    const headers: Record<string, string> = { accept };
    if (hasBody) headers['content-type'] = 'application/json';
    if (options.native) headers[CLIENT_HEADER] = NATIVE_CLIENT;
    const token = options.getToken ? await options.getToken() : null;
    if (token) headers.authorization = `Bearer ${token}`;
    return headers;
  }

  async function call<T, C extends string = never>(
    path: string,
    init: { method: string; body?: unknown },
    keep?: (code: unknown) => code is C,
  ): Promise<Result<T, C>> {
    const headers = await headersFor(init.body !== undefined);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      // A plain object: Workers' own RequestInit type has no `credentials`.
      const request = {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        credentials: options.native ? 'omit' : 'same-origin',
        signal: controller.signal,
      } as RequestInit;
      res = await doFetch(`${options.baseUrl}/api${path}`, request);
    } catch {
      return { ok: false, code: 'network' };
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (!res.ok) {
      const code = body?.error?.code;
      if (keep && keep(code)) return { ok: false, code, status: res.status };
      return { ok: false, code: isAuthErrorCode(code) ? code : 'server', status: res.status };
    }
    if (body === null) return { ok: false, code: 'server', status: res.status };
    return { ok: true, data: body as T };
  }

  /** Like call(), keeping the project error codes and the line problems. */
  async function projectCall<T>(
    path: string,
    init: { method: string; body?: unknown; timeoutMs?: number },
  ): Promise<ProjectResult<T>> {
    const headers = await headersFor(init.body !== undefined);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? timeoutMs);
    let res: Response;
    try {
      const request = {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        credentials: options.native ? 'omit' : 'same-origin',
        signal: controller.signal,
      } as RequestInit;
      res = await doFetch(`${options.baseUrl}/api${path}`, request);
    } catch {
      return { ok: false, code: 'network' };
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: unknown; problems?: unknown[]; project?: ProjectView };
    } | null;
    if (!res.ok) {
      const code = failureCode(body?.error?.code);
      const problems = body?.error?.problems;
      return {
        ok: false,
        code,
        status: res.status,
        ...(problems && code === 'INVALID_OWN' ? { ownProblems: problems as OwnProblem[] } : {}),
        ...(problems && code !== 'INVALID_OWN' ? { problems: problems as LineProblem[] } : {}),
        ...(body?.error?.project ? { project: body.error.project } : {}),
      };
    }
    if (body === null) return { ok: false, code: 'server', status: res.status };
    return { ok: true, data: body as T };
  }

  /**
   * Uploads a photo of a person (the body is the image itself). rightsConfirmed must be the
   * user's own tick: they may use the photo and its people agreed.
   */
  async function uploadPhoto(
    file: Blob | ArrayBuffer,
    type: PhotoType,
    rightsConfirmed: boolean,
  ): Promise<ProjectResult<{ photo: PhotoView }>> {
    const headers = await headersFor(false);
    headers['content-type'] = type;
    if (rightsConfirmed) headers[PHOTO_RIGHTS_HEADER] = 'yes';
    const controller = new AbortController();
    // A photo over a slow phone connection takes longer than a JSON call.
    const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 60_000));
    let res: Response;
    try {
      const request = {
        method: 'POST',
        headers,
        body: file,
        credentials: options.native ? 'omit' : 'same-origin',
        signal: controller.signal,
      } as RequestInit;
      res = await doFetch(`${options.baseUrl}/api/photos`, request);
    } catch {
      return { ok: false, code: 'network' };
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: unknown };
      photo?: PhotoView;
    } | null;
    if (!res.ok) return { ok: false, code: failureCode(body?.error?.code), status: res.status };
    if (!body?.photo) return { ok: false, code: 'server', status: res.status };
    return { ok: true, data: { photo: body.photo } };
  }

  /**
   * Writes a scenario for an idea, calling onPreview as it is written, and returns the draft.
   * Needs a fetch that streams the body (expo/fetch in the app); without one, the previews all
   * come at the end.
   */
  async function writeScenario(
    idea: string,
    o: WriteScenarioOptions = {},
  ): Promise<ProjectResult<ProjectView>> {
    const headers = await headersFor(true, 'application/x-ndjson, application/json');
    const controller = new AbortController();
    const idleMs = o.idleMs ?? 120_000;
    let timer = setTimeout(() => controller.abort(), idleMs);
    const awake = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), idleMs);
    };
    const stop = () => controller.abort();
    o.signal?.addEventListener('abort', stop);
    try {
      const request = {
        method: 'POST',
        headers,
        body: JSON.stringify({
          idea,
          ...(o.templateId ? { templateId: o.templateId } : {}),
          ...(o.castIds?.length ? { castIds: o.castIds } : {}),
        }),
        credentials: options.native ? 'omit' : 'same-origin',
        signal: controller.signal,
      } as RequestInit;
      const res = await (options.streamFetch ?? doFetch)(
        `${options.baseUrl}/api/projects`,
        request,
      );
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.includes('ndjson')) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
        return {
          ok: false,
          code: res.ok ? 'server' : failureCode(body?.error?.code),
          status: res.status,
        };
      }
      const source = res.body ? lines(res.body) : (await res.text()).split('\n');
      for await (const line of source) {
        awake();
        if (!line.trim()) continue;
        let event: ProjectStreamEvent;
        try {
          event = JSON.parse(line) as ProjectStreamEvent;
        } catch {
          continue;
        }
        if (event.type === 'started') o.onStarted?.(event.id);
        else if (event.type === 'preview') o.onPreview?.(event);
        else if (event.type === 'done') return { ok: true, data: event.project };
        else if (event.type === 'error') {
          return {
            ok: false,
            code: failureCode(event.code),
            ...(event.project ? { project: event.project } : {}),
          };
        }
      }
      return { ok: false, code: 'network' };
    } catch {
      return { ok: false, code: 'network' };
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', stop);
    }
  }

  return {
    auth: {
      requestCode: (phone: string) =>
        call<RequestCodeResponse>('/auth/code', { method: 'POST', body: { phone } }),
      /**
       * Signs in with the code. `aiConsentVersion` records, in the same step, the consent the
       * user ticked on the sign-in screen (Apple rule 5.1.2(i)).
       */
      verifyCode: (phone: string, code: string, aiConsentVersion?: number) =>
        call<VerifyResponse>('/auth/verify', {
          method: 'POST',
          body: aiConsentVersion ? { phone, code, aiConsentVersion } : { phone, code },
        }),
      me: () => call<MeResponse>('/auth/me', { method: 'GET' }),
      signOut: () => call<{ signedOut: true }>('/auth/sign-out', { method: 'POST', body: {} }),
      signOutEverywhere: () =>
        call<{ signedOut: true }>('/auth/sign-out-everywhere', { method: 'POST', body: {} }),
      deleteAccount: () => call<{ deleted: true }>('/auth/account', { method: 'DELETE' }),
    },
    credits: {
      /** The balance and the newest history lines. */
      get: () => call<CreditsResponse>('/credits', { method: 'GET' }),
    },
    projects: {
      write: writeScenario,
      /**
       * A scenario the user wrote: free for them, back whole in a few seconds. INVALID_OWN lists
       * what to fix; SCENARIO_REFUSED and SCENARIO_FAILED come with the project as saved.
       */
      writeOwn: (input: OwnScenarioInput) =>
        projectCall<ProjectResponse>('/projects/own', {
          method: 'POST',
          body: input,
          timeoutMs: Math.max(timeoutMs, 90_000),
        }),
      /**
       * A scenario written freely, any text: read into scenes by a small model. A long one takes
       * a while, so the wait is longer. SCENARIO_REFUSED and SCENARIO_FAILED come with the project.
       */
      writeText: (input: FreeScenarioInput) =>
        projectCall<ProjectResponse>('/projects/text', {
          method: 'POST',
          body: input,
          timeoutMs: Math.max(timeoutMs, 240_000),
        }),
      /** The user's projects, newest first (at most PROJECT_LIST_LIMIT). */
      list: () => projectCall<ProjectListResponse>('/projects', { method: 'GET' }),
      get: (id: string) =>
        projectCall<ProjectResponse>(`/projects/${encodeURIComponent(id)}`, { method: 'GET' }),
      /** Saves changed lines; INVALID_LINES lists what is wrong with each. */
      editLines: (id: string, edits: LineEdit[]) =>
        projectCall<ProjectResponse>(`/projects/${encodeURIComponent(id)}/lines`, {
          method: 'PATCH',
          body: { lines: edits },
        }),
      /**
       * Holds the tier's credits and starts making the video of a draft. The video has no music
       * unless the user asks for it, and is tall (9:16) unless they pick another shape.
       */
      generate: (
        id: string,
        tier: TierId,
        options: { music?: boolean; aspectRatio?: AspectRatio } = {},
      ) =>
        projectCall<GenerationResponse>(`/projects/${encodeURIComponent(id)}/generate`, {
          method: 'POST',
          body: {
            tier,
            ...(options.music ? { music: true } : {}),
            ...(options.aspectRatio && options.aspectRatio !== '9:16'
              ? { aspectRatio: options.aspectRatio }
              : {}),
          },
        }),
    },
    /** Characters the user saved, to cast in their videos. */
    photos: {
      upload: uploadPhoto,
      remove: (id: string) =>
        projectCall<{ deleted: true }>(`/photos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    characters: {
      list: () => projectCall<CharacterListResponse>('/characters', { method: 'GET' }),
      create: (input: CharacterInput) =>
        projectCall<CharacterResponse>('/characters', { method: 'POST', body: input }),
      update: (id: string, input: CharacterInput) =>
        projectCall<CharacterResponse>(`/characters/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id: string) =>
        projectCall<{ deleted: true }>(`/characters/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
    },
    /** The team's panel (web only). 403 means the account has no role for that part. */
    admin: {
      me: () => call<{ role: StaffRole }>('/admin/me', { method: 'GET' }),
      /** The numbers tab: the last `days` days, by Baghdad day. Money is there for admins only. */
      stats: (days: StatsPeriod = 7) =>
        call<{ stats: AdminStats }>(`/admin/stats?days=${days}`, { method: 'GET' }),
      users: (search = '') =>
        call<{ users: AdminUserRow[] }>(
          `/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`,
          { method: 'GET' },
        ),
      user: (id: string) =>
        call<{ user: AdminUserDetail }>(`/admin/users/${encodeURIComponent(id)}`, {
          method: 'GET',
        }),
      reports: (status: 'open' | 'reviewed' = 'open') =>
        call<{ reports: AdminReport[] }>(`/admin/reports?status=${status}`, { method: 'GET' }),
      decide: (id: string, decision: ReportDecision) =>
        call<{ ok: true }>(`/admin/reports/${encodeURIComponent(id)}/decision`, {
          method: 'POST',
          body: { decision },
        }),
      /** Stops an account or lets it back in; the reason goes to the audit log. */
      setStatus: (id: string, status: AccountStatus, reason: string) =>
        call<{ ok: true }>(`/admin/users/${encodeURIComponent(id)}/status`, {
          method: 'POST',
          body: { status, reason },
        }),
      /** Adds credits to an account; the reason goes to the audit log. */
      grantCredits: (id: string, amount: number, reason: string) =>
        call<{ balance: number }>(`/admin/users/${encodeURIComponent(id)}/credits`, {
          method: 'POST',
          body: { amount, reason },
        }),
      jobs: () => call<{ jobs: AdminJob[] }>('/admin/jobs', { method: 'GET' }),
      audit: () => call<{ entries: AdminAuditEntry[] }>('/admin/audit', { method: 'GET' }),
      /** The security log: counts and the newest suspicious events (admins only). */
      security: () => call<{ security: AdminSecurity }>('/admin/security', { method: 'GET' }),
      /** The notifications the team sent, newest first. */
      announcements: () =>
        call<{ announcements: AdminAnnouncement[] }>('/admin/announcements', { method: 'GET' }),
      /** How many phones a notification would reach, before it is sent. */
      reach: (target: AnnouncementTarget) => {
        const query = new URLSearchParams({ kind: target.kind, audience: target.audience });
        if (target.phone) query.set('phone', target.phone);
        return call<{ reach: AnnouncementReach }, AnnouncementErrorCode>(
          `/admin/announcements/reach?${query}`,
          { method: 'GET' },
          isAnnouncementErrorCode,
        );
      },
      /** Sends a notification; sending the same `id` again gives back the first one. */
      announce: (request: AnnouncementRequest) =>
        call<{ announcement: AdminAnnouncement }, AnnouncementErrorCode>(
          '/admin/announcements',
          { method: 'POST', body: request },
          isAnnouncementErrorCode,
        ),
    },
    consents: {
      get: () => call<ConsentsResponse>('/consents', { method: 'GET' }),
      /** Agrees to send their words to the AI providers, for this version of the screen. */
      agreeToAi: (version: number) =>
        call<ConsentsResponse>('/consents/ai', { method: 'POST', body: { version } }),
      /** Takes the consent back: nothing new is written or made until they agree again. */
      withdrawAi: () => call<ConsentsResponse>('/consents/ai', { method: 'DELETE' }),
    },
    /** In-app purchase catalog and server-side receipt verification (Apple & Google). */
    iap: {
      catalog: () => call<IapCatalogResponse>('/iap/catalog', { method: 'GET' }),
      verify: (request: IapVerifyRequest) =>
        call<IapVerifyResponse, IapErrorCode>(
          '/iap/verify',
          { method: 'POST', body: request },
          isIapErrorCode,
        ),
    },
    push: {
      /** Saves this phone, so the server can say when a video is ready. */
      save: (request: PushTokenRequest) =>
        call<{ saved: true }>('/push/token', { method: 'POST', body: request }),
      /** Forgets this phone (before signing out). */
      remove: (token: string) =>
        call<{ removed: true }>('/push/token', { method: 'DELETE', body: { token } }),
      /** What the account chose to get by notification. */
      preferences: () =>
        call<{ preferences: PushPreferences }>('/push/preferences', { method: 'GET' }),
      setPreferences: (preferences: PushPreferences) =>
        call<{ preferences: PushPreferences }>('/push/preferences', {
          method: 'PUT',
          body: preferences,
        }),
    },
    generations: {
      /** "My videos": the user's videos that are done or being made, newest first. */
      list: () => projectCall<VideoListResponse>('/generations', { method: 'GET' }),
      /** Where a video is; once done, with a fresh link to it. */
      get: (id: string) =>
        projectCall<GenerationResponse>(`/generations/${encodeURIComponent(id)}`, {
          method: 'GET',
        }),
      /** Reports a video; sending the same report twice keeps one. */
      report: (id: string, reason: ReportReason, note?: string) =>
        projectCall<ReportResponse>(`/generations/${encodeURIComponent(id)}/report`, {
          method: 'POST',
          body: note ? { reason, note } : { reason },
        }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
