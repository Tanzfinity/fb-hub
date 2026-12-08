import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
  type AiResponse,
  type ProviderErrorKind,
} from "../types";

/**
 * A scripted provider for tests and evaluations: each call returns the next step of the
 * script. A step is a fixed response, a function of the request, or an error kind to throw.
 * It records every request, so tests can check which tools the model was offered.
 */
export type MockStep =
  AiResponse | ((request: AiRequest) => AiResponse) | { fail: ProviderErrorKind };

export class MockProvider implements AiProvider {
  readonly id = "mock" as const;
  readonly deterministic: boolean;
  readonly requests: AiRequest[] = [];
  private step = 0;

  constructor(
    private readonly script: MockStep[],
    options: { deterministic?: boolean } = {},
  ) {
    // A mock normally stands in for a live model, so it is metered like one.
    this.deterministic = options.deterministic ?? false;
  }

  async generate(request: AiRequest): Promise<AiResponse> {
    this.requests.push(request);
    const next = this.script[Math.min(this.step, this.script.length - 1)];
    this.step += 1;
    if (!next) throw new AiProviderError("unavailable", "empty script");
    if (typeof next === "function") return next(request);
    if ("fail" in next) throw new AiProviderError(next.fail);
    return next;
  }
}

/** Helpers for writing scripts. */
export const mock = {
  toolCalls(
    calls: { name: string; input?: unknown }[],
    usage = { inputTokens: 1000, outputTokens: 100 },
  ): AiResponse {
    return {
      content: calls.map((c, i) => ({
        type: "tool_call" as const,
        id: `call_${i}_${c.name}`,
        name: c.name,
        input: c.input ?? {},
      })),
      stopReason: "tool_calls",
      usage,
      model: "mock",
    };
  },
  answer(
    statements: { text: string; label: string; sources?: string[] }[],
    usage = { inputTokens: 1500, outputTokens: 200 },
  ): AiResponse {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            statements: statements.map((s) => ({ ...s, sources: s.sources ?? [] })),
          }),
        },
      ],
      stopReason: "end",
      usage,
      model: "mock",
    };
  },
  text(text: string): AiResponse {
    return {
      content: [{ type: "text", text }],
      stopReason: "end",
      usage: { inputTokens: 100, outputTokens: 10 },
      model: "mock",
    };
  },
};
