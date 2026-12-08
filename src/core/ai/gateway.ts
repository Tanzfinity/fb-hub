import { estimateCostMillipence, modelFor } from "./models";
import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
  type AiResponse,
  type TaskClass,
} from "./types";

/**
 * The gateway: the only path from the AI Core to a provider. It resolves the model from the
 * routing config, applies a timeout to every call, retries transient failures with backoff,
 * meters tokens and estimated cost, and stops a run that would pass its cost cap. Failures
 * surface as AiProviderError; the Copilot service then falls back to practice mode.
 */

export type GatewayOptions = {
  timeoutMs: number;
  /** Total attempts per call, including the first. */
  maxAttempts: number;
  backoffMs: number;
  /** Per-run estimated cost cap (millipence). Practice runs cost nothing. */
  runCostCapMillipence: number;
  /** Estimated spend still allowed this month for the organisation (millipence). */
  monthlyRemainingMillipence: number;
  sleep?: (ms: number) => Promise<void>;
};

export const DEFAULT_GATEWAY: GatewayOptions = {
  timeoutMs: 20_000,
  maxAttempts: 2,
  backoffMs: 400,
  // 20p per question at most.
  runCostCapMillipence: 20_000,
  monthlyRemainingMillipence: Number.POSITIVE_INFINITY,
};

export type Metered = {
  inputTokens: number;
  outputTokens: number;
  costMillipence: number;
  calls: number;
  /** Attempts that timed out; their cost is counted at the most they could have cost. */
  timedOut: number;
};

/** A rough, generous token count for a request (about 3 characters a token). */
export function estimateInputTokens(
  request: Pick<AiRequest, "system" | "messages" | "tools">,
): number {
  const chars =
    request.system.length +
    JSON.stringify(request.messages).length +
    JSON.stringify(request.tools).length;
  return Math.ceil(chars / 3);
}

export class AiGateway {
  readonly usage: Metered = {
    inputTokens: 0,
    outputTokens: 0,
    costMillipence: 0,
    calls: 0,
    timedOut: 0,
  };
  lastModel: string | null = null;
  private readonly options: GatewayOptions;

  constructor(
    readonly provider: AiProvider,
    options: Partial<GatewayOptions> = {},
  ) {
    this.options = { ...DEFAULT_GATEWAY, ...options };
  }

  async generate(
    taskClass: TaskClass,
    request: Omit<AiRequest, "model" | "signal" | "taskClass">,
  ): Promise<AiResponse> {
    const model = modelFor(taskClass);
    // The most this call can cost: the request's size (about 3 characters a token, rounded
    // up) and every output token it may produce. Used to refuse a call that could pass the
    // cap, and to meter an attempt that timed out (the provider may still bill it).
    const projected = estimateCostMillipence(model, {
      inputTokens: estimateInputTokens(request),
      outputTokens: request.maxTokens,
    });
    if (!this.provider.deterministic) {
      const cap = Math.min(
        this.options.runCostCapMillipence,
        this.options.monthlyRemainingMillipence,
      );
      if (this.usage.costMillipence + projected > cap) {
        throw new AiProviderError("budget_exhausted");
      }
    }
    const sleep = this.options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    let lastError: AiProviderError = new AiProviderError("unavailable");
    for (let attempt = 1; attempt <= this.options.maxAttempts; attempt += 1) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let timedOut = false;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new AiProviderError("timeout"));
            controller.abort();
          }, this.options.timeoutMs);
        });
        const response = await Promise.race([
          this.provider.generate({
            ...request,
            taskClass,
            model: model.id,
            signal: controller.signal,
          }),
          timeout,
        ]);
        this.usage.calls += 1;
        this.usage.inputTokens += response.usage.inputTokens;
        this.usage.outputTokens += response.usage.outputTokens;
        if (!this.provider.deterministic) {
          this.usage.costMillipence += estimateCostMillipence(model, response.usage);
        }
        this.lastModel = this.provider.deterministic ? null : response.model || model.id;
        if (response.stopReason === "refusal") throw new AiProviderError("refused");
        return response;
      } catch (e) {
        lastError = timedOut
          ? new AiProviderError("timeout")
          : e instanceof AiProviderError
            ? e
            : new AiProviderError("unavailable");
        if (timedOut && !this.provider.deterministic) {
          // Counted at its most: the request may have been processed and billed.
          this.usage.calls += 1;
          this.usage.timedOut += 1;
          this.usage.costMillipence += projected;
        }
        if (!lastError.retryable || attempt === this.options.maxAttempts) break;
        if (
          !this.provider.deterministic &&
          this.usage.costMillipence + projected >
            Math.min(this.options.runCostCapMillipence, this.options.monthlyRemainingMillipence)
        ) {
          break;
        }
        await sleep(this.options.backoffMs * attempt);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw lastError;
  }
}
