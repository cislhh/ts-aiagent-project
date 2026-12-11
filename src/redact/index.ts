import os from "node:os";

export type RedactOptions = {
  homeDir?: string;
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SK_RE = /\bsk-[A-Za-z0-9_-]{10,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-]+/gi;
const KEY_ASSIGN_RE =
  /\b(?:api[_-]?key|secret|token)\s*[:=]\s*['\"]?[A-Za-z0-9._\-]{12,}['\"]?/gi;

export function redactText(input: string, options: RedactOptions = {}): string {
  const home = options.homeDir ?? os.homedir();
  let out = input;
  if (home && home !== "/") {
    out = out.split(home).join("<HOME>");
  }
  out = out.replace(EMAIL_RE, "<EMAIL>");
  out = out.replace(SK_RE, "<API_KEY>");
  out = out.replace(BEARER_RE, "Bearer <TOKEN>");
  out = out.replace(KEY_ASSIGN_RE, (m) => {
    const sep = m.includes("=") ? "=" : ":";
    const key = m.split(/[:=]/)[0]?.trim() ?? "key";
    return `${key}${sep}<SECRET>`;
  });
  return out;
}

export function redactJsonValue(value: unknown, options: RedactOptions = {}): unknown {
  if (typeof value === "string") return redactText(value, options);
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, options));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactJsonValue(v, options);
    }
    return out;
  }
  return value;
}
