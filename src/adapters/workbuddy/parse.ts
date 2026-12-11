import fs from "node:fs";
import type {
  FileTouchEvent,
  NormalizedSession,
  TimelineEvent,
  UsageEvent,
} from "../../session/types.js";
import type { WorkBuddySessionRef } from "./scan.js";

export const WORKBUDDY_ADAPTER_VERSION = "0.1.0";

const SUMMARY_MAX = 2000;

type RawLine = Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function msToIso(timestamp: unknown): string | null {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString();
}

function truncate(text: string): string {
  if (text.length <= SUMMARY_MAX) return text;
  return `${text.slice(0, SUMMARY_MAX)}…`;
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    const rec = asRecord(block);
    if (!rec) continue;
    if (typeof rec.text === "string") parts.push(rec.text);
  }
  return parts.join("\n");
}

function outputToText(output: unknown): string {
  if (typeof output === "string") return output;
  const rec = asRecord(output);
  if (rec && typeof rec.text === "string") return rec.text;
  if (output == null) return "";
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

function readUsage(
  raw: RawLine,
): Pick<UsageEvent, "inputTokens" | "outputTokens" | "totalTokens"> | null {
  const fromMessage = asRecord(raw.message);
  const usage =
    asRecord(fromMessage?.usage) ??
    asRecord(asRecord(raw.providerData)?.usage) ??
    null;
  if (!usage) return null;

  const inputTokens =
    num(usage.input_tokens) ?? num(usage.inputTokens) ?? undefined;
  const outputTokens =
    num(usage.output_tokens) ?? num(usage.outputTokens) ?? undefined;
  const totalTokens =
    num(usage.total_tokens) ?? num(usage.totalTokens) ?? undefined;

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined
  ) {
    return null;
  }

  return { inputTokens, outputTokens, totalTokens };
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function fileTouchFromTool(
  name: string,
  argsJson: string,
  at: string,
): FileTouchEvent | null {
  let args: Record<string, unknown>;
  try {
    const parsed = JSON.parse(argsJson) as unknown;
    const rec = asRecord(parsed);
    if (!rec) return null;
    args = rec;
  } catch {
    return null;
  }

  const filePath =
    (typeof args.file_path === "string" && args.file_path) ||
    (typeof args.path === "string" && args.path) ||
    null;
  if (!filePath) return null;

  if (name === "Read") return { type: "file_touch", at, path: filePath, op: "read" };
  if (name === "Write") return { type: "file_touch", at, path: filePath, op: "write" };
  if (name === "Edit") return { type: "file_touch", at, path: filePath, op: "edit" };
  return null;
}

/**
 * Parse one WorkBuddy session jsonl into a normalized session.
 * Skips reasoning / session-meta / file-history-snapshot lines.
 */
export function parseWorkBuddySession(
  ref: WorkBuddySessionRef,
  options: { importedAt?: string } = {},
): NormalizedSession {
  const text = fs.readFileSync(ref.jsonlPath, "utf8");
  const timeline: TimelineEvent[] = [];
  let title: string | null = null;
  let workspacePath: string | null = null;
  let startedAt: string | null = null;
  let endedAt: string | null = null;

  const lines = text.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let raw: RawLine;
    try {
      raw = JSON.parse(trimmed) as RawLine;
    } catch {
      continue;
    }

    const type = raw.type;
    const at = msToIso(raw.timestamp) ?? new Date(0).toISOString();

    if (typeof raw.cwd === "string" && raw.cwd && !workspacePath) {
      workspacePath = raw.cwd;
    }

    if (startedAt === null && typeof raw.timestamp === "number") {
      startedAt = at;
    }
    if (typeof raw.timestamp === "number") {
      endedAt = at;
    }

    if (type === "reasoning" || type === "session-meta" || type === "file-history-snapshot") {
      continue;
    }

    if (type === "ai-title") {
      if (typeof raw.aiTitle === "string" && raw.aiTitle) title = raw.aiTitle;
      continue;
    }

    if (type === "message") {
      const role = raw.role;
      if (role !== "user" && role !== "assistant" && role !== "system") continue;
      timeline.push({
        type: "message",
        at,
        role,
        text: contentToText(raw.content),
      });
      continue;
    }

    if (type === "function_call") {
      const name = typeof raw.name === "string" ? raw.name : "unknown";
      const callId = typeof raw.callId === "string" ? raw.callId : "";
      const args =
        typeof raw.arguments === "string"
          ? raw.arguments
          : JSON.stringify(raw.arguments ?? {});
      timeline.push({
        type: "tool_call",
        at,
        name,
        argsSummary: truncate(args),
        callId,
      });

      const touch = fileTouchFromTool(name, args, at);
      if (touch) timeline.push(touch);

      const usage = readUsage(raw);
      if (usage) {
        timeline.push({ type: "usage", at, ...usage });
      }
      continue;
    }

    if (type === "function_call_result") {
      const callId = typeof raw.callId === "string" ? raw.callId : "";
      const status = typeof raw.status === "string" ? raw.status : "unknown";
      timeline.push({
        type: "tool_result",
        at,
        callId,
        status,
        outputSummary: truncate(outputToText(raw.output)),
      });
      if (status !== "completed") {
        timeline.push({
          type: "outcome_signal",
          at,
          text: `tool ${callId || nameOf(raw)} status=${status}`,
        });
      }
      continue;
    }

    if (type === "credit-usage") {
      const credit = num(asRecord(raw.providerData)?.credit);
      if (credit !== undefined) {
        timeline.push({ type: "usage", at, credit });
      }
    }
  }

  return {
    source: "workbuddy",
    externalId: ref.externalId,
    title,
    workspacePath,
    startedAt,
    endedAt,
    timeline,
    score: null,
    importMeta: {
      sourcePath: ref.jsonlPath,
      importedAt: options.importedAt ?? new Date().toISOString(),
      adapterVersion: WORKBUDDY_ADAPTER_VERSION,
    },
  };
}

function nameOf(raw: RawLine): string {
  return typeof raw.name === "string" ? raw.name : "unknown";
}
