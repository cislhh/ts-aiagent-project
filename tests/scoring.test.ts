import { describe, expect, it } from "vitest";
import {
  maybeScoreAndPersist,
  scoreSessionWithDeepSeek,
} from "../src/scoring/deepseek.js";
import type { StoredSession } from "../src/store/index.js";
import type { Score } from "../src/session/types.js";

function session(): StoredSession {
  return {
    id: "sess-1",
    source: "workbuddy",
    externalId: "11111111-1111-1111-1111-111111111111",
    title: "Fix login a@b.com",
    workspacePath: "/Users/demo/app",
    startedAt: "2023-11-14T22:13:20.000Z",
    endedAt: null,
    timeline: [
      {
        type: "message",
        at: "2023-11-14T22:13:20.000Z",
        role: "user",
        text: "mail a@b.com path /Users/demo/x sk-abcdefghijklmnop",
      },
    ],
    score: null,
    scoreStatus: null,
    scoreError: null,
    importMeta: {
      sourcePath: "/tmp/a.jsonl",
      importedAt: "2026-11-23T00:00:00.000Z",
      adapterVersion: "0.1.0",
    },
  };
}

describe("scoreSessionWithDeepSeek", () => {
  it("redacts outbound content and parses AI score JSON", async () => {
    let bodySeen = "";
    const fetchImpl: typeof fetch = async (_url, init) => {
      bodySeen = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"value":4,"tags":["成功"],"rationale":"基本完成"}',
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const score = await scoreSessionWithDeepSeek(session(), {
      apiKey: "test-key",
      fetchImpl,
      homeDir: "/Users/demo",
    });

    expect(bodySeen).toContain("<EMAIL>");
    expect(bodySeen).toContain("<HOME>");
    expect(bodySeen).toContain("<API_KEY>");
    expect(bodySeen).not.toContain("a@b.com");
    expect(score).toEqual({
      value: 4,
      tags: ["成功"],
      rationale: "基本完成",
      by: "ai",
      model: "deepseek-chat",
    });
  });
});

describe("maybeScoreAndPersist", () => {
  it("skips when no api key", async () => {
    const result = await maybeScoreAndPersist(session(), {
      store: {
        updateScore: () => null,
        setScoreAttempt: (id, status) => ({
          ...session(),
          id,
          scoreStatus: status,
          scoreError: null,
        }),
      },
      apiKey: undefined,
    });
    expect(result.scored).toBe(false);
    expect(result.session.scoreStatus).toBe("no_key");
  });

  it("persists AI score via store", async () => {
    const saved: { score: Score | null } = { score: null };
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"value":3,"tags":["跑偏"],"rationale":"偏了"}',
              },
            },
          ],
        }),
        { status: 200 },
      );

    const result = await maybeScoreAndPersist(session(), {
      apiKey: "k",
      fetchImpl,
      store: {
        updateScore: (_id, score) => {
          saved.score = score;
          return {
            ...session(),
            score,
            scoreStatus: "scored",
            scoreError: null,
          };
        },
        setScoreAttempt: () => null,
      },
    });

    expect(result.scored).toBe(true);
    expect(saved.score?.value).toBe(3);
    expect(result.session.score?.by).toBe("ai");
  });
});
