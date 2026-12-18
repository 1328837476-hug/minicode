import type { requestPermission } from "../cli/confirm.js";
import type { ToolCatalog } from "../tools/catalog.js";
import { errorCode } from "../tools/errors.js";
import { createConnection as defaultCreateConnection, type McpConnection } from "./client.js";
import {
  authorizeStart as defaultAuthorizeStart,
  type Report,
  type ServerConfig,
  type StartPlan,
} from "./config.js";
import { buildEntries } from "./tools.js";

export type McpSession = {
  start(
    servers: ServerConfig[],
    prompt: typeof requestPermission,
    signal: AbortSignal,
  ): Promise<void>;
  close(): Promise<void>;
};

type SessionDeps = {
  authorizeStart?: typeof defaultAuthorizeStart;
  createConnection?: (
    plan: StartPlan,
    onLost: () => void,
    report: Report,
  ) => McpConnection;
};

/** 启动阶段的 Ctrl+C 只取消启动，进入对话前要卸掉。 */
export function bindStartupSignal(controller: AbortController): () => void {
  const onSigInt = () => controller.abort();
  process.on("SIGINT", onSigInt);
  return () => process.off("SIGINT", onSigInt);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * 一次进程里的外部服务会话。
 * 某个服务失败不会影响下一个；关闭只撤销自己发布的条目。
 */
export function createMcpSession(
  catalog: ToolCatalog,
  report: Report,
  deps: SessionDeps = {},
): McpSession {
  const authorizeStart = deps.authorizeStart ?? defaultAuthorizeStart;
  const connect = deps.createConnection ?? defaultCreateConnection;
  const open = new Set<() => Promise<void>>();
  const lifetime = new AbortController();
  let started = false;
  let closePromise: Promise<void> | undefined;

  async function start(
    servers: ServerConfig[],
    prompt: typeof requestPermission,
    startupSignal: AbortSignal,
  ): Promise<void> {
    if (started || lifetime.signal.aborted) return;
    started = true;
    const signal = AbortSignal.any([startupSignal, lifetime.signal]);

    for (const config of servers) {
      if (signal.aborted) break;
      let release: (() => Promise<void>) | undefined;
      try {
        const plan = await authorizeStart(config, prompt, signal, report, catalog.project.workspace);
        if (!plan || signal.aborted) continue;
        let undo: (() => void) | undefined;
        let lost = false;
        const connection = connect(plan, () => {
          lost = true;
          undo?.();
        }, report);
        let closing: Promise<void> | undefined;
        function dispose() {
          undo?.();
          return closing ??= connection.close().finally(() => open.delete(dispose));
        }
        release = dispose;
        open.add(dispose);
        const listed = await connection.discover(signal);
        if (!lost && !signal.aborted) {
          const entries = buildEntries(config, listed, connection, report);
          undo = catalog.publish(entries);
          if (!lost && !signal.aborted && entries.some(catalog.isActive)) continue;
        }
        await dispose();
      } catch (error) {
        await release?.().catch(() => undefined);
        if (signal.aborted || isAbort(error)) break;
        const code = errorCode(error);
        report({
          code: typeof code === "string" && (code.startsWith("MCP_") || code === "TIMEOUT")
            ? code : "MCP_CONNECT_FAILED",
          message: error instanceof Error ? error.message : "服务启动失败",
          server: config.id,
        });
      }
    }

    if (startupSignal.aborted && !lifetime.signal.aborted) {
      report({
        code: "CANCELLED",
        message: "启动已取消，已就绪的服务仍可使用",
      });
    }
  }

  function close(): Promise<void> {
    if (closePromise) return closePromise;
    lifetime.abort();
    closePromise = Promise.allSettled(Array.from(open, release => release())).then(() => undefined);
    return closePromise;
  }

  return { start, close };
}
