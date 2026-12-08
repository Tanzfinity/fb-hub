import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { liveAvailable } from "../flags";
import {
  AiProviderError,
  type AiMessage,
  type AiProvider,
  type AiRequest,
  type AiResponse,
  type AiStopReason,
} from "../types";

/**
 * The live adapter (Anthropic), behind the same interface as every other provider.
 *
 * DISABLED. It refuses to run unless the global kill switch is off, the AI_CORE_LIVE flag is
 * set AND the provider key is present on the server (see ../flags.ts). None of these are set,
 * and the owner has not approved live use or spend. The gateway also checks the
 * organisation's own setting, pause and budget before it ever constructs this provider.
 *
 * The assistant's SOP answers (src/modules/assistant/live.ts) use the same client from here,
 * so there is one connection point to the AI service and one set of switches.
 */

/**
 * The SDK client, the only way any code reaches the provider. It refuses (not_configured)
 * unless the kill switch is off, AI_CORE_LIVE=1 and the key is present, so no caller can skip
 * the global switches. Per-business checks (live mode, pause, budget) are the caller's,
 * through the one gate in ../gate.ts. Reads ANTHROPIC_API_KEY from the server environment.
 */
export function anthropicClient(options: { maxRetries?: number; timeoutMs?: number } = {}) {
  if (!liveAvailable()) throw new AiProviderError("not_configured");
  return new Anthropic({
    maxRetries: options.maxRetries ?? 1,
    timeout: options.timeoutMs ?? 45_000,
  });
}

function toParams(messages: AiMessage[]): Anthropic.MessageParam[] {
  return messages.map((m) =>
    m.role === "assistant"
      ? {
          role: "assistant" as const,
          content: m.content.map((b) =>
            b.type === "text"
              ? { type: "text" as const, text: b.text }
              : {
                  type: "tool_use" as const,
                  id: b.id,
                  name: b.name,
                  input: (b.input ?? {}) as Record<string, unknown>,
                },
          ),
        }
      : {
          role: "user" as const,
          content: m.content.map((b) =>
            b.type === "text"
              ? { type: "text" as const, text: b.text }
              : {
                  type: "tool_result" as const,
                  tool_use_id: b.callId,
                  content: b.content,
                  is_error: b.isError ?? false,
                },
          ),
        },
  );
}

function stopReason(reason: string | null): AiStopReason {
  if (reason === "tool_use") return "tool_calls";
  if (reason === "max_tokens") return "max_tokens";
  if (reason === "refusal") return "refusal";
  return "end";
}

function mapError(e: unknown): AiProviderError {
  if (e instanceof AiProviderError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AiProviderError("aborted");
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiProviderError("timeout");
  if (e instanceof Anthropic.RateLimitError) return new AiProviderError("rate_limited");
  if (e instanceof Anthropic.InternalServerError) return new AiProviderError("unavailable");
  if (e instanceof Anthropic.APIConnectionError) return new AiProviderError("unavailable");
  if (e instanceof Anthropic.AuthenticationError) return new AiProviderError("not_configured");
  if (e instanceof Anthropic.APIError) return new AiProviderError("invalid_request");
  return new AiProviderError("unavailable");
}

export class AnthropicProvider implements AiProvider {
  readonly id = "anthropic" as const;
  readonly deterministic = false;

  async generate(request: AiRequest): Promise<AiResponse> {
    try {
      // The gateway owns retries and the timeout (via the abort signal).
      const response = await anthropicClient({ maxRetries: 0 }).messages.create(
        {
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          messages: toParams(request.messages),
          tools: request.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
          })),
          output_config: { effort: "low" },
        },
        { signal: request.signal },
      );
      const content: AiResponse["content"] = [];
      for (const block of response.content) {
        if (block.type === "text") content.push({ type: "text", text: block.text });
        else if (block.type === "tool_use") {
          content.push({ type: "tool_call", id: block.id, name: block.name, input: block.input });
        }
      }
      return {
        content,
        stopReason: stopReason(response.stop_reason),
        usage: {
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
        },
        model: response.model,
      };
    } catch (e) {
      throw mapError(e);
    }
  }
}
