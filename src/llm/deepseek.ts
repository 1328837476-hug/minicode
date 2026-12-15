import OpenAI from "openai";
import { TOOL_REGISTRY } from "../tools/registry.js";
import { STREAM_ENABLED } from "../config.js";
import { validateResponse } from "./response.js";
import { collectStream } from "./stream.js";
import type { ChatMessage, ModelOptions, ModelResult } from "./types.js";

const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
if (!apiKey) throw new Error("请在启动目录的 .env 或环境变量中设置 DEEPSEEK_API_KEY。");

const deepseekClient = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey,
  organization: null,
  project: null,
});

function buildOpenAITools() {
  return Object.entries(TOOL_REGISTRY).map(([name, tool]) => ({
    type: "function" as const,
    function: {
      name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export async function executeLlmCall(
  history: ChatMessage[],
  options: ModelOptions = {},
): Promise<ModelResult> {
  options.signal?.throwIfAborted();
  const tools = buildOpenAITools();
  const request = {
    messages: history,
    model: "deepseek-flash",
    thinking: { type: "enabled" as const },
    reasoning_effort: "high" as const,
    ...(tools.length ? { tools, tool_choice: "auto" as const } : {}),
  };
  const transport = { signal: options.signal };
  if (STREAM_ENABLED) {
    const chunks = await deepseekClient.chat.completions.create({ ...request, stream: true }, transport);
    const response = await collectStream(chunks, options);
    return { message: response.choices[0].message, response, streamed: true };
  }
  const response = await deepseekClient.chat.completions.create({ ...request, stream: false }, transport);
  options.signal?.throwIfAborted();
  return { message: validateResponse(response), response };
}
