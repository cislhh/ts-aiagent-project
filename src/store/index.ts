import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  NormalizedSession,
  Score,
  SessionSource,
  TimelineEvent,
} from "../session/types.js";

export type StoredSession = NormalizedSession & { id: string };

export type SessionSummary = {
  id: string;
  source: SessionSource;
  externalId: string;
  title: string | null;
  workspacePath: string | null;
  startedAt: string | null;
  endedAt: string | null;
  score: Score | null;
  importedAt: string;
};

export type CompareWindow = "all" | "7d" | "30d";

export type CompareResult = {
  window: CompareWindow;
  sessionCount: number;
  averageScore: number | null;
  successCount: number;
  crashCount: number;
  totalCredit: number | null;
  totalTokens: number | null;
  sessions: SessionSummary[];
};

export type Store = {
  upsert(session: NormalizedSession): StoredSession;
  get(id: string): StoredSession | null;
  getByExternal(
    source: SessionSource,
    externalId: string,
  ): StoredSession | null;
  list(): SessionSummary[];
  updateScore(id: string, score: Score): StoredSession | null;
  delete(id: string): boolean;
  compare(window: CompareWindow, nowMs?: number): CompareResult;
  close(): void;
};

type SessionRow = {
  id: string;
  source: string;
  external_id: string;
  title: string | null;
  workspace_path: string | null;
  started_at: string | null;
  ended_at: string | null;
  timeline_json: string;
  score_json: string | null;
  source_path: string;
  imported_at: string;
  adapter_version: string;
};

