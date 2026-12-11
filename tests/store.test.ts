import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openStore } from "../src/store/index.js";
import type { NormalizedSession, Score } from "../src/session/types.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDb(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cao-store-"));
  tempDirs.push(dir);
  return path.join(dir, "store.sqlite");
}

function sampleSession(
  overrides: Partial<NormalizedSession> = {},
): NormalizedSession {
  return {
    source: "workbuddy",
    externalId: "11111111-1111-1111-1111-111111111111",
    title: "Fix login bug",
    workspacePath: "/Users/demo/app",
    startedAt: "2023-11-14T22:13:20.000Z",
    endedAt: "2023-11-14T22:20:00.000Z",
    timeline: [
      {
        type: "message",
        at: "2023-11-14T22:13:20.000Z",
        role: "user",
        text: "fix it",
      },
    ],
    score: null,
    importMeta: {
      sourcePath: "/tmp/session.jsonl",
      importedAt: "2026-11-23T00:00:00.000Z",
      adapterVersion: "0.1.0",
    },
    ...overrides,
  };
}

describe("openStore", () => {
  it("upserts a session and reads it back by id and external key", () => {
    const store = openStore(tempDb());
    const stored = store.upsert(sampleSession());

    expect(stored.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(store.get(stored.id)?.title).toBe("Fix login bug");
    expect(
      store.getByExternal("workbuddy", stored.externalId)?.id,
    ).toBe(stored.id);

    const listed = store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(stored.id);
    expect(listed[0]?.title).toBe("Fix login bug");
    expect(listed[0]?.score).toBeNull();

    store.close();
  });

  it("updates the same source+externalId instead of duplicating", () => {
    const store = openStore(tempDb());
    const first = store.upsert(sampleSession({ title: "Old" }));
    const second = store.upsert(sampleSession({ title: "New" }));

    expect(second.id).toBe(first.id);
    expect(store.list()).toHaveLength(1);
    expect(store.get(first.id)?.title).toBe("New");
    store.close();
  });

  it("updates score and exposes it on list", () => {
    const store = openStore(tempDb());
    const stored = store.upsert(sampleSession());
    const score: Score = {
      value: 4,
      tags: ["成功"],
      rationale: "搞定了",
      by: "human",
    };
    const updated = store.updateScore(stored.id, score);
    expect(updated?.score).toEqual(score);
    expect(store.list()[0]?.score).toEqual(score);
    store.close();
  });

  it("compares sessions in a time window", () => {
    const store = openStore(tempDb());
    const now = Date.now();
    store.upsert(
      sampleSession({
        externalId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        startedAt: new Date(now - 2 * 24 * 3600 * 1000).toISOString(),
        score: {
          value: 5,
          tags: ["成功"],
          rationale: "好",
          by: "ai",
        },
        timeline: [
          {
            type: "usage",
            at: new Date(now - 2 * 24 * 3600 * 1000).toISOString(),
            credit: 3,
            totalTokens: 100,
          },
        ],
      }),
    );
    store.upsert(
      sampleSession({
        externalId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        startedAt: new Date(now - 40 * 24 * 3600 * 1000).toISOString(),
        score: {
          value: 1,
          tags: ["翻车"],
          rationale: "糟",
          by: "ai",
        },
      }),
    );

    const week = store.compare("7d");
    expect(week.sessionCount).toBe(1);
    expect(week.averageScore).toBe(5);
    expect(week.successCount).toBe(1);
    expect(week.crashCount).toBe(0);
    expect(week.successRate).toBe(1);
    expect(week.crashRate).toBe(0);
    expect(week.totalCredit).toBe(3);

    const all = store.compare("all");
    expect(all.sessionCount).toBe(2);
    expect(all.averageScore).toBe(3);
    expect(all.successCount).toBe(1);
    expect(all.crashCount).toBe(1);
    expect(all.successRate).toBe(0.5);
    expect(all.crashRate).toBe(0.5);
    store.close();
  });

  it("preserves human score on direct upsert with null score", () => {
    const store = openStore(tempDb());
    const stored = store.upsert(sampleSession());
    store.updateScore(stored.id, {
      value: 2,
      tags: ["翻车"],
      rationale: "人改",
      by: "human",
    });
    const again = store.upsert(sampleSession({ score: null, title: "Refreshed" }));
    expect(again.title).toBe("Refreshed");
    expect(again.score).toEqual({
      value: 2,
      tags: ["翻车"],
      rationale: "人改",
      by: "human",
    });
    store.close();
  });
});
