import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { errorCode } from "../tools/errors.js";
import type { StartPlan, Report } from "./config.js";

const DISCOVER_BUDGET_MS = 10_000;
const CLOSE_WAIT_MS = 3_000;
const MAX_LISTED_TOOLS = 128;
const MAX_BUFFER_SIZE = 1_048_576;
const LIST_MAX_PAGES = 8;

export type ListedTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];
export type CallResult = Awaited<ReturnType<Client["callTool"]>>;

export interface McpConnection {
  discover(signal: AbortSignal): Promise<readonly ListedTool[]>;
  call(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<CallResult>;
  close(): Promise<void>;
  pid(): number | null;
}

type WatchCall = {
  signal: AbortSignal;
  timeoutMs: number;
  send: (local: AbortSignal) => Promise<CallResult>;
  /** 发送之后进入终态：撤销目录并关闭连接。发送前取消不会调用它。 */
  stop: () => void;
  attachLost: (fire: () => void) => () => void;
};

function mcpError(code: string, message: string, details?: Record<string, unknown>): Error {
  return Object.assign(new Error(message), { code, details });
}

/**
 * 一次外部调用只接受第一个终态。
 * 发送前取消没有 outcome；发送后的取消、超时和断线带 outcome:"unknown"。
 */
export async function watchCall(input: WatchCall): Promise<CallResult> {
  if (input.signal.aborted) throw mcpError("CANCELLED", "调用已取消");

  const local = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let detachLost: (() => void) | undefined;
  let settled = false;
  let resolveDone!: (result: CallResult) => void;
  let rejectDone!: (error: Error) => void;
  const done = new Promise<CallResult>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const fail = (code: string, message: string) => {
    if (settled) return;
    settled = true;
    rejectDone(mcpError(code, message, { outcome: "unknown" }));
    local.abort();
    input.stop();
  };

  try {
    onAbort = () => fail("CANCELLED", "调用已取消");
    timer = setTimeout(() => fail("TIMEOUT", "外部工具调用超时"), input.timeoutMs);
    input.signal.addEventListener("abort", onAbort, { once: true });
    detachLost = input.attachLost(() => fail("MCP_DISCONNECTED", "外部服务已断开"));
    input.send(local.signal).then(
      result => {
        if (settled) return;
        settled = true;
        resolveDone(result);
      },
      (error: unknown) => {
        if (settled) return;
        const code = errorCode(error);
        if (code === "REQUEST_TIMEOUT") {
          fail("TIMEOUT", "外部工具调用超时");
          return;
        }
        if (code === "NOT_CONNECTED" || code === "CONNECTION_CLOSED") {
          fail("MCP_DISCONNECTED", "外部服务已断开");
          return;
        }
        settled = true;
        if (typeof code === "number") {
          rejectDone(error instanceof Error ? error : mcpError("MCP_RPC_ERROR", "外部服务返回协议错误"));
          return;
        }
        rejectDone(mcpError("MCP_PROTOCOL_ERROR", "外部调用失败"));
        local.abort();
        input.stop();
      },
    );
    return await done;
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) input.signal.removeEventListener("abort", onAbort);
    detachLost?.();
    timer = undefined;
    onAbort = undefined;
    detachLost = undefined;
  }
}

function remainingMs(deadline: number): number {
  return Math.max(1, deadline - Date.now());
}

/**
 * 根据已批准的 StartPlan 创建连接对象。
 * 构造时不启动进程；首次 discover() 才 connect + listTools。
 */
