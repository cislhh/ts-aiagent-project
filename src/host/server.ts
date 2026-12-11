import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  importWorkBuddySessions,
  listWorkBuddyCandidates,
} from "../import/workbuddy.js";
import type { Score, ScoreTag } from "../session/types.js";
import { maybeScoreAndPersist } from "../scoring/deepseek.js";
import type { CompareWindow, Store } from "../store/index.js";

const TAGS: ScoreTag[] = [
  "成功",
  "翻车",
  "太贵",
  "跑偏",
  "中途重来",
  "可用但需手改",
];

export type HostDeps = {
  store: Store;
  workbuddyHome?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  staticDir?: string;
};

function json(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function contentType(filePath: string): string {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  return "application/octet-stream";
}

function defaultStaticDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.join(here, "../../surface");
}

export function createHostServer(deps: HostDeps): http.Server {
  const staticDir = deps.staticDir ?? defaultStaticDir();

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = req.method ?? "GET";

      if (method === "GET" && url.pathname === "/api/health") {
        return json(res, 200, { ok: true });
      }

      if (method === "GET" && url.pathname === "/api/candidates") {
        const candidates = listWorkBuddyCandidates({
          home: deps.workbuddyHome,
        }).map((c) => ({
          externalId: c.externalId,
          projectSlug: c.projectSlug,
          jsonlPath: c.jsonlPath,
        }));
        return json(res, 200, { candidates });
      }

      if (method === "POST" && url.pathname === "/api/import") {
        const body = (await readJson(req)) as {
          externalIds?: string[];
        };
        const result = importWorkBuddySessions({
          store: deps.store,
          home: deps.workbuddyHome,
          externalIds: body.externalIds,
        });
        const imported = [];
        for (const session of result.imported) {
          const scored = await maybeScoreAndPersist(session, {
            store: deps.store,
            apiKey: deps.apiKey,
            fetchImpl: deps.fetchImpl,
          });
          imported.push({
            ...scored.session,
            scoreStatus: scored.scored
              ? "scored"
              : scored.error
                ? "error"
                : deps.apiKey
                  ? "skipped"
                  : "no_key",
            scoreError: scored.error ?? null,
          });
        }
        return json(res, 200, { imported, skipped: result.skipped });
      }

      if (method === "GET" && url.pathname === "/api/sessions") {
        return json(res, 200, { sessions: deps.store.list() });
      }

      if (
        method === "GET" &&
        url.pathname.startsWith("/api/sessions/") &&
        !url.pathname.endsWith("/score")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/sessions/".length),
        );
        if (!id.includes("/")) {
          const session = deps.store.get(id);
          if (!session) return json(res, 404, { error: "not_found" });
          return json(res, 200, { session });
        }
      }

      if (
        method === "PUT" &&
        url.pathname.startsWith("/api/sessions/") &&
        url.pathname.endsWith("/score")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/sessions/".length, -"/score".length),
        );
        const body = (await readJson(req)) as {
          value?: unknown;
          tags?: unknown;
          rationale?: unknown;
        };
        const value = Number(body.value);
        if (![1, 2, 3, 4, 5].includes(value)) {
          return json(res, 400, { error: "invalid_value" });
        }
        const tags = Array.isArray(body.tags)
          ? body.tags.filter((t): t is ScoreTag => TAGS.includes(t as ScoreTag))
          : [];
        const rationale =
          typeof body.rationale === "string" ? body.rationale : "";
        const score: Score = {
          value: value as Score["value"],
          tags,
          rationale,
          by: "human",
        };
        const updated = deps.store.updateScore(id, score);
        if (!updated) return json(res, 404, { error: "not_found" });
        return json(res, 200, { session: updated });
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/sessions/") &&
        !url.pathname.endsWith("/score")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/sessions/".length),
        );
        if (id.includes("/")) return json(res, 404, { error: "not_found" });
        const ok = deps.store.delete(id);
        if (!ok) return json(res, 404, { error: "not_found" });
        return json(res, 200, { ok: true });
      }

      if (method === "GET" && url.pathname === "/api/compare") {
        const window = (url.searchParams.get("window") ?? "all") as CompareWindow;
        if (!["all", "7d", "30d"].includes(window)) {
          return json(res, 400, { error: "invalid_window" });
        }
        return json(res, 200, { compare: deps.store.compare(window) });
      }

      // static
      let rel = url.pathname === "/" ? "/index.html" : url.pathname;
      rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
      const filePath = path.join(staticDir, rel);
      if (!filePath.startsWith(staticDir)) {
        return json(res, 403, { error: "forbidden" });
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return json(res, 404, { error: "not_found" });
      }
      const buf = fs.readFileSync(filePath);
      res.writeHead(200, {
        "Content-Type": contentType(filePath),
        "Content-Length": buf.length,
      });
      res.end(buf);
    } catch (err) {
      json(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function listen(
  server: http.Server,
  port = 0,
): Promise<{ port: number; close: () => Promise<void> }> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("无法绑定本机端口");
  }
  return {
    port: addr.port,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
