import * as path from "node:path";
import { WORKSPACE_ROOT } from "../security/workspace.js";
import type { EditPlan } from "../tools/types.js";
import { logger } from "./logger.js";

export function previewDiff(plan: EditPlan): void {
  const filename = path.relative(WORKSPACE_ROOT, plan.path);
  if (plan.action !== "edit") {
    logger.diff(plan.action, filename, plan.originalContent, plan.newContent);
    return;
  }
  const original = plan.originalContent;
  const prefix = original.slice(0, plan.start);
  const from = prefix.lastIndexOf("\n") + 1;
  const nextLine = original.indexOf("\n", plan.start + plan.length);
  const to = nextLine < 0 ? original.length : nextLine + 1;
  const before = original.slice(from, to);
  const after = plan.newContent.slice(from, to + plan.newContent.length - original.length);
  logger.diff(plan.action, filename, before, after, prefix.split("\n").length);
}
