import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { WORKSPACE_ROOT } from "../../security/workspace.js";
import type { ToolDef, ToolResult } from "../types.js";

export const runCheckTool: ToolDef = {
  description:
    "Run a whitelisted verification check after editing code. Allowed: tsc (typecheck), run_hello (execute hello.ts).",
  parameters: {
    type: "object",
    properties: {
      check: {
        type: "string",
        description: "Which check to run. One of: tsc, run_hello",
      },
    },
    required: ["check"],
  },
  fn: (args) => runCheck(args.check),
};

const localRequire = createRequire(import.meta.url);
const CHECK_COMMANDS: Record<string, string[]> = {
  tsc: [localRequire.resolve("typescript/bin/tsc"), "--noEmit"],
  run_hello: ["--import", "tsx", "hello.ts"],
};

const CHECK_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 8_000;

function truncateOutput(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text;
  return text.slice(text.length - OUTPUT_LIMIT);
}

function runCheck(check: string): ToolResult {
  if (!Object.hasOwn(CHECK_COMMANDS, check)) {
    return {
      success: false,
      error: {
        code: "UNKNOWN_CHECK",
        message: `未知检查：${check}`,
        details: { allowed: Object.keys(CHECK_COMMANDS) },
      },
    };
  }

  const args = CHECK_COMMANDS[check];
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const result = spawnSync(process.execPath, args, {
    env,
    timeout: CHECK_TIMEOUT_MS,
    killSignal: "SIGKILL",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
    cwd: WORKSPACE_ROOT,
  });

  const details = {
    check,
    command: `node ${args.join(" ")}`,
    exit_code: result.status,
    stdout: truncateOutput(result.stdout ?? ""),
    stderr: truncateOutput(result.stderr ?? ""),
  };

  if (result.error) {
    const timedOut = (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT";
    return {
      success: false,
      error: {
        code: timedOut ? "TIMEOUT" : "COMMAND_EXECUTION_ERROR",
        message: timedOut ? `检查 ${check} 超过 ${CHECK_TIMEOUT_MS / 1000} 秒` : result.error.message,
        details,
      },
    };
  }

  if (result.status !== 0) {
    return {
      success: false,
      error: {
        code: "CHECK_FAILED",
        message: `检查 ${check} 未通过`,
        details,
      },
    };
  }

  return { success: true, data: details };
}
