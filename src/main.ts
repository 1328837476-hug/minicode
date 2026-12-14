import "dotenv/config";
import { runAgentTurn } from "./agent/agent.js";
import { runCodingAgentLoop } from "./cli/repl.js";
import { executeLlmCall } from "./llm/deepseek.js";
import { executeToolCall } from "./tools/executor.js";

runCodingAgentLoop((conversation) =>
  runAgentTurn(conversation, { executeLlmCall, executeToolCall }),
);
