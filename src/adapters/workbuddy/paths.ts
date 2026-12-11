import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** WorkBuddy project-slug: strip leading `/`, replace `/` with `-`. */
export function workspacePathToSlug(workspacePath: string): string {
  const trimmed = workspacePath.replace(/\/+$/, "");
  return trimmed.replace(/^\//, "").replaceAll("/", "-");
}

export function resolveWorkBuddyHome(homeOverride?: string): string {
  if (homeOverride) return path.resolve(homeOverride);
  if (process.env.WORKBUDDY_CONFIG_DIR) {
    return path.resolve(process.env.WORKBUDDY_CONFIG_DIR);
  }
  return path.join(os.homedir(), ".workbuddy");
}

export function projectsRoot(homeOverride?: string): string {
  return path.join(resolveWorkBuddyHome(homeOverride), "projects");
}

export function assertReadableDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    throw new Error(`WorkBuddy projects directory not found: ${dir}`);
  }
  const stat = fs.statSync(dir);
  if (!stat.isDirectory()) {
    throw new Error(`WorkBuddy projects path is not a directory: ${dir}`);
  }
}
