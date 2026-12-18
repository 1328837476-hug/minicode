import type { Workspace } from "../security/workspace.js";

type JsonDict = Record<string, unknown>;

export type ToolFailure = {
  success: false;
  error: { code: string; message: string; details?: JsonDict };
};

export type ToolResult = { success: true; data: JsonDict } | ToolFailure;

export type FileSnapshot = {
  originalContent: string;
  device: bigint;
  inode: bigint;
  changed: bigint;
};

export type EditPlan = {
  path: string;
  newContent: string;
} & (
  | { action: "create"; originalContent: null; missingParent?: string }
  | ({ action: "edit" | "overwrite" | "delete" } & FileSnapshot)
);

export type PrepareEditResult = { success: true; plan: EditPlan } | ToolFailure;

export type ToolParameters = {
  type: "object";
  properties: Record<string,
    | { type: "string"; description?: string; enum?: string[] }
    | { type: "integer"; description?: string; minimum?: number; maximum?: number }
  >;
  required: string[];
};
export type ToolContext = { workspace: Workspace; signal?: AbortSignal };

export type ToolDef = {
  pathArg?: "filename" | "path";
  description: string;
  parameters: ToolParameters;
} & (
  | { fn: (
    args: Record<string, string>,
    ctx: ToolContext,
  ) => ToolResult | Promise<ToolResult> }
  | {
      prepare: (args: Record<string, string>, workspace: Workspace) => PrepareEditResult;
      apply: (plan: EditPlan, workspace: Workspace) => ToolResult;
    }
);
