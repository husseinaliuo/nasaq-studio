import type { BudgetLimits, SpendLedger } from './budget';
import { GatewayError } from './errors';
import type { Estimate, PriceContext } from './estimate';
import type { Provider, TextProvider } from './providers/provider';
import { describeKey, registryPrice } from './prices';
import { findModel, findTextModel } from './registry';
import type { JobStore } from './store';
import type {
  CostSource,
  GatewayInput,
  JobRecord,
  JobStatus,
  ModelEntry,
  ProviderId,
  TextModelEntry,
  TextProviderId,
  TextRequest,
  TextResult,
  TokenUsage,
} from './types';

export interface GatewayOptions {
  models: readonly ModelEntry[];
  /** Only providers whose key is set. A missing one is skipped in favour of the fallback. */
  providers: Partial<Record<ProviderId, Provider>>;
  store: JobStore;
  /** Text models (the scenario writer) and their providers, set only where their key is set. */
  textModels?: readonly TextModelEntry[];
  textProviders?: Partial<Record<TextProviderId, TextProvider>>;
  /**
   * The spend ledger and its limits (decision 3). Without it, paid media requests are refused;
   * text calls are recorded in it when it is set.
   */
  budget?: { ledger: SpendLedger; limits: BudgetLimits };
  /** Ask the provider for the price before each submit (free on Higgsfield). */
  useProviderEstimate?: boolean;
  /** Sends of one request before giving up on a provider (same idempotency key each time). */
  maxSubmitAttempts?: number;
  now?: () => Date;
  newId?: () => string;
  sleep?: (ms: number) => Promise<void>;
}

/** A price, and where it came from. */
export interface PriceQuote {
  usd: number;
  source: CostSource;
  /** Set when the price came from the provider's per-second rate text. */
  ratePerSecondUsd?: number;
  credits?: number;
}

function quoteFrom(estimate: Estimate): PriceQuote {
  return {
    usd: estimate.usd,
    source: estimate.basis === 'rate_text' ? 'provider_rate' : 'provider_estimate',
    ...(estimate.ratePerSecondUsd !== undefined
      ? { ratePerSecondUsd: estimate.ratePerSecondUsd }
      : {}),
    ...(estimate.credits !== undefined ? { credits: estimate.credits } : {}),
  };
}

/** What a per-second rate text needs to price this input: length, resolution and audio. */
function priceContext(input: GatewayInput): PriceContext {
  const fields: Record<string, unknown> = { ...input };
  return {
    ...(typeof fields.durationS === 'number' ? { seconds: fields.durationS } : {}),
    ...(typeof fields.resolution === 'string' ? { resolution: fields.resolution } : {}),
    ...(typeof fields.withAudio === 'boolean' ? { withAudio: fields.withAudio } : {}),
  };
}

export interface SubmitRequest {
  modelId: string;
  input: GatewayInput;
  /** Same key = same request. A second submit with it returns the first job, no new call. */
  idempotencyKey: string;
  /** The test this request belongs to. Without one, the request is its own experiment. */
  experiment?: string;
}

export interface WaitOptions {
  timeoutMs: number;
  firstPollMs?: number;
  maxPollMs?: number;
}

const TERMINAL: ReadonlySet<JobStatus> = new Set([
  'completed',
  'failed',
  'blocked',
  'canceled',
  'ambiguous',
]);

export function isTerminal(status: JobStatus): boolean {
  return TERMINAL.has(status);
}

