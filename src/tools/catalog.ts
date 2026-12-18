import { Buffer } from "node:buffer";
import type { Report } from "../mcp/config.js";
import type { CompiledInput } from "../mcp/schema.js";
import type { ToolSpec } from "../llm/types.js";
import { loadProject, type Project } from "./project-config.js";
import { createBuiltins } from "./registry.js";
import type { ToolDef, ToolResult } from "./types.js";
import { indexUnique } from "./unique.js";

const EXTERNAL_BUDGET_BYTES = 32_768;

export type { ToolSpec };

export type ExternalEntry = {
  kind: "mcp";
  serverId: string;
  rawName: string;
  spec: ToolSpec;
  parse: CompiledInput["parse"];
  invoke(args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>;
};

export type ToolEntry = { kind: "builtin"; tool: ToolDef; spec: ToolSpec } | ExternalEntry;
type Registration = { entry: ToolEntry; bytes: number };

export type ToolSnapshot = {
  readonly project: Project;
  specs: ToolSpec[];
  get(name: string): ToolEntry | undefined;
  isActive(entry: ToolEntry): boolean;
};

export type ToolCatalog = {
  readonly project: Project;
  publish(entries: readonly ExternalEntry[]): () => void;
  unregisterTool(name: string): boolean;
  isActive(entry: ToolEntry): boolean;
  snapshot(): ToolSnapshot;
};

export function createToolCatalog(report: Report = () => undefined, project = loadProject()): ToolCatalog {
  const active = new Map<string, Registration>();
  const builtins = createBuiltins(project);
  for (const [name, tool] of builtins) {
    const spec: ToolSpec = {
      type: "function",
      function: { name, description: tool.description, parameters: tool.parameters },
    };
    active.set(name, { entry: { kind: "builtin", tool, spec }, bytes: 0 });
  }

  let externalBytes = 0;
  function publish(entries: readonly ExternalEntry[]) {
    const accepted = new Map<string, Registration>();
    const unique = indexUnique(entries, entry => entry.spec.function.name);
    for (const [name, entry] of unique) {
      if (!entry) {
        report({ code: "MCP_NAME_CONFLICT", message: `同批别名冲突，已跳过整组：${name}` });
        continue;
      }
      const server = entry.serverId;
      if (active.has(name) || builtins.has(name) || project.disabledTools.has(name)) {
        report({ code: "MCP_NAME_CONFLICT", message: "别名已占用或禁用", server });
        continue;
      }
      const bytes = Buffer.byteLength(JSON.stringify(entry.spec)) + 1;
      if (externalBytes + bytes + 1 > EXTERNAL_BUDGET_BYTES) {
        report({ code: "MCP_BUDGET_EXCEEDED", message: "外部工具定义超过预算", server });
        continue;
      }
      const registration = { entry, bytes };
      accepted.set(name, registration);
      active.set(name, registration);
      externalBytes += bytes;
    }
    return () => {
      for (const [name, registration] of accepted) {
        if (active.get(name) !== registration) continue;
        externalBytes -= registration.bytes;
        active.delete(name);
      }
    };
  }

  function snapshot(): ToolSnapshot {
    const visible = new Map(active);
    const specs = Array.from(visible.values(), ({ entry }) => entry.spec);
    return {
      project,
      specs: structuredClone(specs),
      get: name => visible.get(name)?.entry,
      isActive(entry) {
        const name = entry.spec.function.name;
        const registration = visible.get(name);
        return registration?.entry === entry && active.get(name) === registration;
      },
    };
  }

  return {
    project,
    publish,
    snapshot,
    isActive: entry => active.get(entry.spec.function.name)?.entry === entry,
    unregisterTool: name => builtins.has(name) && active.delete(name),
  };
}
