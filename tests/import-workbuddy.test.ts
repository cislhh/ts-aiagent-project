import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { workspacePathToSlug } from "../src/adapters/workbuddy/index.js";
import { importWorkBuddySessions } from "../src/import/workbuddy.js";
import { openStore } from "../src/store/index.js";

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

function makeHome(workspacePath: string): { home: string; externalId: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "wb-import-"));
  tempDirs.push(home);
  const slug = workspacePathToSlug(workspacePath);
  const projectDir = path.join(home, "projects", slug);
  fs.mkdirSync(projectDir, { recursive: true });
  const externalId = "11111111-1111-1111-1111-111111111111";
  fs.copyFileSync(fixtureJsonl, path.join(projectDir, `${externalId}.jsonl`));
  return { home, externalId };
}

describe("importWorkBuddySessions", () => {
  it("parses fixture sessions into the store", () => {
    const workspacePath = "/Users/demo/app";
    const { home, externalId } = makeHome(workspacePath);
    const dbPath = path.join(home, "store.sqlite");
    const store = openStore(dbPath);

    const result = importWorkBuddySessions({
      store,
      home,
      externalIds: [externalId],
      importedAt: "2026-11-23T00:00:00.000Z",
    });

    expect(result.imported).toHaveLength(1);
    expect(result.imported[0]?.externalId).toBe(externalId);
    expect(result.imported[0]?.title).toBe("Fix login bug");
    expect(store.list()).toHaveLength(1);
    store.close();
  });

  it("upserts without duplicating and keeps human scores", () => {
    const workspacePath = "/Users/demo/app";
    const { home, externalId } = makeHome(workspacePath);
    const store = openStore(path.join(home, "store.sqlite"));

    const first = importWorkBuddySessions({
      store,
      home,
      externalIds: [externalId],
      importedAt: "2026-11-23T00:00:00.000Z",
    });
    const id = first.imported[0]!.id;
    store.updateScore(id, {
      value: 2,
      tags: ["翻车"],
      rationale: "我改的",
      by: "human",
    });

    const second = importWorkBuddySessions({
      store,
      home,
      externalIds: [externalId],
      importedAt: "2026-11-24T00:00:00.000Z",
    });

    expect(second.imported).toHaveLength(1);
    expect(second.imported[0]?.id).toBe(id);
    expect(store.list()).toHaveLength(1);
    expect(second.imported[0]?.score).toEqual({
      value: 2,
      tags: ["翻车"],
      rationale: "我改的",
      by: "human",
    });
    store.close();
  });
});
