import type OpenAI from "openai";
import { validateResponse } from "./response.js";
import type { ModelOptions } from "./types.js";

type ToolCall = OpenAI.Chat.ChatCompletionMessageToolCall;

/**
 * 将流式 ChatCompletionChunk 组装为完整 ChatCompletion。
 * 按 tool_calls[].index 累积参数；第一版只支持 choices[0]。
 */
export async function collectStream(
  chunks: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>,
  options: ModelOptions = {},
): Promise<OpenAI.Chat.ChatCompletion> {
  const { signal, onProgress } = options;
  let id = "";
  let created = 0;
  let model = "";
  let reasoning = "";
  let content = "";
  let refusal = "";
  let finishReason: OpenAI.Chat.ChatCompletion.Choice["finish_reason"] | null = null;
  let usage: OpenAI.Chat.ChatCompletion["usage"];
  const pending = new Map<number, ToolCall>();

  signal?.throwIfAborted();
  for await (const chunk of chunks) {
    signal?.throwIfAborted();

    if (chunk.id && id && chunk.id !== id) throw new Error("流式响应 ID 不一致");
    if (chunk.id) id = chunk.id;
    if (chunk.created) created = chunk.created;
    if (chunk.model) model = chunk.model;
    if (chunk.usage) usage = chunk.usage;

    const choice = chunk.choices[0];
    if (!choice) continue;
    if (chunk.choices.length !== 1 || choice.index !== 0) throw new Error("只支持单个候选回答");
    if (finishReason !== null) throw new Error("终止帧之后仍有回答分片");

    const delta = choice.delta;
    if (delta.role !== undefined && delta.role !== "assistant") throw new Error("流式消息角色必须是 assistant");
    if ((delta.content != null && typeof delta.content !== "string") ||
        (delta.refusal != null && typeof delta.refusal !== "string")) {
      throw new Error("流式正文或拒答格式错误");
    }
    if ("reasoning_content" in delta && typeof delta.reasoning_content === "string") {
      reasoning += delta.reasoning_content;
    }

    const toolDeltas = delta.tool_calls;
    if (toolDeltas != null && !Array.isArray(toolDeltas)) throw new Error("工具分片必须是数组");
    if (typeof delta.content === "string" && delta.content) {
      if (!pending.size && !toolDeltas?.length) onProgress?.({ type: "text", delta: delta.content });
      content += delta.content;
    }
    if (typeof delta.refusal === "string") refusal += delta.refusal;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    if (!toolDeltas?.length) continue;

    if (!pending.size) onProgress?.({ type: "tools" });
    for (const part of toolDeltas) {
      if (!Number.isSafeInteger(part.index) || part.index < 0) throw new Error("工具调用索引无效");
      if (part.type !== undefined && part.type !== "function") throw new Error("不支持的工具调用类型");
      if ((part.id != null && typeof part.id !== "string") ||
          (part.function?.name != null && typeof part.function.name !== "string") ||
          (part.function?.arguments != null && typeof part.function.arguments !== "string")) {
        throw new Error("工具调用分片格式错误");
      }
      let call = pending.get(part.index);
      if (!call) {
        call = { id: "", type: "function", function: { name: "", arguments: "" } };
        pending.set(part.index, call);
      }
      if (part.id) {
        if (call.id && call.id !== part.id) throw new Error("同一工具索引出现冲突 id");
        call.id = part.id;
      }
      if (part.function?.name) call.function.name += part.function.name;
      if (typeof part.function?.arguments === "string") call.function.arguments += part.function.arguments;
    }
  }

  signal?.throwIfAborted();
  if (!finishReason) throw new Error("缺少终止帧");

  const calls: ToolCall[] = [];
  for (let index = 0; index < pending.size; index++) {
    const call = pending.get(index);
    if (!call) throw new Error(`缺少工具调用索引 ${index}`);
    calls.push(call);
  }

  const message: OpenAI.Chat.ChatCompletionMessage = {
    role: "assistant",
    content: content || null,
    refusal: refusal || null,
    ...(reasoning ? { reasoning_content: reasoning } : {}),
    ...(calls.length ? { tool_calls: calls } : {}),
  };

  const response: OpenAI.Chat.ChatCompletion = {
    id: id || "stream",
    object: "chat.completion",
    created: created || Math.floor(Date.now() / 1000),
    model: model || "unknown",
    choices: [{ index: 0, message, finish_reason: finishReason, logprobs: null }],
    usage,
  };
  validateResponse(response);
  return response;
}
