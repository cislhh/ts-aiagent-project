import fs from "node:fs";
import path from "node:path";
import {
  assertReadableDir,
  projectsRoot,
  workspacePathToSlug,
} from "./paths.js";

export type WorkBuddyScanOptions = {
  /** Override `WORKBUDDY_CONFIG_DIR` / `~/.workbuddy`. */
  home?: string;
  /** Only sessions under this workspace absolute path. */
  workspacePath?: string;
};

export type WorkBuddySessionRef = {
  source: "workbuddy";
  externalId: string;
  projectSlug: string;
  jsonlPath: string;
};

/**
 * List WorkBuddy session jsonl files under `projects/<slug>/*.jsonl`.
 * Does not follow subagent files; those live under `<uuid>/subagents/`.
 */
export function scanWorkBuddySessions(
  options: WorkBuddyScanOptions = {},
): WorkBuddySessionRef[] {
  const root = projectsRoot(options.home);
  assertReadableDir(root);

  const slugs = options.workspacePath
    ? [workspacePathToSlug(options.workspacePath)]
    : fs.readdirSync(root).filter((name) => {
        const full = path.join(root, name);
        return fs.statSync(full).isDirectory();
      });

  const refs: WorkBuddySessionRef[] = [];

  for (const projectSlug of slugs) {
    const projectDir = path.join(root, projectSlug);
    if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
      continue;
    }

    for (const entry of fs.readdirSync(projectDir)) {
      if (!entry.endsWith(".jsonl")) continue;
      const jsonlPath = path.join(projectDir, entry);
      if (!fs.statSync(jsonlPath).isFile()) continue;
      refs.push({
        source: "workbuddy",
        externalId: entry.slice(0, -".jsonl".length),
        projectSlug,
        jsonlPath,
      });
    }
  }

  return refs.sort((a, b) => a.jsonlPath.localeCompare(b.jsonlPath));
}
