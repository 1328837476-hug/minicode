import type OpenAI from "openai";

export type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;
export type AssistantMessage = OpenAI.Chat.ChatCompletionMessage;
export type ModelProgress =
  | { type: "text"; delta: string }
  | { type: "tools" };

export type ModelOptions = {
  signal?: AbortSignal;
  onProgress?: (event: ModelProgress) => void;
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
