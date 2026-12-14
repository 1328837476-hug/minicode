import { spawnSync } from "node:child_process";
import { WORKSPACE_ROOT } from "../../security/workspace.js";
import { checks, formatCommand } from "../checks.js";
import type { ToolDef, ToolResult } from "../types.js";

export const runCheckTool: ToolDef = {
  description: "运行项目配置中登记的检查，返回退出码和输出。",
  parameters: {
    type: "object",
    properties: {
      check: {
        type: "string",
        enum: [...checks.keys()],
        description: Array.from(checks, ([name, check]) => `${name}（${check.description}）`).join("、"),
      },
    },
    required: ["check"],
  },
  fn: (args) => runCheck(args.check),
};

const CHECK_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 8_000;

function truncateOutput(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text;
  return text.slice(text.length - OUTPUT_LIMIT);
}

function runCheck(check: string): ToolResult {
  const command = checks.get(check);
  if (!command) {
    return {
      success: false,
      error: {
        code: "UNKNOWN_CHECK",
        message: `未知检查：${check}`,
        details: { allowed: [...checks.keys()] },
      },
    };
  }

  const { args } = command;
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
    command: formatCommand(args),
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
