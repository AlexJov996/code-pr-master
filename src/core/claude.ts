import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { Generate } from "./review.js";
import { ReviewOutputSchema } from "./schema.js";

export interface ClaudeOptions {
  model: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
}

/** The subset of the Anthropic client the generator needs; lets tests pass a stub. */
export type ParseClient = { messages: { stream: Anthropic["messages"]["stream"] } };

export type StructuredGenerate<T> = (system: string, user: string) => Promise<T>;

/**
 * One structured-output call against the Messages API for any zod schema. The request streams, since the SDK
 * refuses non-streaming requests whose token budget could run past ten minutes (fix drafts use 32k tokens),
 * and the final message is parsed against the schema.
 */
export function createStructuredGenerate<S extends z.ZodType>(client: ParseClient, opts: ClaudeOptions, schema: S): StructuredGenerate<z.infer<S>> {
  return async (system, user) => {
    const response = await client.messages.stream({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 16000,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { format: zodOutputFormat(schema), effort: opts.effort ?? "high" },
    }).finalMessage();
    if (response.stop_reason === "refusal") {
      const category = response.stop_details?.type === "refusal" ? response.stop_details.category : undefined;
      throw new Error(`The model refused to review this change${category ? ` (${category})` : ""}.`);
    }
    const text = response.content.filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text").map((b) => b.text).join("");
    let parsed: unknown;
    try { parsed = JSON.parse(text); }
    catch { throw new Error(`The model returned no parsable output (stop_reason=${response.stop_reason}).`); }
    return schema.parse(parsed) as z.infer<S>;
  };
}

export function createClaudeGenerate(client: ParseClient, opts: ClaudeOptions): Generate {
  return createStructuredGenerate(client, opts, ReviewOutputSchema);
}

export function createDefaultClient(): Anthropic {
  return new Anthropic();
}

/** True when the SDK will find a credential without being handed one explicitly. */
export function hasAnthropicCredential(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
}
