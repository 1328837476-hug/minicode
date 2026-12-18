import { spawn } from "node:child_process";
import { once } from "node:events";
import type { Checks } from "../checks.js";
import { formatCommand } from "../node-command.js";
import { cancelled, toolFailure } from "../errors.js";
import type { ToolContext, ToolDef, ToolResult } from "../types.js";

export function createRunCheckTool(checks: Checks): ToolDef {
  return {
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
    fn: (args, ctx) => runCheck(checks, args.check, ctx),
  };
}

const OUTPUT_LIMIT = 8_000;

function checkTimeoutMs(): number {
  const timeout = Number(process.env.MINICODE_CHECK_TIMEOUT_MS);
  return Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 2_147_483_647 ? timeout : 30_000;
}

function appendLimited(current: string, chunk: string): string {
  const next = current + chunk;
  if (next.length <= OUTPUT_LIMIT) return next;
  return next.slice(-OUTPUT_LIMIT).replace(/^[\uDC00-\uDFFF]/, "");
}

async function runCheck(checks: Checks, check: string, { workspace, signal }: ToolContext): Promise<ToolResult> {
  const command = checks.get(check);
  if (!command) {
    return toolFailure("UNKNOWN_CHECK", `未知检查：${check}`, { allowed: [...checks.keys()] });
  }
  if (signal?.aborted) return cancelled();

  const { args } = command;
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG"]) {
    if (process.env[key]) env[key] = process.env[key];
  }

  const child = spawn(process.execPath, args, {
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    cwd: workspace.root,
  });
  let stdout = "";
  let stderr = "";
  const onStdout = (chunk: string) => { stdout = appendLimited(stdout, chunk); };
  const onStderr = (chunk: string) => { stderr = appendLimited(stderr, chunk); };
  const details = () => ({ check, command: formatCommand(args), exit_code: child.exitCode, stdout, stderr });

  let stopReason: "TIMEOUT" | "CANCELLED" | undefined;
  function stop(reason: "TIMEOUT" | "CANCELLED") {
    if (stopReason) return;
    stopReason = reason;
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    child.stdout.destroy();
    child.stderr.destroy();
  }

  const onAbort = () => stop("CANCELLED");
  const timeoutMs = checkTimeoutMs();
  const timer = setTimeout(() => stop("TIMEOUT"), timeoutMs);
  try {
    const closed = once(child, "close");
    child.stdout.setEncoding("utf8").on("data", onStdout);
    child.stderr.setEncoding("utf8").on("data", onStderr);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
    await closed;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return toolFailure("COMMAND_EXECUTION_ERROR", message, details());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    child.stdout.off("data", onStdout);
    child.stderr.off("data", onStderr);
  }

  if (stopReason === "CANCELLED") return cancelled(details());
  if (stopReason === "TIMEOUT") {
    return toolFailure("TIMEOUT", `检查 ${check} 超过 ${timeoutMs / 1000} 秒`, details());
  }
  if (child.exitCode !== 0) return toolFailure("CHECK_FAILED", `检查 ${check} 未通过`, details());
  return { success: true, data: details() };
}
