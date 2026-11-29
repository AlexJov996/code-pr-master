import { describe, expect, test } from "vitest";
import { createClaudeGenerate } from "../../src/core/claude.js";

/** A stub of the streaming client: records params, returns a final message with one text block. */
function stub(message: { stop_reason: string; text?: string; stop_details?: unknown }, seen: any[] = []) {
  return { messages: { stream: (params: any) => { seen.push(params); return { finalMessage: async () => ({ stop_reason: message.stop_reason, stop_details: message.stop_details, content: message.text === undefined ? [] : [{ type: "text", text: message.text }] }) }; } } };
}

describe("createClaudeGenerate", () => {
  test("streams the request with system, user message and a structured output format, and parses the text", async () => {
    const seen: any[] = [];
    const client = stub({ stop_reason: "end_turn", text: JSON.stringify({ walkthrough: "w", changes: [], effort: 1, findings: [] }) }, seen);
    const generate = createClaudeGenerate(client as any, { model: "claude-opus-5-5" });
    const out = await generate("SYS", "USER");
    expect(out.walkthrough).toBe("w");
    expect(seen[0].model).toBe("claude-opus-5-5");
    expect(seen[0].system).toBe("SYS");
    expect(seen[0].messages).toEqual([{ role: "user", content: "USER" }]);
    expect(seen[0].output_config.format.type).toBe("json_schema");
    expect(seen[0].output_config.effort).toBe("high");
    expect(seen[0].max_tokens).toBe(16000);
  });

  test("a large budget still works, because the request streams", async () => {
    const seen: any[] = [];
    const client = stub({ stop_reason: "end_turn", text: JSON.stringify({ walkthrough: "w", changes: [], effort: 1, findings: [] }) }, seen);
    await createClaudeGenerate(client as any, { model: "claude-opus-5-5", maxTokens: 32000 })("S", "U");
    expect(seen[0].max_tokens).toBe(32000);
  });

  test("throws a clear error when the model refuses", async () => {
    const client = stub({ stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" } });
    const generate = createClaudeGenerate(client as any, { model: "claude-opus-5-5" });
    await expect(generate("S", "U")).rejects.toThrow(/refus.*cyber/i);
  });

  test("throws when the output was cut off or is not valid JSON", async () => {
    const generate = createClaudeGenerate(stub({ stop_reason: "max_tokens", text: '{"walkthrough": "w", "chan' }) as any, { model: "claude-opus-5-5" });
    await expect(generate("S", "U")).rejects.toThrow(/max_tokens/);
    const bad = createClaudeGenerate(stub({ stop_reason: "end_turn", text: '{"walkthrough": 7}' }) as any, { model: "claude-opus-5-5" });
    await expect(bad("S", "U")).rejects.toThrow();
  });
});
