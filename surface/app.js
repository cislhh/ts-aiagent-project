const TAGS = ["成功", "翻车", "太贵", "跑偏", "中途重来", "可用但需手改"];

const views = {
  import: document.getElementById("view-import"),
  sessions: document.getElementById("view-sessions"),
  compare: document.getElementById("view-compare"),
};

document.querySelectorAll("nav button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const name = btn.dataset.view;
    Object.entries(views).forEach(([key, el]) => {
      el.classList.toggle("hidden", key !== name);
    });
    if (name === "sessions") refreshSessions();
    if (name === "compare") refreshCompare();
  });
});

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatScoreLabel(session) {
  if (session.score) {
    return `${session.score.value}/5 · ${session.score.tags.join(" ")}（${session.score.by}）`;
  }
  if (session.scoreStatus === "no_key") return "未打分（无 API Key）";
  if (session.scoreStatus === "error") {
    return `打分失败：${session.scoreError || "未知错误"}`;
  }
  if (session.scoreStatus === "skipped") return "未打分（已跳过）";
  return "未打分";
}

function formatRate(rate) {
  if (rate == null) return "—";
  return `${(rate * 100).toFixed(0)}%`;
}

async function refreshCandidates() {
  const { candidates } = await api("/api/candidates");
  const root = document.getElementById("candidates");
  if (!candidates.length) {
    root.innerHTML = `<div class="item hint">没有扫到 WorkBuddy 会话。确认 ~/.workbuddy/projects 存在。</div>`;
    return;
  }
  root.innerHTML = candidates
    .map(
      (c) => `
      <label class="item">
        <input type="checkbox" name="candidate" value="${escapeHtml(c.externalId)}" />
        <strong>${escapeHtml(c.externalId)}</strong>
        <div class="hint">${escapeHtml(c.projectSlug)}</div>
        <div class="hint">${escapeHtml(c.jsonlPath)}</div>
      </label>`,
    )
    .join("");
}

document.getElementById("refresh-candidates").addEventListener("click", () => {
  refreshCandidates().catch((err) => {
    document.getElementById("import-log").textContent = String(err);
  });
});

document.getElementById("import-selected").addEventListener("click", async () => {
  const ids = [...document.querySelectorAll('input[name="candidate"]:checked')].map(
    (el) => el.value,
  );
  const log = document.getElementById("import-log");
  if (!ids.length) {
    log.textContent = "请先勾选会话";
    return;
  }
  log.textContent = "导入中…";
  try {
    const result = await api("/api/import", {
      method: "POST",
      body: JSON.stringify({ externalIds: ids }),
    });
    log.textContent = JSON.stringify(result, null, 2);
    await refreshSessions();
  } catch (err) {
    log.textContent = String(err);
  }
});

async function refreshSessions() {
  const { sessions } = await api("/api/sessions");
  const root = document.getElementById("session-list");
  if (!sessions.length) {
    root.innerHTML = `<div class="item hint">还没有导入会话</div>`;
    return;
  }
  root.innerHTML = sessions
    .map((s) => {
      const score = formatScoreLabel(s);
      return `<div class="item">
        <button type="button" class="linkish" data-id="${escapeHtml(s.id)}">
          ${escapeHtml(s.title || s.externalId)}
        </button>
        <div class="hint">${escapeHtml(score)}</div>
      </div>`;
    })
    .join("");
  root.querySelectorAll("button[data-id]").forEach((btn) => {
    btn.addEventListener("click", () => showSession(btn.dataset.id));
  });
}

function renderEvent(event) {
  const meta = `${event.type} · ${event.at ?? ""}`;
  let body = "";
  switch (event.type) {
    case "message":
      body = `<strong>${escapeHtml(event.role)}</strong><div>${escapeHtml(event.text)}</div>`;
      break;
    case "tool_call":
      body = `<strong>${escapeHtml(event.name)}</strong><pre>${escapeHtml(event.argsSummary)}</pre>`;
      break;
    case "tool_result":
      body = `<strong>${escapeHtml(event.status)}</strong><pre>${escapeHtml(event.outputSummary)}</pre>`;
      break;
    case "file_touch":
      body = `${escapeHtml(event.op)} ${escapeHtml(event.path)}`;
      break;
    case "usage":
      body = `tokens=${event.totalTokens ?? "?"} credit=${event.credit ?? "?"}`;
      break;
    case "outcome_signal":
      body = escapeHtml(event.text);
      break;
    default:
      body = escapeHtml(JSON.stringify(event));
  }
  return `<article class="event"><div class="meta">${escapeHtml(meta)}</div>${body}</article>`;
}