export class Gateway {
  private readonly models: readonly ModelEntry[];
  private readonly providers: Partial<Record<ProviderId, Provider>>;
  private readonly store: JobStore;
  private readonly textModels: readonly TextModelEntry[];
  private readonly textProviders: Partial<Record<TextProviderId, TextProvider>>;
  private readonly budget: GatewayOptions['budget'];
  private readonly useProviderEstimate: boolean;
  private readonly maxSubmitAttempts: number;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: GatewayOptions) {
    this.models = options.models;
    this.providers = options.providers;
    this.store = options.store;
    this.textModels = options.textModels ?? [];
    this.textProviders = options.textProviders ?? {};
    this.budget = options.budget;
    this.useProviderEstimate = options.useProviderEstimate ?? true;
    this.maxSubmitAttempts = options.maxSubmitAttempts ?? 3;
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /**
   * Price of a request without running it: the provider's own answer when it has one. An answer
   * that cannot be read with confidence is an error here (PRICE_UNCLEAR or BAD_RESPONSE).
   */
  async estimate(modelId: string, input: GatewayInput): Promise<PriceQuote> {
    const model = this.usableModel(modelId);
    const provider = this.providerFor(model);
    if (provider.estimate) {
      return quoteFrom(
        await provider.estimate(model.path, model.toBody(input), priceContext(input)),
      );
    }
    return { usd: this.listPrice(model, input), source: 'registry' };
  }

  /**
   * One text request (the scenario writer), with its cost from the token counts. Temporary
   * errors (429, 5xx, 529 overloaded, a lost connection) are tried again, up to
   * maxSubmitAttempts, waiting as the provider asks. Resending text can cost a few cents twice
   * at worst, and it starts nothing that cannot be undone, unlike a video.
   * A refusal or a cut-off answer comes back as it is (see stopReason), already costed.
   */
  async text(modelId: string, request: TextRequest): Promise<TextResult> {
    const model = findTextModel(this.textModels, modelId);
    if (!model) throw new GatewayError('UNKNOWN_MODEL', `Unknown model ${modelId}`);
    if (model.verification === 'unverified') {
      throw new GatewayError('UNVERIFIED_MODEL', `${modelId} is not verified yet`);
    }
    if (!model.enabled) throw new GatewayError('MODEL_DISABLED', `${modelId} is disabled`);
    const provider = this.textProviders[model.provider];
    if (!provider)
      throw new GatewayError('PROVIDER_NOT_CONFIGURED', `No key for ${model.provider}`);

    // A streamed answer that has started is not sent again: the reader has seen part of it.
    let streamed = false;
    const sent: TextRequest = request.onText
      ? {
          ...request,
          onText: (delta) => {
            streamed = true;
            request.onText!(delta);
          },
        }
      : request;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const answer = await provider.complete(model.model, sent);
        const result: TextResult = {
          ...answer,
          modelId: model.id,
          costUsd: tokenCost(model, answer.usage),
          attempts: attempt,
        };
        await this.recordText(model, request, result);
        return result;
      } catch (err) {
        const again =
          !streamed &&
          err instanceof GatewayError &&
          err.retryable &&
          attempt < this.maxSubmitAttempts;
        if (!again) throw err;
        await this.sleep(err.retryAfterMs ?? 1000 * 2 ** (attempt - 1));
      }
    }
  }

  async submit(request: SubmitRequest): Promise<JobRecord> {
    const existing = await this.store.getByIdempotencyKey(request.idempotencyKey);
    if (existing) return this.latest(existing);
    return this.submitTo(request, undefined);
  }

  /** Asks the provider once and records the answer. Fails over when the provider fails. */
  async refresh(jobId: string): Promise<JobRecord> {
    const job = await this.mustGet(jobId);
    if (isTerminal(job.status)) return this.latest(job);
    const provider = this.providerById(job.provider);
    const state = await provider.status(job);
    switch (state.state) {
      case 'pending':
        return this.save(job, { status: state.running ? 'running' : 'queued' });
      case 'completed':
        return this.save(job, { status: 'completed', outputs: state.outputs });
      case 'blocked':
        // Content moderation: never try another provider to get around it.
        return this.save(job, {
          status: 'blocked',
          error: { code: 'BLOCKED', message: state.message },
        });
      case 'canceled':
        return this.save(job, { status: 'canceled' });
      case 'failed': {
        const failed = await this.save(job, {
          status: 'failed',
          error: { code: 'FAILED', message: state.message },
        });
        // A failed generation is not charged, so the fallback cannot double the cost.
        return this.failOver(failed);
      }
    }
  }

  /** Polls with growing waits until the job ends. On timeout it cancels at the provider. */
  async waitFor(jobId: string, options: WaitOptions): Promise<JobRecord> {
    const deadline = this.now().getTime() + options.timeoutMs;
    let delay = options.firstPollMs ?? 2_000;
    const maxDelay = options.maxPollMs ?? 15_000;
    let job = await this.refresh(jobId);
    while (!isTerminal(job.status)) {
      if (this.now().getTime() >= deadline) return this.timeOut(job);
      await this.sleep(delay);
      delay = Math.min(Math.round(delay * 1.5), maxDelay);
      job = await this.refresh(job.id);
    }
    return job;
  }

  /** Cancel must reach the provider; stopping the polling alone does not stop the bill. */
  async cancel(jobId: string): Promise<JobRecord> {
    const job = await this.mustGet(jobId);
    if (isTerminal(job.status)) return job;
    try {
      await this.providerById(job.provider).cancel(job);
    } catch (err) {
      if (err instanceof GatewayError && err.httpStatus !== undefined && err.httpStatus < 500) {
        throw new GatewayError('NOT_CANCELABLE', 'The provider already started this request', {
          httpStatus: err.httpStatus,
        });
      }
      throw err;
    }
    return this.save(job, { status: 'canceled' });
  }

  private async timeOut(job: JobRecord): Promise<JobRecord> {
    let canceled: JobRecord;
    try {
      canceled = await this.cancel(job.id);
    } catch {
      // Already processing: it may still finish and be charged, so no fallback. Keep it running.
      return this.save(job, {
        error: { code: 'TIMEOUT', message: 'Still running after the time limit' },
      });
    }
    const timedOut = await this.save(canceled, {
      error: { code: 'TIMEOUT', message: 'Canceled after the time limit' },
    });
    return this.failOver(timedOut);
  }

  private async submitTo(
    request: SubmitRequest,
    fallbackFrom: JobRecord | undefined,
  ): Promise<JobRecord> {
    const model = this.usableModel(request.modelId);
    const provider = this.providers[model.provider];
    if (!provider) {
      if (model.fallbackId) {
        return this.submitTo(
          {
            ...request,
            modelId: model.fallbackId,
            idempotencyKey: `${request.idempotencyKey}:fallback`,
          },
          fallbackFrom,
        );
      }
      throw new GatewayError('PROVIDER_NOT_CONFIGURED', `No key for ${model.provider}`);
    }

    const body = model.toBody(request.input);
    const units = model.units(request.input);
    const cost = await this.price(model, provider, body, request.input);
    const timestamp = this.now().toISOString();
    const id = this.newId();
    let job: JobRecord = {
      id,
      idempotencyKey: request.idempotencyKey,
      modelId: model.id,
      provider: model.provider,
      status: 'queued',
      input: request.input,
      units,
      costUsd: cost.usd,
      costSource: cost.source,
      submitAttempts: 0,
      outputs: [],
      ...(fallbackFrom ? { fallbackFrom: fallbackFrom.id } : {}),
      experiment: request.experiment ?? `job:${id}`,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    // Written to the ledger before anything is sent: no budget, no request.
    job = { ...job, spendId: await this.reserve(model, job) };

    for (;;) {
      job = { ...job, submitAttempts: job.submitAttempts + 1 };
      try {
        const submitted = await provider.submit(model.path, body, request.idempotencyKey);
        job = await this.save(job, {
          status: 'queued',
          providerRequestId: submitted.requestId,
          ...(submitted.statusUrl ? { statusUrl: submitted.statusUrl } : {}),
          ...(submitted.responseUrl ? { responseUrl: submitted.responseUrl } : {}),
          ...(submitted.cancelUrl ? { cancelUrl: submitted.cancelUrl } : {}),
        });
        if (fallbackFrom) await this.save(fallbackFrom, { replacedBy: job.id });
        return job;
      } catch (err) {
        if (!(err instanceof GatewayError)) throw err;
        const error = {
          code: err.code,
          message: err.message,
          ...(err.correlationId ? { correlationId: err.correlationId } : {}),
        };

        if (err.code === 'AMBIGUOUS' && !provider.supportsIdempotencyKey) {
          // The provider may have accepted it and cannot tell us. Sending again could charge twice.
          return this.save(job, { status: 'ambiguous', error });
        }
        const canRetry = err.retryable && job.submitAttempts < this.maxSubmitAttempts;
        if (canRetry) {
          await this.sleep(err.retryAfterMs ?? 1_000 * 2 ** (job.submitAttempts - 1));
          continue;
        }
        if (err.code === 'AMBIGUOUS') {
          // Out of attempts and still no answer: same risk, stop here.
          return this.save(job, { status: 'ambiguous', error });
        }
        const failed = await this.save(job, { status: 'failed', error });
        return err.fallbackAllowed ? this.failOver(failed) : failed;
      }
    }
  }

  private async failOver(job: JobRecord): Promise<JobRecord> {
    const model = findModel(this.models, job.modelId);
    if (!model?.fallbackId) return job;
    const fallback = findModel(this.models, model.fallbackId);
    if (!fallback?.enabled || fallback.verification === 'unverified') return job;
    try {
      return await this.submitTo(
        {
          modelId: fallback.id,
          input: job.input,
          idempotencyKey: `${job.idempotencyKey}:fallback`,
          ...(job.experiment ? { experiment: job.experiment } : {}),
        },
        job,
      );
    } catch (err) {
      if (!(err instanceof GatewayError)) throw err;
      // No key, no budget or no price for the fallback: the job stays failed, and says why.
      return this.save(job, { fallbackSkipped: `${err.code}: ${err.message}` });
    }
  }

  private async price(
    model: ModelEntry,
    provider: Provider,
    body: Record<string, unknown>,
    input: GatewayInput,
  ): Promise<{ usd: number; source: CostSource }> {
    if (this.useProviderEstimate && provider.estimate) {
      try {
        const { usd, source } = quoteFrom(
          await provider.estimate(model.path, body, priceContext(input)),
        );
        return { usd, source };
      } catch {
        // No usable estimate: our list decides, for this resolution and audio.
      }
    }
    return { usd: this.listPrice(model, input), source: 'registry' };
  }

  /** Our list's price for this input, or PRICE_UNKNOWN: what cannot be priced is not sent. */
  private listPrice(model: ModelEntry, input: GatewayInput): number {
    const usd = registryPrice(model, input);
    if (usd === undefined) {
      throw new GatewayError(
        'PRICE_UNKNOWN',
        `No price for ${model.id} at ${describeKey(input)}: the provider gave none and our list has none`,
      );
    }
    return usd;
  }

  /** Writes the job's cost to the ledger if it fits the budget; otherwise refuses the request. */
  private async reserve(model: ModelEntry, job: JobRecord): Promise<string> {
    if (!this.budget) {
      throw new GatewayError('BUDGET_NOT_SET', 'No budget is set, so paid requests are refused');
    }
    const total = this.budget.limits.totalUsd[model.provider];
    if (total === undefined) {
      throw new GatewayError(
        'BUDGET_NOT_SET',
        `No budget for ${model.provider}, so it is not used for paid requests`,
      );
    }
    const perExperiment = this.budget.limits.perExperimentUsd;
    const experiment = job.experiment ?? `job:${job.id}`;
    const spendId = `spend:${this.newId()}`;
    const fits = await this.budget.ledger.reserve(
      {
        id: spendId,
        provider: model.provider,
        modelId: model.id,
        experiment,
        jobId: job.id,
        usd: job.costUsd,
        costSource: job.costSource,
        createdAt: job.createdAt,
      },
      { providerUsd: total, experimentUsd: perExperiment },
    );
    if (!fits) {
      const counts = await this.budget.ledger.counts(model.provider, experiment);
      throw new GatewayError(
        'BUDGET_EXCEEDED',
        `Refused: this request costs ${usdText(job.costUsd)} USD. ${model.provider} has used ` +
          `${usdText(counts.providerUsd)} of ${usdText(total)} USD, and experiment "${experiment}" ` +
          `${usdText(counts.experimentUsd)} of ${usdText(perExperiment)} USD.`,
      );
    }
    return spendId;
  }

  /**
   * Ends the job's reservation. Spent: completed, or ended after the provider took it in when
   * that provider may charge for it. Released: never taken in, or a Higgsfield job that failed,
   * was moderated or was canceled in the queue (Higgsfield charges none of those).
   * An ambiguous job stays reserved: it may have been charged.
   */
  private async settleSpend(job: JobRecord): Promise<void> {
    if (!this.budget || !job.spendId || job.status === 'ambiguous') return;
    const charged =
      job.status === 'completed' ||
      (job.providerRequestId !== undefined && job.provider !== 'higgsfield');
    await this.budget.ledger.settle(job.spendId, charged ? 'spent' : 'released', job.updatedAt);
  }

  /** Text is recorded, never capped. Recording must not lose an answer already paid for. */
  private async recordText(
    model: TextModelEntry,
    request: TextRequest,
    result: TextResult,
  ): Promise<void> {
    if (!this.budget) return;
    try {
      await this.budget.ledger.record({
        id: `spend:${this.newId()}`,
        provider: model.provider,
        modelId: model.id,
        experiment: request.experiment ?? 'text',
        usd: result.costUsd,
        costSource: 'usage',
        createdAt: this.now().toISOString(),
      });
    } catch (err) {
      console.error('Could not record the text spend', err);
    }
  }

  private usableModel(modelId: string): ModelEntry {
    const model = findModel(this.models, modelId);
    if (!model) throw new GatewayError('UNKNOWN_MODEL', `Unknown model ${modelId}`);
    if (model.verification === 'unverified' || !model.path) {
      throw new GatewayError('UNVERIFIED_MODEL', `${modelId} is not verified yet`);
    }
    if (!model.enabled) throw new GatewayError('MODEL_DISABLED', `${modelId} is disabled`);
    return model;
  }

  private providerFor(model: ModelEntry): Provider {
    return this.providerById(model.provider);
  }

  private providerById(id: ProviderId): Provider {
    const provider = this.providers[id];
    if (!provider) throw new GatewayError('PROVIDER_NOT_CONFIGURED', `No key for ${id}`);
    return provider;
  }

  private async mustGet(jobId: string): Promise<JobRecord> {
    const job = await this.store.get(jobId);
    if (!job) throw new GatewayError('UNKNOWN_JOB', `Unknown job ${jobId}`);
    return job;
  }

  /** Follows replacedBy links to the job that is actually running now. */
  private async latest(job: JobRecord): Promise<JobRecord> {
    let current = job;
    for (let hops = 0; current.replacedBy && hops < 5; hops += 1) {
      const next = await this.store.get(current.replacedBy);
      if (!next) break;
      current = next;
    }
    return current;
  }

  private async save(job: JobRecord, changes: Partial<JobRecord>): Promise<JobRecord> {
    const updated: JobRecord = { ...job, ...changes, updatedAt: this.now().toISOString() };
    await this.store.put(updated);
    if (isTerminal(updated.status) && !isTerminal(job.status)) await this.settleSpend(updated);
    return updated;
  }
}

/** USD for one text answer, rounded to a millionth of a dollar. */
export function tokenCost(model: TextModelEntry, usage: TokenUsage): number {
  const prices = model.pricesPerMTokUsd;
  const usd =
    (usage.input * prices.input +
      usage.output * prices.output +
      usage.cacheWrite * prices.cacheWrite +
      usage.cacheRead * prices.cacheRead) /
    1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}

const usdText = (usd: number) => String(Math.round(usd * 10_000) / 10_000);
