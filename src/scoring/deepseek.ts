import { SCORE_TAGS, type Score, type ScoreTag } from "../session/types.js";
import type { StoredSession } from "../store/index.js";
import { redactText } from "../redact/index.js";

export type FetchLike = typeof fetch;

export type ScoreSessionOptions = {
  apiKey: string;
  model?: string;
  fetchImpl?: FetchLike;
  homeDir?: string;
  endpoint?: string;
};

function timelineDigest(session: StoredSession): string {
  const lines: string[] = [];
  for (const event of session.timeline) {
    switch (event.type) {
      case "message":
        lines.push(`[${event.role}] ${event.text}`);
        break;
      case "tool_call":
        lines.push(`[tool_call ${event.name}] ${event.argsSummary}`);
        break;
      case "tool_result":
        lines.push(`[tool_result ${event.status}] ${event.outputSummary}`);
        break;
      case "file_touch":
        lines.push(`[file ${event.op}] ${event.path}`);
        break;
      case "usage":
        lines.push(
          `[usage] tokens=${event.totalTokens ?? "?"} credit=${event.credit ?? "?"}`,
        );
        break;
      case "outcome_signal":
        lines.push(`[outcome] ${event.text}`);
        break;
    }
  }
  const joined = lines.join("\n");
  return joined.length > 60_000 ? `${joined.slice(0, 60_000)}…` : joined;
}

function parseScorePayload(text: string, model: string): Score {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("DeepSeek 返回中没有 JSON 评分");
  }
  const raw = JSON.parse(jsonMatch[0]) as {
    value?: unknown;
    tags?: unknown;
    rationale?: unknown;
  };
  const value = Number(raw.value);
  if (![1, 2, 3, 4, 5].includes(value)) {
    throw new Error(`非法评分 value: ${String(raw.value)}`);
  }
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is ScoreTag =>
        SCORE_TAGS.includes(t as ScoreTag),
      )
    : [];
  const rationale =
    typeof raw.rationale === "string" && raw.rationale.trim()
      ? raw.rationale.trim()
      : "无理由";
  return {
    value: value as Score["value"],
    tags,
    rationale,
    by: "ai",
    model,
  };
}

export async function scoreSessionWithDeepSeek(
  session: StoredSession,
  options: ScoreSessionOptions,
): Promise<Score> {
  const model = options.model ?? "deepseek-chat";
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint =
    options.endpoint ?? "https://api.deepseek.com/chat/completions";

  const digest = redactText(timelineDigest(session), {
    homeDir: options.homeDir,
  });
  const title = redactText(session.title ?? "(无)", {
    homeDir: options.homeDir,
  });

  const system = `你是编码代理会话评审员。根据时间线打分。
尺子优先级：做完事 > 没搞砸 > 少走弯路 > 花费。
只输出 JSON：{"value":1-5整数,"tags":[],"rationale":"一句话"}。
tags 只能从这些里多选：${SCORE_TAGS.join("、")}。`;

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: `标题: ${title}\n时间线:\n${digest}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`DeepSeek HTTP ${res.status}: ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("DeepSeek 返回空内容");
  return parseScorePayload(content, model);
}

export async function maybeScoreAndPersist(
  session: StoredSession,
  deps: {
    store: {
      updateScore: (id: string, score: Score) => StoredSession | null;
      setScoreAttempt: (
        id: string,
        status: "scored" | "no_key" | "error" | "skipped",
        error?: string | null,
      ) => StoredSession | null;
    };
    apiKey: string | undefined;
    fetchImpl?: FetchLike;
    homeDir?: string;
  },
): Promise<{ session: StoredSession; scored: boolean; error?: string }> {
  if (!deps.apiKey) {
    const updated =
      deps.store.setScoreAttempt(session.id, "no_key") ?? session;
    return { session: updated, scored: false };
  }
  if (session.score?.by === "human") {
    const updated =
      deps.store.setScoreAttempt(session.id, "skipped") ?? session;
    return { session: updated, scored: false };
  }
  try {
    const score = await scoreSessionWithDeepSeek(session, {
      apiKey: deps.apiKey,
      fetchImpl: deps.fetchImpl,
      homeDir: deps.homeDir,
    });
    const updated = deps.store.updateScore(session.id, score) ?? {
      ...session,
      score,
      scoreStatus: "scored" as const,
      scoreError: null,
    };
    return { session: updated, scored: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const updated =
      deps.store.setScoreAttempt(session.id, "error", message) ?? {
        ...session,
        scoreStatus: "error" as const,
        scoreError: message,
      };
    return {
      session: updated,
      scored: false,
      error: message,
    };
  }
}
