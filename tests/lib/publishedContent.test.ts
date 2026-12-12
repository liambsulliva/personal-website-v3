import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { publishedContent } from "../../src/lib/publishedContent";

it("reads a replacement snapshot and restores dates without restarting", () => {
  const dir = mkdtempSync(join(tmpdir(), "content-"));
  const file = join(dir, "published.json");
  vi.stubEnv("CONTENT_SNAPSHOT", file);
  try {
    for (const title of ["First", "Second"]) {
      const entries = [{ data: { title, date: "2026-01-01" } }];
      writeFileSync(file + ".next", JSON.stringify({ version: 1, entries, career: [], sections: {} }));
      renameSync(file + ".next", file);
      const snapshot = publishedContent();
      expect(snapshot?.entries[0]?.data.title).toBe(title);
      expect(snapshot?.entries[0]?.data.date).toBeInstanceOf(Date);
      expect(publishedContent()).toBe(snapshot);
    }
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  }
});
