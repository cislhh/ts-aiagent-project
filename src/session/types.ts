/** Normalized session model — product logic trusts this, not raw agent logs. */

export type SessionSource = "workbuddy";

export type ScoreTag =
  | "成功"
  | "翻车"
  | "太贵"
  | "跑偏"
  | "中途重来"
  | "可用但需手改";

export const SCORE_TAGS: ScoreTag[] = [
  "成功",
  "翻车",
  "太贵",
  "跑偏",
  "中途重来",
  "可用但需手改",
];

export type ScoreStatus = "scored" | "no_key" | "error" | "skipped" | null;

export type Score = {
  value: 1 | 2 | 3 | 4 | 5;
  tags: ScoreTag[];
  rationale: string;
  by: "ai" | "human";
  model?: string;
};

export type MessageEvent = {
  type: "message";
  at: string;
  role: "user" | "assistant" | "system";
  text: string;
};

export type ToolCallEvent = {
  type: "tool_call";
  at: string;
  name: string;
  argsSummary: string;
  callId: string;
};

export type ToolResultEvent = {
  type: "tool_result";
  at: string;
  callId: string;
  status: string;
  outputSummary: string;
};

export type FileTouchEvent = {
  type: "file_touch";
  at: string;
  path: string;
  op: "read" | "write" | "edit";
};

export type UsageEvent = {
  type: "usage";
  at: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  credit?: number;
};

export type OutcomeSignalEvent = {
  type: "outcome_signal";
  at: string;
  text: string;
};

export type TimelineEvent =
  | MessageEvent
  | ToolCallEvent
  | ToolResultEvent
  | FileTouchEvent
  | UsageEvent
  | OutcomeSignalEvent;

export type ImportMeta = {
  sourcePath: string;
  importedAt: string;
  adapterVersion: string;
};

/** Adapter output before Store assigns a canonical `id`. */
export type NormalizedSession = {
  source: SessionSource;
  externalId: string;
  title: string | null;
  workspacePath: string | null;
  startedAt: string | null;
  endedAt: string | null;
  timeline: TimelineEvent[];
  score: Score | null;
  importMeta: ImportMeta;
};
