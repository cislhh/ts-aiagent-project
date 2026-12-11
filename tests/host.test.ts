import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { workspacePathToSlug } from "../src/adapters/workbuddy/index.js";
import { createHostServer, listen } from "../src/host/server.js";
import { openStore } from "../src/store/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureJsonl = path.join(
  here,
  "../fixtures/workbuddy/sample-session.jsonl",
);
const surfaceDir = path.join(here, "../surface");

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

function makeEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cao-host-"));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspacePath = "/Users/demo/app";
  const home = path.join(root, "workbuddy");
  const slug = workspacePathToSlug(workspacePath);
  const projectDir = path.join(home, "projects", slug);
  fs.mkdirSync(projectDir, { recursive: true });
  const externalId = "11111111-1111-1111-1111-111111111111";
  fs.copyFileSync(fixtureJsonl, path.join(projectDir, `${externalId}.jsonl`));
  const store = openStore(path.join(root, "store.sqlite"));
  cleanups.push(() => store.close());
  return { home, store, externalId };
}

describe("host HTTP", () => {
  it("imports, lists, scores by human, and compares", async () => {
    const { home, store, externalId } = makeEnv();
    const server = createHostServer({
      store,
      workbuddyHome: home,
      staticDir: surfaceDir,
      apiKey: undefined,
    });
    const { port, close } = await listen(server, 0);
    cleanups.push(close);
    const base = `http://127.0.0.1:${port}`;

    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    expect(health.ok).toBe(true);

    const candidates = await fetch(`${base}/api/candidates`).then((r) =>
      r.json(),
    );
    expect(candidates.candidates).toHaveLength(1);

    const imported = await fetch(`${base}/api/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ externalIds: [externalId] }),
    }).then((r) => r.json());
    expect(imported.imported).toHaveLength(1);
    expect(imported.imported[0].scoreStatus).toBe("no_key");
    const id = imported.imported[0].id as string;

    const emptyImport = await fetch(`${base}/api/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(emptyImport.status).toBe(400);

    const listed = await fetch(`${base}/api/sessions`).then((r) => r.json());
    expect(listed.sessions).toHaveLength(1);

    const detail = await fetch(`${base}/api/sessions/${id}`).then((r) =>
      r.json(),
    );
    expect(detail.session.timeline.length).toBeGreaterThan(0);
    expect(
      detail.session.timeline.some((e: { type: string }) => e.type === "reasoning"),
    ).toBe(false);

    const scored = await fetch(`${base}/api/sessions/${id}/score`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        value: 5,
        tags: ["成功"],
        rationale: "人手通过",
      }),
    }).then((r) => r.json());
    expect(scored.session.score.by).toBe("human");

    const compare = await fetch(`${base}/api/compare?window=all`).then((r) =>
      r.json(),
    );
    expect(compare.compare.sessionCount).toBe(1);
    expect(compare.compare.averageScore).toBe(5);
    expect(compare.compare.successCount).toBe(1);
    expect(compare.compare.successRate).toBe(1);
    expect(compare.compare.crashRate).toBe(0);

    const page = await fetch(`${base}/`).then((r) => r.text());
    expect(page).toContain("编码代理可观测性");
  });

  it("auto-scores when a fake DeepSeek client is injected", async () => {
    const { home, store, externalId } = makeEnv();
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"value":4,"tags":["成功"],"rationale":"自动"}',
              },
            },
          ],
        }),
        { status: 200 },
      );
    const server = createHostServer({
      store,
      workbuddyHome: home,
      staticDir: surfaceDir,
      apiKey: "fake",
      fetchImpl,
    });
    const { port, close } = await listen(server, 0);
    cleanups.push(close);
    const base = `http://127.0.0.1:${port}`;
    const imported = await fetch(`${base}/api/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ externalIds: [externalId] }),
    }).then((r) => r.json());
    expect(imported.imported[0].scoreStatus).toBe("scored");
    expect(imported.imported[0].score.value).toBe(4);
  });
});
