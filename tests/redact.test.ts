import { describe, expect, it } from "vitest";
import { redactText } from "../src/redact/index.js";

describe("redactText", () => {
  it("redacts email, home path, and key-like secrets", () => {
    const input =
      "mail me at a@b.com under /Users/azo/secret with sk-abcdefghijklmnop and Bearer tok_123456789012 api_key=supersecretvalue";
    const out = redactText(input, { homeDir: "/Users/azo" });
    expect(out).toContain("<EMAIL>");
    expect(out).toContain("<HOME>");
    expect(out).toContain("<API_KEY>");
    expect(out).toContain("Bearer <TOKEN>");
    expect(out).toContain("<SECRET>");
    expect(out).not.toContain("a@b.com");
    expect(out).not.toContain("/Users/azo");
    expect(out).not.toContain("sk-abcdefghijklmnop");
  });
});
