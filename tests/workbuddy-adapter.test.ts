import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseWorkBuddySession,
  scanWorkBuddySessions,
  workspacePathToSlug,
  WORKBUDDY_ADAPTER_VERSION,
} from "../src/adapters/workbuddy/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureJsonl = path.join(
  here,
  "../fixtures/workbuddy/sample-session.jsonl",
);

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeHomeWithFixture(workspacePath: string): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "wb-adapter-"));
  tempDirs.push(home);
  const slug = workspacePathToSlug(workspacePath);
  const projectDir = path.join(home, "projects", slug);
  fs.mkdirSync(projectDir, { recursive: true });
  const externalId = "11111111-1111-1111-1111-111111111111";
  fs.copyFileSync(fixtureJsonl, path.join(projectDir, `${externalId}.jsonl`));
  return home;
}

describe("workspacePathToSlug", () => {
  it("matches WorkBuddy slug rule", () => {
    expect(workspacePathToSlug("/Users/demo/app")).toBe("Users-demo-app");
  });
});

describe("scanWorkBuddySessions", () => {
  it("lists jsonl sessions and can filter by workspace", () => {
    const workspacePath = "/Users/demo/app";
    const home = makeHomeWithFixture(workspacePath);

    const all = scanWorkBuddySessions({ home });
    expect(all).toHaveLength(1);
    expect(all[0]?.externalId).toBe("11111111-1111-1111-1111-111111111111");
    expect(all[0]?.projectSlug).toBe("Users-demo-app");

    const filtered = scanWorkBuddySessions({ home, workspacePath });
    expect(filtered).toHaveLength(1);

    const miss = scanWorkBuddySessions({
      home,
      workspacePath: "/Users/demo/other",
    });
    expect(miss).toHaveLength(0);
  });
});

describe("parseWorkBuddySession", () => {
  it("normalizes fixture into Session timeline without reasoning", () => {
    const workspacePath = "/Users/demo/app";
    const home = makeHomeWithFixture(workspacePath);
    const [ref] = scanWorkBuddySessions({ home });
    expect(ref).toBeDefined();

    const session = parseWorkBuddySession(ref!, {
      importedAt: "2026-11-23T00:00:00.000Z",
    });

    expect(session.source).toBe("workbuddy");
    expect(session.externalId).toBe("11111111-1111-1111-1111-111111111111");
    expect(session.title).toBe("Fix login bug");
    expect(session.workspacePath).toBe("/Users/demo/app");
    expect(session.startedAt).toBe("2023-11-14T22:13:20.000Z");
    expect(session.endedAt).toBe("2023-11-14T22:13:28.000Z");
    expect(session.score).toBeNull();
    expect(session.importMeta).toEqual({
      sourcePath: ref!.jsonlPath,
      importedAt: "2026-11-23T00:00:00.000Z",
      adapterVersion: WORKBUDDY_ADAPTER_VERSION,
    });

    const types = session.timeline.map((e) => e.type);
    expect(types).not.toContain("reasoning");
    expect(types.filter((t) => t === "message")).toHaveLength(2);
    expect(types.filter((t) => t === "tool_call")).toHaveLength(2);
    expect(types.filter((t) => t === "tool_result")).toHaveLength(2);
    expect(types.filter((t) => t === "file_touch")).toEqual([
      "file_touch",
      "file_touch",
    ]);
    expect(types.filter((t) => t === "usage")).toHaveLength(2);
    expect(types.filter((t) => t === "outcome_signal")).toHaveLength(1);

    const readTouch = session.timeline.find(
      (e) => e.type === "file_touch" && e.op === "read",
    );
    expect(readTouch).toMatchObject({
      type: "file_touch",
      path: "/Users/demo/app/src/login.ts",
      op: "read",
    });

    const usageWithTokens = session.timeline.find(
      (e) => e.type === "usage" && e.totalTokens === 120,
    );
    expect(usageWithTokens).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
    });

    const credit = session.timeline.find(
      (e) => e.type === "usage" && e.credit === 0.42,
    );
    expect(credit).toBeDefined();
  });
});