function ensureDirFor(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function rowToStored(row: SessionRow): StoredSession {
  return {
    id: row.id,
    source: row.source as SessionSource,
    externalId: row.external_id,
    title: row.title,
    workspacePath: row.workspace_path,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    timeline: JSON.parse(row.timeline_json) as TimelineEvent[],
    score: row.score_json ? (JSON.parse(row.score_json) as Score) : null,
    importMeta: {
      sourcePath: row.source_path,
      importedAt: row.imported_at,
      adapterVersion: row.adapter_version,
    },
  };
}

function rowToSummary(row: SessionRow): SessionSummary {
  const stored = rowToStored(row);
  return {
    id: stored.id,
    source: stored.source,
    externalId: stored.externalId,
    title: stored.title,
    workspacePath: stored.workspacePath,
    startedAt: stored.startedAt,
    endedAt: stored.endedAt,
    score: stored.score,
    importedAt: stored.importMeta.importedAt,
  };
}

function windowStartMs(window: CompareWindow, nowMs: number): number | null {
  if (window === "all") return null;
  const days = window === "7d" ? 7 : 30;
  return nowMs - days * 24 * 3600 * 1000;
}

function sumUsage(timeline: TimelineEvent[]): {
  credit: number;
  tokens: number;
  hasCredit: boolean;
  hasTokens: boolean;
} {
  let credit = 0;
  let tokens = 0;
  let hasCredit = false;
  let hasTokens = false;
  for (const event of timeline) {
    if (event.type !== "usage") continue;
    if (typeof event.credit === "number") {
      credit += event.credit;
      hasCredit = true;
    }
    if (typeof event.totalTokens === "number") {
      tokens += event.totalTokens;
      hasTokens = true;
    } else if (
      typeof event.inputTokens === "number" ||
      typeof event.outputTokens === "number"
    ) {
      tokens += (event.inputTokens ?? 0) + (event.outputTokens ?? 0);
      hasTokens = true;
    }
  }
  return { credit, tokens, hasCredit, hasTokens };
}

export function defaultStorePath(home = process.env.HOME ?? os.homedir()): string {
  return path.join(home, ".coding-agent-observability", "store.sqlite");
}

export function openStore(dbPath: string): Store {
  ensureDirFor(dbPath);
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT,
      workspace_path TEXT,
      started_at TEXT,
      ended_at TEXT,
      timeline_json TEXT NOT NULL,
      score_json TEXT,
      source_path TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      adapter_version TEXT NOT NULL,
      UNIQUE(source, external_id)
    );
  `);

  const upsertStmt = db.prepare(`
    INSERT INTO sessions (
      id, source, external_id, title, workspace_path, started_at, ended_at,
      timeline_json, score_json, source_path, imported_at, adapter_version
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(source, external_id) DO UPDATE SET
      title = excluded.title,
      workspace_path = excluded.workspace_path,
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      timeline_json = excluded.timeline_json,
      score_json = excluded.score_json,
      source_path = excluded.source_path,
      imported_at = excluded.imported_at,
      adapter_version = excluded.adapter_version
  `);

  const getByIdStmt = db.prepare(`SELECT * FROM sessions WHERE id = ?`);
  const getByExtStmt = db.prepare(
    `SELECT * FROM sessions WHERE source = ? AND external_id = ?`,
  );
  const listStmt = db.prepare(
    `SELECT * FROM sessions ORDER BY COALESCE(started_at, imported_at) DESC`,
  );
  const updateScoreStmt = db.prepare(
    `UPDATE sessions SET score_json = ? WHERE id = ?`,
  );
  const deleteStmt = db.prepare(`DELETE FROM sessions WHERE id = ?`);

  return {
    upsert(session) {
      const existing = getByExtStmt.get(session.source, session.externalId) as
        | SessionRow
        | undefined;
      const id = existing?.id ?? randomUUID();
      upsertStmt.run(
        id,
        session.source,
        session.externalId,
        session.title,
        session.workspacePath,
        session.startedAt,
        session.endedAt,
        JSON.stringify(session.timeline),
        session.score ? JSON.stringify(session.score) : null,
        session.importMeta.sourcePath,
        session.importMeta.importedAt,
        session.importMeta.adapterVersion,
      );
      const row = getByIdStmt.get(id) as SessionRow;
      return rowToStored(row);
    },

    get(id) {
      const row = getByIdStmt.get(id) as SessionRow | undefined;
      return row ? rowToStored(row) : null;
    },

    getByExternal(source, externalId) {
      const row = getByExtStmt.get(source, externalId) as SessionRow | undefined;
      return row ? rowToStored(row) : null;
    },

    list() {
      const rows = listStmt.all() as SessionRow[];
      return rows.map(rowToSummary);
    },

    updateScore(id, score) {
      const result = updateScoreStmt.run(JSON.stringify(score), id);
      if (result.changes === 0) return null;
      return this.get(id);
    },

    delete(id) {
      return deleteStmt.run(id).changes > 0;
    },

    compare(window, nowMs = Date.now()) {
      const start = windowStartMs(window, nowMs);
      const all = (listStmt.all() as SessionRow[]).map(rowToStored);
      const sessions = all.filter((s) => {
        if (start === null) return true;
        const t = s.startedAt ?? s.importMeta.importedAt;
        return Date.parse(t) >= start;
      });

      const summaries = sessions.map((s) => ({
        id: s.id,
        source: s.source,
        externalId: s.externalId,
        title: s.title,
        workspacePath: s.workspacePath,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        score: s.score,
        importedAt: s.importMeta.importedAt,
      }));

      const scored = sessions.filter((s) => s.score != null);
      const averageScore =
        scored.length === 0
          ? null
          : scored.reduce((sum, s) => sum + (s.score?.value ?? 0), 0) /
            scored.length;

      let successCount = 0;
      let crashCount = 0;
      let totalCredit = 0;
      let totalTokens = 0;
      let hasCredit = false;
      let hasTokens = false;

      for (const s of sessions) {
        if (s.score?.tags.includes("成功")) successCount += 1;
        if (s.score?.tags.includes("翻车")) crashCount += 1;
        const usage = sumUsage(s.timeline);
        if (usage.hasCredit) {
          totalCredit += usage.credit;
          hasCredit = true;
        }
        if (usage.hasTokens) {
          totalTokens += usage.tokens;
          hasTokens = true;
        }
      }

      return {
        window,
        sessionCount: sessions.length,
        averageScore,
        successCount,
        crashCount,
        totalCredit: hasCredit ? totalCredit : null,
        totalTokens: hasTokens ? totalTokens : null,
        sessions: summaries,
      };
    },

    close() {
      db.close();
    },
  };
}
