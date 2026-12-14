type JsonDict = Record<string, unknown>;

type ToolFailure = {
  success: false;
  error: { code: string; message: string; details?: JsonDict };
};

export type ToolResult = { success: true; data: JsonDict } | ToolFailure;

export type EditPlan = {
  path: string;
  newContent: string;
} & (
  | { action: "create"; originalContent: null; missingParent?: string }
  | { action: "overwrite"; originalContent: string }
  | { action: "edit"; originalContent: string; start: number; length: number }
  | { action: "delete"; originalContent: string; device: bigint; inode: bigint; changed: bigint }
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

export type ToolDef = {
  pathArg?: "filename" | "path";
  description: string;
  parameters: ToolParameters;
} & (
  | { fn: (args: Record<string, string>) => ToolResult }
  | {
      prepare: (args: Record<string, string>) => PrepareEditResult;
      apply: (plan: EditPlan) => ToolResult;
    }
);