export function createConnection(
  plan: StartPlan,
  onLost: () => void,
  report: Report,
): McpConnection {
  let client: Client | undefined;
  let transport: StdioClientTransport | undefined;
  let closePromise: Promise<void> | undefined;
  let ready = false;

  async function connect(signal: AbortSignal, deadline: number) {
    const current = new Client(
      { name: "minicode", version: "0.0.0" },
      {
        versionNegotiation: { mode: "legacy" },
        listMaxPages: LIST_MAX_PAGES,
      },
    );
    client = current;
    current.onclose = () => {
      ready = false;
      if (!closePromise) onLost();
    };
    current.onerror = error => {
      report({ code: "MCP_PROTOCOL_ERROR", message: error.message, server: plan.id });
    };
    transport = new StdioClientTransport({
      command: process.execPath,
      args: plan.argv,
      cwd: plan.workspaceRoot,
      stderr: "ignore",
      maxBufferSize: MAX_BUFFER_SIZE,
    });
    await current.connect(transport, { signal, timeout: remainingMs(deadline) });
    return current;
  }

  async function discover(signal: AbortSignal): Promise<readonly ListedTool[]> {
    signal.throwIfAborted();
    if (closePromise || (client && !ready)) throw mcpError("MCP_DISCONNECTED", "连接已关闭或尚未就绪");
    const deadline = Date.now() + DISCOVER_BUDGET_MS;
    try {
      const current = client ?? await connect(signal, deadline);
      if (!current.getServerCapabilities()?.tools) throw mcpError("MCP_NO_TOOLS", "服务未声明 tools 能力");
      signal.throwIfAborted();
      const listed = await current.listTools(undefined, {
        signal,
        timeout: remainingMs(deadline),
      });
      signal.throwIfAborted();
      if (closePromise) throw mcpError("MCP_DISCONNECTED", "连接已关闭");
      if (listed.tools.length > MAX_LISTED_TOOLS) {
        throw mcpError("MCP_DISCOVERY_FAILED", `工具数超过 ${MAX_LISTED_TOOLS}`);
      }

      ready = true;
      return listed.tools;
    } catch (error) {
      await close().catch(() => undefined);
      if (signal.aborted) {
        throw mcpError("CANCELLED", "发现已取消");
      }
      const code = errorCode(error);
      if (typeof code === "string" && (code.startsWith("MCP_") || code === "TIMEOUT" || code === "CANCELLED")) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (code === "REQUEST_TIMEOUT" || /timeout/i.test(message)) {
        throw mcpError("TIMEOUT", "连接或发现超时");
      }
      throw mcpError("MCP_DISCOVERY_FAILED", message);
    }
  }

  async function call(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<CallResult> {
    if (!client || !ready) throw mcpError("MCP_DISCONNECTED", "连接未就绪");
    const current = client;
    return watchCall({
      signal,
      timeoutMs: plan.timeoutMs,
      send: local => current.callTool(
        { name, arguments: args },
        { signal: local, timeout: plan.timeoutMs },
      ),
      stop: () => {
        ready = false;
        onLost();
        void close();
      },
      attachLost: fire => {
        const previous = current.onclose;
        current.onclose = () => {
          previous?.();
          fire();
        };
        return () => {
          if (current.onclose) current.onclose = previous;
        };
      },
    });
  }

  function pid(): number | null {
    return transport?.pid ?? null;
  }

  async function close(): Promise<void> {
    if (closePromise) return closePromise;
    let resolveClose!: () => void;
    closePromise = new Promise<void>(resolve => {
      resolveClose = resolve;
    });
    ready = false;
    const current = client;
    client = undefined;
    transport = undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!current) return;
      let finished = false;
      await Promise.race([
        current.close().then(
          () => {
            finished = true;
          },
          (error: unknown) => {
            finished = true;
            report({
              code: "MCP_PROTOCOL_ERROR",
              message: error instanceof Error ? error.message : String(error),
              server: plan.id,
            });
          },
        ),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, CLOSE_WAIT_MS);
        }),
      ]);
      if (!finished) {
        report({
          code: "MCP_CLOSE_TIMEOUT",
          message: "关闭超时，服务进程可能仍在运行",
          server: plan.id,
        });
      }
    } finally {
      if (timer) clearTimeout(timer);
      resolveClose();
    }
    return closePromise;
  }

  return { discover, call, close, pid };
}