async function showSession(id) {
  const { session } = await api(`/api/sessions/${encodeURIComponent(id)}`);
  const detail = document.getElementById("session-detail");
  const score = session.score;
  const checked = new Set(score?.tags ?? []);
  detail.innerHTML = `
    <h3>${escapeHtml(session.title || session.externalId)}</h3>
    <p class="hint">${escapeHtml(session.workspacePath || "")}</p>
    <p>当前评分：${escapeHtml(formatScoreLabel(session))}${
      score ? `<br/>${escapeHtml(score.rationale)}` : ""
    }</p>
    <form class="score-form" id="score-form">
      <label>分数
        <select name="value">
          ${[1, 2, 3, 4, 5]
            .map(
              (v) =>
                `<option value="${v}" ${score?.value === v ? "selected" : ""}>${v}</option>`,
            )
            .join("")}
        </select>
      </label>
      <div class="tags">
        ${TAGS.map(
          (t) =>
            `<label><input type="checkbox" name="tag" value="${t}" ${
              checked.has(t) ? "checked" : ""
            }/> ${t}</label>`,
        ).join("")}
      </div>
      <label>理由
        <textarea name="rationale" rows="2">${escapeHtml(score?.rationale ?? "")}</textarea>
      </label>
      <div class="row">
        <button type="submit" class="primary">保存人工评分</button>
        <button type="button" id="delete-session">删除会话</button>
      </div>
    </form>
    <div class="timeline">${session.timeline.map(renderEvent).join("")}</div>
  `;

  detail.querySelector("#score-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    const value = Number(form.value.value);
    const tags = [...form.querySelectorAll('input[name="tag"]:checked')].map((el) => el.value);
    const rationale = form.rationale.value;
    await api(`/api/sessions/${encodeURIComponent(id)}/score`, {
      method: "PUT",
      body: JSON.stringify({ value, tags, rationale }),
    });
    await showSession(id);
    await refreshSessions();
  });

  detail.querySelector("#delete-session").addEventListener("click", async () => {
    await api(`/api/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    detail.innerHTML = `<p class="hint">已删除</p>`;
    await refreshSessions();
  });
}

async function refreshCompare() {
  const window =
    document.querySelector('input[name="window"]:checked')?.value ?? "all";
  const { compare } = await api(`/api/compare?window=${encodeURIComponent(window)}`);
  const stats = document.getElementById("compare-stats");
  stats.innerHTML = `
    <div class="stat"><div class="label">会话数</div><div class="value">${compare.sessionCount}</div></div>
    <div class="stat"><div class="label">平均分</div><div class="value">${
      compare.averageScore == null ? "—" : compare.averageScore.toFixed(2)
    }</div></div>
    <div class="stat"><div class="label">成功占比</div><div class="value">${formatRate(
      compare.successRate,
    )}</div></div>
    <div class="stat"><div class="label">翻车占比</div><div class="value">${formatRate(
      compare.crashRate,
    )}</div></div>
    <div class="stat"><div class="label">花费 credit</div><div class="value">${
      compare.totalCredit == null ? "—" : compare.totalCredit
    }</div></div>
  `;
  const list = document.getElementById("compare-list");
  list.innerHTML = compare.sessions
    .map((s) => {
      const score = s.score ? `${s.score.value}/5` : "未打分";
      return `<div class="item">
        <button type="button" class="linkish" data-id="${escapeHtml(s.id)}">${escapeHtml(
          s.title || s.externalId,
        )}</button>
        <div class="hint">${escapeHtml(score)} · ${escapeHtml(s.startedAt || s.importedAt)}</div>
      </div>`;
    })
    .join("");
  list.querySelectorAll("button[data-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelector('nav button[data-view="sessions"]').click();
      showSession(btn.dataset.id);
    });
  });
}

document.getElementById("refresh-compare").addEventListener("click", () => {
  refreshCompare().catch((err) => {
    document.getElementById("compare-stats").textContent = String(err);
  });
});
document.querySelectorAll('input[name="window"]').forEach((el) => {
  el.addEventListener("change", () => refreshCompare());
});

refreshCandidates().catch((err) => {
  document.getElementById("import-log").textContent = String(err);
});
