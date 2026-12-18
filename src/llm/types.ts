import type OpenAI from "openai";

export type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;
export type AssistantMessage = OpenAI.Chat.ChatCompletionMessage;
export type ModelProgress =
  | { type: "text"; delta: string }
  | { type: "tools" };

/** 发给模型的工具定义。只含可序列化的数据，不含函数或连接对象。 */
export type ToolSpec = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ModelOptions = {
  signal?: AbortSignal;
  onProgress?: (event: ModelProgress) => void;
  /** 不传则使用内置工具；传空数组则本次请求不带工具。 */
  tools?: ToolSpec[];
};

export type ModelResult = {
  message: AssistantMessage;
  response: OpenAI.Chat.ChatCompletion;
  streamed?: boolean;
};

export type RequestModel = (
  history: ChatMessage[],
  options: ModelOptions,
) => Promise<ModelResult>;
