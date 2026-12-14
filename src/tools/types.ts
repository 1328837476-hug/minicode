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
  | { action: "create"; originalContent: null }
  | { action: "overwrite"; originalContent: string }
  | { action: "edit"; originalContent: string; start: number; length: number }
);

export type PrepareEditResult = { success: true; plan: EditPlan } | ToolFailure;

export type ToolDef = {
  pathArg?: "filename" | "path";
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: "string"; description?: string }>;
    required: string[];
  };
} & (
  | { fn: (args: Record<string, string>) => ToolResult }
  | {
      prepare: (args: Record<string, string>) => PrepareEditResult;
      apply: (plan: EditPlan) => ToolResult;
    }
);
